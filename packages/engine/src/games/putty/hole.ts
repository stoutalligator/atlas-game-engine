// Putty's daily hole: a par 3, 4 or 5 at real golf scale (about 140 m to
// 555 m), played with a bag of nine items. Tee at the origin, the hole running
// up +y: a mown fairway along a centre line (straight, or a dogleg), rough
// either side out to the out-of-bounds line, trees, sand and water, and a
// pitched green whose slopes roll a croquet ball or a soccer ball. Each hole
// has a feature that gives it its character: an island green, a valley, a
// green up on a plateau, the sea (or a big lake) along one side, a canyon's
// floor between rock walls, and now and then something rarer: a crater with
// lava in it, or a causeway with water on both sides.

import { type Rng, mulberry32 } from "../../core/rng.js";
import {
  type DayLook,
  type DecorKind,
  THEMES,
  type ThemeId,
  type WeatherId,
  type Wind,
  pickLook,
  pickWeather,
} from "./themes.js";

export interface Vec2 {
  x: number;
  y: number;
}

/** Something scenic drawn around the hole: trees outside the boundary, bushes, rocks. */
export interface Decor {
  kind: DecorKind;
  x: number;
  y: number;
  /** Size multiplier. */
  s: number;
  /** Colour variant. */
  v: number;
  /** Height of the ground it stands on (set once the terrain is made). */
  z?: number;
}

/** A tree in play: it blocks anything in the air or on the ground. */
export interface Tree extends Decor {
  kind: "tree" | "pine" | "palm";
}

/** An ellipse on the ground. */
export interface Patch {
  x: number;
  y: number;
  rx: number;
  ry: number;
  rot: number;
  /** Water: the level of its surface. */
  z?: number;
  /** Water: dry land standing in it (an island). */
  isle?: Patch;
}

/** A bump on the green. */
export interface Bump {
  x: number;
  y: number;
  r: number;
  h: number;
}

export interface Green extends Patch {
  /** Downhill direction of the main tilt, and its grade (rise over run). */
  tiltDir: number;
  grade: number;
  /** A tier: the green steps up by `rise` across a line `at` metres along `dir` from its centre. */
  tier: { dir: number; at: number; rise: number } | null;
  bumps: Bump[];
}

/** The lie of the land: rolling hills, a tilt from tee to green, banks along the boundary. */
export interface Terrain {
  hills: Bump[];
  /** Rise per metre in x and y (the whole hole runs up or down hill). */
  tiltX: number;
  tiltY: number;
  /** How high the ground banks up past the boundary, metres. */
  bank: number;
  /** Ground levels the tee and the green are cut at. */
  zTee: number;
  zGreen: number;
  /** How high the rough climbs either side of the fairway (a valley), metres. */
  valley: number;
  /** How far past the green's edge the ground lies dead level, metres. */
  greenFlat: number;
  /** Landforms laid on top of the levelled land: a raised tee, a plateau, a bowl's rim. */
  forms: Landform[];
  /**
   * Rock walls this high just past the boundary, closing behind the tee and
   * past the green too: the hole lies on a canyon's (or a crater's) floor.
   */
  wall: number;
}

/**
 * Open water along one side of the hole (or both): a sea or a big lake. Its shore runs
 * with the hole, `at` metres out from the centre line (wandering a little, and
 * closing in by the green), the land dropping to it over a bluff.
 */
export interface Sea {
  /** Which side: 1 left of the line looking from the tee, -1 right, 0 both (a causeway). */
  side: 1 | -1 | 0;
  at: number;
  /** Where the shore closes in round the green, and how far out it comes there. */
  greenS: number;
  greenAt: number;
  wobble: number;
  /** Level of the water. */
  z: number;
}

/**
 * A mesa: flat on top out to `r`, falling away over `w` either side of it.
 * A ring: a ridge `w` wide whose crest runs round a circle of radius `r`.
 */
export interface Landform {
  kind: "mesa" | "ring";
  x: number;
  y: number;
  r: number;
  w: number;
  h: number;
}

/** What gives a hole its character. */
export type HoleFeature =
  | "classic"
  | "island"
  | "valley"
  | "plateau"
  | "punchbowl"
  | "highTee"
  | "lakeCarry"
  | "lakeDogleg"
  | "sBend"
  | "chute"
  | "links"
  | "coast"
  | "canyon"
  | "volcano"
  | "causeway";

export interface FeatureSpec {
  name: string;
  pars: number[];
  /** Turns up now and then, not every week, and always at the weekend. */
  rare?: boolean;
  /** Played in this park whatever the day's park would have been. */
  theme?: ThemeId;
}

export const FEATURES: Record<HoleFeature, FeatureSpec> = {
  classic: { name: "Parkland", pars: [3, 4, 5] },
  island: { name: "Island Green", pars: [3, 4] },
  valley: { name: "The Valley", pars: [3, 4, 5] },
  plateau: { name: "Plateau Green", pars: [3, 4, 5] },
  punchbowl: { name: "Punchbowl", pars: [3, 4, 5] },
  highTee: { name: "High Tee", pars: [3, 4, 5] },
  lakeCarry: { name: "Lake Carry", pars: [3, 4] },
  lakeDogleg: { name: "Lakeside Dogleg", pars: [4, 5] },
  sBend: { name: "S-Bend", pars: [5] },
  chute: { name: "Tree Chute", pars: [3, 4, 5] },
  links: { name: "Links", pars: [3, 4, 5] },
  coast: { name: "Coastline", pars: [3, 4, 5] },
  canyon: { name: "Canyon Floor", pars: [3, 4, 5] },
  volcano: { name: "Volcano Crater", pars: [4, 5], rare: true, theme: "volcano" },
  causeway: { name: "The Causeway", pars: [4, 5], rare: true },
};

/** A hole's name: a coastline in a park without a sea is on a lake. */
export function featureName(h: Pick<GolfHole, "feature" | "theme">): string {
  if (h.feature === "coast") return h.theme === "seaside" ? "Ocean Cliffs" : "Lakeshore";
  return FEATURES[h.feature].name;
}

export interface GolfHole {
  seed: number;
  /** 0 = Monday (open) … 6 = Sunday (tight). */
  level: number;
  par: number;
  feature: HoleFeature;
  tee: Vec2;
  pin: Vec2;
  /** Centre line from the tee to the pin. */
  line: Vec2[];
  /** Total length of the centre line, metres. */
  length: number;
  /** Where the mown fairway starts along the line. */
  fairwayFrom: number;
  /** Half width of the fairway (it wobbles a little either side of this). */
  fairwayHalf: number;
  /** Phase of the fairway's wobble. */
  wobble: number;
  /** Half width of the playing corridor: past this from the line is out of bounds. */
  corridor: number;
  green: Green;
  terrain: Terrain;
  sand: Patch[];
  water: Patch[];
  /** What the ponds hold: water, or on a volcano, lava. It plays the same. */
  liquid: "water" | "lava";
  sea: Sea | null;
  trees: Tree[];
  decor: Decor[];
  theme: ThemeId;
  weather: WeatherId;
  wind: Wind;
}

