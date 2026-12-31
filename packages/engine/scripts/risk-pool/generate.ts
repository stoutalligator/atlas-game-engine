import { type Rng, randInt, seededRng } from "../../src/core/rng.js";
import {
  type RiskPoolPuzzle,
  type Twist,
  cellsOf,
  gridNeighbours,
  withoutWalls,
} from "../../src/games/risk-pool/logic.js";

// Builds Risk Pool boards: a shape, then numbers that leave many ways to start
// and few ways to finish. The shape and the day's rule are chosen separately.

export const MAX_COLS = 8;
export const MAX_ROWS = 9;

const pick = <T>(rng: Rng, list: T[]): T => list[Math.floor(rng() * list.length)];
function shuffle<T>(rng: Rng, list: T[]): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// ── Shapes ─────────────────────────────────────────────────────────────────

type Inside = (x: number, y: number) => boolean;
const draw = (w: number, h: number, inside: Inside): string[] =>
  Array.from({ length: h }, (_, y) =>
    Array.from({ length: w }, (_, x) => (inside(x, y) ? "#" : ".")).join(""),
  );

/** Distance from the centre, 0 in the middle and 1 at the edges. */
const off = (v: number, size: number) => Math.abs((v + 0.5) / size - 0.5) * 2;

function blob(rng: Rng): string[] {
  const w = randInt(rng, 6, 8);
  const h = randInt(rng, 6, 8);
  const want = randInt(rng, 22, 46);
  const taken = new Set([`${w >> 1},${h >> 1}`]);
  while (taken.size < want) {
    const [x, y] = pick(rng, [...taken])
      .split(",")
      .map(Number);
    const [dx, dy] = pick(rng, [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]);
    const nx = x + dx;
    const ny = y + dy;
    if (nx >= 0 && nx < w && ny >= 0 && ny < h) taken.add(`${nx},${ny}`);
    if (taken.size >= w * h) break;
  }
  return draw(w, h, (x, y) => taken.has(`${x},${y}`));
}

export const SHAPES: Record<string, (rng: Rng) => string[]> = {
  square: (rng) => {
    const n = randInt(rng, 5, 7);
    // Clipping a few corners keeps it square while changing how many it holds.
    const cut = randInt(rng, 0, 3);
    const corner = (v: number) => Math.min(v, n - 1 - v);
    return draw(n, n, (x, y) => corner(x) + corner(y) >= (cut === 3 ? 2 : cut > 0 ? 1 : 0));
  },
  rectangle: (rng) => {
    const w = randInt(rng, 4, 6);
    return draw(w, w + randInt(rng, 1, 3), () => true);
  },
  donut: (rng) => {
    const w = randInt(rng, 6, 8);
    const h = randInt(rng, 6, 8);
    const hw = randInt(rng, 2, w - 4);
    const hh = randInt(rng, 2, h - 4);
    const hx = (w - hw) >> 1;
    const hy = (h - hh) >> 1;
    return draw(w, h, (x, y) => !(x >= hx && x < hx + hw && y >= hy && y < hy + hh));
  },
  atoll: (rng) => {
    const w = randInt(rng, 6, 8);
    const h = randInt(rng, 6, 9);
    const inner = 0.1 + rng() * 0.3;
    const outer = 0.95 + rng() * 0.45;
    return draw(w, h, (x, y) => {
      const d = off(x, w) ** 2 + off(y, h) ** 2;
      return d <= outer && d >= inner;
    });
  },
  circle: (rng) => {
    const n = randInt(rng, 6, 8);
    return draw(n, n, (x, y) => off(x, n) ** 2 + off(y, n) ** 2 <= 1.15);
  },
  diamond: (rng) => {
    const w = randInt(rng, 6, 8);
    const h = randInt(rng, 6, 9);
    const reach = 1.05 + rng() * 0.35;
    return draw(w, h, (x, y) => off(x, w) + off(y, h) <= reach);
  },
  cross: (rng) => {
    const w = randInt(rng, 6, 8);
    const h = randInt(rng, 6, 9);
    const ax = randInt(rng, 2, w - 3);
    const ay = randInt(rng, 2, h - 3);
    const x0 = (w - ax) >> 1;
    const y0 = (h - ay) >> 1;
    return draw(w, h, (x, y) => (x >= x0 && x < x0 + ax) || (y >= y0 && y < y0 + ay));
  },
  elbow: (rng) => {
    const w = randInt(rng, 6, 8);
    const h = randInt(rng, 6, 8);
    const cw = randInt(rng, 2, w - 3);
    const ch = randInt(rng, 2, h - 3);
    return draw(w, h, (x, y) => !(x >= w - cw && y < ch));
  },
  horseshoe: (rng) => {
    const w = randInt(rng, 6, 8);
    const h = randInt(rng, 6, 8);
    const gap = randInt(rng, 2, w - 4);
    const gx = (w - gap) >> 1;
    return draw(w, h, (x, y) => !(x >= gx && x < gx + gap && y < h - 3));
  },
  bridge: (rng) => {
    const w = randInt(rng, 7, 8);
    const h = randInt(rng, 6, 8);
    const side = (w - 2) >> 1;
    const lane = randInt(rng, 1, h - 3);
    return draw(w, h, (x, y) => x < side || x >= w - side || (y >= lane && y < lane + 2));
  },
  hourglass: (rng) => {
    const w = randInt(rng, 6, 8);
    const h = randInt(rng, 7, 9);
    return draw(w, h, (x, y) => off(x, w) <= 0.3 + off(y, h) * 0.9);
  },
  islands: (rng) => {
    const n = randInt(rng, 7, 8);
    const s = randInt(rng, 4, 5);
    return draw(n, n, (x, y) => (x < s && y < s) || (x >= n - s && y >= n - s));
  },
  pyramid: (rng) => {
    const w = randInt(rng, 7, 8);
    const h = randInt(rng, 5, 7);
    return draw(w, h, (x, y) => off(x, w) <= 0.25 + (y / (h - 1)) * 0.85);
  },
  heart: (rng) =>
    pick(rng, [
      [".#..#.", "######", "######", ".####.", "..##.."],
      [".##.##.", "#######", "#######", ".#####.", "..###..", "...#..."],
      [".##.##.", "#######", "#######", "#######", ".#####.", "..###..", "...#..."],
      [".##..##.", "########", "########", "########", ".######.", "..####..", "...##..."],
      [".##..##.", "########", "########", ".######.", "..####..", "...##..."],
    ]),
  blob,
};

