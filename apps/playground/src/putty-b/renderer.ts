// Style B: Putty's course in 3D (WebGL2, hand-written, no library). Made once
// for a hole in small steps, so the page stays live while it gets ready, then
// drawn from any camera. Quality steps down by itself on a slower phone.
import { mulberry32 } from "../../../../packages/engine/src/core/rng";
import {
  type GolfHole,
  type Patch,
  alongLine,
  groundZ,
} from "../../../../packages/engine/src/games/putty/hole";
import type { ItemPose } from "../../../../packages/engine/src/games/putty/holeRender";
import type { ItemId } from "../../../../packages/engine/src/games/putty/items";
import { type Projector, makeProjector } from "../../../../packages/engine/src/games/putty/render";
import { IDENTITY, type Mat3, rotate } from "../../../../packages/engine/src/games/putty/spin3d";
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
  const o: number[] = new Array(16).fill(0);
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
    for (let r = 0; r < 4; r++) {
      if (r === i) continue;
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

/** A meadow on a sunny day. */
const PAL = {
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
};

/** Quality steps, best first: pixels per CSS pixel, share of the grass, reflections, shadow samples, how far detailed trees reach. */
export const TIERS = [
  { name: "High", dpr: 2, grass: 1, refl: 0.5, taps: 7, lod: 1 },
  { name: "Medium", dpr: 1.5, grass: 0.6, refl: 0.36, taps: 4, lod: 0.7 },
  { name: "Low", dpr: 1.15, grass: 0.3, refl: 0, taps: 3, lod: 0.45 },
  { name: "Lowest", dpr: 0.8, grass: 0, refl: 0, taps: 1, lod: 0.3 },
] as const;

/** True size of each item (radius or half length, metres), and its smallest drawn size in pixels against a 3 cm ball. */
const SIZE: Record<ItemId, number> = {
  driver: 0.021,
  softball: 0.048,
  baseball: 0.037,
  tennis: 0.034,
  frisbee: 0.137,
  football: 0.14,
  soccer: 0.11,
  bow: 1,
  javelin: 1,
  cornhole: 0.076,
  croquet: 0.046,
  lacrosse: 0.032,
  boomerang: 0.2,
  puck: 0.038,
  plane: 0.12,
};
const HELD = 280;
const flat3 = (m: Mat3) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];

interface Obj {
  vao: WebGLVertexArrayObject;
  n: number;
}
interface Plant {
  x: number;
  y: number;
  z: number;
  s: number;
  c: V3;
  rot: number;
  kind: string;
  v: number;
}