export type Lie = "tee" | "fairway" | "fringe" | "green" | "rough" | "sand" | "water" | "oob";

export const LIE_NAMES: Record<Lie, string> = {
  tee: "Tee",
  fairway: "Fairway",
  fringe: "Fringe",
  green: "Green",
  rough: "Rough",
  sand: "Sand",
  water: "Water",
  oob: "Out of bounds",
};

/** What a lie is called on this hole (its water may be lava). */
export const lieName = (h: Pick<GolfHole, "liquid">, lie: Lie): string =>
  lie === "water" && h.liquid === "lava" ? "Lava" : LIE_NAMES[lie];

/** Holed: at rest within this distance of the pin. */
export const HOLE_RADIUS = 1;
/** The cup itself, for a ball rolling over it slowly. */
export const CUP_RADIUS = 0.054;
/** Width of the fringe round the green. */
export const FRINGE = 1.8;
/** How far past the pin the hole stays in bounds. */
export const PAST_PIN = 38;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (t: number) => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};

// ── geometry ──────────────────────────────────────────────────────────────

/** Patch-local coordinates. */
function patchLocal(p: Patch, x: number, y: number): [number, number] {
  const c = Math.cos(p.rot);
  const s = Math.sin(p.rot);
  const dx = x - p.x;
  const dy = y - p.y;
  return [dx * c + dy * s, -dx * s + dy * c];
}

export const inPatch = (p: Patch, x: number, y: number, grow = 0): boolean => {
  const [u, v] = patchLocal(p, x, y);
  return (u / (p.rx + grow)) ** 2 + (v / (p.ry + grow)) ** 2 <= 1;
};

/** Normalised ellipse radius: 1 on the patch's edge. */
export const patchRadius = (p: Patch, x: number, y: number, grow = 0): number => {
  const [u, v] = patchLocal(p, x, y);
  return Math.hypot(u / (p.rx + grow), v / (p.ry + grow));
};

/** Where a point sits against the centre line: distance along it and signed offset (left positive). */
export function alongLine(
  h: Pick<GolfHole, "line">,
  x: number,
  y: number,
): { s: number; d: number } {
  const L = h.line;
  let best = { s: 0, d: Number.POSITIVE_INFINITY, ad: Number.POSITIVE_INFINITY };
  let s0 = 0;
  for (let i = 0; i + 1 < L.length; i++) {
    const a = L[i];
    const b = L[i + 1];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const len = Math.hypot(ex, ey) || 1;
    // The first and last segments run on past their ends.
    let t = ((x - a.x) * ex + (y - a.y) * ey) / (len * len);
    if (i > 0) t = Math.max(0, t);
    if (i + 2 < L.length) t = Math.min(1, t);
    const px = a.x + ex * t;
    const py = a.y + ey * t;
    const side = (ex * (y - a.y) - ey * (x - a.x)) / len;
    const ad = Math.hypot(x - px, y - py);
    if (ad < best.ad) best = { s: s0 + t * len, d: side, ad };
    s0 += len;
  }
  return { s: best.s, d: best.d };
}

