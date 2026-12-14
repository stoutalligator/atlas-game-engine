// A Putty mini golf hole: lanes of felt bounded by rails, built on a grid of
// square cells so walls are simple segments, plus the features that make a
// hole interesting. Everything is in metres; x/y are the ground plane, z is up.

import { type Rng, hashString, mulberry32 } from "../../core/rng.js";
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
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface Seg {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** Unit normal pointing into the playing area. */
  nx: number;
  ny: number;
}
export interface Cell {
  i: number;
  j: number;
}

/** Direction indexes: 0 = +y (away from the tee), 1 = +x, 2 = −y, 3 = −x. */
export const DIRS: readonly Vec2[] = [
  { x: 0, y: 1 },
  { x: 1, y: 0 },
  { x: 0, y: -1 },
  { x: -1, y: 0 },
];

/** A hazard patch: a rectangle with rounded corners (r = 0 square, half the short side a capsule). */
export interface Zone extends Rect {
  r: number;
}

/**
 * The lie of the felt: heights at the corners of every grid cell, blended
 * bilinearly across each cell, so tilts, tiers and banked turns join smoothly.
 */
export interface Terrain {
  /** Grid cell of the first vertex, and how many cells the grid spans. */
  i0: number;
  j0: number;
  nx: number;
  ny: number;
  /** (nx + 1) × (ny + 1) vertex heights, row by row (j), metres. */
  h: number[];
}

/** A smooth hump (h > 0) or hollow (h < 0) in the felt. */
export interface Mound {
  x: number;
  y: number;
  r: number;
  h: number;
}

export interface Ramp {
  rect: Rect;
  /** Direction the ramp rises towards (index into DIRS). */
  dir: number;
  height: number;
  /** Felt height at its foot (the cell is level). */
  base: number;
}

/** Planks over water, running in a lane direction: the ball is safe on them. */
export interface Bridge {
  rect: Rect;
  dir: number;
}

export interface Windmill {
  /** Centre of the building. */
  x: number;
  y: number;
  /** Direction the ball travels through it (index into DIRS); the blades face back towards the tee. */
  dir: number;
  /** Across the lane, along the lane, and tall. */
  width: number;
  depth: number;
  height: number;
  /** Tunnel width through the middle. */
  gap: number;
  /** Rad/s, and the blade angle at time 0. */
  speed: number;
  phase: number;
}

/** A castle wall across the lane with arched tunnels through it. */
export interface Gate {
  x: number;
  y: number;
  dir: number;
  width: number;
  depth: number;
  height: number;
  /** Tunnel centres (across the lane, metres from the middle, + = right of travel) and widths. */
  arches: { at: number; w: number }[];
}

/** A bar turning on a post in the middle of the lane. */
export interface Sweeper {
  x: number;
  y: number;
  /** Half-length of the bar. */
  arm: number;
  /** Rad/s, and the bar angle at time 0. */
  speed: number;
  phase: number;
}

/** A block sliding across the lane and back. */
export interface Slider {
  /** Centre of its travel. */
  x: number;
  y: number;
  /** Lane direction (index into DIRS); it slides across that. */
  dir: number;
  /** Half-size across and along the lane. */
  across: number;
  along: number;
  /** Half the travel, metres. */
  travel: number;
  /** Rad/s of the back-and-forth, and its phase at time 0. */
  speed: number;
  phase: number;
}

export interface Post {
  x: number;
  y: number;
  r: number;
}

export interface Decor {
  kind: DecorKind;
  x: number;
  y: number;
  /** Size multiplier. */
  s: number;
  /** Colour variant. */
  v: number;
}

export interface MiniHole {
  kind: "mini";
  seed: number;
  /** 0 = Monday (easiest) … 6 = Sunday (hardest). */
  level: number;
  cell: number;
  /** Ordered from the tee to the cup. */
  path: Cell[];
  /** Every cell of felt (path plus widened cells). */
  cells: Cell[];
  tee: Vec2;
  cup: Vec2;
  /** Static walls: rails, and the sides of buildings and tunnels. */
  walls: Seg[];
  terrain: Terrain;
  mounds: Mound[];
  sand: Zone[];
  water: Zone[];
  bridges: Bridge[];
  posts: Post[];
  ramps: Ramp[];
  windmills: Windmill[];
  gates: Gate[];
  sweepers: Sweeper[];
  sliders: Slider[];
  decor: Decor[];
  theme: ThemeId;
  weather: WeatherId;
  wind: Wind;
  /** Set by the bot (bot.ts); 0 until then. */
  par: number;
}

export const CELL = 1.4;
export const RAIL_HEIGHT = 0.1;
export const RAIL_WIDTH = 0.09;
export const CUP_RADIUS = 0.054;
export const BALL_RADIUS = 0.0214;

const key = (i: number, j: number) => `${i},${j}`;

export function cellRect(c: Cell, size = CELL): Rect {
  return { x0: c.i * size, y0: c.j * size, x1: (c.i + 1) * size, y1: (c.j + 1) * size };
}
export const cellCenter = (c: Cell, size = CELL): Vec2 => ({
  x: (c.i + 0.5) * size,
  y: (c.j + 0.5) * size,
});
export const inRect = (r: Rect, x: number, y: number) =>
  x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;

