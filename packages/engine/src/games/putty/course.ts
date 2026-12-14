// A Putty mini golf hole: lanes of felt bounded by rails, built on a grid of
// square cells so walls are simple segments, plus the features that make a
// hole interesting. Everything is in metres; x/y are the ground plane, z is up.

import { type Rng, hashString, mulberry32 } from "../../core/rng.js";
import {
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

export interface Slope {
  rect: Rect;
  /** Downhill acceleration the tilt gives a rolling ball, m/s². */
  ax: number;
  ay: number;
}

export interface Ramp {
  rect: Rect;
  /** Direction the ramp rises towards (index into DIRS). */
  dir: number;
  height: number;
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
  walls: Seg[];
  slopes: Slope[];
  sand: Rect[];
  water: Rect[];
  posts: Post[];
  ramps: Ramp[];
  windmills: Windmill[];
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

// ── generator ─────────────────────────────────────────────────────────────

export interface MiniOptions {
  /** 0 = Monday … 6 = Sunday. */
  level: number;
}

/**
 * Builds one mini golf hole from a seed. Deterministic: the same seed and
 * level always give the same hole. Par is left at 0 for the bot to set.
 */
export function generateMiniHole(seed: number, { level }: MiniOptions): MiniHole {
  const rng = mulberry32(seed);
  // Neighbouring seeds start alike: let the generator settle first.
  for (let k = 0; k < 4; k++) rng();
  const look = pickLook(rng, level);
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
  const reserved = new Set<number>([0, n - 1]);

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
    slopes: [],
    sand: [],
    water: [],
    posts: [],
    ramps: [],
    windmills: [],
    decor: [],
    theme: look.theme,
    weather: look.weather,
    wind: look.wind,
    par: 0,
  };

  // Ramp over a water channel: ramp cell, then a cell whose first half is water.
  if (level >= 2 && rng() < 0.35 + level * 0.06) {
    const spots = [...Array(n).keys()].filter(
      (k) =>
        k >= 2 &&
        k + 2 < n &&
        straight(k) &&
        straight(k + 1) &&
        !reserved.has(k) &&
        !reserved.has(k + 1),
    );
    if (spots.length) {
      const k = spots[Math.floor(rng() * spots.length)];
      const d = dirs[k + 1];
      const rr = cellRect(path[k]);
      hole.ramps.push({ rect: rr, dir: d, height: 0.28 });
      const g = cellRect(path[k + 1]);
      const gap = 0.55 + level * 0.04;
      hole.water.push(channel(g, d, gap));
      for (const r of [k - 1, k, k + 1, k + 2]) reserved.add(r);
    }
  }

  // Windmill on a straight cell.
  if (level >= 1 && rng() < 0.45 + level * 0.05) {
    const spots = [...Array(n).keys()].filter((k) => k >= 2 && straight(k) && !reserved.has(k));
    if (spots.length) {
      const k = spots[Math.floor(rng() * spots.length)];
      const c = cellCenter(path[k]);
      hole.windmills.push({
        x: c.x,
        y: c.y,
        dir: dirs[k + 1],
        width: CELL,
        depth: 0.55,
        height: 1.15,
        gap: 0.34 - level * 0.01,
        speed: (0.9 + level * 0.12 + rng() * 0.4) * (rng() < 0.5 ? 1 : -1),
        phase: rng() * Math.PI * 2,
      });
      for (const r of [k - 1, k, k + 1]) reserved.add(r);
    }
  }

  // Widen some cells into the open felt beside the lane, for posts, sand and ponds.
  const set = new Map(path.map((c, idx) => [key(c.i, c.j), idx]));
  const widened: { cell: Cell; from: number }[] = [];
  const widenChance = 0.12 + level * 0.03;
  for (let k = 1; k < n; k++) {
    if (reserved.has(k) && k !== n - 1) continue;
    if (rng() > (k === n - 1 ? 0.6 : widenChance)) continue;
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

  // Slopes ("break") on some open cells, stronger later in the week.
  const slopeChance = 0.12 + level * 0.07;
  for (const c of hole.cells) {
    const idx = path.findIndex((p) => p.i === c.i && p.j === c.j);
    if (idx === 0 || hole.ramps.some((r) => inRect(r.rect, cellCenter(c).x, cellCenter(c).y)))
      continue;
    if (hole.windmills.some((w) => inRect(cellRect(c), w.x, w.y))) continue;
    if (rng() > slopeChance) continue;
    const a = rng() * Math.PI * 2;
    const g = 0.18 + rng() * (0.25 + level * 0.06);
    hole.slopes.push({ rect: cellRect(c), ax: Math.cos(a) * g, ay: Math.sin(a) * g });
  }

  // Things to play around in the widened felt.
  for (const { cell } of widened) {
    const r = cellRect(cell);
    const roll = rng();
    if (roll < 0.3) {
      hole.posts.push({ x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2, r: 0.11 });
    } else if (roll < 0.5 + level * 0.03) {
      hole.water.push(inset(r, 0.18 + rng() * 0.12));
    } else if (roll < 0.8) {
      hole.sand.push(inset(r, 0.15 + rng() * 0.15));
    }
  }
  // A sand trap or post on the lane itself now and then.
  for (let k = 2; k < n - 1; k++) {
    if (reserved.has(k)) continue;
    const r = cellRect(path[k]);
    const roll = rng();
    if (roll < 0.06 + level * 0.025)
      hole.posts.push({
        x: lerp(r.x0, r.x1, 0.3 + rng() * 0.4),
        y: lerp(r.y0, r.y1, 0.3 + rng() * 0.4),
        r: 0.1,
      });
    else if (roll < 0.1 + level * 0.04) hole.sand.push(halfOf(r, dirs[k], rng));
  }

  // Tee near the back of the first cell; cup somewhere on the last cell (or its widening).
  const first = cellRect(path[0]);
  hole.tee = { x: (first.x0 + first.x1) / 2, y: first.y0 + 0.35 };
  const greens = [path[n - 1], ...widened.filter((w) => w.from === n - 1).map((w) => w.cell)];
  const g = greens[Math.floor(rng() * greens.length)];
  const gr = cellRect(g);
  hole.cup = { x: lerp(gr.x0 + 0.3, gr.x1 - 0.3, rng()), y: lerp(gr.y0 + 0.3, gr.y1 - 0.3, rng()) };
  // Nothing sits on top of the cup.
  hole.posts = hole.posts.filter((p) => Math.hypot(p.x - hole.cup.x, p.y - hole.cup.y) > 0.45);
  hole.sand = hole.sand.filter((s) => !inRect(grow(s, 0.2), hole.cup.x, hole.cup.y));
  hole.water = hole.water.filter(
    (w) =>
      !inRect(grow(w, 0.25), hole.cup.x, hole.cup.y) &&
      !inRect(grow(w, 0.25), hole.tee.x, hole.tee.y),
  );

  hole.walls = [...boundaryWalls(hole.cells), ...hole.windmills.flatMap(windmillWalls)];
  hole.decor = scatterDecor(rng, hole);
  return hole;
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
function channel(r: Rect, d: number, depth: number): Rect {
  switch (d) {
    case 0:
      return { ...r, y1: r.y0 + depth };
    case 2:
      return { ...r, y0: r.y1 - depth };
    case 1:
      return { ...r, x1: r.x0 + depth };
    default:
      return { ...r, x0: r.x1 - depth };
  }
}

/** A sand trap covering one side of a lane cell, leaving room to pass. */
function halfOf(r: Rect, d: number, rng: Rng): Rect {
  const left = rng() < 0.5;
  const along = DIRS[d].x === 0; // lane runs along y
  const m = 0.12;
  if (along) {
    const mid = (r.x0 + r.x1) / 2;
    return left
      ? { x0: r.x0, y0: r.y0 + m, x1: mid + 0.05, y1: r.y1 - m }
      : { x0: mid - 0.05, y0: r.y0 + m, x1: r.x1, y1: r.y1 - m };
  }
  const mid = (r.y0 + r.y1) / 2;
  return left
    ? { x0: r.x0 + m, y0: r.y0, x1: r.x1 - m, y1: mid + 0.05 }
    : { x0: r.x0 + m, y0: mid - 0.05, x1: r.x1 - m, y1: r.y1 };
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
