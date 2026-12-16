// The ground as a lit mesh that follows the land: rows across the hole every
// few metres, with columns that land exactly on the fairway's edges and the
// boundary, so the mown strip and the out-of-bounds line stay crisp. Faces are
// shaded by the sun and hazed with distance, and each face is sorted with the
// trees and the ball so hills hide what's behind them.

import {
  BLUFF,
  type GolfHole,
  PAST_PIN,
  fairwayHalfAt,
  groundZ,
  pastShore,
  pointAlong,
  seaOn,
  shoreAt,
} from "./hole.js";
import { type Item, type Projector, type V3, hexToRgb, mix, tracePoly } from "./render.js";

/**
 * The sun for the ground: lower and more to the side than for objects, so
 * slopes facing it and away from it read clearly as hills.
 */
const SUN: V3 = (() => {
  const v: V3 = [-0.62, -0.3, 0.55];
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
})();
import { THEMES, type Theme, WEATHER } from "./themes.js";

interface Mesh {
  /** Vertices, x y z interleaved. */
  v: Float64Array;
  /** Quads: four vertex indices each. */
  q: Uint32Array;
  /** Each quad's colour as an index into `rgb`. */
  color: Uint16Array;
  rgb: [number, number, number][];
  /** Colours that are open water: they haze towards the sky, not the land. */
  wet: Set<number>;
}

const ROW = 5.5;
const meshes = new WeakMap<GolfHole, Mesh>();

const mixRgb = (a: number[], b: number[], t: number): [number, number, number] => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const shadeRgb = (c: number[], amt: number): [number, number, number] =>
  amt >= 0
    ? [c[0] + (255 - c[0]) * amt, c[1] + (255 - c[1]) * amt, c[2] + (255 - c[2]) * amt]
    : [c[0] * (1 + amt), c[1] * (1 + amt), c[2] * (1 + amt)];

/** The colours of the ground zones for a park. */
const colorsOf = new WeakMap<Theme, ReturnType<typeof makeGroundColors>>();
export function groundColors(t: Theme) {
  let c = colorsOf.get(t);
  if (!c) {
    c = makeGroundColors(t);
    colorsOf.set(t, c);
  }
  return c;
}
function makeGroundColors(t: Theme) {
  const ground = hexToRgb(t.ground);
  const felt = hexToRgb(t.felt);
  // Grass is grass whatever the park: the rough a deep, longer green, the
  // fairway a bright mown one; past the boundary, the park's own ground.
  return {
    out: shadeRgb(ground, -0.03),
    rough: shadeRgb(mixRgb(felt, ground, 0.28), -0.08),
    fairway: shadeRgb(mixRgb(felt, ground, 0.12), 0.2),
    rock: hexToRgb(t.rock),
    beach: hexToRgb(t.sand),
    sea: hexToRgb(t.water),
  };
}