export const inZone = (z: Zone, x: number, y: number) => {
  if (x < z.x0 || x > z.x1 || y < z.y0 || y > z.y1) return false;
  const dx = Math.max(z.x0 + z.r - x, 0, x - (z.x1 - z.r));
  const dy = Math.max(z.y0 + z.r - y, 0, y - (z.y1 - z.r));
  return dx * dx + dy * dy <= z.r * z.r;
};

// ── the lie of the felt ───────────────────────────────────────────────────

/** Terrain height and slope (dh/dx, dh/dy) at (x, y); level 0 off the grid. */
export function terrainAt(t: Terrain, x: number, y: number, size = CELL): [number, number, number] {
  const u = x / size - t.i0;
  const v = y / size - t.j0;
  const i = Math.max(0, Math.min(t.nx - 1, Math.floor(u)));
  const j = Math.max(0, Math.min(t.ny - 1, Math.floor(v)));
  const fu = Math.max(0, Math.min(1, u - i));
  const fv = Math.max(0, Math.min(1, v - j));
  const W = t.nx + 1;
  const a = t.h[j * W + i];
  const b = t.h[j * W + i + 1];
  const c = t.h[(j + 1) * W + i];
  const d = t.h[(j + 1) * W + i + 1];
  const h = a * (1 - fu) * (1 - fv) + b * fu * (1 - fv) + c * (1 - fu) * fv + d * fu * fv;
  const dx = ((b - a) * (1 - fv) + (d - c) * fv) / size;
  const dy = ((c - a) * (1 - fu) + (d - b) * fu) / size;
  return [h, dx, dy];
}

/** A mound's height and slope at (x, y): a smooth cosine bump. */
export function moundAt(m: Mound, x: number, y: number): [number, number, number] {
  const dx = x - m.x;
  const dy = y - m.y;
  const d = Math.hypot(dx, dy);
  if (d >= m.r) return [0, 0, 0];
  const k = Math.PI / m.r;
  const h = (m.h * (1 + Math.cos(d * k))) / 2;
  if (d < 1e-9) return [h, 0, 0];
  const g = (-m.h * Math.sin(d * k) * k) / 2 / d;
  return [h, g * dx, g * dy];
}

/** Height and slope of the felt itself (no ramps) at (x, y). */
export function feltAt(hole: MiniHole, x: number, y: number): [number, number, number] {
  const r = terrainAt(hole.terrain, x, y, hole.cell);
  for (const m of hole.mounds) {
    if (Math.abs(x - m.x) >= m.r || Math.abs(y - m.y) >= m.r) continue;
    const q = moundAt(m, x, y);
    r[0] += q[0];
    r[1] += q[1];
    r[2] += q[2];
  }
  return r;
}

/** How far up a ramp (0 at its foot, 1 at the lip) a point is. */
export function rampProgress(r: Ramp, x: number, y: number): number {
  const { rect } = r;
  switch (r.dir) {
    case 0:
      return (y - rect.y0) / (rect.y1 - rect.y0);
    case 2:
      return (rect.y1 - y) / (rect.y1 - rect.y0);
    case 1:
      return (x - rect.x0) / (rect.x1 - rect.x0);
    default:
      return (rect.x1 - x) / (rect.x1 - rect.x0);
  }
}

/** Ground height under (x, y): the felt, or a ramp's surface. */
export function groundHeight(hole: MiniHole, x: number, y: number): number {
  for (const r of hole.ramps)
    if (inRect(r.rect, x, y)) return r.base + r.height * rampProgress(r, x, y);
  return feltAt(hole, x, y)[0];
}

/** Where a sweeper's bar ends are at time t. */
export function sweeperEnds(s: Sweeper, t: number): [Vec2, Vec2] {
  const a = s.phase + s.speed * t;
  const c = Math.cos(a) * s.arm;
  const n = Math.sin(a) * s.arm;
  return [
    { x: s.x - c, y: s.y - n },
    { x: s.x + c, y: s.y + n },
  ];
}
export const SWEEPER_HALF = 0.03;
export const SWEEPER_POST = 0.07;

/** A slider's centre and velocity at time t. */
export function sliderAt(s: Slider, t: number): { x: number; y: number; vx: number; vy: number } {
  const f = DIRS[s.dir];
  const ax = f.y;
  const ay = -f.x;
  const a = s.phase + s.speed * t;
  const off = Math.sin(a) * s.travel;
  const v = Math.cos(a) * s.travel * s.speed;
  return { x: s.x + ax * off, y: s.y + ay * off, vx: ax * v, vy: ay * v };
}
/** A slider's half-size in world x and y. */
export const sliderHalf = (s: Slider) =>
  s.dir % 2 === 0 ? { hx: s.across, hy: s.along } : { hx: s.along, hy: s.across };
export const SLIDER_HEIGHT = 0.2;

/** Monday 0 … Sunday 6, from a JS weekday (0 = Sunday). */
export const levelForWeekday = (wd: number) => (wd + 6) % 7;

// ── path ──────────────────────────────────────────────────────────────────