/** A point on the centre line, and the line's heading there. */
export function pointAlong(h: Pick<GolfHole, "line">, s: number): { p: Vec2; a: number } {
  const L = h.line;
  let rest = s;
  for (let i = 0; i + 1 < L.length; i++) {
    const a = L[i];
    const b = L[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const last = i + 2 === L.length;
    if (rest <= len || last) {
      const t = rest / len;
      return {
        p: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
        a: Math.atan2(b.y - a.y, b.x - a.x),
      };
    }
    rest -= len;
  }
  return { p: L[0], a: Math.PI / 2 };
}

/** The fairway's half width at a distance along the line. */
export const fairwayHalfAt = (h: GolfHole, s: number) =>
  h.fairwayHalf * (1 + 0.14 * Math.sin(s / 31 + h.wobble) + 0.06 * Math.sin(s / 13 + h.wobble * 2));

export function inBounds(h: GolfHole, x: number, y: number): boolean {
  const { s, d } = alongLine(h, x, y);
  if (s < -18 || s > h.length + PAST_PIN) return false;
  return Math.abs(d) <= h.corridor;
}

export const inTeeBox = (h: GolfHole, x: number, y: number) =>
  Math.abs(x - h.tee.x) < 4 && y - h.tee.y > -4 && y - h.tee.y < 6;

/** In a pond (and not on an island in it). */
export const inWater = (w: Patch, x: number, y: number, grow = 0): boolean =>
  inPatch(w, x, y, grow) && !(w.isle && inPatch(w.isle, x, y, 1 - grow));

/** What the ground is at a point. */
export function lieAt(h: GolfHole, x: number, y: number): Lie {
  for (const w of h.water) if (inWater(w, x, y)) return "water";
  // One look along the line serves both the bounds and the fairway.
  const { s, d } = alongLine(h, x, y);
  const past = pastShore(h, s, d);
  if (past > 0) return "water";
  if (s < -18 || s > h.length + PAST_PIN || Math.abs(d) > h.corridor) return "oob";
  for (const p of h.sand) if (inPatch(p, x, y)) return "sand";
  const g = patchRadius(h.green, x, y);
  if (g <= 1) return "green";
  if (inPatch(h.green, x, y, FRINGE)) return "fringe";
  if (inTeeBox(h, x, y)) return "tee";
  if (s >= h.fairwayFrom && s <= h.length && Math.abs(d) <= fairwayHalfAt(h, s)) {
    // The mowing stops short of the bluff above the water.
    if (past <= -BLUFF - 2) return "fairway";
  }
  return "rough";
}

/** How wide the bluff is that the land falls to the sea over, metres. */
export const BLUFF = 7;

/** Whether the sea lies on this side of the line (1 left, -1 right). */
export const seaOn = (sea: Sea | null, side: 1 | -1): sea is Sea =>
  sea !== null && (sea.side === 0 || sea.side === side);

/** How far out from the centre line the shore is at a distance along it, on a side the sea is on. */
export function shoreAt(h: Pick<GolfHole, "sea">, s: number, side: 1 | -1 = 1): number {
  const sea = h.sea;
  if (!sea) return Number.POSITIVE_INFINITY;
  // Each shore of a causeway wanders on its own.
  const w = sea.wobble + (side < 0 ? 2.3 : 0);
  const wander = 1 + 0.12 * Math.sin(s / 47 + w) + 0.07 * Math.sin(s / 19 + w * 2);
  const near = 1 - smooth(Math.abs(s - sea.greenS) / 70);
  return lerp(sea.at * wander, sea.greenAt, near);
}

/**
 * How far past the shore a point is (s along the line, d off it): positive in
 * the water, negative on land; -Infinity on a side with no sea.
 */
export function pastShore(h: Pick<GolfHole, "sea">, s: number, d: number): number {
  const side = d >= 0 ? 1 : -1;
  if (!seaOn(h.sea, side)) return Number.NEGATIVE_INFINITY;
  return side * d - shoreAt(h, s, side);
}

/** Lies looked up on a fine grid, for drawing (play always uses `lieAt`). */
const LIE_STEP = 0.5;
const LIES: Lie[] = ["tee", "fairway", "rough", "sand", "green", "fringe", "water", "oob"];
const lieGrids = new WeakMap<GolfHole, Map<number, number>>();
export function lieNear(h: GolfHole, x: number, y: number): Lie {
  let m = lieGrids.get(h);
  if (!m) {
    m = new Map();
    lieGrids.set(h, m);
  }
  const i = Math.round(x / LIE_STEP);
  const j = Math.round(y / LIE_STEP);
  const key = i * 65536 + j;
  let v = m.get(key);
  if (v === undefined) {
    v = LIES.indexOf(lieAt(h, i * LIE_STEP, j * LIE_STEP));
    m.set(key, v);
  }
  return LIES[v];
}

// ── the green's surface ───────────────────────────────────────────────────

/** How far out the green's slopes blend away to flat ground, metres. */
const GREEN_BLEND = 5;

function greenRaw(g: Green, x: number, y: number): number {
  let z =
    -g.grade * ((x - g.x) * Math.cos(g.tiltDir) + (y - g.y) * Math.sin(g.tiltDir)) +
    Math.max(g.rx, g.ry) * g.grade;
  if (g.tier) {
    const along = (x - g.x) * Math.cos(g.tier.dir) + (y - g.y) * Math.sin(g.tier.dir);
    z += g.tier.rise * smooth((along - g.tier.at) / 2.6 + 0.5);
  }
  for (const b of g.bumps) {
    const d = Math.hypot(x - b.x, y - b.y);
    if (d < b.r) z += (b.h * (1 + Math.cos((Math.PI * d) / b.r))) / 2;
  }
  return z;
}

// ── the land ──────────────────────────────────────────────────────────────

/** How far out the tee and green are levelled into the hills, metres. */
const TEE_FLAT = 10;
const TEE_FADE = 26;
const GREEN_FADE = 34;

/** The rolling land before anything is cut into it, levelled at the tee and the green. */
function landRaw(h: GolfHole, x: number, y: number): number {
  const T = h.terrain;
  let z = T.tiltX * x + T.tiltY * y;
  for (const b of T.hills) {
    const d = Math.hypot(x - b.x, y - b.y);
    if (d < b.r) z += (b.h * (1 + Math.cos((Math.PI * d) / b.r))) / 2;
  }
  // Banks rising past the boundary, so the hole sits in its own valley
  // (not on the side running down to the sea).
  const { s, d } = alongLine(h, x, y);
  if (!seaOn(h.sea, d >= 0 ? 1 : -1)) z += T.bank * smooth((Math.abs(d) - h.corridor + 8) / 40);
  // A valley: the rough climbs away from the fairway on both sides.
  if (T.valley)
    z += T.valley * smooth((Math.abs(d) - h.fairwayHalf) / (h.corridor - h.fairwayHalf + 10));
  // Level the tee and the green, fading back into the hills around them.
  const dt = Math.hypot(x - h.tee.x, y - h.tee.y);
  const wt = 1 - smooth((dt - TEE_FLAT) / TEE_FADE);
  z += (T.zTee - z) * wt;
  const g = h.green;
  const rg = (patchRadius(g, x, y) - 1) * Math.min(g.rx, g.ry);
  const wg = 1 - smooth((rg - T.greenFlat) / GREEN_FADE);
  z += (T.zGreen - z) * wg;
  z += formsAt(T.forms, x, y);
  if (T.wall) {
    // Canyon walls in two steps, past the boundary and round both ends.
    const out = Math.max(Math.abs(d) - h.corridor, -s - 24, s - h.length - PAST_PIN - 6);
    z += T.wall * (0.55 * smooth((out + 1) / 7) + 0.45 * smooth((out - 12) / 8));
  }
  const sea = h.sea;
  if (sea) {
    // The land falls over a bluff to the water's edge, then the bed shelves away.
    const e = pastShore(h, s, d);
    if (e > -BLUFF) {
      const bed = sea.z + 0.1 - 2.5 * smooth(e / 18);
      z = e < 0 ? bed + (z - bed) * (1 - smooth((e + BLUFF) / BLUFF)) : bed;
    }
  }
  return z;
}

function formsAt(forms: Landform[], x: number, y: number): number {
  let z = 0;
  for (const f of forms) {
    const d = Math.hypot(x - f.x, y - f.y);
    if (f.kind === "mesa") z += f.h * smooth((f.r - d) / f.w + 0.5);
    else if (Math.abs(d - f.r) < f.w) z += (f.h * (1 + Math.cos((Math.PI * (d - f.r)) / f.w))) / 2;
  }
  return z;
}

/** The land sampled on a 2 m grid (it's smooth at that scale), built once per hole. */
interface LandGrid {
  x0: number;
  y0: number;
  nx: number;
  ny: number;
  data: Float32Array;
}
const LAND_STEP = 2;
const lands = new WeakMap<GolfHole, LandGrid>();

function landGrid(h: GolfHole): LandGrid {
  const hit = lands.get(h);
  if (hit) return hit;
  const pad = h.corridor + 90;
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  const end = pointAlong(h, h.length + PAST_PIN + 10).p;
  for (const p of [...h.line, end]) {
    x0 = Math.min(x0, p.x - pad);
    y0 = Math.min(y0, p.y - pad);
    x1 = Math.max(x1, p.x + pad);
    y1 = Math.max(y1, p.y + pad);
  }
  const nx = Math.ceil((x1 - x0) / LAND_STEP) + 1;
  const ny = Math.ceil((y1 - y0) / LAND_STEP) + 1;
  const data = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++)
      data[j * nx + i] = landRaw(h, x0 + i * LAND_STEP, y0 + j * LAND_STEP);
  const grid = { x0, y0, nx, ny, data };
  lands.set(h, grid);
  return grid;
}

/** The land's height at a point (smoothly interpolated from the grid). */
export function landZ(h: GolfHole, x: number, y: number): number {
  const L = landGrid(h);
  const fx = clamp((x - L.x0) / LAND_STEP, 0, L.nx - 1.001);
  const fy = clamp((y - L.y0) / LAND_STEP, 0, L.ny - 1.001);
  const i = Math.floor(fx);
  const j = Math.floor(fy);
  const u = fx - i;
  const v = fy - j;
  const k = j * L.nx + i;
  const d = L.data;
  return (
    (d[k] * (1 - u) + d[k + 1] * u) * (1 - v) + (d[k + L.nx] * (1 - u) + d[k + L.nx + 1] * u) * v
  );
}