/** A small hash for steady per-face variation. */
const jitter = (i: number, j: number) => {
  const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

/** On a side with sea, the index of the column at the water's edge. */
const SHORE_COL = 5;

/**
 * Offsets of the mesh's columns from the centre line on one side, inner to
 * outer: the fairway's edge, the boundary, and past it; a canyon's walls; or
 * the top of the bluff and the water's edge on the side the sea is on.
 */
function columns(h: GolfHole, s: number, side: 1 | -1): number[] {
  const c = h.corridor;
  if (seaOn(h.sea, side)) {
    const shore = shoreAt(h, s, side);
    const top = shore - BLUFF;
    const fw = Math.min(fairwayHalfAt(h, s), top - 2);
    // Not far out: wider faces fold over on the inside of a bend. The
    // backdrop carries the sea on to the horizon.
    return [0, fw * 0.5, fw, (fw + top) / 2, top, shore, shore + 30, shore + 110];
  }
  const fw = Math.min(fairwayHalfAt(h, s), c - 4);
  if (h.terrain.wall)
    return [0, fw * 0.5, fw, (fw + c) / 2, c, c + 4, c + 9, c + 15, c + 22, c + 50];
  return [0, fw * 0.5, fw, c - (c - fw) * (2 / 3), c - (c - fw) / 3, c, c + 30, c + 75];
}

function buildMesh(h: GolfHole): Mesh {
  const theme = THEMES[h.theme];
  const C = groundColors(theme);
  const from = -40;
  const to = h.length + 80;
  const rows = Math.ceil((to - from) / ROW) + 1;
  const per = columns(h, 0, 1).length;
  const cols = per * 2 - 1;
  const sea = h.sea;
  const v = new Float64Array(rows * cols * 3);
  // Signed offset of every column, row by row (left positive).
  const offs = new Float64Array(rows * cols);
  for (let r = 0; r < rows; r++) {
    const s = from + r * ROW;
    const p = pointAlong(h, s).p;
    // Heading from the points either side, so rows turn smoothly round a dogleg.
    const a0 = pointAlong(h, s - 3).p;
    const a1 = pointAlong(h, s + 3).p;
    const a = Math.atan2(a1.y - a0.y, a1.x - a0.x);
    const right = columns(h, s, -1);
    const left = columns(h, s, 1);
    const ds = [...right.map((d) => -d).reverse(), ...left.slice(1)];
    for (let c = 0; c < cols; c++) {
      const d = ds[c];
      const x = p.x - Math.sin(a) * d;
      const y = p.y + Math.cos(a) * d;
      const k = (r * cols + c) * 3;
      v[k] = x;
      v[k + 1] = y;
      // Open water lies flat at its level.
      v[k + 2] = sea && pastShore(h, s, d) >= -0.01 ? sea.z : groundZ(h, x, y);
      offs[r * cols + c] = d;
    }
  }
  const nq = (rows - 1) * (cols - 1);
  const q = new Uint32Array(nq * 4);
  const color = new Uint16Array(nq);
  const rgb: [number, number, number][] = [];
  const wet = new Set<number>();
  const index = new Map<string, number>();
  let n = 0;
  const mid = per - 1;
  // The hole's middle height, so high ground can catch more light than low.
  let zMid = 0;
  for (let r = 0; r < rows; r++) zMid += v[(r * cols + (cols - 1) / 2) * 3 + 2];
  zMid /= rows;
  for (let r = 0; r + 1 < rows; r++) {
    const s = from + (r + 0.5) * ROW;
    const fw = fairwayHalfAt(h, s);
    for (let c = 0; c + 1 < cols; c++) {
      const i0 = r * cols + c;
      const quad = [i0, i0 + 1, i0 + cols + 1, i0 + cols];
      q.set(quad, n * 4);
      // Which zone the face is in, from its columns' offsets.
      const da = offs[i0];
      const db = offs[i0 + 1];
      const inner = Math.min(Math.abs(da), Math.abs(db));
      const outer = Math.max(Math.abs(da), Math.abs(db));
      // On a side with sea, the faces from the shore column out are water and
      // the one inside it is the bluff (see `columns`).
      const side = c >= mid ? 1 : -1;
      const j = side > 0 ? c - mid : mid - c - 1;
      const wetSide = seaOn(sea, side);
      const isSea = wetSide && j >= SHORE_COL;
      const bluff = wetSide && j === SHORE_COL - 1;
      // Past the boundary: off the sides, or on a walled hole (a canyon, a crater) past either
      // end too, where the end walls rise behind the tee and the green.
      const beyond =
        inner >= h.corridor - 0.01 || (!!h.terrain.wall && (s < -18 || s > h.length + PAST_PIN));
      const fairway =
        !bluff &&
        outer <= Math.min(fw, h.corridor - 4) + 0.01 &&
        s >= h.fairwayFrom &&
        s <= h.length;
      // Sunlight on the face, from the normal of its diagonals.
      const P = (i: number) => [v[i * 3], v[i * 3 + 1], v[i * 3 + 2]];
      const A = P(quad[0]);
      const B = P(quad[1]);
      const Cq = P(quad[2]);
      const D = P(quad[3]);
      const e1 = [Cq[0] - A[0], Cq[1] - A[1], Cq[2] - A[2]];
      const e2 = [D[0] - B[0], D[1] - B[1], D[2] - B[2]];
      let nx = e1[1] * e2[2] - e1[2] * e2[1];
      let ny = e1[2] * e2[0] - e1[0] * e2[2];
      let nz = e1[0] * e2[1] - e1[1] * e2[0];
      if (nz < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      const len = Math.hypot(nx, ny, nz) || 1;
      // Steep ground is bare rock: cliffs, a bluff, a canyon's walls.
      const steep = nz / len < 0.72;
      const zone: keyof typeof C = isSea
        ? "sea"
        : steep && (bluff || beyond)
          ? "rock"
          : bluff
            ? "beach"
            : beyond
              ? "out"
              : fairway
                ? "fairway"
                : "rough";
      const lit = (nx * SUN[0] + ny * SUN[1] + nz * SUN[2]) / len;
      let amt = isSea ? 0 : Math.max(-0.4, Math.min(0.3, (lit - SUN[2]) * 4.2));
      // Rock takes the light more softly, so a dark stone stays dark.
      if (zone === "rock") amt *= 0.55;
      const zq = (A[2] + B[2] + Cq[2] + D[2]) / 4;
      if (!isSea) amt += Math.max(-0.07, Math.min(0.07, (zq - zMid) * 0.012));
      if (zone === "fairway") amt += Math.floor(s / (ROW * 2)) % 2 ? -0.035 : 0.02;
      else if (zone === "rough")
        // Fainter, wider mowing stripes: they bunch and spread over the slopes.
        amt += (Math.floor(s / (ROW * 3)) % 2 ? -0.03 : 0.015) + (jitter(r, c) - 0.5) * 0.02;
      else if (zone === "rock")
        // Bands of strata across the rock.
        amt += (Math.floor(zq / 3.2) % 2 ? -0.07 : 0.05) + (jitter(r, c) - 0.5) * 0.05;
      else if (zone === "sea") amt += (jitter(r, c) - 0.5) * 0.03;
      else amt += (jitter(r, c) - 0.5) * 0.035;
      const base = C[zone];
      const shaded = shadeRgb(base, Math.round(amt * 100) / 100);
      const key = shaded.map(Math.round).join(",");
      let ci = index.get(key);
      if (ci === undefined) {
        ci = rgb.length;
        rgb.push(shaded);
        index.set(key, ci);
        if (isSea) wet.add(ci);
      }
      color[n] = ci;
      n++;
    }
  }
  return { v, q, color, rgb, wet };
}

function meshFor(h: GolfHole): Mesh {
  let m = meshes.get(h);
  if (!m) {
    m = buildMesh(h);
    meshes.set(h, m);
  }
  return m;
}

const HAZE_STEPS = 12;
const fills = new WeakMap<Mesh, Map<number, string>>();

/**
 * The ground's faces, ready to sort with everything else. Each is keyed by the
 * depth of its far edge, so anything lying on it is drawn after it.
 */
export function terrainItems(ctx: CanvasRenderingContext2D, P: Projector, h: GolfHole): Item[] {
  const M = meshFor(h);
  const theme = THEMES[h.theme];
  const haze = hexToRgb(mix(theme.groundFar, WEATHER[h.weather].skyBottom, 0.45));
  const seaHaze = hexToRgb(mix(theme.water, WEATHER[h.weather].skyBottom, 0.55));
  let cache = fills.get(M);
  if (!cache) {
    cache = new Map();
    fills.set(M, cache);
  }
  const fill = (ci: number, step: number) => {
    const key = ci * 64 + step;
    let f = cache.get(key);
    if (!f) {
      const c = mixRgb(M.rgb[ci], M.wet.has(ci) ? seaHaze : haze, (step / HAZE_STEPS) * 0.5);
      f = `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;
      cache.set(key, f);
    }
    return f;
  };
  // Every vertex into camera space once.
  const nv = M.v.length / 3;
  const cx = new Float64Array(nv);
  const cy = new Float64Array(nv);
  const cz = new Float64Array(nv);
  for (let i = 0; i < nv; i++) {
    const c = P.toCam([M.v[i * 3], M.v[i * 3 + 1], M.v[i * 3 + 2]]);
    cx[i] = c[0];
    cy[i] = c[1];
    cz[i] = c[2];
  }
  const { w, h: vh, focal } = P.view;
  const NEAR = 0.08;
  const items: Item[] = [];
  const nq = M.q.length / 4;
  for (let k = 0; k < nq; k++) {
    const a = M.q[k * 4];
    const b = M.q[k * 4 + 1];
    const c = M.q[k * 4 + 2];
    const d = M.q[k * 4 + 3];
    const far = Math.max(cz[a], cz[b], cz[c], cz[d]);
    if (far < NEAR || far > 1400) continue;
    const near = Math.min(cz[a], cz[b], cz[c], cz[d]);
    const step = Math.min(HAZE_STEPS, Math.max(0, Math.round(((far - 80) / 560) * HAZE_STEPS)));
    const color = fill(M.color[k], step);
    if (near >= NEAR) {
      // Wholly in front: project directly and skip faces off the screen.
      const sx = (i: number) => P.view.cx + (focal * cx[i]) / cz[i];
      const sy = (i: number) => P.view.cy - (focal * cy[i]) / cz[i];
      const xa = sx(a);
      const xb = sx(b);
      const xc = sx(c);
      const xd = sx(d);
      const ya = sy(a);
      const yb = sy(b);
      const yc = sy(c);
      const yd = sy(d);
      if (Math.max(xa, xb, xc, xd) < 0 || Math.min(xa, xb, xc, xd) > w) continue;
      if (Math.max(ya, yb, yc, yd) < 0 || Math.min(ya, yb, yc, yd) > vh) continue;
      items.push({
        depth: far,
        draw: () => {
          ctx.fillStyle = color;
          ctx.strokeStyle = color;
          ctx.lineWidth = 0.6;
          ctx.beginPath();
          ctx.moveTo(xa, ya);
          ctx.lineTo(xb, yb);
          ctx.lineTo(xc, yc);
          ctx.lineTo(xd, yd);
          ctx.closePath();
          ctx.fill();
          // A hairline of the same colour hides the seams between faces.
          ctx.stroke();
        },
      });
    } else {
      const pts: V3[] = [a, b, c, d].map((i) => [M.v[i * 3], M.v[i * 3 + 1], M.v[i * 3 + 2]]);
      items.push({
        depth: far,
        draw: () => {
          if (!tracePoly(ctx, P, pts)) return;
          ctx.fillStyle = color;
          ctx.fill();
        },
      });
    }
  }
  return items;
}