/** A lane from the tee: straight runs joined by right-angle turns, never touching itself. */
function makePath(
  rng: Rng,
  length: number,
  turns: number,
): { path: Cell[]; dirs: number[] } | null {
  const path: Cell[] = [{ i: 0, j: 0 }];
  const dirs: number[] = [0];
  const used = new Map<string, number>([[key(0, 0), 0]]);
  // Turn after these indexes.
  const turnAt = new Set<number>();
  const slots = [...Array(Math.max(0, length - 4)).keys()].map((k) => k + 2);
  for (let t = 0; t < turns && slots.length; t++) {
    const s = slots.splice(Math.floor(rng() * slots.length), 1)[0];
    // Keep runs at least two cells long.
    if ([...turnAt].some((u) => Math.abs(u - s) < 2)) continue;
    turnAt.add(s);
  }
  let dir = 0;
  for (let n = 1; n < length; n++) {
    if (turnAt.has(n - 1)) dir = (dir + (rng() < 0.5 ? 1 : 3)) % 4;
    const last = path[path.length - 1];
    const c = { i: last.i + DIRS[dir].x, j: last.j + DIRS[dir].y };
    if (used.has(key(c.i, c.j))) return null;
    // No touching earlier lanes (edge or corner), except the cells right behind.
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++) {
        const idx = used.get(key(c.i + di, c.j + dj));
        if (idx !== undefined && n - idx > 2) return null;
      }
    used.set(key(c.i, c.j), n);
    path.push(c);
    dirs.push(dir);
  }
  return { path, dirs };
}

// ── walls ─────────────────────────────────────────────────────────────────

/** Rails along every edge of the felt that has no felt beyond it, merged into straight runs. */
export function boundaryWalls(cells: Cell[], size = CELL): Seg[] {
  const set = new Set(cells.map((c) => key(c.i, c.j)));
  const edges: Seg[] = [];
  for (const c of cells) {
    const r = cellRect(c, size);
    if (!set.has(key(c.i, c.j - 1)))
      edges.push({ ax: r.x0, ay: r.y0, bx: r.x1, by: r.y0, nx: 0, ny: 1 });
    if (!set.has(key(c.i, c.j + 1)))
      edges.push({ ax: r.x0, ay: r.y1, bx: r.x1, by: r.y1, nx: 0, ny: -1 });
    if (!set.has(key(c.i - 1, c.j)))
      edges.push({ ax: r.x0, ay: r.y0, bx: r.x0, by: r.y1, nx: 1, ny: 0 });
    if (!set.has(key(c.i + 1, c.j)))
      edges.push({ ax: r.x1, ay: r.y0, bx: r.x1, by: r.y1, nx: -1, ny: 0 });
  }
  // Merge collinear neighbours with the same normal.
  const merged: Seg[] = [];
  const horiz = edges
    .filter((e) => e.ay === e.by)
    .sort((a, b) => a.ay - b.ay || a.ny - b.ny || a.ax - b.ax);
  const vert = edges
    .filter((e) => e.ax === e.bx)
    .sort((a, b) => a.ax - b.ax || a.nx - b.nx || a.ay - b.ay);
  for (const e of horiz) {
    const m = merged[merged.length - 1];
    if (m && m.ay === m.by && m.ay === e.ay && m.ny === e.ny && Math.abs(m.bx - e.ax) < 1e-9)
      m.bx = e.bx;
    else merged.push({ ...e });
  }
  for (const e of vert) {
    const m = merged[merged.length - 1];
    if (m && m.ax === m.bx && m.ax === e.ax && m.nx === e.nx && Math.abs(m.by - e.ay) < 1e-9)
      m.by = e.by;
    else merged.push({ ...e });
  }
  return merged;
}

/** The walls of a windmill's building: the front and back faces either side of the tunnel, and the tunnel sides. */
export function windmillWalls(w: Windmill): Seg[] {
  const f = DIRS[w.dir];
  const s = { x: f.y, y: -f.x }; // across the lane
  const hd = w.depth / 2;
  const hw = w.width / 2;
  const hg = w.gap / 2;
  const at = (along: number, across: number) => ({
    x: w.x + f.x * along + s.x * across,
    y: w.y + f.y * along + s.y * across,
  });
  const seg = (a: Vec2, b: Vec2, n: Vec2): Seg => ({
    ax: a.x,
    ay: a.y,
    bx: b.x,
    by: b.y,
    nx: n.x,
    ny: n.y,
  });
  const back = { x: -f.x, y: -f.y };
  return [
    // Front face (facing the tee), both sides of the tunnel mouth.
    seg(at(-hd, -hw), at(-hd, -hg), back),
    seg(at(-hd, hg), at(-hd, hw), back),
    // Back face.
    seg(at(hd, -hw), at(hd, -hg), f),
    seg(at(hd, hg), at(hd, hw), f),
    // Tunnel sides.
    seg(at(-hd, -hg), at(hd, -hg), s),
    seg(at(-hd, hg), at(hd, hg), { x: -s.x, y: -s.y }),
  ];
}

/** Blade angle at time t (seconds since the hole started). */
export const bladeAngle = (w: Windmill, t: number) => w.phase + w.speed * t;
export const BLADE_COUNT = 4;
/** Half the angle a blade covers at the tunnel mouth. */
export const BLADE_HALF = 0.2;

