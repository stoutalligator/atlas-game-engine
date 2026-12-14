// Open-field courses for cornhole and disc golf: a mown fairway from the
// throwing spot to the target (a board or a basket), with trees, ponds, sand
// and hedges in the way. Shared by both sports, at very different scales.

import { type Rng, mulberry32 } from "../../core/rng.js";
import type { Decor, Vec2 } from "./course.js";
import {
  type DayLook,
  THEMES,
  type ThemeId,
  type WeatherId,
  type Wind,
  pickLook,
} from "./themes.js";

export interface Tree {
  kind: "tree" | "pine" | "palm";
  x: number;
  y: number;
  /** Size multiplier: the drawn tree is about 2.2 × s metres tall. */
  s: number;
  v: number;
}

/** An ellipse on the ground. */
export interface Patch {
  x: number;
  y: number;
  rx: number;
  ry: number;
  rot: number;
}

export interface Hedge {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  h: number;
}

export interface FieldHole {
  sport: "cornhole" | "disc";
  seed: number;
  level: number;
  tee: Vec2;
  /** Board centre or basket. */
  target: Vec2;
  /** Direction the target faces away from the approach (board: front edge to back edge). */
  facing: number;
  /** Fairway centre line, tee to target. */
  fairway: Vec2[];
  fairwayWidth: number;
  trees: Tree[];
  water: Patch[];
  sand: Patch[];
  hedges: Hedge[];
  decor: Decor[];
  theme: ThemeId;
  weather: WeatherId;
  wind: Wind;
  par: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// ── collision helpers ─────────────────────────────────────────────────────

export const inPatch = (p: Patch, x: number, y: number, grow = 0): boolean => {
  const c = Math.cos(-p.rot);
  const s = Math.sin(-p.rot);
  const dx = x - p.x;
  const dy = y - p.y;
  const u = dx * c - dy * s;
  const v = dx * s + dy * c;
  return (u / (p.rx + grow)) ** 2 + (v / (p.ry + grow)) ** 2 <= 1;
};

export const inWater = (h: FieldHole, x: number, y: number) =>
  h.water.some((p) => inPatch(p, x, y));
export const inSand = (h: FieldHole, x: number, y: number) => h.sand.some((p) => inPatch(p, x, y));

/** A tree's solid parts: trunk radius, and the canopy as a cylinder between two heights. */
export function treeShape(t: Tree): { trunk: number; canopy: number; low: number; top: number } {
  const s = t.s;
  if (t.kind === "pine") return { trunk: 0.07 * s, canopy: 0.5 * s, low: 0.3 * s, top: 2.1 * s };
  if (t.kind === "palm") return { trunk: 0.07 * s, canopy: 0.7 * s, low: 1.6 * s, top: 2.1 * s };
  return { trunk: 0.08 * s, canopy: 0.8 * s, low: 0.75 * s, top: 2.15 * s };
}

export function distToSeg(px: number, py: number, h: Hedge): { d: number; nx: number; ny: number } {
  const ex = h.bx - h.ax;
  const ey = h.by - h.ay;
  const L2 = ex * ex + ey * ey || 1;
  const s = Math.max(0, Math.min(1, ((px - h.ax) * ex + (py - h.ay) * ey) / L2));
  const dx = px - (h.ax + ex * s);
  const dy = py - (h.ay + ey * s);
  const d = Math.hypot(dx, dy);
  return { d, nx: d > 1e-9 ? dx / d : 0, ny: d > 1e-9 ? dy / d : 1 };
}

/** Distance from a point to the fairway centre line. */
export function fairwayDist(h: FieldHole, x: number, y: number): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i + 1 < h.fairway.length; i++) {
    const a = h.fairway[i];
    const b = h.fairway[i + 1];
    best = Math.min(best, distToSeg(x, y, { ax: a.x, ay: a.y, bx: b.x, by: b.y, h: 0 }).d);
  }
  return best;
}

// ── generation ────────────────────────────────────────────────────────────

interface Scale {
  length: number;
  width: number;
  /** Tree size multiplier range. */
  treeS: [number, number];
}

function scaleFor(sport: FieldHole["sport"], level: number, rng: Rng): Scale {
  if (sport === "cornhole")
    return {
      length: lerp(7.5, 19, level / 6) + rng() * (3 + level * 0.6),
      width: 4.2 - level * 0.2,
      treeS: [1.6, 2.6],
    };
  return {
    length: lerp(42, 92, level / 6) + rng() * 22,
    width: 17 - level * 1.2,
    treeS: [2.6, 4.2],
  };
}

export interface FieldOptions {
  level: number;
  /** The day's park and weather. */
  look?: DayLook;
}

