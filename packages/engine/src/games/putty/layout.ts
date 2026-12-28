// How a hole is laid out from `COURSE_EPOCH` on: where the line bends, and the
// outlines of greens, bunkers and ponds. (Earlier holes keep the plainer
// layouts in hole.ts, so rounds played on them still check out.)

import type { Rng } from "../../core/rng.js";
import type { FairwayShape, HoleFeature, Shape, Vec2 } from "./hole.js";

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clampTo = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const either = (rng: Rng) => (rng() < 0.5 ? -1 : 1);

// ── the line ──────────────────────────────────────────────────────────────

export interface Corner {
  c: Vec2;
  prev: Vec2;
  next: Vec2;
}

export interface Route {
  /** The centre line, its bends already rounded. */
  line: Vec2[];
  /** Sharp corners, as laid out before rounding (a long sweep has none). */
  corners: Corner[];
  endHeading: number;
  /** A long sweep: which way it goes round (1 left), its radius and its centre. */
  sweep: { side: 1 | -1; radius: number; centre: Vec2 } | null;
}

/** A corner: how far along the hole, how sharp (radians, left positive) and how tight. */
interface Bend {
  at: number;
  turn: number;
}

/** What kind of line a hole gets. */
function bendsFor(rng: Rng, f: HoleFeature, par: number, lv: number): Bend[] | { sweep: number } {
  const side = either(rng);
  switch (f) {
    case "cape":
      return { sweep: side * (1.15 + rng() * 0.45) };
    case "horseshoe":
      return { sweep: side * (2.25 + rng() * 0.4) };
    case "crossroads":
      return { sweep: side * (2 + rng() * 0.25) };
    case "theDare":
      return { sweep: side * (1.9 + rng() * 0.2) };
    case "treetopTee":
      return [];
    case "rockArch":
      return par === 3 ? [] : [{ at: 0.5 + rng() * 0.1, turn: side * (0.4 + rng() * 0.35) }];
    case "elbow":
      return [{ at: 0.54 + rng() * 0.08, turn: side * (1.25 + rng() * 0.35) }];
    case "switchback":
      return [0.27, 0.52, 0.76].map((at, k) => ({
        at: at + (rng() - 0.5) * 0.04,
        turn: (k % 2 ? -side : side) * (0.75 + rng() * 0.25),
      }));
    case "sBend":
      return [0.36, 0.67].map((at, k) => ({
        at: at + (rng() - 0.5) * 0.05,
        turn: (k ? -side : side) * (0.7 + rng() * 0.3),
      }));
    case "lakeDogleg":
      return [{ at: 0.5 + rng() * 0.1, turn: side * (0.8 + rng() * 0.3) }];
    case "island":
    case "lakeCarry":
    case "biarritz":
    case "redan":
      return [];
    case "chute":
    case "splitFairway":
    case "steppingStones":
    case "snakeRiver":
      return par === 3 ? [] : { sweep: side * rng() * 0.5 };
    case "coast":
    case "causeway":
      return par === 3 ? [] : { sweep: side * (0.2 + rng() * 0.45) };
    default:
  }
  if (par === 3 || rng() > 0.8 + lv * 0.15) return [];
  if (rng() < 0.35) return { sweep: side * (0.6 + rng() * 0.6) };
  const sharp = () => 0.5 + rng() * (0.25 + lv * 0.45);
  if (par === 5 && rng() < 0.35 + lv * 0.25) {
    const again = rng() < 0.7 ? -side : side;
    return [
      { at: 0.36 + rng() * 0.06, turn: side * sharp() },
      // Two bends the same way are gentler, or the hole would come back on itself.
      { at: 0.66 + rng() * 0.06, turn: again * sharp() * (again === side ? 0.7 : 1) },
    ];
  }
  return [{ at: 0.48 + rng() * 0.16, turn: side * sharp() }];
}