/** How far a pond's banks slope down to the water, metres. */
const WATER_BANK = 4;
/** How far an island's bank slopes down into the water, metres. */
const ISLE_BANK = 3;

/**
 * Ground height at a point: the rolling land, the green's own tilt, tier and
 * bumps, bunkers dug a little in, and ponds sunk below their banks.
 */
export function groundZ(h: GolfHole, x: number, y: number): number {
  let z = landZ(h, x, y);
  const g = h.green;
  const r = patchRadius(g, x, y);
  const outer = 1 + GREEN_BLEND / Math.min(g.rx, g.ry);
  if (r < outer) z += greenRaw(g, x, y) * (1 - smooth((r - 1) / (outer - 1)));
  for (const s of h.sand) {
    const rs = patchRadius(s, x, y);
    if (rs < 1) z -= 0.35 * (1 - rs * rs);
  }
  for (const w of h.water) {
    if (w.z === undefined) continue;
    const rw = patchRadius(w, x, y);
    const out = 1 + WATER_BANK / Math.min(w.rx, w.ry);
    if (rw >= out) continue;
    // The shore sits just above the surface and the bed drops away under it.
    const zw =
      rw < 1
        ? w.z - 0.2 - 0.8 * (1 - rw)
        : w.z + 0.04 + (z - w.z - 0.04) * smooth((rw - 1) / (out - 1));
    // An island rises out of it, its bank sloping down into the water.
    const dry = w.isle
      ? 1 - smooth((patchRadius(w.isle, x, y) - 1) / (ISLE_BANK / Math.min(w.isle.rx, w.isle.ry)))
      : 0;
    z = zw + (z - zw) * dry;
  }
  return z;
}

/** Ground height and its slope (dz/dx, dz/dy). */
export function groundAt(h: GolfHole, x: number, y: number): [number, number, number] {
  const e = 0.25;
  return [
    groundZ(h, x, y),
    (groundZ(h, x + e, y) - groundZ(h, x - e, y)) / (2 * e),
    (groundZ(h, x, y + e) - groundZ(h, x, y - e)) / (2 * e),
  ];
}

// ── trees ─────────────────────────────────────────────────────────────────

/** A tree's solid parts: trunk radius, and the canopy as a cylinder between two heights. */
export function treeShape(t: Tree): { trunk: number; canopy: number; low: number; top: number } {
  const s = t.s;
  if (t.kind === "pine") return { trunk: 0.07 * s, canopy: 0.5 * s, low: 0.3 * s, top: 2.1 * s };
  if (t.kind === "palm") return { trunk: 0.07 * s, canopy: 0.7 * s, low: 1.6 * s, top: 2.1 * s };
  return { trunk: 0.08 * s, canopy: 0.8 * s, low: 0.75 * s, top: 2.15 * s };
}

export interface TreeHit {
  tree: Tree;
  kind: "canopy" | "trunk";
  /** Outward normal from the trunk. */
  nx: number;
  ny: number;
}

const GRID = 16;
const grids = new WeakMap<GolfHole, Map<number, Tree[]>>();
const cellKey = (i: number, j: number) => (i + 2048) * 4096 + (j + 2048);

function treeGrid(h: GolfHole): Map<number, Tree[]> {
  const hit = grids.get(h);
  if (hit) return hit;
  const m = new Map<number, Tree[]>();
  for (const t of h.trees) {
    const reach = treeShape(t).canopy + 0.5;
    for (let i = Math.floor((t.x - reach) / GRID); i <= Math.floor((t.x + reach) / GRID); i++)
      for (let j = Math.floor((t.y - reach) / GRID); j <= Math.floor((t.y + reach) / GRID); j++) {
        const k = cellKey(i, j);
        const list = m.get(k);
        if (list) list.push(t);
        else m.set(k, [t]);
      }
  }
  grids.set(h, m);
  return m;
}

/** What a body of radius r at (x, y, z) hits among the trees, if anything. */
export function treeAt(h: GolfHole, x: number, y: number, z: number, r: number): TreeHit | null {
  const list = treeGrid(h).get(cellKey(Math.floor(x / GRID), Math.floor(y / GRID)));
  if (!list) return null;
  for (const t of list) {
    const dx = x - t.x;
    const dy = y - t.y;
    const d = Math.hypot(dx, dy);
    const sh = treeShape(t);
    const nx = d > 1e-6 ? dx / d : 1;
    const ny = d > 1e-6 ? dy / d : 0;
    const zt = z - (t.z ?? 0);
    if (zt < sh.top && d < sh.trunk + r) return { tree: t, kind: "trunk", nx, ny };
    if (zt > sh.low && zt < sh.top && d < sh.canopy) return { tree: t, kind: "canopy", nx, ny };
  }
  return null;
}

// ── generation ────────────────────────────────────────────────────────────

export interface HoleOptions {
  level: number;
  look?: DayLook;
  /** 3, 4 or 5 (5 if not given). */
  par?: number;
  feature?: HoleFeature;
}

/** Hole lengths by par: Monday's the short end, Sunday's the long end, plus up to `spread`. */
const LENGTHS: Record<number, { min: number; max: number; spread: number }> = {
  3: { min: 140, max: 165, spread: 35 },
  4: { min: 300, max: 340, spread: 55 },
  5: { min: 470, max: 505, spread: 50 },
};