function connected(adj: number[][]): boolean {
  const seen = new Set([0]);
  const stack = [0];
  while (stack.length)
    for (const n of adj[stack.pop() as number])
      if (!seen.has(n)) {
        seen.add(n);
        stack.push(n);
      }
  return seen.size === adj.length;
}

/** Flips and turns a shape, so one family gives many outlines. */
function turn(rng: Rng, mask: string[]): string[] {
  let out = mask;
  if (rng() < 0.5) out = [...out].reverse();
  if (rng() < 0.5) out = out.map((r) => [...r].reverse().join(""));
  if (rng() < 0.5 && out.length <= MAX_COLS)
    out = [...out[0]].map((_, x) => out.map((r) => r[x]).join(""));
  return out;
}

/** Drops empty edge rows and columns. */
function trim(mask: string[]): string[] {
  let rows = mask.filter((r) => r.includes("#"));
  const left = Math.min(...rows.map((r) => r.indexOf("#")));
  const right = Math.max(...rows.map((r) => r.lastIndexOf("#")));
  rows = rows.map((r) => r.slice(left, right + 1));
  return rows;
}

/** Sinks two to five inland cells. */
function addLakes(rng: Rng, mask: string[]): string[] {
  const g = mask.map((r) => [...r]);
  const inland = (x: number, y: number) =>
    y > 0 && y < g.length - 1 && x > 0 && x < g[0].length - 1;
  const spots = shuffle(
    rng,
    cellsOf(mask).filter(([x, y]) => inland(x, y)),
  );
  const enclosed = (x: number, y: number) =>
    [g[y - 1][x], g[y + 1][x], g[y][x - 1], g[y][x + 1]].every((c) => c !== undefined);
  let left = randInt(rng, 2, 5);
  for (const [x, y] of spots) {
    if (left === 0) break;
    if (!enclosed(x, y)) continue;
    g[y][x] = ".";
    left--;
  }
  return g.map((r) => r.join(""));
}

export function makeShape(
  rng: Rng,
  cells: [number, number],
  lakes: boolean,
  avoid: string[] = [],
): { family: string; mask: string[] } {
  const families = Object.keys(SHAPES).filter((f) => !avoid.includes(f));
  for (;;) {
    const family = pick(rng, families);
    let mask = trim(turn(rng, SHAPES[family](rng)));
    if (lakes) mask = addLakes(rng, mask);
    if (mask.length > MAX_ROWS || mask[0].length > MAX_COLS) continue;
    const at = cellsOf(mask);
    if (at.length < cells[0] || at.length > cells[1]) continue;
    const adj = gridNeighbours(at);
    if (adj.every((l) => l.length > 0) && connected(adj)) return { family, mask };
  }
}

