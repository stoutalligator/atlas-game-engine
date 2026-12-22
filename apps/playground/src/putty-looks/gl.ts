// Prototype WebGL2 renderer for Putty, hand-written (no 3D library). Draws a
// real hole from its own shapes, in either of two material sets.
import { mulberry32 } from "../../../../packages/engine/src/core/rng";
import {
  type GolfHole,
  type Patch,
  alongLine,
  fairwayHalfAt,
  groundZ,
  inPatch,
  lieAt,
} from "../../../../packages/engine/src/games/putty/hole";
import type { Projector } from "../../../../packages/engine/src/games/putty/render";
import { THEMES } from "../../../../packages/engine/src/games/putty/themes";
import * as M from "./meshes";
import * as S from "./shaders";

type V3 = [number, number, number];
const hex = (h: string): V3 =>
  [1, 3, 5].map((k) => (Number.parseInt(h.slice(k, k + 2), 16) / 255) ** 2.2) as V3;
const norm = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Column-major 4×4. */
const mul = (a: number[], b: number[]) => {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
function invert(m: number[]): number[] {
  const a = [0, 1, 2, 3].map((r) =>
    [0, 1, 2, 3].map((c) => m[c * 4 + r]).concat([0, 1, 2, 3].map((c) => (c === r ? 1 : 0))),
  );
  for (let i = 0; i < 4; i++) {
    let p = i;
    for (let r = i; r < 4; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r;
    [a[i], a[p]] = [a[p], a[i]];
    const d = a[i][i];
    for (let c = 0; c < 8; c++) a[i][c] /= d;
    for (let r = 0; r < 4; r++)
      if (r !== i) {
        const f = a[r][i];
        for (let c = 0; c < 8; c++) a[r][c] -= f * a[i][c];
      }
  }
  const o: number[] = [];
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o.push(a[r][c + 4]);
  return o;
}
const viewM = (r: V3, u: V3, f: V3, e: V3) => [
  r[0],
  u[0],
  -f[0],
  0,
  r[1],
  u[1],
  -f[1],
  0,
  r[2],
  u[2],
  -f[2],
  0,
  -dot(r, e),
  -dot(u, e),
  dot(f, e),
  1,
];

/** Grass and light for each park in each look. */
const PAL: Record<
  string,
  Record<
    "stylised" | "real",
    {
      fair: string;
      rough: string;
      green: string;
      out: string;
      far: string;
      sand: string;
      water: string;
      deep: string;
      leaves: string[];
      top: string;
      low: string;
    }
  >
> = {
  meadow: {
    stylised: {
      fair: "#83cf50",
      rough: "#3f9440",
      green: "#b2ec84",
      out: "#6db648",
      far: "#4f9a48",
      sand: "#f6e2ae",
      water: "#5cc4d8",
      deep: "#1f78b8",
      leaves: ["#62bd4a", "#86cc50", "#48a852"],
      top: "#2378e4",
      low: "#c4e8ff",
    },
    real: {
      fair: "#6f9a45",
      rough: "#41622c",
      green: "#8cb860",
      out: "#65823f",
      far: "#48632f",
      sand: "#dccba2",
      water: "#4a6a58",
      deep: "#1c3440",
      leaves: ["#5f8238", "#6f8c3e", "#4c7034"],
      top: "#2f6db8",
      low: "#cfe0ec",
    },
  },
  seaside: {
    stylised: {
      fair: "#84d05a",
      rough: "#469c46",
      green: "#b8f08c",
      out: "#f3dfa8",
      far: "#efdba6",
      sand: "#fbeabd",
      water: "#52dcd8",
      deep: "#1590c8",
      leaves: ["#3fa552", "#58b854"],
      top: "#1f8cec",
      low: "#c9f0ff",
    },
    real: {
      fair: "#76a04c",
      rough: "#5a7a38",
      green: "#88b65a",
      out: "#d8c598",
      far: "#cdbb90",
      sand: "#e4d5b0",
      water: "#3f8a8c",
      deep: "#0f4460",
      leaves: ["#54792f", "#648736"],
      top: "#2a70c4",
      low: "#cfe6f2",
    },
  },
};

export interface GlStats {
  buildMs: number;
  triangles: number;
  draws: number;
  gpuMB: number;
}
interface Obj {
  vao: WebGLVertexArrayObject;
  n: number;
  inst: number;
}

export function createLook(
  cv: HTMLCanvasElement,
  h: GolfHole,
  real: boolean,
  P: Projector,
  ball: { x: number; y: number; up: number },
) {
  const t0 = performance.now();
  const gl = cv.getContext("webgl2", {
    antialias: true,
    preserveDrawingBuffer: true,
  }) as WebGL2RenderingContext;
  let bytes = 0;
  const pal = PAL[h.theme][real ? "real" : "stylised"];
  const theme = THEMES[h.theme];
  const fwd: V3 = [Math.cos(P.cam.yaw), Math.sin(P.cam.yaw), 0];
  const cam: V3 = [P.cam.x, P.cam.y, P.cam.z];
  // The sun: off to the left and ahead, so shadows fall across the hole.
  const sunAz = P.cam.yaw + 1.95;
  const el = real ? 0.6 : 0.68;
  const SUN: V3 = [Math.cos(sunAz) * Math.cos(el), Math.sin(sunAz) * Math.cos(el), Math.sin(el)];

  const prog = (vs: string, fs: string) => {
    const p = gl.createProgram() as WebGLProgram;
    for (const [ty, src] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ] as const) {
      const s = gl.createShader(ty) as WebGLShader;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
        throw new Error(`${gl.getShaderInfoLog(s)}\n${src.split("\n").slice(0, 3).join("\n")}`);
      gl.attachShader(p, s);
    }
    ["aPos", "aNor", "aCol", "aUv", "iPos", "iTint", "aSd", "iSd"].forEach((n, i) =>
      gl.bindAttribLocation(p, i, n),
    );
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(p) ?? "link");
    return p;
  };
  const C = S.COMMON;
  const terrainP = prog(S.TERRAIN_VS, C + S.SHADOW + S.GROUND + S.TERRAIN_FS);
  const objP = prog(S.OBJ_VS, C + S.SHADOW + S.OBJ_FS);
  const ballP = prog(S.OBJ_VS, C + S.SHADOW + S.BALL_FS);
  const depthP = prog(S.OBJ_VS, S.DEPTH_FS);
  const depthT = prog(S.TERRAIN_VS, S.DEPTH_T_FS);
  const grassP = prog(C + S.GRASS_VS, C + S.SHADOW + S.GROUND + S.GRASS_FS);
  const skyP = prog(S.SKY_VS, C + S.SKY_FS);
  const waterP = prog(S.TERRAIN_VS, C + S.SHADOW + S.GROUND + S.WATER_FS);

  // ── textures ──
  const NS = 256;
  const noise = new Uint8Array(NS * NS * 4);
  {
    const rng = mulberry32(7);
    const layer = (cells: number) => {
      const g = Float32Array.from({ length: cells * cells }, () => rng());
      return (x: number, y: number) => {
        const fx = (x / NS) * cells;
        const fy = (y / NS) * cells;
        const i = Math.floor(fx);
        const j = Math.floor(fy);
        const s = (t: number) => t * t * (3 - 2 * t);
        const u = s(fx - i);
        const v = s(fy - j);
        const q = (a: number, b: number) =>
          g[((b + cells) % cells) * cells + ((a + cells) % cells)];
        return (
          (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - v) +
          (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * v
        );
      };
    };
    const ch = [
      [4, 8, 16, 32],
      [6, 12, 24, 48],
      [16, 32, 64, 128],
      [32, 64],
    ].map((cs) => cs.map(layer));
    for (let y = 0; y < NS; y++)
      for (let x = 0; x < NS; x++)
        ch.forEach((ls, c) => {
          let v = 0;
          let w = 0;
          let a = 1;
          for (const l of ls) {
            v += l(x, y) * a;
            w += a;
            a *= 0.55;
          }
          noise[(y * NS + x) * 4 + c] = Math.max(
            0,
            Math.min(255, ((v / w - 0.5) * 1.6 + 0.5) * 255),
          );
        });
  }
  const tex = (unit: number, set: () => void, wrap: number, mips = true) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    set();
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
    );
    if (mips) {
      gl.generateMipmap(gl.TEXTURE_2D);
      const ext = gl.getExtension("EXT_texture_filter_anisotropic");
      if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    }
    return t;
  };
  tex(
    0,
    () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, NS, NS, 0, gl.RGBA, gl.UNSIGNED_BYTE, noise),
    gl.REPEAT,
  );
  bytes += NS * NS * 4 * 1.33;
  {
    // Four sprays of leaves for the semi-realistic trees.
    const c = document.createElement("canvas");
    c.width = c.height = real ? 512 : 4;
    const x = c.getContext("2d") as CanvasRenderingContext2D;
    const rng = mulberry32(5);
    if (real)
      for (let q = 0; q < 4; q++)
        for (let k = 0; k < 34; k++) {
          const cx = (q % 2) * 256 + 128 + (rng() + rng() - 1) * 92;
          const cy = Math.floor(q / 2) * 256 + 128 + (rng() + rng() - 1) * 92;
          x.save();
          x.translate(cx, cy);
          x.rotate(rng() * 6.3);
          const g = Math.round(90 + (k / 34) * 120 + rng() * 40);
          x.fillStyle = `rgb(${g},${g},${g})`;
          x.beginPath();
          x.ellipse(0, 0, 24 + rng() * 7, 10 + rng() * 4, 0, 0, 7);
          x.fill();
          x.strokeStyle = "rgba(60,60,60,.5)";
          x.beginPath();
          x.moveTo(-22, 0);
          x.lineTo(22, 0);
          x.stroke();
          x.restore();
        }
    tex(
      1,
      () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c),
      gl.CLAMP_TO_EDGE,
    );
    bytes += c.width * c.height * 4 * 1.33;
  }
  const SM = 2048;
  const shadowFb = [2, 3].map((unit) => {
    const t = tex(
      unit,
      () => gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SM, SM),
      gl.CLAMP_TO_EDGE,
      false,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0);
    bytes += SM * SM * 4;
    return fb;
  });
  const RW = Math.round(cv.width / 2);
  const RH = Math.round(cv.height / 2);
  const reflT = tex(
    4,
    () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, RW, RH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null),
    gl.CLAMP_TO_EDGE,
    false,
  );
  const reflFb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, reflFb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, reflT, 0);
  const rb = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, RW, RH);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
  bytes += RW * RH * 8;

  const buf = (target: number, data: ArrayBufferView) => {
    const b = gl.createBuffer();
    gl.bindBuffer(target, b);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    bytes += data.byteLength;
  };
  const attr = (loc: number, n: number, stride: number, off: number, div = 0) => {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, n, gl.FLOAT, false, stride * 4, off * 4);
    gl.vertexAttribDivisor(loc, div);
  };

  // ── ground: a grid with extra lines where the shapes are small, run out to the horizon ──
  const seaZ = -7;
  const seaside = h.theme === "seaside";
  const lines = (lo: number, hi: number, spans: [number, number, number][]) => {
    const out: number[] = [];
    let v = lo;
    while (v < hi) {
      out.push(v);
      let st = 3;
      for (const [a, b, q] of spans) if (v > a - st && v < b) st = Math.min(st, q);
      v += st;
    }
    out.push(hi);
    const ring: number[] = [];
    let st = 5;
    let r = 0;
    while (r < 2600) {
      r += st;
      st *= 1.17;
      ring.push(r);
    }
    return [...ring.map((q) => lo - q).reverse(), ...out, ...ring.map((q) => hi + q)];
  };
  const xs0 = h.line.map((p) => p.x);
  const box = {
    x0: Math.min(...xs0) - 125,
    x1: Math.max(...xs0) + 125,
    y0: -70,
    y1: Math.max(...h.line.map((p) => p.y)) + 110,
  };
  const patches: Patch[] = [h.green, ...h.sand, ...h.water];
  const span = (p: Patch, k: "x" | "y"): [number, number, number] => {
    const r = Math.max(p.rx, p.ry) + 5;
    return [p[k] - r, p[k] + r, 0.9];
  };
  const X = lines(
    box.x0,
    box.x1,
    patches.map((p) => span(p, "x")),
  );
  const Y = lines(
    box.y0,
    box.y1,
    patches.map((p) => span(p, "y")),
  );
  const wave = (x: number, y: number) =>
    Math.sin(x / 210 + 1.3) * Math.cos(y / 260 + 0.4) * 0.5 +
    Math.sin(x / 97 + y / 130) * 0.28 +
    Math.sin(x / 47 - y / 61) * 0.12;
  const zAt = (x: number, y: number) => {
    const cx = Math.max(box.x0, Math.min(box.x1, x));
    const cy = Math.max(box.y0, Math.min(box.y1, y));
    const d = Math.hypot(x - cx, y - cy);
    const z = groundZ(h, cx, cy);
    if (d <= 0) return z;
    if (seaside) {
      const u = Math.min(1, d / 170);
      const isl =
        Math.max(0, wave(x * 0.35, y * 0.35) - 0.28) *
        190 *
        Math.min(1, Math.max(0, (d - 900) / 500));
      return z * (1 - u) + (seaZ - 5) * u * u * (3 - 2 * u) + isl;
    }
    const u = Math.min(1, d / 420);
    const rise = Math.min(1, Math.max(0, d - 90) / 1500);
    return z * (1 - u) + (wave(x, y) + 0.45) * (12 * u + 165 * rise);
  };
  const nx = X.length;
  const ny = Y.length;
  const Z = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) Z[j * nx + i] = zAt(X[i], Y[j]);
  const tv = new Float32Array(nx * ny * 8);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const i0 = Math.max(0, i - 1);
      const i1 = Math.min(nx - 1, i + 1);
      const j0 = Math.max(0, j - 1);
      const j1 = Math.min(ny - 1, j + 1);
      const gx = (Z[j * nx + i1] - Z[j * nx + i0]) / (X[i1] - X[i0]);
      const gy = (Z[j1 * nx + i] - Z[j0 * nx + i]) / (Y[j1] - Y[j0]);
      const n = norm([-gx, -gy, 1]);
      const { s, d } = alongLine(h, X[i], Y[j]);
      tv.set([X[i], Y[j], Z[j * nx + i], ...n, s, d], (j * nx + i) * 8);
    }
  const ti = new Uint32Array((nx - 1) * (ny - 1) * 6);
  let q = 0;
  for (let j = 0; j + 1 < ny; j++)
    for (let i = 0; i + 1 < nx; i++) {
      const a = j * nx + i;
      ti.set([a, a + 1, a + nx, a + 1, a + nx + 1, a + nx], q);
      q += 6;
    }
  const flat = (v: Float32Array, idx: Uint32Array): Obj => {
    const vao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(vao);
    buf(gl.ARRAY_BUFFER, v);
    attr(0, 3, 8, 0);
    attr(1, 3, 8, 3);
    attr(6, 2, 8, 6);
    buf(gl.ELEMENT_ARRAY_BUFFER, idx);
    return { vao, n: idx.length, inst: 0 };
  };
  const terrain = flat(tv, ti);

  // Water sheets.
  const wv: number[] = [];
  const wi: number[] = [];
  for (const w of h.water) {
    const base = wv.length / 8;
    wv.push(w.x, w.y, w.z ?? 0, 0, 0, 1, 0, 0);
    for (let k = 0; k <= 64; k++) {
      const a = (k / 64) * Math.PI * 2;
      const u = Math.cos(a) * (w.rx + 1.5);
      const v = Math.sin(a) * (w.ry + 1.5);
      wv.push(
        w.x + u * Math.cos(w.rot) - v * Math.sin(w.rot),
        w.y + u * Math.sin(w.rot) + v * Math.cos(w.rot),
        w.z ?? 0,
        0,
        0,
        1,
        0,
        0,
      );
      if (k) wi.push(base, base + k, base + k + 1);
    }
  }
  const water = flat(new Float32Array(wv), new Uint32Array(wi));
  const R = 6000;
  const sea = flat(
    new Float32Array(
      [
        [-R, -R],
        [R, -R],
        [R, R],
        [-R, R],
      ].flatMap(([x, y]) => [x, y, seaZ, 0, 0, 1, 0, 0]),
    ),
    new Uint32Array([0, 1, 2, 0, 2, 3]),
  );

  // ── objects ──
  const objs: Obj[] = [];
  const addObj = (m: M.MeshB, inst: number[], into = objs) => {
    if (!inst.length) return;
    const vao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(vao);
    buf(gl.ARRAY_BUFFER, new Float32Array(m.v));
    attr(0, 3, 12, 0);
    attr(1, 3, 12, 3);
    attr(2, 4, 12, 6);
    attr(3, 2, 12, 10);
    buf(gl.ARRAY_BUFFER, new Float32Array(inst));
    attr(4, 4, 8, 0, 1);
    attr(5, 4, 8, 4, 1);
    buf(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(m.i));
    into.push({ vao, n: m.i.length, inst: inst.length / 8 });
  };
  const groups = new Map<string, number[]>();
  const rng = mulberry32(h.seed);
  const put = (key: string, x: number, y: number, z: number, s: number, c: V3) => {
    let g = groups.get(key);
    if (!g) {
      g = [];
      groups.set(key, g);
    }
    g.push(x, y, z, s, ...c, rng() * 6.28);
  };
  const leaves = pal.leaves.map(hex);
  const stand = (kind: string, x: number, y: number, s: number, v: number) => {
    const d = Math.hypot(x - cam[0], y - cam[1]);
    // (Nothing behind us, nor far off to the sides.)
    const off = Math.abs(
      Math.atan2(
        (y - cam[1]) * fwd[0] - (x - cam[0]) * fwd[1],
        (x - cam[0]) * fwd[0] + (y - cam[1]) * fwd[1],
      ),
    );
    if (d > 30 && off > 0.62) return;
    const k = 0.86 + rng() * 0.3;
    const l = leaves[v % leaves.length];
    const c: V3 = [l[0] * k, l[1] * k, l[2] * k];
    const near = d < 48 ? "n" : d < 170 ? "f" : "d";
    if (kind === "tree" || kind === "pine") put(`tree${near}${v % 2}`, x, y, zAt(x, y), s, c);
    else if (kind === "palm") put(`palm${v % 2}`, x, y, zAt(x, y), s, c);
    else if (kind === "bush") put("bush", x, y, zAt(x, y), s, c);
    else if (kind === "rock") put("rock", x, y, zAt(x, y) - 0.05, s, [1, 1, 1]);
    else if (kind === "flowers") put(`flowers${v % 4}`, x, y, zAt(x, y), Math.min(2, s), [1, 1, 1]);
  };
  for (const t of h.trees) stand(t.kind, t.x, t.y, t.s, t.v);
  for (const d of h.decor) stand(d.kind, d.x, d.y, d.s, d.v);
  // Woods past the boundary, out to the hills.
  for (let k = 0; k < (seaside ? 90 : 520); k++) {
    const x = box.x0 - 130 + rng() * (box.x1 - box.x0 + 260);
    const y = -40 + rng() * (h.length + 420);
    const { s, d } = alongLine(h, x, y);
    if (Math.abs(d) < h.corridor + 24 && s < h.length + 62) continue;
    if (!seaside && wave(x * 2.2, y * 2.2) < -0.02) continue;
    if (zAt(x, y) < seaZ + 5) continue;
    stand(seaside ? "palm" : "tree", x, y, 4 + rng() * 2.4, Math.floor(rng() * 6));
  }
  for (const v of [0, 1]) {
    addObj(M.tree(real, true, 11 + v), groups.get(`treen${v}`) ?? []);
    addObj(M.tree(real, false, 11 + v), groups.get(`treef${v}`) ?? []);
    addObj(M.tree(real, false, 11 + v, true), groups.get(`treed${v}`) ?? []);
    addObj(M.palm(real, 21 + v), groups.get(`palm${v}`) ?? []);
  }
  addObj(M.bush(real), groups.get("bush") ?? []);
  addObj(M.rock(real), groups.get("rock") ?? []);
  for (let v = 0; v < 4; v++) addObj(M.flowers(v), groups.get(`flowers${v}`) ?? []);
  const pz = groundZ(h, h.pin.x, h.pin.y);
  const one = (x: number, y: number, z: number) => [x, y, z, 1, 1, 1, 1, 0];
  addObj(M.cyl(0.022, 2.25, [0.92, 0.92, 0.9]), one(h.pin.x, h.pin.y, pz));
  addObj(M.flag(hex(theme.flag), P.cam.yaw - Math.PI / 2 + 0.35), one(h.pin.x, h.pin.y, pz));
  const st: number[] = [];
  for (let s = 0; s < h.length + 30; s += 30)
    for (const sd of [-1, 1]) {
      const x = (h.pin.x * s) / h.length + sd * h.corridor;
      st.push(...one(x, s, groundZ(h, x, s)));
    }
  addObj(M.cyl(0.05, 0.95, [0.95, 0.95, 0.95]), st);
  addObj(
    M.sphere(0.12, 3, hex(theme.flag)),
    [-3.4, 3.4].flatMap((dx) =>
      one(h.tee.x + dx, h.tee.y + 5.5, groundZ(h, h.tee.x + dx, h.tee.y + 5.5) + 0.12),
    ),
  );
  const balls: Obj[] = [];
  addObj(
    M.sphere(0.11, 4, [1, 1, 1]),
    one(ball.x, ball.y, groundZ(h, ball.x, ball.y) + 0.105 + ball.up),
    balls,
  );

  // ── grass blades near the player ──
  const gi: number[] = [];
  const blades = real ? 150000 : 80000;
  for (let k = 0; k < blades; k++) {
    const r = 1.6 + 46 * rng() ** 1.7;
    const a = P.cam.yaw + (rng() - 0.5) * 1.15;
    const x = cam[0] + Math.cos(a) * r;
    const y = cam[1] + Math.sin(a) * r;
    const lie = lieAt(h, x, y);
    if (lie === "water" || lie === "sand" || lie === "green" || lie === "fringe") continue;
    const { s, d } = alongLine(h, x, y);
    if (seaside && Math.abs(d) > h.corridor) continue;
    if (h.water.some((w) => inPatch(w, x, y, 1.6))) continue;
    const mown = lie !== "rough";
    const cut = !mown && s > h.fairwayFrom && Math.abs(d) < fairwayHalfAt(h, s) + 1.9;
    if (mown && r > 13) continue;
    const ht = mown
      ? 0.022 + rng() * 0.012
      : cut
        ? 0.05 + rng() * 0.03
        : (real ? 0.13 : 0.15) + rng() * 0.12;
    const wd = (mown ? 0.006 : real ? 0.0075 : 0.013) * (1 + r / 13);
    gi.push(
      x,
      y,
      groundZ(h, x, y) - 0.004,
      ht,
      rng() * 6.28,
      wd,
      (rng() - 0.3) * 0.7,
      (mown ? 2.92 : 0.82) + rng() * (mown ? 0.16 : 0.36),
      s,
      d,
    );
  }
  const gvao = gl.createVertexArray();
  gl.bindVertexArray(gvao);
  buf(gl.ARRAY_BUFFER, new Float32Array([-1, 0, 0, 1, 0, 0, -1, 0.5, 0, 1, 0.5, 0, 0, 1, 0]));
  const gA = (n: string) => gl.getAttribLocation(grassP, n);
  attr(gA("aBl"), 3, 3, 0);
  buf(gl.ARRAY_BUFFER, new Float32Array(gi));
  attr(gA("iA"), 4, 10, 0, 1);
  attr(gA("iB"), 4, 10, 4, 1);
  attr(gA("iSd"), 2, 10, 8, 1);
  const gN = gi.length / 10;

  const qvao = gl.createVertexArray();
  gl.bindVertexArray(qvao);
  buf(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]));
  attr(gl.getAttribLocation(skyP, "aQ"), 2, 2, 0);

  // ── cameras ──
  const { focal, cx, cy, w: W, h: H } = P.view;
  const f: V3 = [
    Math.cos(P.cam.pitch) * fwd[0],
    Math.cos(P.cam.pitch) * fwd[1],
    -Math.sin(P.cam.pitch),
  ];
  const r: V3 = [Math.sin(P.cam.yaw), -Math.cos(P.cam.yaw), 0];
  const u = cross(r, f);
  const zn = 0.4;
  const zf = 7000;
  const proj = [
    (2 * focal) / W,
    0,
    0,
    0,
    0,
    (2 * focal) / H,
    0,
    0,
    -((2 * cx) / W - 1),
    -(1 - (2 * cy) / H),
    -(zf + zn) / (zf - zn),
    -1,
    0,
    0,
    (-2 * zf * zn) / (zf - zn),
    0,
  ];
  const VP = mul(proj, viewM(r, u, f, cam));
  const wz = h.water[0]?.z ?? 0;
  const VPR = mul(VP, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 2 * wz, 1]);
  const camR: V3 = [cam[0], cam[1], 2 * wz - cam[2]];
  const sunR = norm(cross(SUN, [0, 0, 1]));
  const sunU = cross(sunR, [-SUN[0], -SUN[1], -SUN[2]]);
  const cascade = (ahead: number, rad: number) => {
    const c: V3 = [cam[0] + fwd[0] * ahead, cam[1] + fwd[1] * ahead, groundZ(h, cam[0], cam[1])];
    const e: V3 = [c[0] + SUN[0] * 260, c[1] + SUN[1] * 260, c[2] + SUN[2] * 260];
    return mul(
      [1 / rad, 0, 0, 0, 0, 1 / rad, 0, 0, 0, 0, -2 / 620, 0, 0, 0, -1, 1],
      viewM(sunR, sunU, [-SUN[0], -SUN[1], -SUN[2]], e),
    );
  };
  const SH = [cascade(24, 30), cascade(170, 205)];

  const sunCol: V3 = real ? [1.75, 1.5, 1.12] : [1.2, 1.06, 0.78];
  const ambUp: V3 = real ? [0.2, 0.28, 0.42] : [0.26, 0.36, 0.52];
  const ambDown: V3 = real ? [0.08, 0.085, 0.06] : [0.14, 0.17, 0.13];
  const el4 = (ps: Patch[], n: number) => {
    const o = new Float32Array(n * 4);
    ps.slice(0, n).forEach((p, i) => o.set([p.x, p.y, p.rx, p.ry], i * 4));
    return o;
  };
  const use = (p: WebGLProgram, vp: number[], time: number, clip = -1e4, eye = cam) => {
    gl.useProgram(p);
    const L = (n: string) => gl.getUniformLocation(p, n);
    const v3 = (n: string, v: V3) => gl.uniform3fv(L(n), v);
    const f1 = (n: string, v: number) => gl.uniform1f(L(n), v);
    gl.uniformMatrix4fv(L("uVP"), false, vp);
    gl.uniform1i(L("uNoise"), 0);
    gl.uniform1i(L("uLeaf"), 1);
    gl.uniform1i(L("uSh0"), 2);
    gl.uniform1i(L("uSh1"), 3);
    gl.uniform1i(L("uRefl"), 4);
    gl.uniformMatrix4fv(L("uShM0"), false, SH[0]);
    gl.uniformMatrix4fv(L("uShM1"), false, SH[1]);
    v3("uCam", eye);
    v3("uSun", SUN);
    v3("uSunCol", sunCol);
    v3("uSkyTop", hex(pal.top));
    v3("uSkyLow", hex(pal.low));
    v3("uAmbUp", ambUp);
    v3("uAmbDown", ambDown);
    f1("uTime", time);
    f1("uReal", real ? 1 : 0);
    f1("uHaze", real ? 1 / 1700 : 1 / 1500);
    f1("uWind", 0.25 + h.wind.speed * 0.08);
    f1("uClip", clip);
    gl.uniform2f(L("uFwd"), fwd[0], fwd[1]);
    f1("uCloud", real ? 0.62 : 0.6);
    gl.uniform4fv(L("uSand"), el4(h.sand, 20));
    gl.uniform1fv(
      L("uSandR"),
      Float32Array.from({ length: 20 }, (_, i) => h.sand[i]?.rot ?? 0),
    );
    gl.uniform1i(L("uSandN"), Math.min(20, h.sand.length));
    gl.uniform4f(L("uGreen"), h.green.x, h.green.y, h.green.rx, h.green.ry);
    f1("uGreenR", h.green.rot);
    gl.uniform4fv(L("uPond"), el4(h.water, 4));
    gl.uniform1fv(
      L("uPondR"),
      Float32Array.from({ length: 4 }, (_, i) => h.water[i]?.rot ?? 0),
    );
    gl.uniform1fv(
      L("uPondZ"),
      Float32Array.from({ length: 4 }, (_, i) => h.water[i]?.z ?? 0),
    );
    gl.uniform1i(L("uPondN"), h.water.length);
    const is = h.water.find((w) => w.isle)?.isle;
    gl.uniform4f(L("uIsle"), is?.x ?? 0, is?.y ?? 0, is?.rx ?? 0, is?.ry ?? 0);
    f1("uIsleR", is?.rot ?? 0);
    gl.uniform4f(L("uFw"), h.fairwayHalf, h.wobble, h.fairwayFrom, h.length);
    f1("uCorr", h.corridor);
    gl.uniform2f(L("uPin"), h.pin.x, h.pin.y);
    gl.uniform2f(L("uTee"), h.tee.x, h.tee.y);
    v3("cFair", hex(pal.fair));
    v3("cRough", hex(pal.rough));
    v3("cGreen", hex(pal.green));
    v3("cOut", hex(pal.out));
    v3("cSand", hex(pal.sand));
    v3("cFar", hex(pal.far));
    v3("cWater", hex(pal.water));
    v3("cDeep", hex(pal.deep));
    gl.uniform2f(L("uRes"), cv.width, cv.height);
    f1("uIsSea", 0);
    gl.uniform3fv(L("uPent"), M.ICO12().flat());
    return L;
  };
  const stats: GlStats = { buildMs: 0, triangles: 0, draws: 0, gpuMB: 0 };
  const draw = (o: Obj) => {
    gl.bindVertexArray(o.vao);
    if (o.inst) gl.drawElementsInstanced(gl.TRIANGLES, o.n, gl.UNSIGNED_INT, 0, o.inst);
    else gl.drawElements(gl.TRIANGLES, o.n, gl.UNSIGNED_INT, 0);
    stats.draws++;
    stats.triangles += (o.n / 3) * (o.inst || 1);
  };
  const world = (vp: number[], time: number, clip: number, eye: V3) => {
    use(terrainP, vp, time, clip, eye);
    draw(terrain);
    if (real) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    use(objP, vp, time, clip, eye);
    objs.forEach(draw);
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    use(ballP, vp, time, clip, eye);
    balls.forEach(draw);
    const L = use(skyP, vp, time, clip, eye);
    gl.uniformMatrix4fv(L("uInv"), false, invert(vp));
    gl.depthFunc(gl.LEQUAL);
    gl.bindVertexArray(qvao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    stats.draws++;
  };
  function render(time: number) {
    stats.triangles = 0;
    stats.draws = 0;
    gl.enable(gl.DEPTH_TEST);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, null);
    shadowFb.forEach((fb, k) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.viewport(0, 0, SM, SM);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      use(depthP, SH[k], time);
      objs.forEach(draw);
      balls.forEach(draw);
      use(depthT, SH[k], time);
      draw(terrain);
    });
    shadowFb.forEach((fb, k) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      const t = gl.getFramebufferAttachmentParameter(
        gl.FRAMEBUFFER,
        gl.DEPTH_ATTACHMENT,
        gl.FRAMEBUFFER_ATTACHMENT_OBJECT_NAME,
      );
      gl.activeTexture(gl.TEXTURE2 + k);
      gl.bindTexture(gl.TEXTURE_2D, t);
    });
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, null);
    if (h.water.length) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, reflFb);
      gl.viewport(0, 0, RW, RH);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      world(VPR, time, wz - 0.02, camR);
    }
    gl.bindTexture(gl.TEXTURE_2D, reflT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cv.width, cv.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    world(VP, time, -1e4, cam);
    use(waterP, VP, time);
    draw(water);
    if (seaside) {
      const L = use(waterP, VP, time);
      gl.uniform1f(L("uIsSea"), 1);
      draw(sea);
    }
    use(grassP, VP, time);
    gl.bindVertexArray(gvao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 5, gN);
    stats.triangles += gN * 3;
    stats.draws++;
    const e = gl.getError();
    if (e) console.log("GL error", e);
  }
  const setupMs = Math.round(performance.now() - t0);
  render(3);
  gl.finish();
  stats.buildMs = Math.round(performance.now() - t0);
  stats.gpuMB = Math.round((bytes + cv.width * cv.height * 8 * 4) / 1e5) / 10;
  return { render, stats: { ...stats, setupMs } };
}
