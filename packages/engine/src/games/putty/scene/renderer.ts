// Putty's course in 3D (WebGL2, written by hand, no library). Made once for a
// hole in small steps, so the page stays live while it gets ready, then drawn
// from any camera. Quality steps down by itself on a slower phone. This file is
// loaded only when a hole is opened (see course.ts).

import { mulberry32 } from "../../../core/rng.js";
import {
  CUP_DEPTH,
  type Deck,
  type GolfHole,
  type Patch,
  alongLine,
  deckAt,
  deckHalf,
  groundAt,
  groundZ,
  islesOf,
  onDeck,
  onFairway,
  pastShore,
  patchEdge,
  patchRadius,
  pointAlong,
  riverBank,
  seaOn,
  seated,
  shoreAt,
  treeTurns,
} from "../hole.js";
import type { ItemPose } from "../holeRender.js";
import type { Holiday } from "../holiday.js";
import { type ItemId, cupCounts, cupRadius, isGolf } from "../items.js";
import { type Projector, makeProjector } from "../render.js";
import { TRUE_SIZE, heldRadius, shownSize } from "../sizes.js";
import { IDENTITY, type Mat3, rotate } from "../spin3d.js";
import { THEMES } from "../themes.js";
import { PARKS, SKIES } from "./looks.js";
import * as M from "./meshes.js";
import * as S from "./shaders.js";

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

/** Quality steps, best first: pixels per CSS pixel, share of the grass, reflections, shadow samples, how far detailed trees reach. */
export const TIERS = [
  { name: "High", dpr: 2, grass: 1, refl: 0.5, taps: 7, lod: 1 },
  { name: "Medium", dpr: 1.5, grass: 0.6, refl: 0.36, taps: 4, lod: 0.7 },
  { name: "Low", dpr: 1.15, grass: 0.3, refl: 0, taps: 3, lod: 0.45 },
  { name: "Lowest", dpr: 0.8, grass: 0, refl: 0, taps: 1, lod: 0.3 },
] as const;

/** How far each lies above the turf at rest, in its own radii. */
const LOW: Partial<Record<ItemId, number>> = {
  frisbee: 0.13,
  puck: 0.33,
  cornhole: 0.4,
  football: 0.6,
  boomerang: 0.06,
  plane: 0.32,
  aeroring: 0.07,
  flyer: 0.17,
  vortex: 0.42,
  fieldgoal: 0.6,
};
/** A flat thing's turn: spun about its own upright, that upright leaning to `n`. */
function tilted(n: V3, spin: number): Mat3 {
  const flat = rotate(IDENTITY, [0, 0, 1], spin);
  const l = Math.hypot(n[0], n[1]);
  return l < 1e-4 ? flat : rotate(flat, [-n[1] / l, n[0] / l, 0], Math.atan2(l, n[2]));
}
const flat3 = (m: Mat3) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];

/** Plants whose colour is the plant's own, and how many shapes some come in. */
const LEAFY = new Set(["tree", "pine", "palm", "bush"]);
const VARIETIES: Record<string, number> = { flowers: 4, cactus: 3, coral: 4 };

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

/** Floodlights worked out at once. */
const LAMPS = 9;

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

export interface CourseOptions {
  /** How far the set-up has got, 0 … 1. */
  onStep?: (share: number) => void;
  holiday?: Holiday | null;
  /** The browser took the graphics away (a phone short of memory, a long spell in the background). */
  onLost?: () => void;
  /** Give up on it (the page moved on before it was ready). */
  signal?: AbortSignal;
}