/** Whether a blade is down across the tunnel mouth at time t. */
export function windmillBlocked(w: Windmill, t: number): boolean {
  const a = bladeAngle(w, t);
  for (let b = 0; b < BLADE_COUNT; b++) {
    // Angle 0 = pointing straight down.
    const d = Math.atan2(
      Math.sin(a + (b * Math.PI * 2) / BLADE_COUNT),
      Math.cos(a + (b * Math.PI * 2) / BLADE_COUNT),
    );
    if (Math.abs(d) < BLADE_HALF) return true;
  }
  return false;
}

/** The walls of a castle gate: its faces between the arches, and each tunnel's sides. */
export function gateWalls(g: Gate): Seg[] {
  const f = DIRS[g.dir];
  const s = { x: f.y, y: -f.x };
  const hd = g.depth / 2;
  const hw = g.width / 2;
  const at = (along: number, across: number) => ({
    x: g.x + f.x * along + s.x * across,
    y: g.y + f.y * along + s.y * across,
  });
  const seg = (p: Vec2, q: Vec2, n: Vec2): Seg => ({
    ax: p.x,
    ay: p.y,
    bx: q.x,
    by: q.y,
    nx: n.x,
    ny: n.y,
  });
  const back = { x: -f.x, y: -f.y };
  const out: Seg[] = [];
  const arches = [...g.arches].sort((p, q) => p.at - q.at);
  let from = -hw;
  for (const a of arches) {
    const l = a.at - a.w / 2;
    const r = a.at + a.w / 2;
    if (l > from + 1e-6) {
      out.push(seg(at(-hd, from), at(-hd, l), back));
      out.push(seg(at(hd, from), at(hd, l), f));
    }
    out.push(seg(at(-hd, l), at(hd, l), s));
    out.push(seg(at(-hd, r), at(hd, r), { x: -s.x, y: -s.y }));
    from = r;
  }
  if (hw > from + 1e-6) {
    out.push(seg(at(-hd, from), at(-hd, hw), back));
    out.push(seg(at(hd, from), at(hd, hw), f));
  }
  return out;
}

// ── generator ─────────────────────────────────────────────────────────────

export interface MiniOptions {
  /** 0 = Monday … 6 = Sunday. */
  level: number;
  /** The day's park and weather. */
  look?: DayLook;
}

type Feature =
  | "windmill"
  | "gate"
  | "ramp"
  | "sweeper"
  | "slider"
  | "creek"
  | "pond"
  | "bunker"
  | "posts"
  | "hump";

/** What can appear, from which weekday, how often, and whether it is a big structure. */
const MENU: { f: Feature; from: number; w: number; big: boolean }[] = [
  { f: "windmill", from: 1, w: 3, big: true },
  { f: "gate", from: 0, w: 3, big: true },
  { f: "ramp", from: 2, w: 2.5, big: true },
  { f: "sweeper", from: 2, w: 2.2, big: true },
  { f: "slider", from: 3, w: 2, big: true },
  { f: "creek", from: 3, w: 1.6, big: true },
  { f: "pond", from: 1, w: 2.4, big: false },
  { f: "bunker", from: 0, w: 3, big: false },
  { f: "posts", from: 0, w: 2, big: false },
  { f: "hump", from: 1, w: 2.6, big: false },
];

/**
 * Builds one mini golf hole from a seed. Deterministic: the same seed and
 * level always give the same hole. Par is left at 0 for the bot to set.
 */