export interface RenderStats {
  triangles: number;
  draws: number;
  tier: number;
  loadMs: number;
  fps: number;
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

export async function createCourse(h: GolfHole, onStep: (share: number) => void) {
  const t0 = performance.now();
  const cv = document.createElement("canvas");
  cv.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none";
  const ctx = cv.getContext("webgl2", {
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  if (!ctx) throw new Error("no-webgl2");
  const gl = ctx;
  let last = performance.now();
  /** Give the page a turn whenever a step has run for a while. */
  const breathe = async (share: number) => {
    if (performance.now() - last < 10) return;
    onStep(share);
    await tick();
    last = performance.now();
  };

  // ── programs: all sent off at once, so the browser can build them side by side ──
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  const C = S.COMMON;
  const G = S.GROUND + S.GROUND_COL;
  const build = (vs: string, fs: string) => {
    const p = gl.createProgram() as WebGLProgram;
    for (const [ty, src] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ] as const) {
      const s = gl.createShader(ty) as WebGLShader;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
    }
    ["aPos", "aNor", "aCol", "aUv", "iPos", "iTint", "aSd"].forEach((n, i) =>
      gl.bindAttribLocation(p, i, n),
    );
    gl.linkProgram(p);
    return { p, loc: new Map<string, WebGLUniformLocation | null>() };
  };
  type Prog = ReturnType<typeof build>;
  const P = {
    terrain: build(S.TERRAIN_VS, C + S.SHADOW + G + S.TERRAIN_FS),
    obj: build(S.OBJ_VS, C + S.SHADOW + S.OBJ_FS),
    item: build(S.ITEM_VS, C + S.SHADOW + S.ITEM_FS),
    depth: build(S.OBJ_VS, S.DEPTH_FS),
    grass: build(C + S.SHADOW + S.GROUND + S.GRASS_VS, S.GRASS_FS),
    sky: build(S.SKY_VS, C + S.SKY_FS),
    water: build(S.TERRAIN_VS, C + S.SHADOW + G + S.WATER_FS),
  };
  onStep(0.05);
  await tick();

  const buf = (target: number, data: ArrayBufferView, usage: number = gl.STATIC_DRAW) => {
    const b = gl.createBuffer();
    gl.bindBuffer(target, b);
    gl.bufferData(target, data, usage);
    return b;
  };
  const attr = (loc: number, n: number, stride: number, off: number, div = 0) => {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, n, gl.FLOAT, false, stride * 4, off * 4);
    gl.vertexAttribDivisor(loc, div);
  };
  const tex = (unit: number, set: () => void, wrap: number, filter: number, mips = false) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    set();
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : filter);
    if (mips) {
      gl.generateMipmap(gl.TEXTURE_2D);
      const ext = gl.getExtension("EXT_texture_filter_anisotropic");
      if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    }
    return t;
  };

  // ── noise ──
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
        const i1 = (i + 1) % cells;
        const j1 = ((j + 1) % cells) * cells;
        const j0 = j * cells;
        return (
          (g[j0 + i] * (1 - u) + g[j0 + i1] * u) * (1 - v) +
          (g[j1 + i] * (1 - u) + g[j1 + i1] * u) * v
        );
      };
    };
    const ch = [
      [4, 8, 16, 32],
      [6, 12, 24, 48],
      [16, 32, 64, 128],
      [32, 64],
    ].map((cs) => cs.map(layer));
    for (let y = 0; y < NS; y++) {
      for (let x = 0; x < NS; x++)
        for (let c = 0; c < 4; c++) {
          let v = 0;
          let w = 0;
          let a = 1;
          for (const l of ch[c]) {
            v += l(x, y) * a;
            w += a;
            a *= 0.55;
          }
          noise[(y * NS + x) * 4 + c] = Math.max(
            0,
            Math.min(255, ((v / w - 0.5) * 1.6 + 0.5) * 255),
          );
        }
      if (y % 8 === 0) await breathe(0.05 + 0.15 * (y / NS));
    }
  }
  tex(
    0,
    () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, NS, NS, 0, gl.RGBA, gl.UNSIGNED_BYTE, noise),
    gl.REPEAT,
    gl.LINEAR,
    true,
  );
  tex(
    1,
    () =>
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        1,
        1,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array([255, 255, 255, 255]),
      ),
    gl.REPEAT,
    gl.LINEAR,
  );

  // ── ground ──
  const xsL = h.line.map((p) => p.x);
  const box = {
    x0: Math.min(...xsL) - 105,
    x1: Math.max(...xsL) + 105,
    y0: -60,
    y1: Math.max(...h.line.map((p) => p.y)) + 95,
  };
  const lines = (lo: number, hi: number, spans: [number, number, number][]) => {
    const out: number[] = [];
    let v = lo;
    while (v < hi - 0.4) {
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
      st *= 1.2;
      ring.push(r);
    }
    return [...ring.map((q) => lo - q).reverse(), ...out, ...ring.map((q) => hi + q)];
  };
  const span = (p: Patch, k: "x" | "y", q: number): [number, number, number] => {
    const c = Math.abs(Math.cos(p.rot));
    const s = Math.abs(Math.sin(p.rot));
    const r = (k === "x" ? p.rx * c + p.ry * s : p.rx * s + p.ry * c) + 4;
    return [p[k] - r, p[k] + r, q];
  };
  const small = [...h.sand, h.green].flatMap((p) => [p]);
  const X = lines(box.x0, box.x1, [
    ...small.map((p) => span(p, "x", 1.1)),
    ...h.water.map((p) => span(p, "x", 2.2)),
  ]);
  const Y = lines(
    box.y0,
    box.y1,
    [...small, ...h.water].map((p) => span(p, "y", 1.1)),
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
    const u = Math.min(1, d / 420);
    return (
      z * (1 - u) + (wave(x, y) + 0.45) * (12 * u + 165 * Math.min(1, Math.max(0, d - 90) / 1500))
    );
  };
  const nx = X.length;
  const ny = Y.length;
  const Z = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) Z[j * nx + i] = zAt(X[i], Y[j]);
    if (j % 8 === 0) await breathe(0.2 + 0.2 * (j / ny));
  }
  const tv = new Float32Array(nx * ny * 8);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const i0 = Math.max(0, i - 1);
      const i1 = Math.min(nx - 1, i + 1);
      const j0 = Math.max(0, j - 1);
      const j1 = Math.min(ny - 1, j + 1);
      const n = norm([
        -(Z[j * nx + i1] - Z[j * nx + i0]) / (X[i1] - X[i0]),
        -(Z[j1 * nx + i] - Z[j0 * nx + i]) / (Y[j1] - Y[j0]),
        1,
      ]);
      const { s, d } = alongLine(h, X[i], Y[j]);
      const k = (j * nx + i) * 8;
      tv[k] = X[i];
      tv[k + 1] = Y[j];
      tv[k + 2] = Z[j * nx + i];
      tv[k + 3] = n[0];
      tv[k + 4] = n[1];
      tv[k + 5] = n[2];
      tv[k + 6] = s;
      tv[k + 7] = d;
    }
    if (j % 8 === 0) await breathe(0.4 + 0.12 * (j / ny));
  }
  // In bands down the hole, so those out of view are skipped.
  const BANDS = 12;
  const flat = (v: Float32Array, idx: Uint32Array): Obj => {
    const vao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(vao);
    buf(gl.ARRAY_BUFFER, v);
    attr(0, 3, 8, 0);
    attr(1, 3, 8, 3);
    attr(6, 2, 8, 6);
    buf(gl.ELEMENT_ARRAY_BUFFER, idx);
    return { vao, n: idx.length };
  };
  const ti = new Uint32Array((nx - 1) * (ny - 1) * 6);
  const bands: { from: number; n: number; y0: number; y1: number }[] = [];
  let q = 0;
  for (let b = 0; b < BANDS; b++) {
    const j0 = Math.floor(((ny - 1) * b) / BANDS);
    const j1 = Math.floor(((ny - 1) * (b + 1)) / BANDS);
    const from = q;
    for (let j = j0; j < j1; j++)
      for (let i = 0; i + 1 < nx; i++) {
        const a = j * nx + i;
        ti[q++] = a;
        ti[q++] = a + 1;
        ti[q++] = a + nx;
        ti[q++] = a + 1;
        ti[q++] = a + nx + 1;
        ti[q++] = a + nx;
      }
    bands.push({ from, n: q - from, y0: Y[j0], y1: Y[j1] });
  }
  const terrain = flat(tv, ti);

  // The ground as a texture, for the grass: height, distance along the hole and off its line.
  const cell = 1.5;
  const gx = Math.ceil((box.x1 - box.x0) / cell) + 1;
  const gy = Math.ceil((box.y1 - box.y0) / cell) + 1;
  const gnd = new Float32Array(gx * gy * 4);
  for (let j = 0; j < gy; j++) {
    for (let i = 0; i < gx; i++) {
      const x = box.x0 + i * cell;
      const y = box.y0 + j * cell;
      const { s, d } = alongLine(h, x, y);
      const k = (j * gx + i) * 4;
      gnd[k] = groundZ(h, x, y);
      gnd[k + 1] = s;
      gnd[k + 2] = d;
    }
    if (j % 8 === 0) await breathe(0.52 + 0.18 * (j / gy));
  }
  tex(
    5,
    () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, gx, gy, 0, gl.RGBA, gl.FLOAT, gnd),
    gl.CLAMP_TO_EDGE,
    gl.NEAREST,
  );

  const ponds = h.water.map((w) => {
    const v: number[] = [w.x, w.y, w.z ?? 0, 0, 0, 1, 0, 0];
    const idx: number[] = [];
    for (let k = 0; k <= 64; k++) {
      const a = (k / 64) * Math.PI * 2;
      const u = Math.cos(a) * (w.rx + 1.5);
      const t = Math.sin(a) * (w.ry + 1.5);
      v.push(
        w.x + u * Math.cos(w.rot) - t * Math.sin(w.rot),
        w.y + u * Math.sin(w.rot) + t * Math.cos(w.rot),
        w.z ?? 0,
        0,
        0,
        1,
        0,
        0,
      );
      if (k) idx.push(0, k, k + 1);
    }
    return { o: flat(new Float32Array(v), new Uint32Array(idx)), w };
  });

  // ── plants: meshes at a few levels of detail, sorted into them each frame ──
  const meshObj = (m: M.MeshB) => {
    const vao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(vao);
    buf(gl.ARRAY_BUFFER, new Float32Array(m.v));
    attr(0, 3, 12, 0);
    attr(1, 3, 12, 3);
    attr(2, 4, 12, 6);
    attr(3, 2, 12, 10);
    const inst = buf(gl.ARRAY_BUFFER, new Float32Array(8), gl.DYNAMIC_DRAW) as WebGLBuffer;
    attr(4, 4, 8, 0, 1);
    attr(5, 4, 8, 4, 1);
    buf(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(m.i));
    return { vao, n: m.i.length, inst, data: [] as number[] };
  };
  const models = new Map<string, ReturnType<typeof meshObj>>();
  const makers: [string, () => M.MeshB][] = [
    ["tree0-0", () => M.tree(false, true, 11)],
    ["tree1-0", () => M.tree(false, true, 12)],
    ["tree0-1", () => M.tree(false, false, 11)],
    ["tree1-1", () => M.tree(false, false, 12)],
    ["tree0-2", () => M.tree(false, false, 11, true)],
    ["tree1-2", () => M.tree(false, false, 12, true)],
    ["bush", () => M.bush(false)],
    ["rock", () => M.rock(false)],
    ["flowers0", () => M.flowers(0)],
    ["flowers1", () => M.flowers(1)],
    ["flowers2", () => M.flowers(2)],
    ["flowers3", () => M.flowers(3)],
    ["pole", () => M.cyl(0.024, 2.25, [0.92, 0.92, 0.9])],
    ["flag", () => M.flag(hex(THEMES[h.theme].flag), 0)],
    ["stake", () => M.cyl(0.05, 0.95, [0.95, 0.95, 0.95])],
    ["marker", () => M.sphere(0.12, 2, hex(THEMES[h.theme].flag))],
  ];
  for (const [i, [name, make]] of makers.entries()) {
    models.set(name, meshObj(make()));
    await breathe(0.7 + 0.12 * (i / makers.length));
  }
  const plants: Plant[] = [];
  const rng = mulberry32(h.seed);
  const leaves = PAL.leaves.map(hex);
  const stand = (kind: string, x: number, y: number, s: number, v: number) => {
    const k = 0.86 + rng() * 0.3;
    const l = leaves[v % leaves.length];
    const leafy = kind === "tree" || kind === "bush";
    plants.push({
      x,
      y,
      z: zAt(x, y) - (kind === "rock" ? 0.05 : 0),
      s: kind === "flowers" ? Math.min(2, s) : s,
      c: leafy ? [l[0] * k, l[1] * k, l[2] * k] : [1, 1, 1],
      rot: rng() * 6.28,
      kind,
      v,
    });
  };
  for (const t of h.trees) stand("tree", t.x, t.y, t.s, t.v);
  for (const d of h.decor)
    if (["tree", "bush", "rock", "flowers"].includes(d.kind)) stand(d.kind, d.x, d.y, d.s, d.v);
  for (let k = 0; k < 520; k++) {
    const x = box.x0 - 110 + rng() * (box.x1 - box.x0 + 220);
    const y = -40 + rng() * (h.length + 380);
    const { s, d } = alongLine(h, x, y);
    if (Math.abs(d) < h.corridor + 24 && s < h.length + 62) continue;
    if (wave(x * 2.2, y * 2.2) < -0.02) continue;
    stand("tree", x, y, 4 + rng() * 2.4, Math.floor(rng() * 6));
  }
  const fixed: [string, number[]][] = [];
  const stakes: number[] = [];
  for (let s = 0; s < h.length + 30; s += 30)
    for (const sd of [-1, 1]) {
      const x = (h.pin.x * s) / h.length + sd * h.corridor;
      stakes.push(x, s, groundZ(h, x, s), 1, 1, 1, 1, 0);
    }
  fixed.push(["stake", stakes]);
  fixed.push([
    "marker",
    [-3.4, 3.4].flatMap((dx) => [
      h.tee.x + dx,
      h.tee.y + 5.5,
      groundZ(h, h.tee.x + dx, h.tee.y + 5.5) + 0.12,
      1,
      1,
      1,
      1,
      0,
    ]),
  ]);

  // ── the bag, in 3D ──
  const W: V3 = [0.9, 0.9, 0.9];
  const itemMeshes = new Map<ItemId, { o: Obj; kind: number }>();
  const addItem = (id: ItemId, m: M.MeshB, kind: number) =>
    itemMeshes.set(id, { o: meshObj(m), kind });
  addItem("driver", M.sphere(1, 4, W), 1);
  addItem("softball", M.sphere(1, 4, hex("#e2f03c")), 2);
  addItem("baseball", M.sphere(1, 4, W), 2);
  addItem("tennis", M.sphere(1, 4, hex("#d6ee3a")), 0);
  addItem("croquet", M.sphere(1, 4, hex("#2563eb")), 3);
  addItem("lacrosse", M.sphere(1, 4, hex("#f97316")), 0);
  addItem(
    "frisbee",
    M.lathe(
      [
        [0.9, -0.17],
        [1, -0.08],
        [0.98, 0.03],
        [0.86, 0.1],
        [0.62, 0.115],
        [0.58, 0.1],
        [0.3, 0.12],
        [0, 0.12],
      ],
      36,
      (k) => (k === 4 ? [1, 0.85, 0.6] : hex("#f97316")),
    ),
    0,
  );
  addItem(
    "puck",
    M.lathe(
      [
        [0, -0.33],
        [0.96, -0.33],
        [1, -0.28],
        [1, 0.28],
        [0.96, 0.33],
        [0, 0.33],
      ],
      32,
      (k) => (k === 2 ? [0.05, 0.05, 0.055] : [0.025, 0.025, 0.03]),
    ),
    0,
  );
  addItem("cornhole", M.bag(hex("#dc2626")), 0);
  addItem("bow", M.shaft(0.8, 0.007, [0.55, 0.33, 0.14], [0.45, 0.47, 0.5], hex("#ef4444")), 0);
  addItem("javelin", M.shaft(2.6, 0.016, [0.78, 0.8, 0.84], [0.4, 0.42, 0.46], null), 0);
  await breathe(0.84);
  const seam: number[] = [];
  for (let k = 0; k < 48; k++) {
    const t = (k / 48) * Math.PI * 2;
    const a = 0.72;
    const b = 0.28;
    seam.push(
      a * Math.cos(t) + b * Math.cos(3 * t),
      a * Math.sin(t) - b * Math.sin(3 * t),
      2 * Math.sqrt(a * b) * Math.sin(2 * t),
    );
  }

  // ── grass: blades thrown round the camera by the graphics chip ──
  const LAYERS = [
    { tile: 15, n: 26000, wide: 0.012, mown: 1 },
    { tile: 42, n: 26000, wide: 0.03, mown: 0 },
    { tile: 95, n: 16000, wide: 0.07, mown: 0 },
  ];
  const gvao = gl.createVertexArray();
  gl.bindVertexArray(gvao);
  buf(gl.ARRAY_BUFFER, new Float32Array([-1, 0, 1, 0, -1, 0.5, 1, 0.5, 0, 1]));

  // Wait for the programs without holding up the page.
  const all = Object.values(P);
  if (parallel)
    while (!all.every((p) => gl.getProgramParameter(p.p, parallel.COMPLETION_STATUS_KHR))) {
      onStep(0.88);
      await new Promise((r) => setTimeout(r, 16));
    }
  for (const [name, p] of Object.entries(P))
    if (!gl.getProgramParameter(p.p, gl.LINK_STATUS)) {
      const logs = (gl.getAttachedShaders(p.p) ?? []).map((s) => gl.getShaderInfoLog(s)).join("\n");
      throw new Error(`${name}: ${gl.getProgramInfoLog(p.p)}\n${logs}`);
    }
  const aBl = gl.getAttribLocation(P.grass.p, "aBl");
  attr(aBl, 2, 2, 0);
  buf(
    gl.ARRAY_BUFFER,
    Float32Array.from({ length: 26000 * 4 }, () => rng()),
  );
  attr(gl.getAttribLocation(P.grass.p, "iR"), 4, 4, 0, 1);
  const qvao = gl.createVertexArray();
  gl.bindVertexArray(qvao);
  buf(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]));
  attr(gl.getAttribLocation(P.sky.p, "aQ"), 2, 2, 0);

  // ── light ──
  const holeDir = norm([h.pin.x - h.tee.x, h.pin.y - h.tee.y, 0]);
  const sunAz = Math.atan2(holeDir[1], holeDir[0]) + 1.95;
  const el = 0.68;
  const SUN: V3 = [Math.cos(sunAz) * Math.cos(el), Math.sin(sunAz) * Math.cos(el), Math.sin(el)];
  // Nothing on the course moves, so its shadows are drawn once, over the whole hole.
  const shU = norm([
    holeDir[0] - SUN[0] * dot(holeDir, SUN),
    holeDir[1] - SUN[1] * dot(holeDir, SUN),
    -SUN[2] * dot(holeDir, SUN),
  ]);
  const back: V3 = [-SUN[0], -SUN[1], -SUN[2]];
  const shR = cross(back, shU);
  const ext = [1e9, -1e9, 1e9, -1e9, 1e9, -1e9];
  const reach = h.corridor + 32;
  for (const s of [-30, h.length + 70])
    for (const d of [-reach, reach])
      for (const z of [-14, 26]) {
        const p: V3 = [
          h.tee.x + holeDir[0] * s - holeDir[1] * d,
          h.tee.y + holeDir[1] * s + holeDir[0] * d,
          z,
        ];
        [dot(p, shR), dot(p, shU), dot(p, back)].forEach((v, i) => {
          ext[i * 2] = Math.min(ext[i * 2], v);
          ext[i * 2 + 1] = Math.max(ext[i * 2 + 1], v);
        });
      }
  const SW = 1024;
  const SHH = 4096;
  const [xa, xb, ya, yb, za, zb] = ext;
  const SH = mul(
    [
      2 / (xb - xa),
      0,
      0,
      0,
      0,
      2 / (yb - ya),
      0,
      0,
      0,
      0,
      -2 / (zb - za),
      0,
      -(xb + xa) / (xb - xa),
      -(yb + ya) / (yb - ya),
      -(zb + za) / (zb - za),
      1,
    ],
    viewM(shR, shU, back, [0, 0, 0]),
  );
  const texel = [1 / (xb - xa), 1 / (yb - ya)];

  const L = (p: Prog, n: string) => {
    let l = p.loc.get(n);
    if (l === undefined) {
      l = gl.getUniformLocation(p.p, n);
      p.loc.set(n, l);
    }
    return l;
  };
  const f1 = (p: Prog, n: string, v: number) => gl.uniform1f(L(p, n), v);
  const v3 = (p: Prog, n: string, v: V3) => gl.uniform3fv(L(p, n), v);
  // Everything that never changes for the hole.
  const four = (ps: Patch[], n: number) => {
    const o = new Float32Array(n * 4);
    ps.slice(0, n).forEach((p, i) => o.set([p.x, p.y, p.rx, p.ry], i * 4));
    return o;
  };
  const isle = h.water.find((w) => w.isle)?.isle;
  const wind = 0.25 + h.wind.speed * 0.08;
  const flagA = h.wind.angle;
  for (const p of all) {
    gl.useProgram(p.p);
    for (const [n, u] of [
      ["uNoise", 0],
      ["uLeaf", 1],
      ["uSh0", 2],
      ["uRefl", 4],
      ["uGnd", 5],
    ] as const)
      gl.uniform1i(L(p, n), u);
    gl.uniformMatrix4fv(L(p, "uShM0"), false, SH);
    gl.uniform2f(L(p, "uTexel"), texel[0], texel[1]);
    v3(p, "uSun", SUN);
    v3(p, "uSunCol", [1.2, 1.06, 0.78]);
    v3(p, "uSkyTop", hex(PAL.top));
    v3(p, "uSkyLow", hex(PAL.low));
    v3(p, "uAmbUp", [0.26, 0.36, 0.52]);
    v3(p, "uAmbDown", [0.14, 0.17, 0.13]);
    f1(p, "uHaze", 1 / 1500);
    f1(p, "uWind", wind);
    f1(p, "uCloud", 0.6);
    gl.uniform2f(L(p, "uFlagN"), -Math.sin(flagA), Math.cos(flagA));
    gl.uniform2f(L(p, "uFwd"), holeDir[0], holeDir[1]);
    gl.uniform4fv(L(p, "uSand"), four(h.sand, 16));
    gl.uniform1fv(
      L(p, "uSandR"),
      Float32Array.from({ length: 16 }, (_, i) => h.sand[i]?.rot ?? 0),
    );
    gl.uniform1i(L(p, "uSandN"), Math.min(16, h.sand.length));
    gl.uniform4f(L(p, "uGreen"), h.green.x, h.green.y, h.green.rx, h.green.ry);
    f1(p, "uGreenR", h.green.rot);
    gl.uniform4fv(L(p, "uPond"), four(h.water, 4));
    gl.uniform1fv(
      L(p, "uPondR"),
      Float32Array.from({ length: 4 }, (_, i) => h.water[i]?.rot ?? 0),
    );
    gl.uniform1fv(
      L(p, "uPondZ"),
      Float32Array.from({ length: 4 }, (_, i) => h.water[i]?.z ?? 0),
    );
    gl.uniform1i(L(p, "uPondN"), Math.min(4, h.water.length));
    gl.uniform4f(L(p, "uIsle"), isle?.x ?? 0, isle?.y ?? 0, isle?.rx ?? 0, isle?.ry ?? 0);
    f1(p, "uIsleR", isle?.rot ?? 0);
    gl.uniform4f(L(p, "uFw"), h.fairwayHalf, h.wobble, h.fairwayFrom, h.length);
    f1(p, "uCorr", h.corridor);
    gl.uniform2f(L(p, "uPin"), h.pin.x, h.pin.y);
    gl.uniform2f(L(p, "uTee"), h.tee.x, h.tee.y);
    v3(p, "cFair", hex(PAL.fair));
    v3(p, "cRough", hex(PAL.rough));
    v3(p, "cGreen", hex(PAL.green));
    v3(p, "cOut", hex(PAL.out));
    v3(p, "cFar", hex(PAL.far));
    v3(p, "cSand", hex(PAL.sand));
    v3(p, "cWater", hex(PAL.water));
    v3(p, "cDeep", hex(PAL.deep));
    gl.uniform4f(L(p, "uBox"), box.x0, box.y0, cell, 0);
    gl.uniform2i(L(p, "uGn"), gx, gy);
    gl.uniform3fv(L(p, "uSeam"), seam);
  }

  const stats: RenderStats = { triangles: 0, draws: 0, tier: 0, loadMs: 0, fps: 0 };
  const pz = groundZ(h, h.pin.x, h.pin.y);
  /** Sort the plants in view into their meshes' instance lists and draw them. */
  const place = (eye: V3, dir: V3 | null, lod: number, coarse = 0) => {
    for (const m of models.values()) m.data.length = 0;
    const put = (name: string, p: Plant) => {
      const m = models.get(name);
      if (m) m.data.push(p.x, p.y, p.z, p.s, p.c[0], p.c[1], p.c[2], p.rot);
    };
    for (const p of plants) {
      const dx = p.x - eye[0];
      const dy = p.y - eye[1];
      const d = Math.hypot(dx, dy);
      if (dir) {
        const ahead = dx * dir[0] + dy * dir[1];
        const side = Math.abs(dx * dir[1] - dy * dir[0]);
        if (ahead < -8 || side > 14 + ahead * view.side) continue;
      }
      if (p.kind === "tree")
        put(
          `tree${p.v % 2}-${Math.min(2, Math.max(coarse, d < 24 * lod ? 0 : d < 85 * lod ? 1 : 2))}`,
          p,
        );
      else if (d < (p.kind === "flowers" ? 90 : 220) * Math.max(0.6, lod))
        put(p.kind === "flowers" ? `flowers${p.v % 4}` : p.kind, p);
    }
    for (const [n, d] of fixed) models.get(n)?.data.push(...d);
    // The pin grows a little with distance, as on TV, so it can be made out.
    const grow = dir
      ? Math.min(2.2, Math.max(1, Math.hypot(h.pin.x - eye[0], h.pin.y - eye[1]) / 90))
      : 1;
    models.get("pole")?.data.push(h.pin.x, h.pin.y, pz, grow, 1, 1, 1, 0);
    models.get("flag")?.data.push(h.pin.x, h.pin.y, pz, grow, 1, 1, 1, flagA);
    for (const m of models.values()) {
      if (!m.data.length) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, m.inst);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(m.data), gl.DYNAMIC_DRAW);
    }
  };
  const drawPlants = () => {
    for (const m of models.values()) {
      if (!m.data.length) continue;
      gl.bindVertexArray(m.vao);
      const k = m.data.length / 8;
      gl.drawElementsInstanced(gl.TRIANGLES, m.n, gl.UNSIGNED_INT, 0, k);
      stats.draws++;
      stats.triangles += (m.n / 3) * k;
    }
  };
  const view = { side: 0.5 };

  // The shadow map, once.
  const shTex = tex(
    2,
    () => gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SW, SHH),
    gl.CLAMP_TO_EDGE,
    gl.LINEAR,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  const shFb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, shFb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shTex, 0);
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.viewport(0, 0, SW, SHH);
  gl.enable(gl.DEPTH_TEST);
  gl.clear(gl.DEPTH_BUFFER_BIT);
  place([0, 0, 0], null, 1, 1);
  gl.useProgram(P.depth.p);
  gl.uniformMatrix4fv(L(P.depth, "uVP"), false, SH);
  drawPlants();
  gl.bindTexture(gl.TEXTURE_2D, shTex);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  onStep(0.94);
  await tick();

  // Reflections.
  const reflTex = tex(
    4,
    () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 4, 4, 0, gl.RGBA, gl.UNSIGNED_BYTE, null),
    gl.CLAMP_TO_EDGE,
    gl.LINEAR,
  );
  const reflFb = gl.createFramebuffer();
  const reflRb = gl.createRenderbuffer();
  let rw = 0;
  let rh = 0;
  const fitRefl = (w: number, hh: number) => {
    if (w === rw && hh === rh) return;
    rw = w;
    rh = hh;
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, reflTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, hh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, reflRb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, hh);
    gl.bindFramebuffer(gl.FRAMEBUFFER, reflFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, reflTex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, reflRb);
  };

  // ── the item ──
  const itemAt = (o: ItemPose, Pj: Projector) => {
    const im = itemMeshes.get(o.item);
    if (!im) return null;
    const size = SIZE[o.item];
    const gz = groundZ(h, o.x, o.y);
    const height = Math.max(0, o.z - gz);
    const c = Pj.project([o.x, o.y, o.z]);
    if (!c) return null;
    const px = Pj.view.focal / c[2];
    const air = Math.min(1, Math.max(0, (height - 0.05) / 0.6));
    let scale: number;
    let rot: Mat3 = IDENTITY;
    let z = o.z;
    const long = o.item === "bow" || o.item === "javelin";
    if (long) {
      scale = Math.min(3, Math.max(1, c[2] / (o.item === "bow" ? 6 : 14)));
      const pitch = o.stuck ? -0.85 : o.pitch;
      rot = rotate(rotate(IDENTITY, [0, 1, 0], -pitch), [0, 0, 1], o.h);
      if (!o.stuck && height < 0.3) z += 0.05;
    } else {
      // As the game sizes them: never too small to follow, a little larger than life in the air.
      const true_ = o.item === "driver" ? 1 : Math.min(5, Math.max(0.8, (size / 0.03) ** 0.8));
      const minR = o.item === "driver" ? 3.3 + 1.2 * air : (3.5 + 3 * air) * true_;
      const r = Math.max(minR, px * size * (1 + 0.6 * air), o.held ? HELD * size : 0);
      scale = r / px;
      const low =
        o.item === "frisbee" ? 0.17 : o.item === "puck" ? 0.33 : o.item === "cornhole" ? 0.4 : 0.96;
      z = Math.max(o.z, gz + (o.item === "driver" && o.held ? 0.03 : 0)) + scale * low;
      if (o.orient) rot = o.orient;
      else if (o.item === "frisbee" || o.item === "puck")
        rot = rotate(
          rotate(IDENTITY, [0, 0, 1], o.spin),
          [-Math.sin(o.h), Math.cos(o.h), 0],
          -0.22 * air,
        );
      else if (o.item === "cornhole")
        rot = rotate(
          rotate(IDENTITY, [0, 0, 1], o.spin + 0.4),
          [-Math.sin(o.h), Math.cos(o.h), 0],
          Math.sin(o.spin) * 0.6 * air,
        );
    }
    return {
      ...im,
      scale,
      rot,
      at: [o.x, o.y, z] as V3,
      height,
      shadowR: long ? 0.09 : Math.max(scale * 1.05, Math.min(0.5, 0.05 + height * 0.05)),
    };
  };

  // ── quality, stepping by itself ──
  const auto = {
    on: true,
    tier: 0,
    times: [] as number[],
    last: 0,
    hold: 0,
    before: 0,
    dropped: 0,
  };
  const judge = (now: number) => {
    const dt = now - auto.last;
    auto.last = now;
    if (dt <= 0 || dt > 2000) return;
    auto.times.push(dt);
    // Judge on 40 frames, or on a second's worth when they come slowly.
    const spent = auto.times.reduce((a, b) => a + b, 0);
    if (auto.times.length < 40 && (spent < 1000 || auto.times.length < 4)) return;
    const mid = [...auto.times].sort((a, b) => a - b)[auto.times.length >> 1];
    auto.times = [];
    stats.fps = Math.round(1000 / mid);
    if (!auto.on || now < auto.hold) return;
    if (mid > 21 && auto.tier < TIERS.length - 1) {
      if (!auto.dropped) auto.before = mid;
      auto.tier++;
      auto.dropped++;
      auto.hold = now + 500;
    } else if (mid > 21 && auto.dropped && mid > auto.before * 0.93) {
      // Nothing helped at all: the phone itself is holding the rate down (battery saver), so look good at it.
      auto.tier = 1;
      auto.dropped = 0;
      auto.hold = now + 60000;
    }
  };

  const frameUniforms = (
    p: Prog,
    vp: number[],
    eye: V3,
    time: number,
    clip: number,
    taps: number,
  ) => {
    gl.useProgram(p.p);
    gl.uniformMatrix4fv(L(p, "uVP"), false, vp);
    v3(p, "uCam", eye);
    f1(p, "uTime", time);
    f1(p, "uClip", clip);
    gl.uniform1i(L(p, "uTaps"), taps);
  };
  let ball: ReturnType<typeof itemAt> = null;
  const ballU = (p: Prog) => {
    if (ball) gl.uniform4f(L(p, "uBall"), ball.at[0], ball.at[1], ball.at[2], ball.shadowR);
    else gl.uniform4f(L(p, "uBall"), 0, 0, 0, 0);
    f1(p, "uBallG", ball?.height ?? 0);
  };
  const world = (
    vp: number[],
    eye: V3,
    dirY: number,
    time: number,
    clip: number,
    taps: number,
    near: number,
  ) => {
    frameUniforms(P.terrain, vp, eye, time, clip, taps);
    ballU(P.terrain);
    gl.bindVertexArray(terrain.vao);
    for (const b of bands) {
      if (Math.abs(dirY) > 0.75 && (dirY > 0 ? b.y1 < eye[1] - near : b.y0 > eye[1] + near))
        continue;
      gl.drawElements(gl.TRIANGLES, b.n, gl.UNSIGNED_INT, b.from * 4);
      stats.draws++;
      stats.triangles += b.n / 3;
    }
    frameUniforms(P.obj, vp, eye, time, clip, taps);
    ballU(P.obj);
    drawPlants();
    frameUniforms(P.sky, vp, eye, time, clip, taps);
    gl.uniformMatrix4fv(L(P.sky, "uInv"), false, invert(vp));
    gl.depthFunc(gl.LEQUAL);
    gl.bindVertexArray(qvao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    stats.draws++;
  };

  function draw(Pj: Projector, obj: ItemPose | null, time: number) {
    judge(performance.now());
    const T = TIERS[auto.tier];
    stats.tier = auto.tier;
    stats.triangles = 0;
    stats.draws = 0;
    const { focal, cx, cy, w: VW, h: VH } = Pj.view;
    const dpr = Math.min(T.dpr, Math.max(1, window.devicePixelRatio || 1));
    const cw = Math.max(2, Math.round(VW * Math.min(dpr, T.dpr)));
    const chh = Math.max(2, Math.round(VH * Math.min(dpr, T.dpr)));
    if (cv.width !== cw || cv.height !== chh) {
      cv.width = cw;
      cv.height = chh;
    }
    const { yaw, pitch } = Pj.cam;
    const eye: V3 = [Pj.cam.x, Pj.cam.y, Pj.cam.z];
    const fwd: V3 = [Math.cos(yaw), Math.sin(yaw), 0];
    const f: V3 = [Math.cos(pitch) * fwd[0], Math.cos(pitch) * fwd[1], -Math.sin(pitch)];
    const r: V3 = [Math.sin(yaw), -Math.cos(yaw), 0];
    const zn = 0.35;
    const zf = 6000;
    view.side = VW / 2 / focal / Math.max(0.5, Math.cos(pitch));
    const proj = [
      (2 * focal) / VW,
      0,
      0,
      0,
      0,
      (2 * focal) / VH,
      0,
      0,
      -((2 * cx) / VW - 1),
      -(1 - (2 * cy) / VH),
      -(zf + zn) / (zf - zn),
      -1,
      0,
      0,
      (-2 * zf * zn) / (zf - zn),
      0,
    ];
    const VP = mul(proj, viewM(r, cross(r, f), f, eye));
    ball = obj ? itemAt(obj, Pj) : null;
    gl.enable(gl.DEPTH_TEST);
    place(eye, fwd, T.lod);

    // The nearest pond in view gets a true reflection; others mirror the sky.
    let mirror = -1;
    if (T.refl) {
      let best = 260;
      ponds.forEach(({ w }, i) => {
        const dx = w.x - eye[0];
        const dy = w.y - eye[1];
        const rad = Math.max(w.rx, w.ry);
        const ahead = dx * fwd[0] + dy * fwd[1];
        const side = Math.abs(dx * fwd[1] - dy * fwd[0]);
        if (ahead + rad > 0 && side < rad + ahead * view.side + 5 && ahead < best) {
          best = ahead;
          mirror = i;
        }
      });
    }
    if (mirror >= 0) {
      const wz = ponds[mirror].w.z ?? 0;
      fitRefl(Math.round(cw * T.refl), Math.round(chh * T.refl));
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, reflFb);
      gl.viewport(0, 0, rw, rh);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      world(
        mul(VP, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 2 * wz, 1]),
        [eye[0], eye[1], 2 * wz - eye[2]],
        fwd[1],
        time,
        wz - 0.02,
        1,
        4,
      );
      gl.bindTexture(gl.TEXTURE_2D, reflTex);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    gl.viewport(0, 0, cw, chh);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    world(VP, eye, fwd[1], time, -1e4, T.taps, 6);

    frameUniforms(P.water, VP, eye, time, -1e4, 1);
    ballU(P.water);
    gl.uniform2f(L(P.water, "uRes"), cw, chh);
    ponds.forEach(({ o }, i) => {
      f1(P.water, "uHasRefl", i === mirror ? 1 : 0);
      gl.bindVertexArray(o.vao);
      gl.drawElements(gl.TRIANGLES, o.n, gl.UNSIGNED_INT, 0);
      stats.draws++;
    });

    const up = eye[2] - groundZ(h, eye[0], eye[1]);
    if (T.grass && up < 24) {
      frameUniforms(P.grass, VP, eye, time, -1e4, 1);
      ballU(P.grass);
      gl.bindVertexArray(gvao);
      LAYERS.forEach((g, i) => {
        if (i === 0 && up > 6) return;
        const n = Math.round(g.n * T.grass);
        f1(P.grass, "uTile", g.tile);
        f1(P.grass, "uWide", g.wide / Math.sqrt(T.grass));
        f1(P.grass, "uMown", g.mown);
        gl.uniform2f(
          L(P.grass, "uCtr"),
          eye[0] + fwd[0] * g.tile * 0.45,
          eye[1] + fwd[1] * g.tile * 0.45,
        );
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 5, n);
        stats.draws++;
        stats.triangles += n * 3;
      });
    }
    if (ball) {
      const p = P.item;
      frameUniforms(p, VP, eye, time, -1e4, 1);
      gl.uniform4f(L(p, "uBall"), 0, 0, 0, 0);
      v3(p, "uCamV", eye);
      v3(p, "uAt", ball.at);
      f1(p, "uSize", ball.scale);
      gl.uniform1i(L(p, "uKind"), ball.kind);
      gl.uniformMatrix3fv(L(p, "uRot"), false, flat3(ball.rot));
      gl.bindVertexArray(ball.o.vao);
      // (Drawn as one: it has no instances of its own.)
      gl.drawElementsInstanced(gl.TRIANGLES, ball.o.n, gl.UNSIGNED_INT, 0, 1);
      stats.draws++;
    }
  }

  // One frame ahead of time, so the first the player sees is already smooth.
  {
    const w = Math.min(560, window.innerWidth);
    const hh = Math.max(300, window.innerHeight - 160);
    const cam = {
      x: h.tee.x,
      y: h.tee.y - 4.6,
      z: groundZ(h, h.tee.x, h.tee.y) + 1.9,
      yaw: Math.PI / 2,
      pitch: 0.05,
    };
    draw(makeProjector(cam, { w, h: hh, focal: hh * 1.05, cx: w / 2, cy: hh * 0.44 }), null, 0);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    auto.last = 0;
  }
  onStep(1);
  stats.loadMs = Math.round(performance.now() - t0);
  return {
    canvas: cv,
    draw,
    stats,
    error: () => gl.getError(),
    /** Fix the quality at a step, or null to let it choose. */
    setTier(t: number | null) {
      auto.on = t === null;
      auto.tier = t ?? 0;
      auto.dropped = 0;
      auto.times = [];
      auto.hold = 0;
    },
    dispose() {
      cv.remove();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
export type Course = Awaited<ReturnType<typeof createCourse>>;