/** Sets a hole up. Rejects with "no-webgl2" where the browser can't draw in 3D. */
export async function createCourse(h: GolfHole, opts: CourseOptions = {}) {
  const cupR = cupRadius(h);
  const onStep = opts.onStep ?? (() => {});
  const theme = THEMES[h.theme];
  const PAL = PARKS[h.theme];
  const SKY = SKIES[h.weather];
  const sea = h.sea;
  const decks = h.decks;
  const river = h.water.find((w) => w.course);
  /** The rest: shapes the shaders work out for themselves. */
  const pools = h.water.filter((w) => !w.course);
  const isles = !!decks && islesOf(h);
  const walled = !!h.terrain.wall;
  /** What this hole needs of the shaders. */
  const defines = [
    [!!sea, "SEA"],
    [!!decks, "DECKS"],
    [!!river, "RIVER"],
    [!!h.oases, "OASES"],
    [walled || !!sea || PAL.hills > 200, "ROCKY"],
    [h.theme === "moon", "MOON"],
    [h.theme === "reef", "REEF"],
    [h.theme === "alpine" || h.theme === "glacier", "SNOWY"],
    [h.theme === "dunes" || h.theme === "seaside", "DUNE"],
    [!!h.ice, "ICE"],
    [isles, "CLOUDSEA"],
    [SKY.mode === "night", "NIGHT"],
    [SKY.mode === "space", "SPACE"],
    [SKY.mode === "sea", "DEEP"],
  ]
    .filter(([on]) => on)
    .map(([, name]) => `#define ${name}\n`)
    .join("");
  const t0 = performance.now();
  const cv = document.createElement("canvas");
  cv.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none";
  const ctx = cv.getContext("webgl2", {
    antialias: true,
    alpha: false,
    // (Where the flagstick is, for what lies behind it.)
    stencil: true,
    powerPreference: "high-performance",
  });
  if (!ctx) throw new Error("no-webgl2");
  const gl = ctx;
  let lost = false;
  let gone = false;
  cv.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    lost = true;
    if (!gone) opts.onLost?.();
  });
  let last = performance.now();
  /** Give the page a turn whenever a step has run for a while. */
  const breathe = async (share: number) => {
    if (performance.now() - last < 10) return;
    onStep(share);
    await tick();
    if (opts.signal?.aborted) {
      gone = true;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      throw new Error("aborted");
    }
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
      gl.shaderSource(s, src.replace("#version 300 es\n", `#version 300 es\n${defines}`));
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
    cup: build(S.CUP_VS, C + S.CUP_FS),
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
  // ── ground ──
  const xsL = h.line.map((p) => p.x);
  const ysL = h.line.map((p) => p.y);
  const side = Math.max(105, h.corridor + 40);
  const box = {
    x0: Math.min(...xsL) - side,
    x1: Math.max(...xsL) + side,
    y0: Math.min(...ysL) - 60,
    y1: Math.max(...ysL) + 95,
  };
  for (const d of decks ?? []) {
    if (!d.play) continue;
    const r = Math.max(d.hl, d.hw) + 6;
    box.x0 = Math.min(box.x0, d.x - r);
    box.x1 = Math.max(box.x1, d.x + r);
    box.y0 = Math.min(box.y0, d.y - r);
    box.y1 = Math.max(box.y1, d.y + r);
  }
  const lines = (lo: number, hi: number, spans: [number, number, number][], most = 3) => {
    const out: number[] = [];
    let v = lo;
    while (v < hi - 0.4) {
      out.push(v);
      let st = most;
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
    if (p.shape || p.course) {
      const at = Array.from(
        { length: p.course ? 160 : 24 },
        (_, i) => patchEdge(p, (i / (p.course ? 160 : 24)) * Math.PI * 2, 4)[k],
      );
      return [Math.min(...at), Math.max(...at), q];
    }
    const c = Math.abs(Math.cos(p.rot));
    const s = Math.abs(Math.sin(p.rot));
    const r = (k === "x" ? p.rx * c + p.ry * s : p.rx * s + p.ry * c) + 4;
    return [p[k] - r, p[k] + r, q];
  };
  const small = [...h.sand, h.green].flatMap((p) => [p]);
  // Cliffs and canyon walls need closer rows than rolling land.
  const hill = h.terrain.forms.find((f) => f.spiral);
  const climb = hill ? hill.r + 34 : 0;
  const steep = walled || sea ? 2 : 3;
  // (Bunkers of every shape cover more ground, and their dips are shallow.)
  const close = (p: Patch) => (p.shape && p !== h.green ? 1.9 : 1.1);
  const X = lines(
    box.x0,
    box.x1,
    [
      ...small.map((p) => span(p, "x", close(p))),
      ...h.water.map((p) => span(p, "x", (p.bank ?? 0) > 10 ? 3 : 2.2)),
      ...(hill ? [[hill.x - climb, hill.x + climb, 1.6] as [number, number, number]] : []),
    ],
    steep,
  );
  const Y = lines(box.y0, box.y1, [
    ...small.map((p) => span(p, "y", close(p))),
    // (A big lake's gentle banks need no closer rows.)
    ...h.water.map((p) => span(p, "y", (p.bank ?? 0) > 10 ? 3 : 1.1)),
    ...(hill ? [[hill.y - climb, hill.y + climb, 1.6] as [number, number, number]] : []),
  ]);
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
    let land = 1;
    let shoreGap = 0;
    if (sea) {
      // The sea runs to the horizon on its side, and right round a causeway.
      const { s, d: off } = alongLine(h, cx, cy);
      const e =
        sea.side === 0
          ? d - 30
          : pastShore(h, s, off) + (off * sea.side > 0 ? Math.abs(x - cx) : 0);
      const at =
        e < -900
          ? alongLine(h, x, y).d * -(sea.side as number) + shoreAt(h, s, sea.side as 1 | -1)
          : -e;
      land = Math.min(1, Math.max(0, at / 160));
      shoreGap = Math.max(0, at);
      if (sea.side === 0) return z + (sea.z - 7 - z) * Math.min(1, d / 70);
      if (e > -4) return Math.min(z, sea.z - 2.4 - 5 * u);
    }
    const base = walled ? z : z * (1 - u);
    const far =
      base +
      land * (wave(x, y) + 0.45) * (12 * u + PAL.hills * Math.min(1, Math.max(0, d - 90) / 1500));
    if (!sea) return far;
    // Past the hole the cliffs give way to a long beach running down to the water.
    const inland = Math.min(1, shoreGap / 75);
    const strand = sea.z - 0.6 + shoreGap * 0.13;
    const beach = strand + (far - strand) * inland * inland * (3 - 2 * inland);
    return z + (beach - z) * Math.min(1, d / 45);
  };
  let zLow = Number.POSITIVE_INFINITY;
  let zHigh = Number.NEGATIVE_INFINITY;
  const flatObj = (v: Float32Array, idx: Uint32Array): Obj => {
    const vao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(vao);
    buf(gl.ARRAY_BUFFER, v);
    attr(0, 3, 8, 0);
    attr(1, 3, 8, 3);
    attr(6, 2, 8, 6);
    buf(gl.ELEMENT_ARRAY_BUFFER, idx);
    return { vao, n: idx.length };
  };
  // Between two turns of a spiral the nearest one's other side is as far off: no line down the middle.
  const lineAt = (x: number, y: number) => {
    const at = alongLine(h, x, y);
    return h.wound ? { s: at.s, d: Math.abs(at.d) } : at;
  };
  const landMesh = async () => {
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
        const { s, d } = lineAt(X[i], Y[j]);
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
    return { o: flatObj(tv, ti), bands };
  };

  /** The tops of islands or roofs, each a mesh that follows its rim (their sides are scenery). */
  const deckMesh = async (all: Deck[]) => {
    const v: number[] = [];
    const idx: number[] = [];
    for (const [k, d] of all.entries()) {
      const c = Math.cos(d.rot);
      const sn = Math.sin(d.rot);
      const q = d.play ? 1.6 : 9;
      const nu = Math.max(1, Math.ceil((2 * d.hl) / q));
      const nv = Math.max(1, Math.ceil((2 * d.hw) / q));
      const base = v.length / 8;
      const zOf = (x: number, y: number) =>
        d.play && deckAt(h, x, y) === d ? groundZ(h, x, y) : d.z;
      for (let i = 0; i <= nu; i++) {
        const u = -d.hl + (2 * d.hl * i) / nu;
        const half = Math.max(0.4, deckHalf(d, u * 0.999));
        for (let j = 0; j <= nv; j++) {
          const t = -half + (2 * half * j) / nv;
          const x = d.x + u * c - t * sn;
          const y = d.y + u * sn + t * c;
          const e = 0.6;
          const n = d.play
            ? norm([zOf(x - e, y) - zOf(x + e, y), zOf(x, y - e) - zOf(x, y + e), 2 * e])
            : [0, 0, 1];
          const { s, d: off } = alongLine(h, x, y);
          v.push(x, y, zOf(x, y), n[0], n[1], n[2], s, off);
        }
      }
      for (let i = 0; i < nu; i++)
        for (let j = 0; j < nv; j++) {
          const a = base + i * (nv + 1) + j;
          idx.push(a, a + nv + 1, a + 1, a + 1, a + nv + 1, a + nv + 2);
        }
      await breathe(0.2 + (0.3 * k) / all.length);
    }
    const idxA = new Uint32Array(idx);
    return {
      o: flatObj(new Float32Array(v), idxA),
      bands: [{ from: 0, n: idxA.length, y0: -1e9, y1: 1e9 }],
    };
  };
  const { o: terrain, bands } = decks ? await deckMesh(decks) : await landMesh();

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
      const z = groundZ(h, x, y);
      gnd[k] = z;
      gnd[k + 1] = s;
      gnd[k + 2] = d;
      // Past the shore, or off a deck: how far (roughly, for decks), negative this side of it.
      if (sea) gnd[k + 3] = Math.max(-1000, pastShore(h, s, d));
      else if (river) gnd[k + 3] = (patchRadius(river, x, y) - 1) * river.ry;
      else if (decks) {
        const on = deckAt(h, x, y);
        gnd[k + 3] = !on ? 1 : onDeck(on, x, y, 1) ? -1 : -0.2;
        if (!on) continue;
      }
      if (Math.abs(d) < h.corridor + 10 && s > -25 && s < h.length + 45) {
        zLow = Math.min(zLow, z);
        zHigh = Math.max(zHigh, z);
      }
    }
    if (j % 8 === 0) await breathe(0.52 + 0.18 * (j / gy));
  }
  tex(
    5,
    () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, gx, gy, 0, gl.RGBA, gl.FLOAT, gnd),
    gl.CLAMP_TO_EDGE,
    gl.NEAREST,
  );

  const ponds: { o: Obj; w: Patch; sea?: boolean }[] = h.water.map((w) => {
    const v: number[] = [w.x, w.y, w.z ?? 0, 0, 0, 1, 0, 0];
    const idx: number[] = [];
    if (w.course) {
      // A ribbon down a river.
      v.length = 0;
      w.course.forEach((_, k) => {
        for (const side of [1, -1] as const) {
          const c = riverBank(w.course ?? [], k, side, 1.5);
          v.push(c.x, c.y, w.z ?? 0, 0, 0, 1, 0, 0);
        }
        if (k) idx.push(k * 2 - 2, k * 2 - 1, k * 2, k * 2, k * 2 - 1, k * 2 + 1);
      });
      return { o: flatObj(new Float32Array(v), new Uint32Array(idx)), w };
    }
    for (let k = 0; k <= 64; k++) {
      const c = patchEdge(w, (k / 64) * Math.PI * 2, 1.5);
      v.push(c.x, c.y, w.z ?? 0, 0, 0, 1, 0, 0);
      if (k) idx.push(0, k, k + 1);
    }
    return { o: flatObj(new Float32Array(v), new Uint32Array(idx)), w };
  });
  if (sea) {
    const v: number[] = [];
    for (const [x, y] of [
      [-7000, -7000],
      [7000, -7000],
      [7000, 7000],
      [-7000, 7000],
    ])
      v.push(x, y, sea.z, 0, 0, 1, 0, 0);
    ponds.push({
      o: flatObj(new Float32Array(v), new Uint32Array([0, 1, 2, 0, 2, 3])),
      w: { x: 0, y: 0, rx: 1, ry: 1, rot: 0, z: sea.z },
      sea: true,
    });
  }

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
  const snowy = h.theme === "alpine" || h.theme === "glacier";
  const flagC = hex(opts.holiday?.flag ?? theme.flag);
  const makers: [string, () => M.MeshB][] = [
    ["pole", () => M.cyl(0.024, 2.25, [0.92, 0.92, 0.9])],
    ["flag", () => M.flag(flagC, 0)],
    ["stake", () => M.cyl(0.05, 0.95, [0.95, 0.95, 0.95])],
    ["marker", () => M.marker(opts.holiday?.marker ?? "ball", flagC)],
  ];
  // Only what grows here.
  const kinds = new Set<string>([...h.trees, ...h.decor].map((d) => d.kind));
  if (PAL.woods && !decks) kinds.add(PAL.woods);
  if (kinds.has("tree"))
    for (const v of [0, 1])
      for (const q of [0, 1, 2, 3] as const)
        makers.push([`tree${v}-${q}`, () => M.tree(q, 11 + v)]);
  if (kinds.has("pine"))
    for (const v of [0, 1])
      for (const q of [0, 1, 2] as const)
        makers.push([`pine${v}-${q}`, () => M.pine(q, 21 + v, snowy)]);
  if (kinds.has("palm"))
    for (const v of [0, 1])
      for (const far of [0, 1])
        if (h.theme !== "reef") makers.push([`palm${v}-${far}`, () => M.palm(31 + v, far === 1)]);
        else if (!far) makers.push([`palm${v}-0`, () => M.kelp(v)]);
  if (kinds.has("cactus"))
    for (const v of [0, 1, 2]) makers.push([`cactus${v}`, () => M.cactus(v + 1)]);
  if (kinds.has("coral"))
    for (const v of [0, 1, 2, 3]) makers.push([`coral${v}`, () => M.coral(v)]);
  if (kinds.has("flowers"))
    for (const v of [0, 1, 2, 3]) makers.push([`flowers${v}`, () => M.flowers(v)]);
  if (kinds.has("bush")) makers.push(["bush", M.bush]);
  if (kinds.has("rock")) makers.push(["rock", () => M.rock(hex(PAL.rock))]);
  if (SKY.mode === "night") makers.push(["lamp", M.lamp]);
  for (const [i, a] of (h.arches ?? []).entries())
    makers.push([`arch${i}`, () => M.arch(a, hex(PAL.rock), h.seed + i)]);
  for (const [i, o] of (h.rocks ?? []).entries())
    makers.push([`standing${i}`, () => M.standingRock(o, hex(PAL.rock), h.seed + i)]);
  if (decks) makers.push(["sides", () => deckSides(h, decks, hex(PAL.rock), hex(PAL.rough))]);
  for (const [i, [name, make]] of makers.entries()) {
    models.set(name, meshObj(make()));
    await breathe(0.7 + 0.12 * (i / makers.length));
  }
  const plants: Plant[] = [];
  const rng = mulberry32(h.seed);
  const leaves = PAL.leaves.map(hex);
  const stand = (
    kind: string,
    x: number,
    y: number,
    s: number,
    v: number,
    own = { shade: rng(), turn: rng() * 6.28 },
  ) => {
    const k = 0.86 + own.shade * 0.3;
    const l = leaves[v % leaves.length];
    const leafy = LEAFY.has(kind);
    plants.push({
      x,
      y,
      z: (decks ? groundZ(h, x, y) : zAt(x, y)) - (kind === "rock" ? 0.05 : 0),
      s: kind === "flowers" ? Math.min(2, s) : s,
      c: leafy ? [l[0] * k, l[1] * k, l[2] * k] : [1, 1, 1],
      rot: own.turn,
      kind,
      v,
    });
  };
  // Turned as they are for the shots that hit them.
  const turns = treeTurns(h);
  for (const [i, t] of h.trees.entries()) stand(t.kind, t.x, t.y, t.s, t.v, turns[i]);
  for (const d of h.decor) stand(d.kind, d.x, d.y, d.s, d.v);
  // Woods (or whatever grows here) on past the boundary.
  const woods = PAL.woods;
  const sizes = { tree: 4, pine: 5, palm: 4, cactus: 2.4, rock: 3 };
  if (woods && !decks && sea?.side !== 0)
    for (let k = 0; k < 520; k++) {
      const x = box.x0 - 110 + rng() * (box.x1 - box.x0 + 220);
      const y = box.y0 + 20 + rng() * (box.y1 - box.y0 + 270);
      const { s, d } = alongLine(h, x, y);
      if (Math.abs(d) < h.corridor + 24 && s < h.length + 62) continue;
      if (rng() > PAL.thick) continue;
      if (sea && d * (sea.side as number) > shoreAt(h, s, sea.side as 1 | -1) - 12) continue;
      if (walled && Math.abs(d) < h.corridor + 26) continue;
      // (A lake can run on past the boundary.)
      if (h.water.some((w) => patchRadius(w, x, y, 3) < 1)) continue;
      if (PAL.thick > 0.5 && wave(x * 2.2, y * 2.2) < -0.02) continue;
      stand(woods, x, y, sizes[woods] * (1 + rng() * 0.6), Math.floor(rng() * 6));
    }
  const fixed: [string, number[]][] = [];
  const stakes: number[] = [];
  for (let s = 0; s < h.length + 30; s += 30)
    for (const sd of [-1, 1] as const) {
      // (Decks have no boundary: off them is the drop.)
      if (decks || seaOn(sea, sd)) continue;
      const { p, a } = pointAlong(h, s);
      const x = p.x - Math.sin(a) * sd * h.corridor;
      const y = p.y + Math.cos(a) * sd * h.corridor;
      // (Not where the other side of a sharp bend is in play.)
      if (Math.abs(alongLine(h, x, y).d) < h.corridor - 1) continue;
      stakes.push(x, y, groundZ(h, x, y), 1, 1, 1, 1, 0);
    }
  /** Floodlights down both sides of the hole. */
  const lamps: V3[] = [];
  if (SKY.mode === "night") {
    const poles: number[] = [];
    for (let s = -12, k = 0; s < h.length + 25; s += 34, k++) {
      const { p, a } = pointAlong(h, s);
      const off = (k % 2 ? 1 : -1) * Math.min(h.corridor - 3, h.fairwayHalf * 1.2 + 8);
      const x = p.x - Math.sin(a) * off;
      const y = p.y + Math.cos(a) * off;
      const at = alongLine(h, x, y);
      if (onFairway(h, at.s, at.d)) continue;
      const z = groundZ(h, x, y);
      poles.push(x, y, z, 15, 1, 1, 1, a);
      lamps.push([x, y, z + 15]);
    }
    fixed.push(["lamp", poles]);
  }
  if (decks) fixed.push(["sides", [0, 0, 0, 1, 1, 1, 1, 0]]);
  for (const [i, a] of (h.arches ?? []).entries())
    fixed.push([`arch${i}`, [a.x, a.y, a.z, 1, 1, 1, 1, a.rot]]);
  for (const [i, o] of (h.rocks ?? []).entries())
    fixed.push([`standing${i}`, [o.x, o.y, o.z, 1, 1, 1, 1, o.rot]]);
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
  addItem("wedge", M.sphere(1, 4, W), 1);
  addItem("volleyball", M.sphere(1, 4, W), 11);
  addItem("vortex", M.vortex(), 0);
  addItem(
    "aeroring",
    M.lathe(
      [
        [0.72, -0.05],
        [0.98, -0.045],
        [1, 0],
        [0.98, 0.035],
        [0.74, 0.045],
        [0.7, 0],
        [0.72, -0.05],
      ],
      40,
      () => hex("#ff6a0a"),
    ),
    12,
  );
  addItem(
    "flyer",
    M.lathe(
      [
        // For playing catch: deeper, with a rounded shoulder and a rolled lip.
        [0.93, -0.17],
        [0.99, -0.17],
        [1, -0.08],
        [0.96, 0.02],
        [0.86, 0.08],
        [0.6, 0.11],
        [0.3, 0.12],
        [0, 0.12],
      ],
      36,
      () => hex("#0ea5e9"),
    ),
    6,
  );
  addItem("softball", M.sphere(1, 4, hex("#e2f03c")), 2);
  addItem("baseball", M.sphere(1, 4, W), 2);
  addItem("tennis", M.sphere(1, 4, hex("#d6ee3a")), 5);
  addItem("soccer", M.sphere(1, 4, W), 4);
  addItem("football", M.football(), 0);
  addItem("fieldgoal", M.football(), 0);
  addItem("boomerang", M.boomerang(), 0);
  addItem("plane", M.plane(), 10);
  addItem("croquet", M.sphere(1, 4, hex("#2563eb")), 3);
  addItem("lacrosse", M.sphere(1, 4, hex("#f97316")), 9);
  addItem(
    "frisbee",
    M.lathe(
      [
        // A golf disc: a wide rim coming to a sharp edge, and a low flat top.
        [0.8, -0.13],
        [0.86, -0.13],
        [1, -0.03],
        [0.97, 0.005],
        [0.78, 0.065],
        [0.62, 0.075],
        [0.58, 0.065],
        [0.3, 0.075],
        [0, 0.075],
      ],
      36,
      () => hex("#f97316"),
    ),
    6,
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
    7,
  );
  addItem("cornhole", M.bag(hex("#dc2626")), 8);
  addItem("bow", M.shaft(0.8, 0.007, [0.55, 0.33, 0.14], [0.45, 0.47, 0.5], hex("#ef4444")), 0);
  addItem("javelin", M.shaft(2.6, 0.016, [0.78, 0.8, 0.84], [0.4, 0.42, 0.46], null), 0);
  await breathe(0.84);
  // A soccer ball's black patches: twelve, evenly round it.
  const patches = M.ico(0).p.flat();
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
  const sunAz = Math.atan2(holeDir[1], holeDir[0]) + SKY.az;
  const el = SKY.el;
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
  const lo = zLow - 6;
  const hi = zHigh + 20;
  for (const at of [pointAlong(h, -30).p, ...h.line, pointAlong(h, h.length + 70).p])
    for (const [off, on] of [-1, 1].flatMap((a) => (h.fairway ? [-1, 1] : [0]).map((b) => [a, b])))
      for (const z of [lo, hi]) {
        const across = off * reach;
        const ahead = on * reach;
        const p: V3 = [
          at.x - holeDir[1] * across + holeDir[0] * ahead,
          at.y + holeDir[0] * across + holeDir[1] * ahead,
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
  const shapes = (ps: (Patch | undefined)[], n: number) => {
    const o = new Float32Array(n * 4);
    ps.slice(0, n).forEach((p, i) => {
      if (p?.shape) o.set([p.shape.bend, p.shape.amp, p.shape.n, p.shape.ph], i * 4);
    });
    return o;
  };
  const isle = h.water.find((w) => w.isle)?.isle;
  const F = h.fairway;
  const wind = 0.25 + h.wind.speed * 0.08;
  const flagA = h.wind.angle;
  for (const p of all) {
    gl.useProgram(p.p);
    for (const [n, u] of [
      ["uNoise", 0],
      ["uSh0", 2],
      ["uRefl", 4],
      ["uGnd", 5],
    ] as const)
      gl.uniform1i(L(p, n), u);
    gl.uniformMatrix4fv(L(p, "uShM0"), false, SH);
    gl.uniform2f(L(p, "uTexel"), texel[0], texel[1]);
    v3(p, "uSun", SUN);
    v3(p, "uSunCol", SKY.sun);
    v3(p, "uSkyTop", hex(SKY.top));
    v3(p, "uSkyLow", hex(SKY.low));
    v3(p, "uAmbUp", SKY.up);
    v3(p, "uAmbDown", SKY.down);
    f1(p, "uHaze", SKY.haze);
    f1(p, "uWind", wind);
    f1(p, "uCloud", SKY.cloud);
    gl.uniform1i(L(p, "uPuffs"), SKY.puffs);
    f1(p, "uFloor", (Number.isFinite(zLow) ? zLow : 0) - 55);
    f1(p, "uEarth", (h.seed % 2 ? 1 : -1) * (0.12 + (h.seed % 100) / 900));
    f1(
      p,
      "uLitWin",
      SKY.mode === "night"
        ? 1.1
        : h.weather === "sunset"
          ? 0.9
          : h.weather === "overcast"
            ? 0.45
            : 0.06,
    );
    f1(p, "uBlades", PAL.blades);
    f1(p, "uWild", PAL.wild ? 1 : 0);
    gl.uniform1i(L(p, "uLiquid"), { lava: 1, crevasse: 2, trench: 3 }[h.liquid as string] ?? 0);
    const oases = h.oases ?? [];
    gl.uniform4fv(L(p, "uOasis"), four(oases, 6));
    gl.uniform1fv(
      L(p, "uOasisR"),
      Float32Array.from({ length: 6 }, (_, i) => oases[i]?.rot ?? 0),
    );
    gl.uniform1i(L(p, "uOasisN"), Math.min(6, oases.length));
    v3(p, "cRock", hex(PAL.rock));
    gl.uniform3fv(L(p, "uPatch"), patches);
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
    gl.uniform4fv(L(p, "uPond"), four(pools, 6));
    gl.uniform1fv(
      L(p, "uPondR"),
      Float32Array.from({ length: 6 }, (_, i) => pools[i]?.rot ?? 0),
    );
    gl.uniform1fv(
      L(p, "uPondZ"),
      Float32Array.from({ length: 6 }, (_, i) => pools[i]?.z ?? 0),
    );
    gl.uniform1i(L(p, "uPondN"), Math.min(6, pools.length));
    if (river) f1(p, "uRiverZ", river.z ?? 0);
    gl.uniform4f(L(p, "uIsle"), isle?.x ?? 0, isle?.y ?? 0, isle?.rx ?? 0, isle?.ry ?? 0);
    f1(p, "uIsleR", isle?.rot ?? 0);
    gl.uniform4fv(L(p, "uSandS"), shapes(h.sand, 16));
    gl.uniform4fv(L(p, "uGreenS"), shapes([h.green], 1));
    gl.uniform4fv(L(p, "uPondS"), shapes(pools, 6));
    gl.uniform4fv(L(p, "uIsleS"), shapes([isle], 1));
    gl.uniform4f(L(p, "uFwV"), F?.slow ?? 0.14, F?.fast ?? 0.06, F ? 43 : 31, F ? 17 : 13);
    gl.uniform2f(L(p, "uFwM"), F?.sway ?? 0, F?.wave ?? 1);
    gl.uniform3f(L(p, "uSplit"), F?.split?.from ?? 1, F?.split?.to ?? 0, F?.split?.half ?? 0);
    const trails = h.trails ?? [];
    gl.uniform4fv(
      L(p, "uTrail"),
      Float32Array.from({ length: 8 }, (_, i) => {
        const t = trails[i >> 2];
        return t ? [t.a.x, t.a.y, t.b.x, t.b.y][i % 4] : 0;
      }),
    );
    gl.uniform1fv(
      L(p, "uTrailR"),
      Float32Array.from({ length: 2 }, (_, i) => trails[i]?.half ?? 0),
    );
    gl.uniform1i(L(p, "uTrailN"), Math.min(2, trails.length));
    gl.uniform2fv(
      L(p, "uGap"),
      Float32Array.from(
        { length: 6 },
        (_, i) => F?.gaps?.[i >> 1]?.[i % 2] ?? (i % 2 ? -1e6 : 1e6),
      ),
    );
    gl.uniform4f(L(p, "uFw"), h.fairwayHalf, h.wobble, h.fairwayFrom, h.length);
    f1(p, "uCorr", h.corridor);
    gl.uniform2f(L(p, "uPin"), h.pin.x, h.pin.y);
    f1(p, "uCup", cupR);
    {
      const [z, gx, gy] = groundAt(h, h.pin.x, h.pin.y);
      gl.uniform4f(L(p, "uCupZ"), z, gx, gy, cupCounts(h) ? CUP_DEPTH + 0.01 : 0.12);
    }
    gl.uniform2f(L(p, "uTee"), h.tee.x, h.tee.y);
    v3(p, "cFair", hex(PAL.fair));
    v3(p, "cRough", hex(PAL.rough));
    v3(p, "cGreen", hex(PAL.green));
    v3(p, "cOut", hex(PAL.out));
    v3(p, "cFar", hex(PAL.far));
    v3(p, "cSand", hex(PAL.sand));
    v3(p, "cWater", hex(PAL.water));
    v3(p, "cDeep", hex(PAL.deep));
    gl.uniform4f(L(p, "uBox"), box.x0, box.y0, cell, sea?.side === 0 ? 1 : 0);
    gl.uniform2i(L(p, "uGn"), gx, gy);
    gl.uniform3fv(L(p, "uSeam"), seam);
  }

  const stats: RenderStats = { triangles: 0, draws: 0, tier: 0, loadMs: 0, fps: 0 };
  const pz = groundZ(h, h.pin.x, h.pin.y);
  // A patch over the cup, lying with the green: its inside is drawn through it.
  const cupLid = gl.createVertexArray();
  {
    gl.bindVertexArray(cupLid);
    const [z, sx, sy] = groundAt(h, h.pin.x, h.pin.y);
    const r = cupR * 1.6;
    const corners = [-1, 1].flatMap((i) =>
      [-1, 1].flatMap((j) => [h.pin.x + i * r, h.pin.y + j * r, z + (sx * i + sy * j) * r]),
    );
    buf(gl.ARRAY_BUFFER, new Float32Array(corners));
    attr(0, 3, 3, 0);
    gl.bindVertexArray(null);
  }
  /** Sort the plants in view into their meshes' instance lists and draw them. */
  /** Thick woods go to simpler trees sooner, so a wooded hole costs about what an open one does. */
  const crowd = Math.min(
    1,
    Math.sqrt(
      45 / Math.max(1, plants.filter((p) => p.kind === "tree" || p.kind === "pine").length),
    ),
  );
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
      if (p.kind === "tree" || p.kind === "pine") {
        const reach = lod * crowd;
        const by = d < 24 * reach ? 0 : d < 85 * reach ? 1 : d < 190 * reach ? 2 : 3;
        put(`${p.kind}${p.v % 2}-${Math.min(p.kind === "tree" ? 3 : 2, Math.max(coarse, by))}`, p);
      } else if (p.kind === "palm")
        put(`palm${p.v % 2}-${h.theme !== "reef" && (coarse || d > 55 * lod) ? 1 : 0}`, p);
      else if (d < (p.kind === "flowers" ? 90 : p.s > 2.5 ? 700 : 220) * Math.max(0.6, lod)) {
        const many = VARIETIES[p.kind];
        put(many ? `${p.kind}${p.v % many}` : p.kind, p);
      }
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
  /** How far the top of the flagstick leans from upright, and how hard the flag is shaking. */
  let lean: [number, number, number] = [0, 0, 0];
  /** `prog`: the course's own program (the pin leans in it), or none for the shadows. */
  const drawPlants = (prog?: Prog, mark = false) => {
    for (const [name, m] of models) {
      if (!m.data.length) continue;
      const pin = prog && (name === "pole" || name === "flag");
      if (pin) v3(prog, "uLean", lean);
      if (pin && mark) {
        gl.enable(gl.STENCIL_TEST);
        gl.stencilFunc(gl.ALWAYS, 1, 1);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
      }
      gl.bindVertexArray(m.vao);
      const k = m.data.length / 8;
      gl.drawElementsInstanced(gl.TRIANGLES, m.n, gl.UNSIGNED_INT, 0, k);
      stats.draws++;
      stats.triangles += (m.n / 3) * k;
      if (pin) v3(prog, "uLean", [0, 0, 0]);
      if (pin && mark) gl.disable(gl.STENCIL_TEST);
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
    const size = shownSize(o.item);
    const gz = groundZ(h, o.x, o.y);
    const height = Math.max(0, o.z - gz);
    const c = Pj.project([o.x, o.y, o.z]);
    if (!c) return null;
    const px = Pj.view.focal / c[2];
    const air = Math.min(1, Math.max(0, (height - 0.05) / 0.6));
    let scale: number;
    let rot: Mat3 = IDENTITY;
    let pull = 0.4;
    let z = o.z;
    const long = o.item === "bow" || o.item === "javelin";
    if (long) {
      scale = Math.min(3, Math.max(1, c[2] / (o.item === "bow" ? 6 : 14)));
      const pitch = o.stuck ? -0.85 : o.pitch;
      rot = rotate(rotate(IDENTITY, [0, 1, 0], -pitch), [0, 0, 1], o.h);
      if (!o.stuck && height < 0.3) z += 0.05;
    } else {
      // Never too small to follow, and a little larger in the air.
      const close = heldRadius(o.item);
      const grow = o.grow ?? air;
      const minR = Math.max(3.3 + 1.2 * grow, close * (0.3 + 0.25 * grow));
      const r = Math.max(minR, px * size * (1 + 0.6 * grow), o.held ? close : 0);
      scale = r / px;
      const low = LOW[o.item] ?? 0.96;
      // Down in the cup it shrinks to life size, to sit beside the stick.
      const sunk =
        cupCounts(h) && Math.hypot(o.x - h.pin.x, o.y - h.pin.y) < cupR
          ? Math.min(1, Math.max(0, (gz - o.z) / (CUP_DEPTH * 0.7)))
          : 0;
      // …and the green in front of it hides it.
      pull *= 1 - Math.min(1, sunk * 4);
      scale += (Math.min(scale, seated(TRUE_SIZE[o.item])) - scale) * sunk;
      z = (sunk ? o.z : Math.max(o.z, gz + (isGolf(o.item) && o.held ? 0.03 : 0))) + scale * low;
      // (Leaning a little into its flight where the shot doesn't say.)
      const lean = (k: number): V3 => [-Math.cos(o.h) * k * air, -Math.sin(o.h) * k * air, 1];
      switch (o.item) {
        case "frisbee":
        case "aeroring":
        case "flyer":
        case "puck":
        case "boomerang":
          rot = tilted(o.n ?? lean(0.22), o.spin);
          break;
        case "cornhole": {
          // Turning flat as it goes, dipping a corner now and then.
          const k = Math.sin(o.spin) * 0.5 * air;
          rot = tilted(air > 0 ? lean(0.2 + k) : (o.n ?? [0, 0, 1]), o.spin + 0.4);
          break;
        }
        case "football":
        case "vortex": {
          // Its nose along the flight, turning round it; down on the grass it lies across the line, laces up.
          const roll = o.spin * air - 0.35 * (1 - air);
          // A loose spiral's nose swings round and round its line.
          const [swing, turn] = o.wobble ?? [0, 0];
          rot = rotate(
            rotate(
              rotate(IDENTITY, [1, 0, 0], roll),
              [0, 1, 0],
              (-o.pitch + swing * Math.cos(turn)) * air,
            ),
            [0, 0, 1],
            o.h + swing * Math.sin(turn) * air + (Math.PI / 2) * (1 - air),
          );
          break;
        }
        case "fieldgoal": {
          // End over end, backwards, from standing on its point. Near the grass it eases to
          // whichever side is nearer down, and lies there across the line.
          const a = Math.PI / 2 + o.spin;
          const wrap = (x: number) => Math.atan2(Math.sin(x), Math.cos(x));
          const flat = Math.atan2(air * Math.sin(2 * a), air * Math.cos(2 * a) + 3 * (1 - air));
          const tip = a + wrap(flat - wrap(2 * a)) / 2;
          // Kicked off centre, it wobbles as it goes.
          const [swing, turn] = o.wobble ?? [0, 0];
          const off = swing * Math.sin(turn) * air;
          rot = rotate(
            rotate(rotate(IDENTITY, [1, 0, 0], off - 0.35 * (1 - air)), [0, 1, 0], -tip),
            [0, 0, 1],
            o.h + off + (Math.PI / 2) * (1 - air),
          );
          break;
        }
        case "plane": {
          const bank = o.n
            ? Math.asin(Math.max(-1, Math.min(1, o.n[0] * Math.sin(o.h) - o.n[1] * Math.cos(o.h))))
            : 0;
          rot = rotate(
            rotate(
              rotate(IDENTITY, [1, 0, 0], bank + Math.sin(o.spin * 0.7) * 0.16 * air),
              [0, 1, 0],
              -o.pitch * air,
            ),
            [0, 0, 1],
            o.h,
          );
          break;
        }
        default:
          if (o.orient) rot = o.orient;
      }
    }
    return {
      ...im,
      scale,
      pull,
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
    drawPlants(P.obj, clip < -9e3);
    frameUniforms(P.sky, vp, eye, time, clip, taps);
    gl.uniformMatrix4fv(L(P.sky, "uInv"), false, invert(vp));
    gl.depthFunc(gl.LEQUAL);
    gl.bindVertexArray(qvao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    stats.draws++;
  };

  function draw(Pj: Projector, obj: ItemPose | null, time: number, ghost: ItemPose | null = null) {
    if (lost) return;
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
    const solid = obj ? itemAt(obj, Pj) : null;
    const faint = ghost ? itemAt(ghost, Pj) : null;
    // (One shadow: the solid one's, or the ghost's when it's by itself.)
    ball = solid ?? faint;
    gl.enable(gl.DEPTH_TEST);
    if (lamps.length) {
      // The lights that matter from here.
      const x = eye[0] + fwd[0] * 70;
      const y = eye[1] + fwd[1] * 70;
      const lit = [...lamps]
        .sort((a, b) => Math.hypot(a[0] - x, a[1] - y) - Math.hypot(b[0] - x, b[1] - y))
        .slice(0, LAMPS);
      for (const p of all) {
        gl.useProgram(p.p);
        gl.uniform4fv(
          L(p, "uLamp"),
          lit.flatMap((q) => [...q, 0]),
        );
        gl.uniform1i(L(p, "uLampN"), lit.length);
      }
    }
    place(eye, fwd, T.lod);

    // The nearest pond in view gets a true reflection; others mirror the sky.
    let mirror = -1;
    if (T.refl) {
      let best = 260;
      ponds.forEach(({ w, sea: open }, i) => {
        if (open || h.liquid !== "water") return;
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
    // The open sea too, at the best quality.
    if (sea && mirror < 0 && T.refl >= 0.5) mirror = ponds.length - 1;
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
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    world(VP, eye, fwd[1], time, -1e4, T.taps, 6);
    if (Math.hypot(h.pin.x - eye[0], h.pin.y - eye[1]) < 90) {
      frameUniforms(P.cup, VP, eye, time, -1e4, 1);
      gl.bindVertexArray(cupLid);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      stats.draws++;
    }

    frameUniforms(P.water, VP, eye, time, -1e4, 1);
    ballU(P.water);
    gl.uniform2f(L(P.water, "uRes"), cw, chh);
    ponds.forEach(({ o, sea: open }, i) => {
      gl.uniform1i(L(P.water, "uSea"), open ? 1 : 0);
      f1(P.water, "uHasRefl", i === mirror ? 1 : 0);
      gl.bindVertexArray(o.vao);
      gl.drawElements(gl.TRIANGLES, o.n, gl.UNSIGNED_INT, 0);
      stats.draws++;
    });

    const up = eye[2] - groundZ(h, eye[0], eye[1]);
    if (T.grass && PAL.blades && up < 24) {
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
    const drawItem = (ball: NonNullable<ReturnType<typeof itemAt>>, see: number, tint?: V3) => {
      const p = P.item;
      frameUniforms(p, VP, eye, time, -1e4, 1);
      gl.uniform4f(L(p, "uBall"), 0, 0, 0, 0);
      v3(p, "uCamV", eye);
      // It's drawn larger than life and a little nearer than it is, clear of the grass, which would
      // put it in front of a flagstick it's just behind: there, the stick (and flag) stay in front.
      const ahead = (x: number, y: number) => (x - eye[0]) * fwd[0] + (y - eye[1]) * fwd[1];
      const behind = ahead(ball.at[0], ball.at[1]) > ahead(h.pin.x, h.pin.y);
      if (behind) {
        gl.enable(gl.STENCIL_TEST);
        gl.stencilFunc(gl.NOTEQUAL, 1, 1);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
      }
      v3(p, "uAt", ball.at);
      f1(p, "uSize", ball.scale);
      f1(p, "uPull", ball.pull);
      f1(p, "uGhost", see);
      gl.uniform4f(L(p, "uTint"), ...(tint ?? ([0, 0, 0] as V3)), tint ? 0.88 : 0);
      gl.uniform1i(L(p, "uKind"), ball.kind);
      gl.uniformMatrix3fv(L(p, "uRot"), false, flat3(ball.rot));
      gl.bindVertexArray(ball.o.vao);
      // (Drawn as one: it has no instances of its own.)
      gl.drawElementsInstanced(gl.TRIANGLES, ball.o.n, gl.UNSIGNED_INT, 0, 1);
      if (behind) gl.disable(gl.STENCIL_TEST);
      stats.draws++;
    };
    if (solid) drawItem(solid, 0, obj?.tint);
    if (faint) {
      // Its near side alone, seen through: its depth first, then its colour once.
      gl.colorMask(false, false, false, false);
      drawItem(faint, 1);
      gl.colorMask(true, true, true, true);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      drawItem(faint, 1);
      gl.disable(gl.BLEND);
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
    /** Lean the flagstick: its top moved (x, y) metres, its flag shaken by `shake`. */
    setPin(x: number, y: number, shake: number) {
      lean = [x, y, shake];
    },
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
      gone = true;
      cv.remove();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
export type Course = Awaited<ReturnType<typeof createCourse>>;

/**
 * What's under each deck: an island's earth and rock tapering to a point, or a
 * building's walls down to the street, with the city round about.
 */
function deckSides(h: GolfHole, decks: Deck[], rock: V3, lip: V3): M.MeshB {
  const m = new M.MeshB();
  const floor = h.floor ?? -40;
  const rng = mulberry32(h.seed + 3);
  const k = (c: V3, by: number): V3 => [c[0] * by, c[1] * by, c[2] * by];
  const quad = (a: V3, b: V3, c: V3, d: V3, col: V3) => {
    const n = norm(
      cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [d[0] - a[0], d[1] - a[1], d[2] - a[2]]),
    );
    const i = m.vert(a, n, col, 0);
    m.vert(b, n, col, 0);
    m.vert(c, n, col, 0);
    m.vert(d, n, col, 0);
    m.tri(i, i + 1, i + 2);
    m.tri(i, i + 2, i + 3);
  };
  if (islesOf(h)) {
    for (const d of decks) {
      const c = Math.cos(d.rot);
      const s = Math.sin(d.rot);
      const N = 40;
      const rim = Array.from({ length: N }, (_, i) => {
        const a = (i / N) * Math.PI * 2;
        const u = Math.cos(a) * d.hl * 0.9999;
        const half = Math.max(0.05, deckHalf(d, u));
        return [
          u,
          Math.sign(Math.sin(a)) * half * (Math.abs(Math.cos(a)) > 0.9999 ? 0 : 1),
        ] as const;
      });
      const deep = 0.5 + d.hw / 60;
      const rings = [
        [1, 0],
        [1.005, -0.7],
        [0.95, -2.4],
        [0.8, -8],
        [0.52, -16],
        [0.22, -25],
        [0.02, -31],
      ].map(([f, z], q) =>
        rim.map(([u, v]): V3 => {
          // Broken rock, more so further down.
          const j = q > 1 ? 1 + (rng() - 0.5) * 0.16 : 1;
          const x = u * f * j;
          const y = v * f * j;
          return [
            d.x + x * c - y * s,
            d.y + x * s + y * c,
            d.z + z * deep * (q > 1 ? 0.9 + rng() * 0.2 : 1),
          ];
        }),
      );
      for (let q = 0; q + 1 < rings.length; q++)
        for (let i = 0; i < N; i++) {
          const j = (i + 1) % N;
          quad(
            rings[q + 1][i],
            rings[q + 1][j],
            rings[q][j],
            rings[q][i],
            q < 1 ? k(lip, 0.8) : k(rock, (q % 2 ? 1.05 : 0.8) * (0.88 + rng() * 0.24)),
          );
        }
    }
    return m;
  }
  const tones: V3[] = [
    rock,
    k(rock, 1.25),
    [0.42, 0.3, 0.24],
    [0.5, 0.46, 0.4],
    [0.22, 0.27, 0.35],
  ];
  const block = (x: number, y: number, rot: number, hl: number, hw: number, z: number, c: V3) => {
    const co = Math.cos(rot);
    const si = Math.sin(rot);
    const at = (u: number, v: number): [number, number] => [
      x + u * co - v * si,
      y + u * si + v * co,
    ];
    const cs = [at(hl, -hw), at(hl, hw), at(-hl, hw), at(-hl, -hw)];
    for (let i = 0; i < 4; i++) M.wall(m, [cs[i], cs[(i + 1) % 4]], floor, z, c, M.WINDOWS);
    return cs;
  };
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  for (const [i, d] of decks.entries()) {
    const cs = block(d.x, d.y, d.rot, d.hl, d.hw, d.z - 0.02, tones[i % tones.length]);
    x0 = Math.min(x0, d.x);
    y0 = Math.min(y0, d.y);
    x1 = Math.max(x1, d.x);
    y1 = Math.max(y1, d.y);
    // A pale kerb round the roofs in play.
    if (d.play)
      for (let j = 0; j < 4; j++) {
        const [a, b] = [cs[j], cs[(j + 1) % 4]];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const n: [number, number] = [((b[1] - a[1]) / l) * 0.35, (-(b[0] - a[0]) / l) * 0.35];
        const z = d.z + 0.02;
        const pale: V3 = [0.72, 0.72, 0.7];
        quad(
          [a[0], a[1], z],
          [a[0] + n[0], a[1] + n[1], z],
          [b[0] + n[0], b[1] + n[1], z],
          [b[0], b[1], z],
          pale,
        );
        quad(
          [a[0] + n[0], a[1] + n[1], z - 0.5],
          [b[0] + n[0], b[1] + n[1], z - 0.5],
          [b[0] + n[0], b[1] + n[1], z],
          [a[0] + n[0], a[1] + n[1], z],
          k(pale, 0.8),
        );
      }
  }
  // The rest of the city, taller the further out, and the street.
  for (let i = 0; i < 170; i++) {
    const a = rng() * Math.PI * 2;
    const far = 130 + rng() ** 0.7 * 900;
    const x = (x0 + x1) / 2 + Math.cos(a) * ((x1 - x0) / 2 + far);
    const y = (y0 + y1) / 2 + Math.sin(a) * ((y1 - y0) / 2 + far);
    const hl = 11 + rng() * 16;
    const hw = 11 + rng() * 16;
    const z = -14 + rng() ** 2 * (30 + far * 0.14);
    const cs = block(x, y, Math.floor(rng() * 2) * 0.2, hl, hw, z, tones[i % tones.length]);
    quad([...cs[0], z], [...cs[1], z], [...cs[2], z], [...cs[3], z], [0.3, 0.31, 0.33]);
  }
  const street: V3 = [0.075, 0.085, 0.1];
  quad(
    [-4000, -4000, floor],
    [4000, -4000, floor],
    [4000, 4000, floor],
    [-4000, 4000, floor],
    street,
  );
  return m;
}