// ── Rules ──────────────────────────────────────────────────────────────────

export interface Rule {
  cells: [number, number];
  target: [number, number];
  /** Pool sizes the answer is built from, and the largest the search looks at. */
  sizes: number[];
  max: number;
  walls?: number;
  pairs?: number;
  recoveries?: number;
  trend?: number;
  /** The most often a careful solver who never undoes may finish. */
  win: number;
}

/** The least often a careful solver should finish. */
export const FLOOR = 0.005;

export const RULES: Record<Twist, Rule> = {
  open: { cells: [22, 30], target: [8, 12], sizes: [2, 3, 3, 4], max: 5, win: 0.3 },
  lakes: { cells: [28, 34], target: [12, 16], sizes: [2, 3, 3, 4, 4], max: 6, win: 0.14 },
  walls: { cells: [28, 34], target: [15, 20], sizes: [3, 4, 4, 5], max: 6, walls: 9, win: 0.07 },
  correlated: {
    cells: [26, 32],
    target: [10, 14],
    sizes: [2, 3, 3, 4],
    max: 6,
    pairs: 4,
    win: 0.13,
  },
  recoveries: {
    cells: [28, 34],
    target: [10, 13],
    sizes: [2, 3, 3, 4, 4],
    max: 5,
    recoveries: 3,
    win: 0.06,
  },
  "walls-correlated": {
    cells: [38, 46],
    target: [19, 25],
    sizes: [3, 4, 4, 4, 5],
    max: 7,
    walls: 4,
    pairs: 4,
    win: 0.03,
  },
  trend: { cells: [26, 32], target: [13, 17], sizes: [2, 3, 3, 4, 4], max: 6, trend: 4, win: 0.04 },
};

// ── Measuring a board ──────────────────────────────────────────────────────

export interface Candidate {
  cells: number[];
  /** The place this pool must be locked in, if it holds trend cells. */
  turn: number | null;
}

/** Every pool that could ever be locked, up to `max` cells. */
export function candidates(pz: RiskPoolPuzzle, max: number, cap = 40_000): Candidate[] | null {
  const out: Candidate[] = [];
  const banned = new Set(pz.pairs.flatMap(([a, b]) => [`${a}-${b}`, `${b}-${a}`]));
  const trend = new Set(pz.trend);
  const set: number[] = [];
  const consider = () => {
    let base = 0;
    let trending = 0;
    for (const c of set) {
      base += pz.values[c];
      if (trend.has(c)) trending++;
    }
    const gap = pz.target - base;
    if (trending === 0 ? gap !== 0 : gap < 0 || gap % trending !== 0) return;
    for (let i = 0; i < set.length; i++)
      for (let j = i + 1; j < set.length; j++) if (banned.has(`${set[i]}-${set[j]}`)) return;
    out.push({ cells: [...set], turn: trending ? gap / trending : null });
  };
  const grow = (frontier: number[], seen: Set<number>) => {
    if (out.length > cap) return;
    if (set.length >= 2) consider();
    if (set.length === max) return;
    const tried = new Set(seen);
    for (let e = 0; e < frontier.length; e++) {
      const c = frontier[e];
      tried.add(c);
      const next = frontier.slice(e + 1);
      for (const n of pz.adj[c])
        if (n > set[0] && !tried.has(n) && !set.includes(n) && !next.includes(n)) next.push(n);
      set.push(c);
      grow(next, tried);
      set.pop();
    }
  };
  for (let s = 0; s < pz.cells.length; s++) {
    set.push(s);
    grow(
      pz.adj[s].filter((n) => n > s),
      new Set([s]),
    );
    set.pop();
  }
  return out.length > cap ? null : out;
}

export interface Difficulty {
  /** Pools that could be locked first. */
  openings: number;
  /** Cells with only one pool that could ever take them. */
  oneWay: number;
  /** Share of games a careful solver who never undoes finishes. */
  win: number;
}