export function generateHole(
  seed: number,
  { level, look: day, par: parIn, feature: featureIn }: HoleOptions,
): GolfHole {
  const rng = mulberry32(seed);
  for (let k = 0; k < 4; k++) rng();
  const look0 = pickLook(rng, level, day);
  const lv = level / 6;
  const par = parIn === 3 || parIn === 4 ? parIn : 5;
  const feature: HoleFeature =
    featureIn && FEATURES[featureIn].pars.includes(par) ? featureIn : "classic";
  // A volcano is played in its own park, whatever the day's would have been.
  const special = FEATURES[feature].theme;
  const look =
    special && look0.theme !== special
      ? { ...look0, theme: special, weather: pickWeather(special, 0.5) }
      : look0;
  const is = (...fs: HoleFeature[]) => fs.includes(feature);

  // Length and shape: short and straight early in the week, long with doglegs later.
  const L = LENGTHS[par];
  const length = Math.round(lerp(L.min, L.max, lv) + rng() * L.spread);
  let doglegs = 0;
  if (is("sBend")) doglegs = 2;
  else if (is("lakeDogleg")) doglegs = 1;
  else if (par === 4 && !is("island", "lakeCarry", "chute"))
    doglegs = level >= 1 && rng() < 0.3 + lv * 0.5 ? 1 : 0;
  else if (par === 5 && !is("lakeCarry", "chute"))
    doglegs = level >= 2 && rng() < 0.35 + lv * 0.55 ? (level >= 5 && rng() < 0.45 ? 2 : 1) : 0;
  const line: Vec2[] = [{ x: 0, y: 0 }];
  let heading = Math.PI / 2;
  if (doglegs === 0) {
    heading += (rng() - 0.5) * 0.12;
    line.push({ x: Math.cos(heading) * length, y: Math.sin(heading) * length });
  } else {
    // Corners where a long first shot would come down.
    const at =
      doglegs === 2
        ? [0.4 + rng() * 0.06, 0.68 + rng() * 0.06]
        : par === 4
          ? [0.56 + rng() * 0.1]
          : [0.5 + rng() * 0.12];
    let s0 = 0;
    let p = line[0];
    let side = rng() < 0.5 ? -1 : 1;
    for (const f of at) {
      const seg = f * length - s0;
      p = { x: p.x + Math.cos(heading) * seg, y: p.y + Math.sin(heading) * seg };
      line.push(p);
      s0 = f * length;
      const turn = is("lakeDogleg")
        ? 0.6 + rng() * 0.25
        : is("sBend")
          ? 0.42 + rng() * 0.12
          : 0.32 + rng() * (0.18 + lv * 0.2);
      heading += side * turn;
      if (is("sBend") || (doglegs === 2 && rng() < 0.6)) side = -side;
    }
    const seg = length - s0;
    line.push({ x: p.x + Math.cos(heading) * seg, y: p.y + Math.sin(heading) * seg });
  }
  const pin0 = line[line.length - 1];
  const endHeading = heading;
  // Dogleg corners as they were laid out (the line itself is rounded below).
  const corners = line.slice(1, -1).map((c, i) => ({ c, prev: line[i], next: line[i + 2] }));
  const rounded = roundCorners(line, 150);

  let fairwayHalf = lerp(22, 13, lv) + rng() * 3;
  if (is("chute")) fairwayHalf *= 0.8;
  if (is("links")) fairwayHalf *= 1.15;
  const walled = is("canyon", "volcano");
  const corridor = is("chute")
    ? fairwayHalf + 13 + rng() * 4
    : walled
      ? fairwayHalf + 15 + rng() * 6
      : fairwayHalf + lerp(38, 22, lv) + rng() * 6;

  // The green: an ellipse round the end of the line, smaller later in the week.
  const gr = lerp(17, 10.5, lv) + rng() * 2.5 + (is("island") ? 3 : 0);
  const green: Green = {
    x: pin0.x,
    y: pin0.y,
    rx: gr * (0.85 + rng() * 0.3),
    ry: gr * (0.7 + rng() * 0.25),
    rot: endHeading + (rng() - 0.5) * 0.8,
    tiltDir: rng() * Math.PI * 2,
    grade: lerp(0.008, 0.02, lv) + rng() * 0.008,
    tier: null,
    bumps: [],
  };
  if (level >= 1 && rng() < 0.3 + lv * 0.5) {
    green.tier = {
      dir: endHeading + (rng() < 0.7 ? 0 : ((rng() < 0.5 ? -1 : 1) * Math.PI) / 2),
      at: (rng() - 0.5) * gr * 0.5,
      rise: (rng() < 0.5 ? -1 : 1) * (0.22 + rng() * 0.2 + lv * 0.12),
    };
  }
  const nb = Math.floor(rng() * (1 + level * 0.5));
  for (let k = 0; k < nb; k++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * gr * 0.6;
    green.bumps.push({
      x: green.x + Math.cos(a) * r,
      y: green.y + Math.sin(a) * r,
      r: 3 + rng() * 3,
      h: (rng() < 0.65 ? 1 : -1) * (0.08 + rng() * 0.12),
    });
  }
  // The pin sits off the middle, somewhere that isn't on a slope's lip.
  let pin = pin0;
  for (let k = 0; k < 20; k++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * 0.55;
    const u = Math.cos(a) * r * green.rx;
    const v = Math.sin(a) * r * green.ry;
    const cand = {
      x: green.x + u * Math.cos(green.rot) - v * Math.sin(green.rot),
      y: green.y + u * Math.sin(green.rot) + v * Math.cos(green.rot),
    };
    const flatEnough = () => {
      const e = 0.4;
      const z = (px: number, py: number) => greenRaw(green, px, py);
      const gx = (z(cand.x + e, cand.y) - z(cand.x - e, cand.y)) / (2 * e);
      const gy = (z(cand.x, cand.y + e) - z(cand.x, cand.y - e)) / (2 * e);
      return Math.hypot(gx, gy) < 0.035;
    };
    if (flatEnough()) {
      pin = cand;
      break;
    }
  }

  const hole: GolfHole = {
    seed,
    level,
    par,
    feature,
    tee: { x: 0, y: 0 },
    pin,
    line: [...rounded.slice(0, -1), pin],
    length: 0,
    // A par 3 is rough until the approach; longer holes are mown from not far off the tee.
    fairwayFrom: par === 3 ? length * 0.55 : lerp(18, 45, lv) + rng() * 10,
    fairwayHalf,
    wobble: rng() * Math.PI * 2,
    corridor,
    green,
    terrain: {
      hills: [],
      tiltX: 0,
      tiltY: 0,
      bank: 0,
      zTee: 0,
      zGreen: 0,
      valley: 0,
      greenFlat: 0,
      forms: [],
      wall: 0,
    },
    sand: [],
    water: [],
    liquid: is("volcano") ? "lava" : "water",
    sea: null,
    trees: [],
    decor: [],
    theme: look.theme,
    weather: look.weather,
    // The trees either side of a chute shelter it from most of the wind.
    wind: is("chute") ? { ...look.wind, speed: Math.min(look.wind.speed, 3) } : look.wind,
  };
  hole.length = alongLine(hole, pin.x, pin.y).s;
  const scale = hole.length / 500;

  const clearOfTeeAndGreen = (x: number, y: number, r: number) =>
    Math.hypot(x - hole.tee.x, y - hole.tee.y) > r + 12 && patchRadius(green, x, y, r + 3) > 1;
  const sideOffset = (s: number, d: number): Vec2 => {
    const { p, a } = pointAlong(hole, s);
    return { x: p.x - Math.sin(a) * d, y: p.y + Math.cos(a) * d };
  };
  const greenFront = alongLine(hole, green.x, green.y).s - Math.max(green.rx, green.ry) - FRINGE;
  // Water across the hole runs out past the boundary, or in a canyon, to the walls' feet.
  const across = walled ? corridor - 1 : corridor + 8;
  /** A pond kept clear of a canyon's walls. */
  const clearOfWalls = (w: Patch) =>
    !walled ||
    Array.from({ length: 16 }, (_, k) => (k / 16) * Math.PI * 2).every((t) => {
      const u = Math.cos(t) * w.rx;
      const v = Math.sin(t) * w.ry;
      const x = w.x + u * Math.cos(w.rot) - v * Math.sin(w.rot);
      const y = w.y + u * Math.sin(w.rot) + v * Math.cos(w.rot);
      return Math.abs(alongLine(hole, x, y).d) < corridor - 2;
    });

  // Water. The feature's own first, then the usual: a pond off to one side
  // early in the week; later a creek across the fairway, or a pond by the green.
  let isle: Patch | null = null;
  if (is("island")) {
    const rim = FRINGE + 2.5;
    isle = { x: green.x, y: green.y, rx: green.rx + rim, ry: green.ry + rim, rot: green.rot };
    hole.water.push({
      x: green.x,
      y: green.y,
      rx: isle.rx + 11 + rng() * 6,
      ry: isle.ry + 10 + rng() * 6,
      rot: green.rot,
      isle,
    });
  } else if (is("lakeCarry")) {
    const s0 = Math.max(35, greenFront - (par === 3 ? 95 : 70) - rng() * 15);
    const s1 = greenFront - 5 - rng() * 6;
    const { p, a } = pointAlong(hole, (s0 + s1) / 2);
    hole.water.push({
      x: p.x,
      y: p.y,
      rx: corridor + 6,
      ry: (s1 - s0) / 2,
      rot: a + Math.PI / 2,
    });
  } else if (is("coast", "causeway")) {
    // The sea (or a big lake) all along one side, closing in round the green;
    // or on both sides, the hole running out along a spit of land.
    const side = is("causeway") ? 0 : rng() < 0.5 ? -1 : 1;
    hole.sea = {
      side,
      at: is("causeway")
        ? fairwayHalf * 0.6 + BLUFF + 3 + rng() * 5
        : Math.min(corridor - 2, fairwayHalf * 0.7 + BLUFF + 4 + rng() * 10),
      greenS: alongLine(hole, green.x, green.y).s,
      greenAt: Math.max(green.rx, green.ry) + FRINGE + BLUFF + 3 + rng() * 4,
      wobble: rng() * Math.PI * 2,
      z: 0,
    };
  } else if (is("volcano")) {
    // A lava flow across the hole, and a pool bubbling beside the fairway.
    const s = lerp(0.42, 0.62, rng()) * hole.length;
    const { p, a } = pointAlong(hole, s);
    hole.water.push({
      x: p.x,
      y: p.y,
      rx: across,
      ry: 6 + rng() * 6,
      rot: a + Math.PI / 2 + (rng() - 0.5) * 0.4,
    });
    const sp = lerp(0.2, 0.85, rng()) * hole.length;
    const c = sideOffset(sp, (rng() < 0.5 ? -1 : 1) * (fairwayHalf + 4 + rng() * 6));
    const pool: Patch = {
      x: c.x,
      y: c.y,
      rx: 10 + rng() * 8,
      ry: 6 + rng() * 5,
      rot: rng() * Math.PI,
    };
    if (
      clearOfTeeAndGreen(pool.x, pool.y, Math.max(pool.rx, pool.ry)) &&
      clearOfWalls(pool) &&
      Math.abs(sp - s) > pool.rx + 20
    )
      hole.water.push(pool);
  } else if (is("lakeDogleg") && corners.length) {
    const { c: corner, prev, next } = corners[0];
    const a0 = Math.atan2(corner.y - prev.y, corner.x - prev.x);
    const a1 = Math.atan2(next.y - corner.y, next.x - corner.x);
    const inside = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0)) > 0 ? 1 : -1;
    const sc = alongLine(hole, corner.x, corner.y).s;
    const c = sideOffset(sc - 10, inside * (fairwayHalf + 24 + rng() * 8));
    hole.water.push({
      x: c.x,
      y: c.y,
      rx: 34 + rng() * 12,
      ry: 22 + rng() * 8,
      rot: (a0 + a1) / 2 + Math.PI / 2,
    });
  } else {
    const waterRoll = rng();
    if (par >= 4 && level >= 3 && waterRoll < 0.3 + lv * 0.45) {
      const s = lerp(0.52, 0.72, rng()) * hole.length;
      const { p, a } = pointAlong(hole, s);
      hole.water.push({
        x: p.x,
        y: p.y,
        rx: across,
        ry: 5 + rng() * 5,
        rot: a + Math.PI / 2 + (rng() - 0.5) * 0.35,
      });
    } else if (level >= 1 && waterRoll < 0.75 && !is("chute")) {
      const s = lerp(0.35, 0.8, rng()) * hole.length;
      const side = rng() < 0.5 ? -1 : 1;
      const c = sideOffset(s, side * (fairwayHalf + 6 + rng() * 10));
      const w: Patch = {
        x: c.x,
        y: c.y,
        rx: (14 + rng() * 14) * Math.min(1, scale + 0.3),
        ry: 8 + rng() * 8,
        rot: rng() * Math.PI,
      };
      if (clearOfTeeAndGreen(w.x, w.y, Math.max(w.rx, w.ry)) && clearOfWalls(w)) hole.water.push(w);
    }
  }
  if (level >= 4 && !is("island", "lakeCarry", "coast", "causeway") && rng() < 0.25 + lv * 0.3) {
    // A pond tucked against the green.
    const a = endHeading + (rng() < 0.5 ? -1 : 1) * (0.9 + rng() * 0.8);
    const r = Math.max(green.rx, green.ry) + 9;
    const pond: Patch = {
      x: green.x + Math.cos(a) * r,
      y: green.y + Math.sin(a) * r,
      rx: 9 + rng() * 5,
      ry: 6 + rng() * 3,
      rot: a + Math.PI / 2,
    };
    if (clearOfWalls(pond)) hole.water.push(pond);
  }
  makeTerrain(hole, mulberry32(seed ^ 0x5bd1e995));
  const sea = hole.sea;
  if (sea) {
    // The water lies a little below the lowest land along the top of the bluff.
    hole.sea = null;
    let low = Number.POSITIVE_INFINITY;
    for (let s = -30; s <= hole.length + PAST_PIN + 20; s += 6)
      for (const side of [1, -1] as const) {
        if (!seaOn(sea, side)) continue;
        const c = sideOffset(s, side * (shoreAt({ sea }, s, side) - BLUFF));
        low = Math.min(low, landRaw(hole, c.x, c.y));
      }
    // By the ocean it's cliffs; a lake has a low bank and a beach.
    sea.z = low - (look.theme === "seaside" ? 5 + rng() * 5 : 2.5);
    hole.sea = sea;
  }
  /** Within `grow` of the sea's bluff. */
  const bySea = (x: number, y: number, grow: number) => {
    if (!sea) return false;
    const { s, d } = alongLine(hole, x, y);
    return pastShore(hole, s, d) > -BLUFF - grow;
  };

  // Sand: fairway bunkers where long first shots land, and bunkers round the green.
  const wet = (b: Patch, grow: number) =>
    hole.water.some((w) => patchRadius(w, b.x, b.y, grow) < 1) ||
    bySea(b.x, b.y, Math.max(b.rx, b.ry) + 2);
  const fb = par === 3 ? 0 : 1 + Math.floor(rng() * (1 + level * 0.4));
  for (let k = 0; k < fb; k++) {
    const s = (lerp(0.42, 0.68, rng()) + (k ? 0.1 : 0)) * hole.length;
    const side = rng() < 0.5 ? -1 : 1;
    const c = sideOffset(s, side * fairwayHalfAt(hole, s) * (0.45 + rng() * 0.6));
    const b: Patch = {
      x: c.x,
      y: c.y,
      rx: 6 + rng() * 6,
      ry: 3.5 + rng() * 3,
      rot: rng() * Math.PI,
    };
    if (!wet(b, 8)) hole.sand.push(b);
  }
  if (is("links")) {
    // Pot bunkers scattered all the way up.
    const n = Math.round((7 + rng() * 6) * Math.max(0.6, scale));
    for (let k = 0; k < n; k++) {
      const s = lerp(0.22, 0.92, rng()) * hole.length;
      const c = sideOffset(s, (rng() - 0.5) * 2.4 * fairwayHalfAt(hole, s));
      const r = 2.2 + rng() * 1.6;
      const b: Patch = { x: c.x, y: c.y, rx: r, ry: r * (0.8 + rng() * 0.2), rot: rng() * Math.PI };
      if (
        !wet(b, 6) &&
        clearOfTeeAndGreen(b.x, b.y, 4) &&
        !hole.sand.some((o) => patchRadius(o, b.x, b.y, 3) < 1)
      )
        hole.sand.push(b);
    }
  }
  const gb = is("island") ? 0 : 1 + Math.floor(rng() * (1.5 + lv * 2));
  for (let k = 0; k < gb; k++) {
    const a = endHeading + Math.PI + (rng() - 0.5) * Math.PI * 1.6;
    const ux = Math.cos(a - green.rot);
    const uy = Math.sin(a - green.rot);
    const edge = 1 / Math.hypot(ux / green.rx, uy / green.ry);
    const r = edge + FRINGE + 2.5 + rng() * 1.5;
    const b: Patch = {
      x: green.x + Math.cos(a) * r,
      y: green.y + Math.sin(a) * r,
      rx: 4 + rng() * 4,
      ry: 2.2 + rng() * 1.2,
      rot: a + Math.PI / 2,
    };
    if (!wet(b, 5) && !hole.sand.some((o) => Math.hypot(o.x - b.x, o.y - b.y) < o.rx + b.rx))
      hole.sand.push(b);
  }

  // Trees: rows along the boundary, clumps in the rough, a corner to cut on a dogleg.
  const theme = THEMES[look.theme];
  const kinds = theme.decor
    .map(([k]) => k)
    .filter((k): k is Tree["kind"] => k === "tree" || k === "pine" || k === "palm");
  const treeKinds: Tree["kind"][] = kinds.length ? kinds : ["palm"];
  const plant = (x: number, y: number, s: number) => {
    if (!clearOfTeeAndGreen(x, y, s * 0.8)) return;
    if (hole.water.some((w) => inPatch(w, x, y, 2))) return;
    if (bySea(x, y, s * 0.6)) return;
    if (hole.sand.some((p) => inPatch(p, x, y, 1.5))) return;
    if (hole.trees.some((t) => Math.hypot(t.x - x, t.y - y) < (t.s + s) * 0.9)) return;
    hole.trees.push({
      kind: treeKinds[Math.floor(rng() * treeKinds.length)],
      x,
      y,
      s,
      v: Math.floor(rng() * 8),
    });
  };
  // Links land is open: only now and then a tree along the boundary.
  const rowGap = is("chute") ? 4 : is("links") ? 40 : is("volcano") ? 22 : 7;
  const rowJitter = is("chute") ? 4 : 9;
  for (const side of [-1, 1]) {
    for (let s = -10; s < hole.length + PAST_PIN; s += rowGap + rng() * rowJitter) {
      const off = side * (corridor - 2 - rng() * (is("chute") ? 4 : 9));
      const c = sideOffset(s, off);
      plant(c.x, c.y, 4 + rng() * 2.5);
    }
  }
  const clumps = is("chute", "links")
    ? 0
    : Math.round(
        (lerp(3, 10, lv) + rng() * 3) *
          Math.max(0.4, scale) *
          (is("valley", "canyon") ? 0.5 : is("volcano") ? 0.3 : 1),
      );
  for (let k = 0; k < clumps; k++) {
    const s = lerp(0.15, 0.9, rng()) * hole.length;
    const side = rng() < 0.5 ? -1 : 1;
    const half = fairwayHalfAt(hole, s);
    const d = side * lerp(half + 5, corridor - 6, rng());
    const n = 1 + Math.floor(rng() * 4);
    const c = sideOffset(s, d);
    for (let t = 0; t < n; t++)
      plant(c.x + (rng() - 0.5) * 16, c.y + (rng() - 0.5) * 16, 3.5 + rng() * 2.5);
  }
  for (const { c: corner, prev, next } of is("lakeDogleg") ? [] : corners) {
    // Inside of a dogleg corner: trees that stop the corner being cut.
    const a0 = Math.atan2(corner.y - prev.y, corner.x - prev.x);
    const a1 = Math.atan2(next.y - corner.y, next.x - corner.x);
    const turn = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
    const inside = turn > 0 ? 1 : -1;
    const sCorner = alongLine(hole, corner.x, corner.y).s;
    const n = Math.round(lerp(3, 8, lv));
    for (let k = 0; k < n; k++) {
      const s = sCorner - 50 + rng() * 45;
      const d = inside * (fairwayHalfAt(hole, s) + 4 + rng() * 14);
      const c = sideOffset(s, d);
      plant(c.x, c.y, 4 + rng() * 2.5);
    }
  }
  if (level >= 4 && par >= 4 && !is("links")) {
    // Now and then a lone tree standing in the fairway.
    const s = lerp(0.3, 0.75, rng()) * hole.length;
    const c = sideOffset(s, (rng() - 0.5) * fairwayHalf);
    if (rng() < 0.3 + lv * 0.3) plant(c.x, c.y, 4 + rng() * 2);
  }

  hole.decor = scenery(rng, hole, treeKinds);
  // Ponds lie level, just below the lowest point of their banks; an island
  // stands well clear of its water.
  for (const w of hole.water) {
    if (w.isle) {
      w.z = landZ(hole, green.x, green.y) - 0.7;
      continue;
    }
    let low = Number.POSITIVE_INFINITY;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const u = Math.cos(a) * w.rx;
      const v = Math.sin(a) * w.ry;
      low = Math.min(
        low,
        landZ(
          hole,
          w.x + u * Math.cos(w.rot) - v * Math.sin(w.rot),
          w.y + u * Math.sin(w.rot) + v * Math.cos(w.rot),
        ),
      );
    }
    w.z = low - 0.25;
  }
  for (const t of hole.trees) t.z = groundZ(hole, t.x, t.y);
  for (const d of hole.decor) d.z = groundZ(hole, d.x, d.y);
  return hole;
}