export function generateMiniHole(seed: number, { level, look: day }: MiniOptions): MiniHole {
  const rng = mulberry32(seed);
  // Neighbouring seeds start alike: let the generator settle first.
  for (let k = 0; k < 4; k++) rng();
  const look = pickLook(rng, level, day);
  const length = 6 + Math.floor(level * 0.8) + Math.floor(rng() * 3);
  const turns = Math.min(3, Math.floor(level / 2) + (rng() < 0.55 ? 1 : 0));

  let made: ReturnType<typeof makePath> = null;
  for (let tries = 0; !made && tries < 400; tries++) made = makePath(rng, length, turns);
  // A straight lane always fits.
  if (!made) made = makePath(rng, length, 0) as NonNullable<typeof made>;
  const { path, dirs } = made;
  const n = path.length;

  // "Straight" cells: the lane enters and leaves in the same direction.
  const straight = (k: number) => k > 0 && k < n - 1 && dirs[k] === dirs[k + 1];
  /** Cells holding a feature, and cells kept level (buildings, water, the tee). */
  const used = new Set<number>([0, n - 1]);
  const flat = new Set<number>([0]);

  const hole: MiniHole = {
    kind: "mini",
    seed,
    level,
    cell: CELL,
    path,
    cells: [...path],
    tee: { x: 0, y: 0 },
    cup: { x: 0, y: 0 },
    walls: [],
    terrain: { i0: 0, j0: 0, nx: 1, ny: 1, h: [0, 0, 0, 0] },
    mounds: [],
    sand: [],
    water: [],
    bridges: [],
    posts: [],
    ramps: [],
    windmills: [],
    gates: [],
    sweepers: [],
    sliders: [],
    decor: [],
    theme: look.theme,
    weather: look.weather,
    wind: look.wind,
    par: 0,
  };

  /** A point in lane terms: `along` the travel direction and `across` it (+ = right) from cell k's centre. */
  const lanePt = (k: number, along: number, across: number): Vec2 => {
    const c = cellCenter(path[k]);
    const f = DIRS[dirs[k + 1] ?? dirs[k]];
    return { x: c.x + f.x * along + f.y * across, y: c.y + f.y * along - f.x * across };
  };
  /** A zone given in lane terms around cell k's centre. */
  const laneZone = (k: number, a0: number, a1: number, c0: number, c1: number, r: number): Zone => {
    const p = lanePt(k, a0, c0);
    const q = lanePt(k, a1, c1);
    const z = {
      x0: Math.min(p.x, q.x),
      y0: Math.min(p.y, q.y),
      x1: Math.max(p.x, q.x),
      y1: Math.max(p.y, q.y),
      r: 0,
    };
    z.r = Math.min(r, (z.x1 - z.x0) / 2, (z.y1 - z.y0) / 2);
    return z;
  };
  const H = CELL / 2;

  // Features: a few more each day of the week, structures at most two.
  const want = Math.min(
    1 + Math.floor(level * 0.45) + (rng() < 0.5 ? 1 : 0),
    Math.max(1, Math.floor((n - 2) / 1.6)),
  );
  let bigs = 0;
  let count = 0;
  const placed = new Set<Feature>();
  for (let tries = 0; tries < 30 && count < want; tries++) {
    const options = MENU.filter(
      (m) =>
        level >= m.from &&
        !(m.big && (bigs >= 2 || placed.has(m.f))) &&
        // Small features once each, except a second bunker.
        !(!m.big && m.f !== "bunker" && placed.has(m.f)) &&
        !(m.f === "bunker" && hole.sand.length >= 2),
    );
    if (!options.length) break;
    const total = options.reduce((t, m) => t + m.w, 0);
    let r = rng() * total;
    let pick = options[options.length - 1];
    for (const m of options) {
      r -= m.w;
      if (r < 0) {
        pick = m;
        break;
      }
    }
    const spots = [...Array(n).keys()].filter(
      (k) =>
        k >= 2 &&
        k <= n - 2 &&
        straight(k) &&
        !used.has(k) &&
        (!pick.big || (!used.has(k - 1) && !used.has(k + 1))) &&
        (pick.f !== "ramp" || (straight(k + 1) && k + 2 < n && !used.has(k + 2))),
    );
    if (!spots.length) continue;
    const k = spots[Math.floor(rng() * spots.length)];
    const c = cellCenter(path[k]);
    const d = dirs[k + 1];
    switch (pick.f) {
      case "windmill":
        hole.windmills.push({
          x: c.x,
          y: c.y,
          dir: d,
          width: CELL,
          depth: 0.55,
          height: 1.15,
          gap: 0.34 - level * 0.01,
          speed: (0.9 + level * 0.12 + rng() * 0.4) * (rng() < 0.5 ? 1 : -1),
          phase: rng() * Math.PI * 2,
        });
        break;
      case "gate": {
        const count = level <= 1 ? 3 : 1 + Math.floor(rng() * 3);
        const w = 0.3 - level * 0.012;
        const span = CELL - 0.34;
        const arches = Array.from({ length: count }, (_, i) => ({
          at:
            count === 1
              ? (rng() - 0.5) * 0.7
              : -span / 2 + ((i + 0.5) * span) / count + (rng() - 0.5) * 0.08,
          w,
        }));
        hole.gates.push({ x: c.x, y: c.y, dir: d, width: CELL, depth: 0.3, height: 0.42, arches });
        break;
      }
      case "ramp": {
        hole.ramps.push({ rect: cellRect(path[k]), dir: d, height: 0.28, base: 0 });
        hole.water.push(channel(cellRect(path[k + 1]), d, 0.55 + level * 0.04));
        used.add(k + 1);
        flat.add(k + 1);
        break;
      }
      case "sweeper":
        hole.sweepers.push({
          x: c.x,
          y: c.y,
          arm: 0.48,
          speed: (0.9 + level * 0.08 + rng() * 0.4) * (rng() < 0.5 ? 1 : -1),
          phase: rng() * Math.PI * 2,
        });
        break;
      case "slider":
        hole.sliders.push({
          x: c.x,
          y: c.y,
          dir: d,
          across: 0.2,
          along: 0.11,
          travel: H - 0.2 - 0.08,
          speed: 1.2 + rng() * 0.8,
          phase: rng() * Math.PI * 2,
        });
        break;
      case "creek": {
        const half = 0.24 + rng() * 0.1;
        hole.water.push(laneZone(k, -half, half, -H, H, 0));
        const at = (rng() - 0.5) * 0.6;
        const bw = 0.23 - (level - 3) * 0.012;
        const b = laneZone(k, -half - 0.06, half + 0.06, at - bw, at + bw, 0);
        hole.bridges.push({ rect: { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 }, dir: d });
        break;
      }
      case "pond": {
        const len = 0.5 + rng() * 0.3;
        if (rng() < 0.55) {
          // In the middle: go round either side.
          const gap = Math.max(0.3, 0.44 - level * 0.02);
          hole.water.push(laneZone(k, -len / 2, len / 2, -H + gap, H - gap, 0.3));
        } else {
          // Against one rail: the open side is the way.
          const open = 0.58 - level * 0.02;
          const side = rng() < 0.5 ? 1 : -1;
          const inner = H - open;
          hole.water.push(
            side > 0
              ? laneZone(k, -len / 2, len / 2, -inner, H, 0.25)
              : laneZone(k, -len / 2, len / 2, -H, inner, 0.25),
          );
        }
        break;
      }
      case "bunker": {
        const roll = rng();
        const len = 0.45 + rng() * 0.35;
        if (roll < 0.4) {
          const side = rng() < 0.5 ? 1 : -1;
          const inner = H - (0.55 + rng() * 0.15);
          hole.sand.push(
            side > 0
              ? laneZone(k, -len / 2, len / 2, -inner, H, 0.22)
              : laneZone(k, -len / 2, len / 2, -H, inner, 0.22),
          );
        } else if (roll < 0.75 || level < 2) {
          hole.sand.push(laneZone(k, -len / 2, len / 2, -H + 0.36, H - 0.36, 0.25));
        } else {
          // Right across: there's no way round, only through.
          const half = 0.16 + rng() * 0.06;
          hole.sand.push(laneZone(k, -half, half, -H, H, 0.12));
        }
        break;
      }
      case "posts": {
        const r = 0.085;
        const pattern =
          rng() < 0.5
            ? [
                [-0.25, 0],
                [0.25, -0.38],
                [0.25, 0.38],
              ]
            : [
                [0, -0.22 - rng() * 0.1],
                [0, 0.22 + rng() * 0.1],
              ];
        for (const [al, ac] of pattern) hole.posts.push({ ...lanePt(k, al, ac), r });
        break;
      }
      case "hump": {
        const at = (rng() - 0.5) * 0.4;
        const h = 0.05 + level * 0.012 + rng() * 0.03;
        hole.mounds.push({
          ...lanePt(k, 0, at),
          r: 0.5 + rng() * 0.12,
          h: rng() < 0.2 ? -h * 0.7 : h,
        });
        break;
      }
    }
    used.add(k);
    placed.add(pick.f);
    count++;
    if (pick.big) {
      bigs++;
      used.add(k - 1);
      used.add(k + 1);
      flat.add(k);
    }
    if (pick.f === "pond") flat.add(k);
  }

  // Widen a few cells into open felt beside the lane, and often the green.
  const set = new Map(path.map((c, idx) => [key(c.i, c.j), idx]));
  const widened: { cell: Cell; from: number }[] = [];
  for (let k = 1; k < n; k++) {
    if (used.has(k) && k !== n - 1) continue;
    if (rng() > (k === n - 1 ? 0.6 : 0.08 + level * 0.02)) continue;
    const side = rng() < 0.5 ? 1 : 3;
    const d = (dirs[k] + side) % 4;
    const c = { i: path[k].i + DIRS[d].x, j: path[k].j + DIRS[d].y };
    if (set.has(key(c.i, c.j))) continue;
    let ok = true;
    for (let di = -1; di <= 1 && ok; di++)
      for (let dj = -1; dj <= 1 && ok; dj++) {
        const idx = set.get(key(c.i + di, c.j + dj));
        if (idx !== undefined && Math.abs(idx - k) > 1) ok = false;
      }
    if (!ok) continue;
    set.set(key(c.i, c.j), k);
    widened.push({ cell: c, from: k });
    hole.cells.push(c);
  }

  // Tee near the back of the first cell; cup somewhere on the last cell (or its widening).
  const first = cellRect(path[0]);
  hole.tee = { x: (first.x0 + first.x1) / 2, y: first.y0 + 0.35 };
  const greens = [path[n - 1], ...widened.filter((w) => w.from === n - 1).map((w) => w.cell)];
  const g = greens[Math.floor(rng() * greens.length)];
  const gr = cellRect(g);
  hole.cup = { x: lerp(gr.x0 + 0.3, gr.x1 - 0.3, rng()), y: lerp(gr.y0 + 0.3, gr.y1 - 0.3, rng()) };

  // The green: maybe a bunker guarding the cup beside the line in, maybe a hollow or a crown.
  const last = cellRect(path[n - 1]);
  const fin = DIRS[dirs[n - 1]];
  const entry = {
    x: (last.x0 + last.x1) / 2 - fin.x * H,
    y: (last.y0 + last.y1) / 2 - fin.y * H,
  };
  if (level >= 1 && rng() < 0.45) {
    const lx = hole.cup.x - entry.x;
    const ly = hole.cup.y - entry.y;
    const ll = Math.hypot(lx, ly) || 1;
    const side = rng() < 0.5 ? 1 : -1;
    const px = (-ly / ll) * side;
    const py = (lx / ll) * side;
    const cx = hole.cup.x + px * 0.32 - (lx / ll) * 0.12;
    const cy = hole.cup.y + py * 0.32 - (ly / ll) * 0.12;
    const hw = Math.abs(px) > Math.abs(py) ? 0.15 : 0.24;
    const hh = Math.abs(px) > Math.abs(py) ? 0.24 : 0.15;
    const z: Zone = {
      x0: Math.max(gr.x0 + 0.06, cx - hw),
      y0: Math.max(gr.y0 + 0.06, cy - hh),
      x1: Math.min(gr.x1 - 0.06, cx + hw),
      y1: Math.min(gr.y1 - 0.06, cy + hh),
      r: 0.14,
    };
    if (z.x1 - z.x0 > 0.15 && z.y1 - z.y0 > 0.15) hole.sand.push(z);
  }
  const contour = rng();
  if (contour < 0.3 - level * 0.03) hole.mounds.push({ ...hole.cup, r: 0.75, h: -0.035 });
  else if (level >= 4 && contour > 0.82) hole.mounds.push({ ...hole.cup, r: 0.85, h: 0.055 });

  buildTerrain(hole, rng, dirs, straight, flat, widened, level);
  for (const r of hole.ramps)
    r.base = terrainAt(hole.terrain, r.rect.x0 + 0.01, r.rect.y0 + 0.01)[0];

  // Nothing sits on top of the cup or the tee.
  const clear = (x: number, y: number, m: number) =>
    Math.hypot(x - hole.cup.x, y - hole.cup.y) > m &&
    Math.hypot(x - hole.tee.x, y - hole.tee.y) > m;
  hole.posts = hole.posts.filter((p) => clear(p.x, p.y, 0.45));
  hole.sand = hole.sand.filter(
    (s) =>
      !inRect(grow(s, 0.12), hole.cup.x, hole.cup.y) &&
      !inRect(grow(s, 0.2), hole.tee.x, hole.tee.y),
  );
  hole.water = hole.water.filter(
    (w) =>
      !inRect(grow(w, 0.25), hole.cup.x, hole.cup.y) &&
      !inRect(grow(w, 0.25), hole.tee.x, hole.tee.y),
  );
  hole.mounds = hole.mounds.filter(
    (m) => (m.x === hole.cup.x && m.y === hole.cup.y) || clear(m.x, m.y, m.r + 0.15),
  );

  hole.walls = [
    ...boundaryWalls(hole.cells),
    ...hole.windmills.flatMap(windmillWalls),
    ...hole.gates.flatMap(gateWalls),
  ];
  hole.decor = scatterDecor(rng, hole);
  return hole;
}