/** The solver always works on the most boxed-in cell and picks any pool that fits. */
export function measure(
  pz: RiskPoolPuzzle,
  list: Candidate[],
  rng: Rng,
  trials: number,
): Difficulty {
  const byCell: Candidate[][] = pz.cells.map(() => []);
  for (const c of list) for (const i of c.cells) byCell[i].push(c);
  const n = pz.cells.length;
  const used = new Uint8Array(n);
  const free = (c: Candidate) => c.cells.every((i) => !used[i]);
  let wins = 0;
  for (let t = 0; t < trials; t++) {
    used.fill(0);
    let pooled = 0;
    let locked = 0;
    while (pooled < n) {
      const now = (c: Candidate) => c.turn === null || c.turn === locked;
      let best: Candidate[] | null = null;
      for (let i = 0; i < n && !(best && best.length === 0); i++) {
        if (used[i]) continue;
        const open = byCell[i].filter((c) => (c.turn === null || c.turn >= locked) && free(c));
        if (!best || open.length < best.length) best = open;
      }
      if (!best?.length) break;
      let options = best.filter(now);
      // Nothing for that cell adds up yet: lock something else and wait.
      if (!options.length) options = list.filter((c) => now(c) && free(c));
      if (!options.length) break;
      const chosen = pick(rng, options);
      for (const i of chosen.cells) used[i] = 1;
      pooled += chosen.cells.length;
      locked++;
    }
    if (pooled === n) wins++;
  }
  return {
    openings: list.filter((c) => c.turn === null || c.turn === 0).length,
    oneWay: byCell.filter((l) => l.length === 1).length,
    win: wins / trials,
  };
}

// ── Building ───────────────────────────────────────────────────────────────

/** Cuts the board into connected groups: the answer. */
function partition(rng: Rng, adj: number[][], sizes: number[], max: number): number[][] | null {
  const owner = adj.map(() => -1);
  const groups: number[][] = [];
  const room = (i: number) => adj[i].filter((x) => owner[x] < 0).length;
  for (;;) {
    const open = owner.flatMap((o, i) => (o < 0 ? [i] : []));
    if (!open.length) return groups;
    const least = Math.min(...open.map(room));
    const start = pick(
      rng,
      open.filter((i) => room(i) === least),
    );
    const want = pick(rng, sizes);
    const group = [start];
    owner[start] = groups.length;
    while (group.length < want) {
      const front = [...new Set(group.flatMap((c) => adj[c]).filter((x) => owner[x] < 0))];
      if (!front.length) break;
      const next = pick(rng, front);
      owner[next] = groups.length;
      group.push(next);
    }
    if (group.length === 1) {
      const host = adj[start]
        .map((x) => owner[x])
        .find((o) => o >= 0 && o < groups.length && groups[o].length < max);
      if (host === undefined) return null;
      owner[start] = host;
      groups[host].push(start);
      continue;
    }
    groups.push(group);
  }
}

/** Splits `total` into `k` parts, each 1–9. */
function split(rng: Rng, total: number, k: number): number[] | null {
  if (total < k || total > 9 * k) return null;
  const parts = new Array<number>(k).fill(1);
  for (let left = total - k; left > 0; ) {
    const i = Math.floor(rng() * k);
    if (parts[i] < 9) {
      parts[i]++;
      left--;
    }
  }
  return parts;
}

/**
 * Whether a pool can be built one tap at a time without passing through the
 * target early, which would lock it before it's finished.
 */
export function tapBuildable(pz: RiskPoolPuzzle, pool: number[]): boolean {
  const walk = (order: number[], sum: number): boolean => {
    if (order.length === pool.length) return true;
    return pool.some((c) => {
      if (order.includes(c)) return false;
      if (order.length && !order.some((o) => pz.adj[o].includes(c))) return false;
      const next = sum + pz.values[c];
      const early = order.length >= 1 && order.length + 1 < pool.length && next === pz.target;
      return !early && walk([...order, c], next);
    });
  };
  return walk([], 0);
}