/** A polyline with its corners turned into arcs of radius up to R, as points every few metres. */
function roundCorners(pts: Vec2[], R: number): Vec2[] {
  if (pts.length < 3) return pts;
  const out: Vec2[] = [pts[0]];
  for (let i = 1; i + 1 < pts.length; i++) {
    const a = pts[i - 1];
    const c = pts[i];
    const b = pts[i + 1];
    const a0 = Math.atan2(c.y - a.y, c.x - a.x);
    const a1 = Math.atan2(b.y - c.y, b.x - c.x);
    const turn = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
    const room =
      0.45 * Math.min(Math.hypot(c.x - a.x, c.y - a.y), Math.hypot(b.x - c.x, b.y - c.y));
    const T = Math.min(R * Math.tan(Math.abs(turn) / 2), room);
    const n = Math.max(2, Math.ceil(Math.abs(turn) / 0.05));
    const start = { x: c.x - Math.cos(a0) * T, y: c.y - Math.sin(a0) * T };
    const r = T / Math.tan(Math.abs(turn) / 2 || 1e-6);
    // Centre of the arc, to the inside of the turn.
    const side = turn > 0 ? 1 : -1;
    const cx = start.x - Math.sin(a0) * r * side;
    const cy = start.y + Math.cos(a0) * r * side;
    const phi0 = Math.atan2(start.y - cy, start.x - cx);
    for (let k = 0; k <= n; k++) {
      const phi = phi0 + (turn * k) / n;
      out.push({ x: cx + Math.cos(phi) * r, y: cy + Math.sin(phi) * r });
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/**
 * Rolling land for the hole: a few broad mounds and hollows along it, the
 * whole thing tilted up or down hill, banks past the boundary, and the
 * feature's own landforms. Later in the week it gets lumpier. Its own random
 * stream, so the rest of the hole is unchanged by it.
 */
function makeTerrain(h: GolfHole, rng: Rng) {
  const lv = h.level / 6;
  const T = h.terrain;
  const f = h.feature;
  const links = f === "links";
  const n = Math.max(
    3,
    Math.round(
      (5 + Math.floor(rng() * 4) + lv * 5) * Math.max(0.5, h.length / 500) * (links ? 2 : 1),
    ),
  );
  for (let k = 0; k < n; k++) {
    const s = lerp(30, h.length + 20, (k + rng()) / n);
    const { p, a } = pointAlong(h, s);
    const off = (rng() - 0.5) * 2.2 * h.corridor;
    const r = links ? 22 + rng() * 22 : 40 + rng() * 50;
    const rise =
      (rng() < 0.62 ? 1 : -1) * (links ? 1.2 + rng() * 1.6 : 2 + rng() * 3.5) * lerp(0.8, 1.2, lv);
    T.hills.push({ x: p.x - Math.sin(a) * off, y: p.y + Math.cos(a) * off, r, h: rise });
  }
  // Up or down hill overall, by a few metres.
  let drop = (rng() - 0.5) * 2 * lerp(3, 8, lv) * Math.min(1, h.length / 400);
  if (f === "highTee" || f === "valley") drop = -Math.abs(drop) - 2;
  const dx = h.pin.x - h.tee.x;
  const dy = h.pin.y - h.tee.y;
  const len = Math.hypot(dx, dy) || 1;
  T.tiltX = (dx / len) * (drop / len);
  T.tiltY = (dy / len) * (drop / len);
  T.bank = 4 + rng() * 4;
  const g = h.green;
  const gr = Math.max(g.rx, g.ry) + FRINGE;
  if (f === "valley") {
    T.valley = 7 + rng() * 5;
    T.bank = 9 + rng() * 5;
  }
  if (f === "island") {
    // Dead level round the green, out past the water.
    const w = h.water[0];
    T.greenFlat = Math.max(w.rx, w.ry) - Math.min(g.rx, g.ry) + 8;
  }
  if (f === "plateau")
    T.forms.push({ kind: "mesa", x: g.x, y: g.y, r: gr + 7, w: 14, h: 3.5 + rng() * 2.5 });
  if (f === "punchbowl")
    T.forms.push({ kind: "ring", x: g.x, y: g.y, r: gr + 10, w: 10, h: 2.6 + rng() * 1.6 });
  if (f === "highTee")
    T.forms.push({ kind: "mesa", x: h.tee.x, y: h.tee.y, r: 26, w: 36, h: 7 + rng() * 5 });
  if (f === "canyon" || f === "volcano") {
    T.wall = f === "volcano" ? 42 + rng() * 14 : 28 + rng() * 14;
    T.bank = 0;
  }
  // The levels the tee and green are cut at: the land as it is there.
  const at = (x: number, y: number) => {
    let z = T.tiltX * x + T.tiltY * y;
    for (const b of T.hills) {
      const d = Math.hypot(x - b.x, y - b.y);
      if (d < b.r) z += (b.h * (1 + Math.cos((Math.PI * d) / b.r))) / 2;
    }
    return z;
  };
  T.zTee = at(h.tee.x, h.tee.y);
  T.zGreen = at(h.green.x, h.green.y);
}

/** Trees and bushes beyond the boundary, for looks only. */
function scenery(rng: Rng, hole: GolfHole, kinds: Tree["kind"][]): Decor[] {
  const out: Decor[] = [];
  const theme = THEMES[hole.theme];
  const small = theme.decor
    .map(([k]) => k)
    .filter((k) => k !== "tree" && k !== "pine" && k !== "palm");
  for (let k = 0; k < 900 && out.length < 220; k++) {
    const s = -40 + rng() * (hole.length + 120);
    const side = rng() < 0.5 ? -1 : 1;
    const d = side * (hole.corridor + 4 + rng() ** 1.5 * 90);
    const c = (() => {
      const { p, a } = pointAlong(hole, Math.max(0, Math.min(hole.length, s)));
      const over = s < 0 ? s : s > hole.length ? s - hole.length : 0;
      return {
        x: p.x - Math.sin(a) * d + Math.cos(a) * over,
        y: p.y + Math.cos(a) * d + Math.sin(a) * over,
      };
    })();
    if (inBounds(hole, c.x, c.y)) continue;
    if (hole.water.some((w) => inPatch(w, c.x, c.y, 2))) continue;
    // Not on a canyon's walls, nor out in the sea.
    if (hole.terrain.wall && Math.abs(d) < hole.corridor + 26) continue;
    if (lieAt(hole, c.x, c.y) === "water") continue;
    if (hole.terrain.wall) {
      const [, gx, gy] = groundAt(hole, c.x, c.y);
      if (Math.hypot(gx, gy) > 0.8) continue;
    }
    const big = rng() < 0.6 || !small.length;
    out.push({
      kind: big ? kinds[Math.floor(rng() * kinds.length)] : small[Math.floor(rng() * small.length)],
      x: c.x,
      y: c.y,
      s: big ? 4 + rng() * 3 : 2 + rng() * 1.5,
      v: Math.floor(rng() * 8),
    });
  }
  return out;
}