export function generateFieldHole(
  sport: FieldHole["sport"],
  seed: number,
  { level, look: day }: FieldOptions,
): FieldHole {
  const rng = mulberry32(seed);
  for (let k = 0; k < 4; k++) rng();
  const look = pickLook(rng, level, day);
  const sc = scaleFor(sport, level, rng);
  const L = Math.round(sc.length * 10) / 10;
  const W = sc.width;

  // Centre line: straight, or a dogleg on harder days.
  const bendAt = 0.45 + rng() * 0.2;
  const bend =
    level >= 2 && rng() < 0.3 + level * 0.08 ? (rng() < 0.5 ? -1 : 1) * (0.25 + rng() * 0.35) : 0;
  const a1 = Math.PI / 2;
  const a2 = a1 + bend;
  const p1 = { x: 0, y: L * bendAt };
  const target = {
    x: p1.x + Math.cos(a2) * L * (1 - bendAt),
    y: p1.y + Math.sin(a2) * L * (1 - bendAt),
  };
  const fairway: Vec2[] = [
    { x: 0, y: -1 },
    p1,
    target,
    { x: target.x + Math.cos(a2) * 2, y: target.y + Math.sin(a2) * 2 },
  ];
  const hole: FieldHole = {
    sport,
    seed,
    level,
    tee: { x: 0, y: 0 },
    target,
    facing: a2,
    fairway,
    fairwayWidth: W,
    trees: [],
    water: [],
    sand: [],
    hedges: [],
    decor: [],
    theme: look.theme,
    weather: look.weather,
    wind: look.wind,
    par: 0,
  };
  const along = (f: number): { p: Vec2; a: number } => {
    const d = f * L;
    if (d <= L * bendAt) return { p: { x: 0, y: d }, a: a1 };
    const r = d - L * bendAt;
    return { p: { x: p1.x + Math.cos(a2) * r, y: p1.y + Math.sin(a2) * r }, a: a2 };
  };
  const theme = THEMES[look.theme];
  const treeKinds = theme.decor
    .map(([k]) => k)
    .filter((k) => k === "tree" || k === "pine" || k === "palm") as Tree["kind"][];
  const kinds = treeKinds.length ? treeKinds : (["tree"] as Tree["kind"][]);
  const pickKind = () => kinds[Math.floor(rng() * kinds.length)];
  const clearOf = (x: number, y: number, r: number) =>
    Math.hypot(x - hole.tee.x, y - hole.tee.y) > r && Math.hypot(x - target.x, y - target.y) > r;

  // Hazards across or beside the line.
  const hazards = level === 0 ? (rng() < 0.6 ? 1 : 0) : 1 + Math.floor(rng() * (1 + level / 3));
  for (let k = 0; k < hazards; k++) {
    const f = 0.3 + rng() * 0.55;
    const { p, a } = along(f);
    const roll = rng();
    const nx = Math.cos(a + Math.PI / 2);
    const ny = Math.sin(a + Math.PI / 2);
    if (roll < 0.42) {
      // A pond, across the line or eating one side.
      const across = rng() < 0.4 + level * 0.06;
      const off = across
        ? (rng() - 0.5) * W * 0.3
        : (rng() < 0.5 ? -1 : 1) * W * (0.3 + rng() * 0.2);
      const pond: Patch = {
        x: p.x + nx * off,
        y: p.y + ny * off,
        rx: across ? W * (0.5 + rng() * 0.3) : W * (0.22 + rng() * 0.15),
        ry: (sport === "cornhole" ? 0.6 : 5) + rng() * (sport === "cornhole" ? 0.8 : 6),
        rot: a + Math.PI / 2 + (rng() - 0.5) * 0.4,
      };
      if (clearOf(pond.x, pond.y, Math.max(pond.rx, pond.ry) + (sport === "cornhole" ? 1.2 : 6)))
        hole.water.push(pond);
    } else if (roll < 0.65 && sport === "cornhole") {
      // A hedge across the line, to be lobbed over (or gone round).
      const half = W * (0.25 + rng() * 0.25);
      const off = (rng() - 0.5) * W * 0.4;
      const cx = p.x + nx * off;
      const cy = p.y + ny * off;
      if (clearOf(cx, cy, 2))
        hole.hedges.push({
          ax: cx - nx * half,
          ay: cy - ny * half,
          bx: cx + nx * half,
          by: cy + ny * half,
          h: 0.7 + rng() * 0.4 + level * 0.04,
        });
    } else if (roll < 0.8) {
      // Sand.
      const off = (rng() - 0.5) * W * 0.6;
      const s: Patch = {
        x: p.x + nx * off,
        y: p.y + ny * off,
        rx: (sport === "cornhole" ? 0.7 : 4) + rng() * (sport === "cornhole" ? 0.6 : 4),
        ry: (sport === "cornhole" ? 0.5 : 3) + rng() * (sport === "cornhole" ? 0.5 : 3),
        rot: rng() * Math.PI,
      };
      if (clearOf(s.x, s.y, Math.max(s.rx, s.ry) + 1)) hole.sand.push(s);
    } else {
      // A tree (or two) in the fairway.
      const n = 1 + (rng() < level / 8 ? 1 : 0);
      for (let t = 0; t < n; t++) {
        const off = (rng() - 0.5) * W * 0.7;
        const x = p.x + nx * off + Math.cos(a) * t * 3;
        const y = p.y + ny * off + Math.sin(a) * t * 3;
        if (clearOf(x, y, sport === "cornhole" ? 2 : 8))
          hole.trees.push({
            kind: pickKind(),
            x,
            y,
            s: lerp(sc.treeS[0], sc.treeS[1], rng()),
            v: Math.floor(rng() * 8),
          });
      }
    }
  }
  // Sand beside the board on some days.
  if (sport === "cornhole" && level >= 1 && rng() < 0.35 + level * 0.05) {
    const side = rng() < 0.5 ? -1 : 1;
    hole.sand.push({
      x: target.x + Math.cos(a2 + Math.PI / 2) * side * 1.3,
      y: target.y + Math.sin(a2 + Math.PI / 2) * side * 1.3,
      rx: 0.5 + rng() * 0.3,
      ry: 0.9 + rng() * 0.3,
      rot: a2,
    });
  }
  // Water behind the basket sometimes.
  if (sport === "disc" && level >= 3 && rng() < 0.3) {
    hole.water.push({
      x: target.x + Math.cos(a2) * 9,
      y: target.y + Math.sin(a2) * 9,
      rx: W * 0.6,
      ry: 4 + rng() * 3,
      rot: a2 + Math.PI / 2,
    });
  }

  // Tree lines along the fairway, thicker on harder days.
  const step = sport === "cornhole" ? 1.6 : 5.5;
  for (let d = 2; d < L + (sport === "cornhole" ? 3 : 12); d += step * (0.6 + rng() * 0.8)) {
    for (const side of [-1, 1]) {
      if (rng() < 0.25 - level * 0.02) continue;
      const { p, a } = along(Math.min(1.1, d / L));
      const off =
        side * (W / 2 + rng() * W * (0.6 - level * 0.04) + (sport === "cornhole" ? 0.5 : 2));
      const x = p.x + Math.cos(a + Math.PI / 2) * off;
      const y = p.y + Math.sin(a + Math.PI / 2) * off;
      if (!clearOf(x, y, sport === "cornhole" ? 2.2 : 7)) continue;
      if (hole.water.some((w) => inPatch(w, x, y, 1))) continue;
      if (hole.trees.some((t) => Math.hypot(t.x - x, t.y - y) < step * 0.6)) continue;
      hole.trees.push({
        kind: pickKind(),
        x,
        y,
        s: lerp(sc.treeS[0], sc.treeS[1], rng()),
        v: Math.floor(rng() * 8),
      });
    }
  }
  hole.decor = fieldDecor(rng, hole, sc);
  return hole;
}