/** A hole's centre line from the tee (at the origin, setting off up +y). */
export function route(
  rng: Rng,
  f: HoleFeature,
  par: number,
  lv: number,
  length: number,
  round: (line: Vec2[], radius: number) => Vec2[],
): Route {
  if (f === "spiralHill") return spiralRoute(either(rng));
  const bends = bendsFor(rng, f, par, lv);
  let a = Math.PI / 2;
  const line: Vec2[] = [{ x: 0, y: 0 }];
  const go = (d: number) => {
    const p = line[line.length - 1];
    line.push({ x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d });
  };
  if (!Array.isArray(bends)) {
    // Straight off the tee, a long steady curve, and straight in.
    const side = bends.sweep < 0 ? -1 : 1;
    const ends = f === "horseshoe" ? 0.06 : 0.14;
    const arc = length * (1 - 2 * ends);
    const radius = arc / Math.max(0.02, Math.abs(bends.sweep));
    go(length * ends);
    const from = line[1];
    const n = Math.max(3, Math.ceil(arc / 14));
    const centre = {
      x: from.x - Math.sin(a) * radius * side,
      y: from.y + Math.cos(a) * radius * side,
    };
    for (let k = 0; k < n; k++) {
      a += bends.sweep / n / 2;
      go(arc / n);
      a += bends.sweep / n / 2;
    }
    go(length * ends);
    return { line, corners: [], endHeading: a, sweep: { side, radius, centre } };
  }
  if (!bends.length) a += (rng() - 0.5) * 0.12;
  let s = 0;
  for (const b of bends) {
    go(b.at * length - s);
    s = b.at * length;
    a += b.turn;
  }
  go(length - s);
  const corners = line.slice(1, -1).map((c, i) => ({ c, prev: line[i], next: line[i + 2] }));
  return { line: round(line, 48 + rng() * 40), corners, endHeading: a, sweep: null };
}

/**
 * A spiral hill: how far from the tee its foot is, how far out its ramp starts and
 * ends, and how far round it goes. (It rises in hole.ts, to fit this line.)
 */
export const SPIRAL = { foot: 246, r: 56, end: 27, round: Math.PI * 1.62 } as const;

/** Where a spiral hill stands on a hole's line, and which way its ramp goes round. */
export function spiralHill(line: Vec2[]): Vec2 & { from: number; dir: 1 | -1 } {
  // (The line comes in along +y and curls to the hill's side of it.)
  const dir = Math.max(...line.map((p) => -p.x)) > SPIRAL.r * 0.5 ? 1 : -1;
  return { x: -dir * SPIRAL.r, y: SPIRAL.foot, from: dir > 0 ? 0 : Math.PI, dir };
}

/** Straight to the foot of the hill, round it and round again, and in to its top. */
function spiralRoute(dir: 1 | -1): Route {
  const x0 = -dir * SPIRAL.r;
  const from = dir > 0 ? 0 : Math.PI;
  const line: Vec2[] = [
    { x: 0, y: 0 },
    { x: 0, y: SPIRAL.foot * 0.5 },
  ];
  const n = 36;
  for (let k = 0; k <= n; k++) {
    const u = k / n;
    const a = from + dir * SPIRAL.round * u;
    const r = lerp(SPIRAL.r, SPIRAL.end, u);
    line.push({ x: x0 + Math.cos(a) * r, y: SPIRAL.foot + Math.sin(a) * r });
  }
  // Off the end of the ramp in an easy curve, onto the top.
  const end = line[line.length - 1];
  const before = line[line.length - 2];
  const step = Math.hypot(end.x - before.x, end.y - before.y);
  const on = {
    x: end.x + ((end.x - before.x) / step) * 13,
    y: end.y + ((end.y - before.y) / step) * 13,
  };
  const to = { x: x0 + (end.x - x0) * 0.12, y: SPIRAL.foot + (end.y - SPIRAL.foot) * 0.12 };
  for (let k = 1; k <= 7; k++) {
    const t = k / 7;
    const mix = (a: number, b: number, c: number) =>
      (1 - t) ** 2 * a + 2 * t * (1 - t) * b + t * t * c;
    line.push({ x: mix(end.x, on.x, to.x), y: mix(end.y, on.y, to.y) });
  }
  line.push({ x: x0, y: SPIRAL.foot });
  const last = line[line.length - 2];
  const endHeading = Math.atan2(SPIRAL.foot - last.y, x0 - last.x);
  return { line, corners: [], endHeading, sweep: null };
}

// ── outlines ──────────────────────────────────────────────────────────────

export interface GreenOutline {
  rx: number;
  ry: number;
  rot: number;
  shape: Shape;
}

/** Outlines a green can have: how long and wide against its size, how bent, how lobed. */
const GREENS: ((rng: Rng) => [number, number, Shape])[] = [
  // Kidney
  (r) => [1.25, 0.74, { bend: either(r) * (0.6 + r() * 0.4), amp: 0.05, n: 2, ph: r() * 6 }],
  // Boomerang
  (r) => [1.5, 0.52, { bend: either(r) * (1.4 + r() * 0.6), amp: 0.06, n: 2, ph: 0 }],
  // Peanut
  (r) => [1.35, 0.8, { bend: (r() - 0.5) * 0.5, amp: 0.24 + r() * 0.05, n: 2, ph: 0 }],
  // Three-cornered
  (r) => [1.08, 1, { bend: 0, amp: 0.14 + r() * 0.05, n: 3, ph: r() * 6 }],
  // Clover
  (r) => [1.12, 1.02, { bend: 0, amp: 0.13 + r() * 0.04, n: 4, ph: r() * 6 }],
  // Comma: a fat end curling round to a thin one
  (r) => [
    1.3,
    0.8,
    { bend: either(r) * (0.7 + r() * 0.4), amp: 0.24 + r() * 0.05, n: 1, ph: r() < 0.5 ? 0 : 3.14 },
  ],
  // Ribbon
  (r) => [1.65, 0.52, { bend: either(r) * (0.3 + r() * 0.4), amp: 0.07, n: 3, ph: r() * 6 }],
  // A pebble: a flat side, a corner and a curve
  (r) => [
    1.14,
    0.9,
    { bend: either(r) * (0.35 + r() * 0.25), amp: 0.12 + r() * 0.04, n: 3, ph: r() * 6 },
  ],
];