/**
 * The lie of the felt. Each cell gets a plane (the tier it sits on, plus a
 * tilt), every grid corner takes the average of the planes of the cells
 * around it, and cells that must be level are levelled last.
 */
function buildTerrain(
  hole: MiniHole,
  rng: Rng,
  dirs: number[],
  straight: (k: number) => boolean,
  flat: Set<number>,
  widened: { cell: Cell; from: number }[],
  level: number,
): void {
  const { path } = hole;
  const n = path.length;
  // A tier: the lane climbs (or drops) through one cell to a new level.
  let rise = -1;
  let T = 0;
  if (level >= 1 && rng() < 0.3 + level * 0.05) {
    const spots = [...Array(n).keys()].filter(
      (k) => k >= 2 && k <= n - 2 && straight(k) && !flat.has(k),
    );
    if (spots.length) {
      rise = spots[Math.floor(rng() * spots.length)];
      T = (0.08 + rng() * 0.06) * (rng() < 0.65 ? 1 : -1);
    }
  }
  const offset = (k: number) => (rise < 0 ? 0 : k > rise ? T : k === rise ? T / 2 : 0);
  // Tilts: across straight runs, banked turns, and a gentle break on the green.
  const tilt: Vec2[] = path.map(() => ({ x: 0, y: 0 }));
  for (let k = 1; k < n - 1; ) {
    if (!straight(k)) {
      if (rng() < 0.35 + level * 0.05) {
        // Banked: the outside of the turn is higher.
        const a = DIRS[dirs[k]];
        const b = DIRS[dirs[k + 1]];
        const g = 0.045 + rng() * 0.03;
        tilt[k] = { x: ((a.x - b.x) / Math.SQRT2) * g, y: ((a.y - b.y) / Math.SQRT2) * g };
      }
      k++;
      continue;
    }
    let e = k;
    while (e + 1 < n - 1 && straight(e + 1) && dirs[e + 1] === dirs[k + 1]) e++;
    if (rng() < 0.25 + level * 0.07) {
      const f = DIRS[dirs[k + 1]];
      const g = (0.025 + rng() * (0.02 + level * 0.006)) * (rng() < 0.5 ? 1 : -1);
      for (let q = k; q <= e; q++) tilt[q] = { x: f.y * g, y: -f.x * g };
    }
    k = e + 1;
  }
  if (rng() < 0.6) {
    const a = rng() * Math.PI * 2;
    const g = 0.012 + rng() * (0.015 + level * 0.004);
    tilt[n - 1] = { x: Math.cos(a) * g, y: Math.sin(a) * g };
  }
  if (rise >= 0) {
    const f = DIRS[dirs[rise + 1]];
    tilt[rise] = { x: f.x * (T / CELL), y: f.y * (T / CELL) };
  }

  const planeOf = new Map<string, { k: number; c: Vec2 }>();
  path.forEach((c, k) => planeOf.set(key(c.i, c.j), { k, c: cellCenter(c) }));
  for (const w of widened)
    planeOf.set(key(w.cell.i, w.cell.j), { k: w.from, c: cellCenter(path[w.from]) });
  const plane = (k: number, c: Vec2, x: number, y: number) =>
    offset(k) + tilt[k].x * (x - c.x) + tilt[k].y * (y - c.y);

  let i0 = Number.POSITIVE_INFINITY;
  let j0 = Number.POSITIVE_INFINITY;
  let i1 = Number.NEGATIVE_INFINITY;
  let j1 = Number.NEGATIVE_INFINITY;
  for (const c of hole.cells) {
    i0 = Math.min(i0, c.i);
    j0 = Math.min(j0, c.j);
    i1 = Math.max(i1, c.i);
    j1 = Math.max(j1, c.j);
  }
  const nx = i1 - i0 + 1;
  const ny = j1 - j0 + 1;
  const W = nx + 1;
  const h = new Array<number>(W * (ny + 1)).fill(0);
  for (let J = 0; J <= ny; J++)
    for (let I = 0; I <= nx; I++) {
      const x = (i0 + I) * CELL;
      const y = (j0 + J) * CELL;
      let sum = 0;
      let cnt = 0;
      for (const [di, dj] of [
        [-1, -1],
        [0, -1],
        [-1, 0],
        [0, 0],
      ]) {
        const p = planeOf.get(key(i0 + I + di, j0 + J + dj));
        if (!p) continue;
        sum += plane(p.k, p.c, x, y);
        cnt++;
      }
      h[J * W + I] = cnt ? sum / cnt : 0;
    }
  // Level cells: their four corners at the cell's tier.
  const levelCell = (c: Cell, z: number) => {
    const I = c.i - i0;
    const J = c.j - j0;
    for (const [a, b] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ])
      h[(J + b) * W + I + a] = z;
  };
  for (const k of flat) levelCell(path[k], offset(k));
  // Off the felt it doesn't matter; keep everything at or above the ground.
  const lowest = Math.min(...h);
  const dip = Math.min(0, ...hole.mounds.map((m) => m.h));
  for (let q = 0; q < h.length; q++) h[q] = h[q] - lowest - dip + 0.02;
  hole.terrain = { i0, j0, nx, ny, h };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const inset = (r: Rect, m: number): Rect => ({
  x0: r.x0 + m,
  y0: r.y0 + m,
  x1: r.x1 - m,
  y1: r.y1 - m,
});
const grow = (r: Rect, m: number): Rect => inset(r, -m);