function fieldDecor(rng: Rng, hole: FieldHole, sc: Scale): Decor[] {
  const out: Decor[] = [];
  const small = ["bush", "flowers", "rock"] as const;
  const far = hole.sport === "cornhole" ? 14 : 60;
  const L = Math.hypot(hole.target.x - hole.tee.x, hole.target.y - hole.tee.y);
  for (let t = 0; t < 600 && out.length < 90; t++) {
    const x = (rng() - 0.5) * far * 2 + hole.target.x * rng();
    const y = -far * 0.3 + rng() * (L + far);
    const fd = fairwayDist(hole, x, y);
    if (fd < hole.fairwayWidth / 2 + 0.4) continue;
    if (hole.water.some((w) => inPatch(w, x, y, 0.5))) continue;
    if (Math.hypot(x, y) < 2) continue;
    const big = fd > hole.fairwayWidth * 1.4 && rng() < 0.6;
    out.push({
      kind: big ? "tree" : small[Math.floor(rng() * small.length)],
      x,
      y,
      s: big
        ? lerp(sc.treeS[0], sc.treeS[1], rng())
        : (hole.sport === "cornhole" ? 0.8 : 1.6) + rng() * 0.6,
      v: Math.floor(rng() * 8),
    });
  }
  return out;
}

/** Shared flight helpers: what a body in the air hits. */
export interface AirHit {
  kind: "canopy" | "trunk" | "hedge";
  nx: number;
  ny: number;
}

export function airCollision(
  h: FieldHole,
  x: number,
  y: number,
  z: number,
  r: number,
): AirHit | null {
  for (const t of h.trees) {
    const dx = x - t.x;
    const dy = y - t.y;
    if (Math.abs(dx) > t.s && Math.abs(dy) > t.s) continue;
    const d = Math.hypot(dx, dy);
    const sh = treeShape(t);
    if (z < sh.top && d < sh.trunk + r)
      return { kind: "trunk", nx: dx / (d || 1), ny: dy / (d || 1) };
    if (z > sh.low && z < sh.top && d < sh.canopy)
      return { kind: "canopy", nx: dx / (d || 1), ny: dy / (d || 1) };
  }
  for (const hg of h.hedges) {
    if (z > hg.h) continue;
    const q = distToSeg(x, y, hg);
    if (q.d < 0.22 + r) return { kind: "hedge", nx: q.nx, ny: q.ny };
  }
  return null;
}