/** A green's outline: `size` is about its radius. */
export function greenOutline(
  rng: Rng,
  f: HoleFeature,
  size: number,
  heading: number,
): GreenOutline {
  if (f === "biarritz")
    return {
      rx: 25 + rng() * 4,
      ry: 10 + rng() * 2,
      rot: heading,
      shape: { bend: (rng() - 0.5) * 0.3, amp: 0.05, n: 4, ph: 0.8 },
    };
  if (f === "redan") {
    // Set at an angle, running away behind its bunker.
    const side = either(rng);
    return {
      rx: 16 + rng() * 3,
      ry: 8 + rng() * 1.5,
      rot: heading + side * (0.6 + rng() * 0.25),
      shape: { bend: side * 0.35, amp: 0.07, n: 1, ph: 3.14 },
    };
  }
  if (f === "treetopTee" || f === "spiralHill") {
    // Round, whatever the day: a clearing's, or a hilltop's.
    const r = f === "spiralHill" ? 12 + rng() * 1.5 : clampTo(size, 12, 16);
    return {
      rx: r,
      ry: r * 0.97,
      rot: heading,
      shape: { bend: 0, amp: 0.02, n: 3, ph: rng() * 6 },
    };
  }
  // (An island green is never a thin one.)
  const kinds = f === "island" ? [GREENS[0], GREENS[3], GREENS[4], GREENS[7]] : GREENS;
  const [long, wide, shape] = kinds[Math.floor(rng() * kinds.length)](rng);
  // (Long ones no more than about 50 m from end to end.)
  const s = Math.min(size * lerp(0.88, 1.28, rng()), 24 / (long * (1 + shape.amp)));
  return {
    rx: s * long,
    ry: Math.max(5.5, s * wide),
    rot: heading + (rng() - 0.5) * Math.PI,
    shape,
  };
}

/** A bunker's outline: lobed like a splash, some of them curved. */
export const sandShape = (rng: Rng): Shape => ({
  bend: rng() < 0.45 ? either(rng) * (0.4 + rng() * 0.8) : 0,
  amp: 0.09 + rng() * 0.08,
  n: 2 + Math.floor(rng() * 3),
  ph: rng() * 6.28,
});

/** A pond's outline. */
export const pondShape = (rng: Rng): Shape => ({
  bend: either(rng) * rng() * 0.8,
  amp: 0.05 + rng() * 0.1,
  n: 2 + Math.floor(rng() * 2),
  ph: rng() * 6.28,
});

/** The fairway's own shape: how it wanders, pinches and opens up. */
export function fairwayShape(
  rng: Rng,
  f: HoleFeature,
  length: number,
  green: number,
): FairwayShape {
  const tight = f === "coast" || f === "causeway" || f === "canyon" || f === "volcano";
  const F: FairwayShape = {
    sway: f === "chute" ? 0 : tight ? 2 : 3 + rng() * 6,
    wave: 34 + rng() * 22,
    slow: f === "chute" || f === "causeway" ? 0.12 : 0.15 + rng() * 0.13,
    fast: 0.05 + rng() * 0.05,
  };
  if (f === "splitFairway" || (f === "classic" && length > 330 && rng() < 0.2)) {
    const mid = lerp(0.46, 0.56, rng()) * length;
    const long = 55 + rng() * 25;
    F.split = { from: mid - long, to: Math.min(green - 30, mid + long), half: 10 + rng() * 4 };
    F.sway = Math.min(F.sway, 3);
  }
  if (f === "steppingStones") {
    const n = length > 430 ? 3 : 2;
    F.gaps = Array.from({ length: n }, (_, k) => {
      const at = lerp(0.24, 0.84, (k + 0.3 + rng() * 0.4) / n) * length;
      const half = 14 + rng() * 7;
      return [at - half, at + half] as [number, number];
    });
  }
  return F;
}
