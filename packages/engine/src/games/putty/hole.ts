// Putty's daily hole: one par 5 at real golf scale (about 300–450 m), played
// with a bag of eight items. Tee at the origin, the hole running up +y: a mown
// fairway along a centre line (straight, or a dogleg later in the week),
// rough either side out to the out-of-bounds line, trees, sand and water, and
// a pitched green whose slopes roll a croquet ball or a soccer ball.

import { type Rng, mulberry32 } from "../../core/rng.js";
import {
  type DayLook,
  type DecorKind,
  THEMES,
  type ThemeId,
  type WeatherId,
  type Wind,
  pickLook,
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

export interface GolfHole {
  seed: number;
  /** 0 = Monday (open) … 6 = Sunday (tight). */
  level: number;
  par: number;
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
  sand: Patch[];
  water: Patch[];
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

/** Holed: at rest within this distance of the pin. */
export const HOLE_RADIUS = 1;
/** The cup itself, for a ball rolling over it slowly. */
export const CUP_RADIUS = 0.054;
/** Width of the fringe round the green. */
export const FRINGE = 1.8;
/** How far past the pin the hole stays in bounds. */
const PAST_PIN = 38;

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

/** What the ground is at a point. */
export function lieAt(h: GolfHole, x: number, y: number): Lie {
  if (h.water.some((w) => inPatch(w, x, y))) return "water";
  if (!inBounds(h, x, y)) return "oob";
  if (h.sand.some((p) => inPatch(p, x, y))) return "sand";
  if (inPatch(h.green, x, y)) return "green";
  if (inPatch(h.green, x, y, FRINGE)) return "fringe";
  if (inTeeBox(h, x, y)) return "tee";
  const { s, d } = alongLine(h, x, y);
  if (s >= h.fairwayFrom && s <= h.length && Math.abs(d) <= fairwayHalfAt(h, s)) return "fairway";
  return "rough";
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

/** Ground height at a point: the green's tilt, tier and bumps, blended to flat around it. */
export function groundZ(h: GolfHole, x: number, y: number): number {
  const g = h.green;
  const r = patchRadius(g, x, y);
  const outer = 1 + GREEN_BLEND / Math.min(g.rx, g.ry);
  if (r >= outer) return 0;
  const w = 1 - smooth((r - 1) / (outer - 1));
  return greenRaw(g, x, y) * w;
}

/** Ground height and its slope (dz/dx, dz/dy). */
export function groundAt(h: GolfHole, x: number, y: number): [number, number, number] {
  const z = groundZ(h, x, y);
  if (z === 0 && patchRadius(h.green, x, y) > 1 + GREEN_BLEND / Math.min(h.green.rx, h.green.ry))
    return [0, 0, 0];
  const e = 0.05;
  return [
    z,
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
    if (z < sh.top && d < sh.trunk + r) return { tree: t, kind: "trunk", nx, ny };
    if (z > sh.low && z < sh.top && d < sh.canopy) return { tree: t, kind: "canopy", nx, ny };
  }
  return null;
}

// ── generation ────────────────────────────────────────────────────────────

export interface HoleOptions {
  level: number;
  look?: DayLook;
}

export function generateHole(seed: number, { level, look: day }: HoleOptions): GolfHole {
  const rng = mulberry32(seed);
  for (let k = 0; k < 4; k++) rng();
  const look = pickLook(rng, level, day);
  const lv = level / 6;

  // Length and shape: Monday short and straight, Sunday long with a dogleg or two.
  const length = Math.round(lerp(415, 440, lv) + rng() * 45);
  const doglegs = level >= 2 && rng() < 0.35 + lv * 0.55 ? (level >= 5 && rng() < 0.45 ? 2 : 1) : 0;
  const line: Vec2[] = [{ x: 0, y: 0 }];
  let heading = Math.PI / 2;
  if (doglegs === 0) {
    heading += (rng() - 0.5) * 0.12;
    line.push({ x: Math.cos(heading) * length, y: Math.sin(heading) * length });
  } else {
    // Corners where a long first shot would come down.
    const at = doglegs === 1 ? [0.5 + rng() * 0.12] : [0.42 + rng() * 0.08, 0.7 + rng() * 0.06];
    let s0 = 0;
    let p = line[0];
    let side = rng() < 0.5 ? -1 : 1;
    for (const f of at) {
      const seg = f * length - s0;
      p = { x: p.x + Math.cos(heading) * seg, y: p.y + Math.sin(heading) * seg };
      line.push(p);
      s0 = f * length;
      heading += side * (0.32 + rng() * (0.18 + lv * 0.2));
      if (doglegs === 2 && rng() < 0.6) side = -side;
    }
    const seg = length - s0;
    line.push({ x: p.x + Math.cos(heading) * seg, y: p.y + Math.sin(heading) * seg });
  }
  const pin0 = line[line.length - 1];
  const endHeading = heading;

  const fairwayHalf = lerp(22, 13, lv) + rng() * 3;
  const corridor = fairwayHalf + lerp(38, 22, lv) + rng() * 6;

  // The green: an ellipse round the end of the line, smaller later in the week.
  const gr = lerp(17, 10.5, lv) + rng() * 2.5;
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
    par: 5,
    tee: { x: 0, y: 0 },
    pin,
    line: [...line.slice(0, -1), pin],
    length: 0,
    fairwayFrom: lerp(18, 45, lv) + rng() * 10,
    fairwayHalf,
    wobble: rng() * Math.PI * 2,
    corridor,
    green,
    sand: [],
    water: [],
    trees: [],
    decor: [],
    theme: look.theme,
    weather: look.weather,
    wind: look.wind,
  };
  hole.length = alongLine(hole, pin.x, pin.y).s;

  const clearOfTeeAndGreen = (x: number, y: number, r: number) =>
    Math.hypot(x - hole.tee.x, y - hole.tee.y) > r + 12 && patchRadius(green, x, y, r + 3) > 1;
  const sideOffset = (s: number, d: number): Vec2 => {
    const { p, a } = pointAlong(hole, s);
    return { x: p.x - Math.sin(a) * d, y: p.y + Math.cos(a) * d };
  };

  // Water: a pond off to one side early in the week; later a creek across the
  // fairway that has to be carried, or a pond guarding the green.
  const waterRoll = rng();
  if (level >= 3 && waterRoll < 0.3 + lv * 0.45) {
    const s = lerp(0.52, 0.72, rng()) * hole.length;
    const { p, a } = pointAlong(hole, s);
    hole.water.push({
      x: p.x,
      y: p.y,
      rx: corridor + 8,
      ry: 5 + rng() * 5,
      rot: a + Math.PI / 2 + (rng() - 0.5) * 0.35,
    });
  } else if (level >= 1 && waterRoll < 0.75) {
    const s = lerp(0.35, 0.8, rng()) * hole.length;
    const side = rng() < 0.5 ? -1 : 1;
    const c = sideOffset(s, side * (fairwayHalf + 6 + rng() * 10));
    const w: Patch = {
      x: c.x,
      y: c.y,
      rx: 14 + rng() * 14,
      ry: 8 + rng() * 8,
      rot: rng() * Math.PI,
    };
    if (clearOfTeeAndGreen(w.x, w.y, Math.max(w.rx, w.ry))) hole.water.push(w);
  }
  if (level >= 4 && rng() < 0.25 + lv * 0.3) {
    // A pond tucked against the green.
    const a = endHeading + (rng() < 0.5 ? -1 : 1) * (0.9 + rng() * 0.8);
    const r = Math.max(green.rx, green.ry) + 9;
    hole.water.push({
      x: green.x + Math.cos(a) * r,
      y: green.y + Math.sin(a) * r,
      rx: 9 + rng() * 5,
      ry: 6 + rng() * 3,
      rot: a + Math.PI / 2,
    });
  }

  // Sand: fairway bunkers where long first shots land, and bunkers round the green.
  const fb = 1 + Math.floor(rng() * (1 + level * 0.4));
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
    if (!hole.water.some((w) => patchRadius(w, b.x, b.y, 8) < 1)) hole.sand.push(b);
  }
  const gb = 1 + Math.floor(rng() * (1.5 + lv * 2));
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
    if (
      !hole.water.some((w) => patchRadius(w, b.x, b.y, 5) < 1) &&
      !hole.sand.some((o) => Math.hypot(o.x - b.x, o.y - b.y) < o.rx + b.rx)
    )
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
  for (const side of [-1, 1]) {
    for (let s = -10; s < hole.length + PAST_PIN; s += 7 + rng() * 9) {
      const off = side * (corridor - 2 - rng() * 9);
      const c = sideOffset(s, off);
      plant(c.x, c.y, 4 + rng() * 2.5);
    }
  }
  const clumps = Math.round(lerp(3, 10, lv) + rng() * 3);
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
  for (let i = 1; i + 1 < hole.line.length; i++) {
    // Inside of a dogleg corner: trees that stop the corner being cut.
    const a0 = Math.atan2(hole.line[i].y - hole.line[i - 1].y, hole.line[i].x - hole.line[i - 1].x);
    const a1 = Math.atan2(hole.line[i + 1].y - hole.line[i].y, hole.line[i + 1].x - hole.line[i].x);
    const turn = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
    const inside = turn > 0 ? 1 : -1;
    const sCorner = alongLine(hole, hole.line[i].x, hole.line[i].y).s;
    const n = Math.round(lerp(3, 8, lv));
    for (let k = 0; k < n; k++) {
      const s = sCorner - 50 + rng() * 45;
      const d = inside * (fairwayHalfAt(hole, s) + 4 + rng() * 14);
      const c = sideOffset(s, d);
      plant(c.x, c.y, 4 + rng() * 2.5);
    }
  }
  if (level >= 4) {
    // Now and then a lone tree standing in the fairway.
    const s = lerp(0.3, 0.75, rng()) * hole.length;
    const c = sideOffset(s, (rng() - 0.5) * fairwayHalf);
    if (rng() < 0.3 + lv * 0.3) plant(c.x, c.y, 4 + rng() * 2);
  }

  hole.decor = scenery(rng, hole, treeKinds);
  return hole;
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