/** A water channel across the lane, `depth` deep, at the start of cell rect `r` in direction d. */
function channel(r: Rect, d: number, depth: number): Zone {
  switch (d) {
    case 0:
      return { ...r, y1: r.y0 + depth, r: 0 };
    case 2:
      return { ...r, y0: r.y1 - depth, r: 0 };
    case 1:
      return { ...r, x1: r.x0 + depth, r: 0 };
    default:
      return { ...r, x0: r.x1 - depth, r: 0 };
  }
}

/** Trees, rocks and the like around (never on) the course. */
function scatterDecor(rng: Rng, hole: MiniHole): Decor[] {
  const theme = THEMES[hole.theme];
  const total = theme.decor.reduce((s, [, w]) => s + w, 0);
  const pickKind = (): DecorKind => {
    let r = rng() * total;
    for (const [k, w] of theme.decor) {
      r -= w;
      if (r <= 0) return k;
    }
    return theme.decor[0][0];
  };
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  for (const c of hole.cells) {
    const r = cellRect(c);
    x0 = Math.min(x0, r.x0);
    y0 = Math.min(y0, r.y0);
    x1 = Math.max(x1, r.x1);
    y1 = Math.max(y1, r.y1);
  }
  const m = 9;
  const out: Decor[] = [];
  const rects = hole.cells.map((c) => grow(cellRect(c), 0.55));
  const count = 70 + Math.floor((x1 - x0 + y1 - y0) * 2);
  for (let t = 0; t < count * 4 && out.length < count; t++) {
    const x = lerp(x0 - m, x1 + m, rng());
    const y = lerp(y0 - m * 0.5, y1 + m * 1.6, rng());
    if (rects.some((r) => inRect(r, x, y))) continue;
    // Keep the view behind the tee mostly open.
    if (y < y0 - 0.5 && Math.abs(x - hole.tee.x) < 2.5) continue;
    const kind = pickKind();
    // Small things only close to the lanes.
    const near = rects.some((r) => inRect(grow(r, 1.8), x, y));
    if (near && (kind === "tree" || kind === "pine" || kind === "palm")) continue;
    if (out.some((d) => Math.hypot(d.x - x, d.y - y) < 0.9)) continue;
    out.push({ kind, x, y, s: 0.75 + rng() * 0.6, v: Math.floor(rng() * 8) });
  }
  return out;
}

/**
 * The day's mini golf hole. `variant` picks the next candidate when an
 * earlier one fails the bot's check (too hard or unfinishable).
 */
export function miniHoleForDate(date: string, level: number, variant = 0): MiniHole {
  return generateMiniHole(hashString(`putty:mini:${date}${variant ? `:${variant}` : ""}`), {
    level,
  });
}