/** One attempt at numbers, walls and pairs for a shape. */
export function buildBoard(rng: Rng, twist: Twist, mask: string[]): RiskPoolPuzzle | null {
  const rule = RULES[twist];
  const cells = cellsOf(mask);
  const grid = gridNeighbours(cells);
  const edges = grid.flatMap((l, a) => l.filter((b) => b > a).map((b): [number, number] => [a, b]));
  const walls = shuffle(rng, edges).slice(0, rule.walls ?? 0);
  const adj = withoutWalls(grid, walls);
  if (adj.some((l) => !l.length)) return null;
  const target = randInt(rng, ...rule.target);
  let groups: number[][] | null = null;
  for (let i = 0; i < 200 && !groups; i++) groups = partition(rng, adj, rule.sizes, rule.max);
  if (!groups) return null;
  groups = shuffle(rng, groups);

  const values = new Array<number>(cells.length).fill(0);
  const indices = groups.map((_, i) => i);
  const recovering = shuffle(
    rng,
    indices.filter((i) => (groups as number[][])[i].length >= 3),
  ).slice(0, rule.recoveries ?? 0);
  const trending = shuffle(
    rng,
    indices.filter((i) => i >= 1 && i <= 6 && i <= target - 4),
  ).slice(0, rule.trend ?? 0);
  if (trending.length < (rule.trend ?? 0)) return null;
  const trend: number[] = [];
  for (const [at, group] of groups.entries()) {
    const order = shuffle(rng, [...group]);
    if (recovering.includes(at)) {
      const negative = -randInt(rng, 2, 4);
      const rest = split(rng, target - negative, order.length - 1);
      if (!rest) return null;
      order.forEach((c, i) => {
        values[c] = i === 0 ? negative : rest[i - 1];
      });
      continue;
    }
    const parts = split(rng, target, order.length);
    if (!parts) return null;
    order.forEach((c, i) => {
      values[c] = parts[i];
    });
    if (trending.includes(at)) {
      // This cell grows by one per earlier pool, so it starts that much lower.
      const i = parts.findIndex((v) => v > at);
      if (i < 0) return null;
      values[order[i]] -= at;
      trend.push(order[i]);
    }
  }

  const pz: RiskPoolPuzzle = {
    twist,
    cols: mask[0].length,
    rows: mask.length,
    cells,
    adj,
    walls,
    pairs: [],
    trend,
    target,
    values,
    solution: groups.map((g) => [...g].sort((a, b) => a - b)),
  };
  if (recovering.length && !pz.solution.every((g) => tapBuildable(pz, g))) return null;
  if (rule.pairs) {
    // Keep apart near neighbours that sit in different pools of the answer
    // but could otherwise have been grouped.
    const owner: number[] = [];
    groups.forEach((g, i) => {
      for (const c of g) owner[c] = i;
    });
    const all = candidates(pz, rule.max);
    if (!all) return null;
    let loose = all.filter((c) => c.cells.some((x) => owner[x] !== owner[c.cells[0]]));
    const taken = new Set<number>();
    for (let k = 0; k < rule.pairs; k++) {
      let best: { pair: [number, number]; hits: number } | null = null;
      for (let a = 0; a < cells.length; a++)
        for (let b = a + 1; b < cells.length; b++) {
          if (owner[a] === owner[b] || taken.has(a) || taken.has(b)) continue;
          if (Math.abs(cells[a][0] - cells[b][0]) + Math.abs(cells[a][1] - cells[b][1]) > 2)
            continue;
          const hits =
            loose.filter((c) => c.cells.includes(a) && c.cells.includes(b)).length + rng();
          if (!best || hits > best.hits) best = { pair: [a, b], hits };
        }
      if (!best) return null;
      const [a, b] = best.pair;
      pz.pairs.push(best.pair);
      taken.add(a);
      taken.add(b);
      loose = loose.filter((c) => !(c.cells.includes(a) && c.cells.includes(b)));
    }
  }
  return pz;
}

export interface Built {
  puzzle: RiskPoolPuzzle;
  family: string;
  difficulty: Difficulty;
}

/**
 * Picks a shape first, then searches for numbers that make it hard enough, so
 * the search never steers which shapes turn up.
 */
export function boardFor(seed: string, twist: Twist, avoid: string[] = []): Built {
  const rule = RULES[twist];
  const rng = seededRng(`risk-pool-board:${seed}`);
  for (let shapes = 0; shapes < 40; shapes++) {
    const { family, mask } = makeShape(rng, rule.cells, twist === "lakes", avoid);
    for (let tries = 0; tries < 250; tries++) {
      const puzzle = buildBoard(rng, twist, mask);
      if (!puzzle) continue;
      const list = candidates(puzzle, rule.max);
      if (!list) continue;
      const quick = measure(puzzle, list, rng, 60);
      if (quick.openings < 20 || quick.oneWay > 3 || quick.win > rule.win) continue;
      const difficulty = measure(puzzle, list, rng, 600);
      // Hard, but never so hard that careful play almost cannot finish.
      if (difficulty.win <= rule.win && difficulty.win >= FLOOR)
        return { puzzle, family, difficulty };
    }
  }
  throw new Error(`no ${twist} board found for ${seed}`);
}
