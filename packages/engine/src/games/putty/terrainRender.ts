// The ground as a lit mesh that follows the land: rows across the hole every
// few metres, with columns that land exactly on the fairway's edges and the
// boundary, so the mown strip and the out-of-bounds line stay crisp. Faces are
// shaded by the sun and hazed with distance, and each face is sorted with the
// trees and the ball so hills hide what's behind them.

import {
  BLUFF,
  type Deck,
  type GolfHole,
  PAST_PIN,
  alongLine,
  deckHalf,
  fairwayHalfAt,
  groundZ,
  inPatch,
  islesOf,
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
export const SUN: V3 = (() => {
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
  /**
   * A wall's outward normal, x y z per quad (zeros for ground, which is seen
   * from above): a wall facing away from the camera isn't drawn, so the
   * underside of a deck's rim never shows through its grass.
   */
  n: Float32Array;
  /**
   * Under a pond or trench (set once the mesh is built): 1 where a face dips
   * below the water's surface, 2 where it's wholly under it.
   */
  under?: Uint8Array;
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
  // fairway a bright mown one; past the boundary, the park's own ground. (Ice,
  // the Moon's dust and roofs bring their own.)
  return {
    out: shadeRgb(ground, -0.03),
    rough: t.turf ? hexToRgb(t.turf.rough) : shadeRgb(mixRgb(felt, ground, 0.28), -0.08),
    fairway: t.turf ? hexToRgb(t.turf.fairway) : shadeRgb(mixRgb(felt, ground, 0.12), 0.2),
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
const SHORE_COL = 6;
/** Width of the first cut: a lighter strip of rough framing the fairway, metres. */
const FIRST_CUT = 2.2;
/** Width of a mowing stripe across the fairway, metres: two rows of faces. */
const STRIPE = ROW * 2;

/** The first cut's outer edge, short of the next column out. */
const cutEdge = (fw: number, next: number) => fw + Math.min(FIRST_CUT, (next - fw) * 0.45);

/**
 * Offsets of the mesh's columns from the centre line on one side, inner to
 * outer: the fairway's edge, the first cut, the boundary, and past it; a
 * canyon's walls; or the top of the bluff and the water's edge on the side
 * the sea is on. Every hole has the same number of columns on each side.
 */
function columns(h: GolfHole, s: number, side: 1 | -1): number[] {
  const c = h.corridor;
  if (seaOn(h.sea, side)) {
    const shore = shoreAt(h, s, side);
    const top = shore - BLUFF;
    const fw = Math.min(fairwayHalfAt(h, s), top - 2);
    const mid = (fw + top) / 2;
    // Not far out: wider faces fold over on the inside of a bend. The
    // backdrop carries the sea on to the horizon.
    return [0, fw * 0.5, fw, cutEdge(fw, mid), mid, top, shore, shore + 30, shore + 110];
  }
  const fw = Math.min(fairwayHalfAt(h, s), c - 4);
  if (h.terrain.wall) {
    const mid = (fw + c) / 2;
    return [0, fw * 0.5, fw, cutEdge(fw, mid), mid, c, c + 4, c + 9, c + 15, c + 22, c + 50];
  }
  const inner = c - (c - fw) * (2 / 3);
  return [0, fw * 0.5, fw, cutEdge(fw, inner), inner, c - (c - fw) / 3, c, c + 30, c + 75];
}

/**
 * Sunlight on smooth ground at (x, y): from the slope over a few metres, so
 * neighbouring faces shade alike and hills read as soft shapes, not a
 * patchwork of tiles.
 */
function smoothLit(h: GolfHole, x: number, y: number): number {
  const e = 2.5;
  const nx = -(groundZ(h, x + e, y) - groundZ(h, x - e, y)) / (2 * e);
  const ny = -(groundZ(h, x, y + e) - groundZ(h, x, y - e)) / (2 * e);
  const l = Math.hypot(nx, ny, 1);
  return (nx * SUN[0] + ny * SUN[1] + SUN[2]) / l;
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
  // Smooth light at every vertex; a grassy face takes the mean of its corners.
  const vLit = new Float64Array(rows * cols);
  for (let i = 0; i < rows * cols; i++) vLit[i] = smoothLit(h, v[i * 3], v[i * 3 + 1]);
  for (let r = 0; r + 1 < rows; r++) {
    const s = from + (r + 0.5) * ROW;
    const fw = fairwayHalfAt(h, s);
    // The fairway takes one light right across each row, so its stripes run
    // clean from edge to edge instead of breaking into a checkerboard.
    let rowLit = 0;
    for (let k = -2; k <= 2; k++)
      rowLit += vLit[r * cols + mid + k] + vLit[(r + 1) * cols + mid + k];
    rowLit /= 10;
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
      // The strip just outside the fairway: the column past its edge.
      const firstCut =
        !fairway &&
        !bluff &&
        j === 2 &&
        s >= h.fairwayFrom - FIRST_CUT &&
        s <= h.length + FIRST_CUT &&
        inner < h.corridor - 0.01;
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
              : h.oases
                ? // The dunes are sand right across: the oases are drawn over it.
                  "beach"
                : fairway
                  ? "fairway"
                  : "rough";
      const grassy = zone === "fairway" || zone === "rough" || zone === "out";
      // Grass is lit smoothly from its corners; rock, beach and bluff keep
      // their crisp facets so cliffs stay sharp.
      const lit = fairway
        ? rowLit
        : grassy
          ? (vLit[quad[0]] + vLit[quad[1]] + vLit[quad[2]] + vLit[quad[3]]) / 4
          : (nx * SUN[0] + ny * SUN[1] + nz * SUN[2]) / len;
      let amt = isSea
        ? 0
        : Math.max(
            -0.4,
            Math.min(0.3, (lit - SUN[2]) * (zone === "rough" ? 2.5 : grassy ? 3.4 : 4.2)),
          );
      // Rock takes the light more softly, so a dark stone stays dark.
      if (zone === "rock") amt *= 0.55;
      const zq = (A[2] + B[2] + Cq[2] + D[2]) / 4;
      if (!isSea) amt += Math.max(-0.07, Math.min(0.07, (zq - zMid) * 0.012));
      if (zone === "fairway")
        // Bold mowing stripes across the hole, light and dark, with crisp edges
        // (each band is whole rows of faces).
        amt += Math.floor((s - h.fairwayFrom) / STRIPE) % 2 ? -0.06 : 0.055;
      else if (zone === "rough") amt += firstCut ? 0.06 : -0.02;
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
  // All ground, seen from above: no walls to turn away.
  return { v, q, color, rgb, wet, n: new Float32Array(color.length * 3) };
}

/**
 * Which faces go under a pond's surface. The water is one flat sheet sorted
 * among the faces by distance, so a bank face reaching down under it could
 * land on either side of it as the view turns, and show through the water
 * or not from one frame to the next. Faces wholly under the water are hidden
 * by it and never drawn; faces crossing the waterline are drawn before it,
 * so the water's own edge makes the shoreline.
 */
function underWater(h: GolfHole, m: Mesh): Uint8Array {
  const nq = m.q.length / 4;
  const out = new Uint8Array(nq);
  const pools = h.water.filter((w) => w.z !== undefined);
  if (!pools.length) return out;
  for (let k = 0; k < nq; k++) {
    let below = 0;
    for (let c = 0; c < 4; c++) {
      const i = m.q[k * 4 + c];
      const x = m.v[i * 3];
      const y = m.v[i * 3 + 1];
      const z = m.v[i * 3 + 2];
      if (pools.some((w) => z < (w.z ?? 0) - 0.02 && inPatch(w, x, y, 0.5))) below++;
    }
    out[k] = below === 4 ? 2 : below ? 1 : 0;
  }
  return out;
}

function meshFor(h: GolfHole): Mesh {
  let m = meshes.get(h);
  if (!m) {
    m = h.decks ? buildDeckMesh(h, h.decks) : buildMesh(h);
    m.under = underWater(h, m);
    meshes.set(h, m);
  }
  return m;
}

// ── decks ─────────────────────────────────────────────────────────────────

/** A mesh built face by face, each lit by the sun from its own normal. */
function meshBuilder() {
  const V: number[] = [];
  const Q: number[] = [];
  const COL: number[] = [];
  const N: number[] = [];
  const rgb: [number, number, number][] = [];
  const index = new Map<string, number>();
  const vert = (x: number, y: number, z: number) => {
    V.push(x, y, z);
    return V.length / 3 - 1;
  };
  const P = (i: number) => [V[i * 3], V[i * 3 + 1], V[i * 3 + 2]];
  /**
   * A face (four corners, or three with one repeated) in a base colour. Its
   * normal faces up, or for a wall, `out` (horizontal, away from the deck).
   */
  const face = (
    ids: [number, number, number, number],
    base: number[],
    extra = 0,
    out: [number, number] | null = null,
    soft = 1,
  ) => {
    const [A, B, C, D] = ids.map(P);
    let nx: number;
    let ny: number;
    let nz: number;
    if (out) {
      const l = Math.hypot(out[0], out[1]) || 1;
      // A wall leaning a little out or in (an island's underside faces down).
      const e1 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
      const e2 = [D[0] - B[0], D[1] - B[1], D[2] - B[2]];
      const cz = e1[0] * e2[1] - e1[1] * e2[0];
      const cl = Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], cz) || 1;
      const down = -Math.abs(cz / cl);
      nx = (out[0] / l) * Math.sqrt(1 - down * down);
      ny = (out[1] / l) * Math.sqrt(1 - down * down);
      nz = down;
    } else {
      const e1 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
      const e2 = [D[0] - B[0], D[1] - B[1], D[2] - B[2]];
      nx = e1[1] * e2[2] - e1[2] * e2[1];
      ny = e1[2] * e2[0] - e1[0] * e2[2];
      nz = e1[0] * e2[1] - e1[1] * e2[0];
      if (nz < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l;
      ny /= l;
      nz /= l;
    }
    const lit = nx * SUN[0] + ny * SUN[1] + nz * SUN[2];
    const amt = Math.max(-0.45, Math.min(0.3, (lit - SUN[2]) * 4.2)) * soft + extra;
    const shaded = shadeRgb(base, Math.round(amt * 100) / 100);
    const key = shaded.map(Math.round).join(",");
    let ci = index.get(key);
    if (ci === undefined) {
      ci = rgb.length;
      rgb.push(shaded);
      index.set(key, ci);
    }
    Q.push(...ids);
    COL.push(ci);
    if (out) N.push(nx, ny, nz);
    else N.push(0, 0, 0);
  };
  const done = (): Mesh => ({
    v: Float64Array.from(V),
    q: Uint32Array.from(Q),
    color: Uint16Array.from(COL),
    n: Float32Array.from(N),
    rgb,
    wet: new Set(),
  });
  return { vert, face, done };
}

/**
 * Islands in the sky or a city's roofs: each deck's flat top (mown up the
 * middle of the ones in play), and under it an island's earthy underside
 * tapering to a point, or a building's walls, floor by floor, down to the
 * street.
 */
function buildDeckMesh(h: GolfHole, decks: Deck[]): Mesh {
  const theme = THEMES[h.theme];
  const C = groundColors(theme);
  const isles = islesOf(h);
  const floor = h.floor ?? -40;
  const B = meshBuilder();
  const earth = hexToRgb(theme.rock);
  const glass = mixRgb(hexToRgb("#1e3a5f"), hexToRgb(WEATHER[h.weather].skyBottom), 0.35);
  const lip = shadeRgb(C.rough, -0.25);
  const vert = B.vert;
  for (const d of decks) {
    const c = Math.cos(d.rot);
    const sn = Math.sin(d.rot);
    const at = (u: number, v: number): [number, number] => [
      d.x + u * c - v * sn,
      d.y + u * sn + v * c,
    ];
    const step = d.play ? 5 : isles ? 9 : 2 * d.hl;
    const n = Math.max(1, Math.ceil((2 * d.hl) / step));
    const us = Array.from({ length: n + 1 }, (_, k) => -d.hl + (2 * d.hl * k) / n);
    // Columns: the edge, the fairway's edge, and across the middle.
    const grid: number[][] = [];
    const mown: boolean[] = [];
    for (const u of us) {
      const half = Math.max(0.4, deckHalf(d, u * 0.999));
      let fw = half * 0.5;
      let isFair = false;
      if (d.play) {
        const [x, y] = at(u, 0);
        const s = alongLine(h, x, y).s;
        fw = Math.max(half * 0.2, Math.min(fairwayHalfAt(h, s), half - 1.5));
        isFair = s >= h.fairwayFrom && s <= h.length;
      }
      mown.push(isFair);
      const vs = [-half, -fw, -fw / 2, 0, fw / 2, fw, half];
      grid.push(vs.map((v) => vert(...at(u, v), d.z)));
    }
    for (let r = 0; r + 1 < grid.length; r++) {
      for (let k = 0; k + 1 < 7; k++) {
        const fair = d.play && mown[r] && mown[r + 1] && k >= 1 && k <= 4;
        const base = fair ? C.fairway : C.rough;
        const stripe = fair ? (r % 2 ? -0.06 : 0.055) : (jitter(r, k) - 0.5) * 0.02;
        B.face([grid[r][k], grid[r][k + 1], grid[r + 1][k + 1], grid[r + 1][k]], base, stripe);
      }
    }
    // The rim, going round: one side, the far end, the other side, the near end.
    const ring: { u: number; v: number }[] = [];
    for (let r = 0; r < us.length; r++)
      ring.push({ u: us[r], v: Math.max(0.4, deckHalf(d, us[r] * 0.999)) });
    for (let r = us.length - 1; r >= 0; r--)
      ring.push({ u: us[r], v: -Math.max(0.4, deckHalf(d, us[r] * 0.999)) });
    const m = ring.length;
    if (isles) {
      // Earth under the grass, tapering to a point of rock.
      const levels: [number, number][] = [
        [1, 0],
        [0.97, -2],
        [0.78, -8],
        [0.5, -16],
        [0.18, -25],
      ];
      const rings = levels.map(([k, dz]) =>
        ring.map(({ u, v }) => vert(...at(u * k, v * k), d.z + dz * (0.5 + d.hw / 60))),
      );
      const tip = vert(d.x, d.y, d.z - 30 * (0.5 + d.hw / 60));
      for (let i = 0; i < m; i++) {
        const j = (i + 1) % m;
        const mid = ring[i];
        const [ox, oy] = [mid.u * c - mid.v * sn, mid.u * sn + mid.v * c];
        for (let L = 0; L + 1 < rings.length; L++) {
          const base = L === 0 ? lip : earth;
          const band = (L % 2 ? -0.06 : 0.04) + (jitter(i, L) - 0.5) * 0.06;
          B.face(
            [rings[L][i], rings[L][j], rings[L + 1][j], rings[L + 1][i]],
            base,
            band,
            [ox, oy],
            0.6,
          );
        }
        const last = rings[rings.length - 1];
        B.face([last[i], last[j], tip, tip], shadeRgb(earth, -0.2), 0, [ox, oy], 0.6);
      }
    } else {
      // A building: a parapet, then floors of wall and window down to the street.
      // (Every other point round a roof in play: its sides are straight.)
      const corners = ring.filter(
        (_, i) => i === 0 || i === n || i === n + 1 || i === m - 1 || (d.play && i % 2 === 0),
      );
      const k = corners.length;
      const top = corners.map(({ u, v }) => vert(...at(u, v), d.z));
      const storey = 3.6;
      const floors = Math.max(1, Math.ceil((d.z - floor) / storey));
      for (let i = 0; i < k; i++) {
        const j = (i + 1) % k;
        const a = corners[i];
        const b = corners[j];
        // Ends of a side, with no wall across the middle of the roof.
        if (Math.hypot(a.u - b.u, a.v - b.v) < 0.01) continue;
        const mu = (a.u + b.u) / 2;
        const mv = (a.v + b.v) / 2;
        const out: [number, number] = [mu * c - mv * sn, mu * sn + mv * c];
        let upper = [top[i], top[j]];
        // Floor by floor near the top, where it shows; in threes further down.
        for (let f = 0, chunk = 1; f < floors; f += chunk) {
          chunk = d.play && f < 4 ? 1 : 3;
          const z0 = d.z - f * storey;
          const zMid = Math.max(floor, z0 - storey * chunk * 0.45);
          const z1 = Math.max(floor, z0 - storey * chunk);
          const midA = vert(...at(a.u, a.v), zMid);
          const midB = vert(...at(b.u, b.v), zMid);
          const lowA = vert(...at(a.u, a.v), z1);
          const lowB = vert(...at(b.u, b.v), z1);
          B.face([upper[0], upper[1], midB, midA], C.rock, (jitter(i, f) - 0.5) * 0.03, out, 0.7);
          B.face([midA, midB, lowB, lowA], d.play || f % 2 ? glass : C.rock, -0.05, out, 0.5);
          upper = [lowA, lowB];
          if (z1 <= floor) break;
        }
      }
    }
  }
  if (!isles) {
    // The street, far below: blocks of asphalt with pavements between.
    let x0 = Number.POSITIVE_INFINITY;
    let y0 = Number.POSITIVE_INFINITY;
    let x1 = Number.NEGATIVE_INFINITY;
    let y1 = Number.NEGATIVE_INFINITY;
    for (const d of decks) {
      const r = Math.max(d.hl, d.hw);
      x0 = Math.min(x0, d.x - r);
      y0 = Math.min(y0, d.y - r);
      x1 = Math.max(x1, d.x + r);
      y1 = Math.max(y1, d.y + r);
    }
    const cell = 30;
    const asphalt = hexToRgb(theme.ground);
    const pave = shadeRgb(asphalt, 0.25);
    const ids: number[][] = [];
    const nx = Math.ceil((x1 - x0 + 120) / cell);
    const ny = Math.ceil((y1 - y0 + 120) / cell);
    for (let j = 0; j <= ny; j++) {
      ids.push([]);
      for (let i = 0; i <= nx; i++)
        ids[j].push(B.vert(x0 - 60 + i * cell, y0 - 60 + j * cell, floor));
    }
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++)
        B.face(
          [ids[j][i], ids[j][i + 1], ids[j + 1][i + 1], ids[j + 1][i]],
          i % 3 === 0 || j % 3 === 0 ? pave : asphalt,
          (jitter(i, j) - 0.5) * 0.05,
        );
  }
  return B.done();
}

const HAZE_STEPS = 12;
/** Pushes a face crossing a pond's waterline behind everything else, so the water is drawn over it. */
const WATERLINE = 1e4;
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
    const wet = M.under?.[k] ?? 0;
    if (wet === 2) continue;
    const nx = M.n[k * 3];
    const ny = M.n[k * 3 + 1];
    const nz = M.n[k * 3 + 2];
    if (nx || ny || nz) {
      // A wall turned away from the camera: hidden behind what's in front of it.
      const ex = P.cam.x - (M.v[a * 3] + M.v[c * 3]) / 2;
      const ey = P.cam.y - (M.v[a * 3 + 1] + M.v[c * 3 + 1]) / 2;
      const ez = P.cam.z - (M.v[a * 3 + 2] + M.v[c * 3 + 2]) / 2;
      if (nx * ex + ny * ey + nz * ez < 0) continue;
    }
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
        depth: wet ? far + WATERLINE : far,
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
        depth: wet ? far + WATERLINE : far,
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
