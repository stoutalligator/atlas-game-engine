import { weekday } from "../../core/daily.js";
import { generateSquarePool } from "./legacy.js";
import { RISK_POOL_BOARDS } from "./library.js";

// Risk Pool: every cell is a policyholder showing their expected claims.
// Group neighbours into pools whose claims add up to exactly the target
// premium, until every policyholder is pooled. Any valid pooling wins.
//
// The board's shape changes from day to day, and each weekday adds its own
// rule. The two are independent: any shape can turn up with any rule.

/** The first day played on the board library. Earlier days are the square boards. */
export const BOARDS_FROM = "2027-01-04";

export type Twist =
  | "open"
  | "lakes"
  | "walls"
  | "correlated"
  | "recoveries"
  | "walls-correlated"
  | "trend";

/** Sunday first. */
export const TWIST_BY_WEEKDAY: Twist[] = [
  "trend",
  "open",
  "lakes",
  "walls",
  "correlated",
  "recoveries",
  "walls-correlated",
];

export interface RiskPoolPuzzle {
  twist: Twist;
  cols: number;
  rows: number;
  /** [column, row] of each policyholder, in reading order. */
  cells: Array<[number, number]>;
  /** Cells each cell can pool with directly: its grid neighbours, minus walls. */
  adj: number[][];
  walls: Array<[number, number]>;
  /** Correlated risks: two cells that can never share a pool. */
  pairs: Array<[number, number]>;
  /** Cells worth one more for every pool locked before theirs. */
  trend: number[];
  target: number;
  values: number[];
  /** One valid pooling, in locking order, used for hints. */
  solution: number[][];
}

export const POOL_COLORS = 6;

/** Grid neighbours of every cell. */
export function gridNeighbours(cells: Array<[number, number]>): number[][] {
  const at = new Map(cells.map(([x, y], i) => [`${x},${y}`, i]));
  return cells.map(([x, y]) =>
    [
      [x, y - 1],
      [x, y + 1],
      [x - 1, y],
      [x + 1, y],
    ]
      .map(([a, b]) => at.get(`${a},${b}`))
      .filter((i): i is number => i !== undefined),
  );
}

export function cellsOf(mask: string[]): Array<[number, number]> {
  const cells: Array<[number, number]> = [];
  mask.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      if (ch === "#") cells.push([x, y]);
    });
  });
  return cells;
}

export function withoutWalls(adj: number[][], walls: Array<[number, number]>): number[][] {
  const blocked = new Set(walls.flatMap(([a, b]) => [`${a}-${b}`, `${b}-${a}`]));
  return adj.map((list, i) => list.filter((j) => !blocked.has(`${i}-${j}`)));
}

export function isConnected(cells: number[], adj: number[][]): boolean {
  if (cells.length === 0) return false;
  const set = new Set(cells);
  const seen = new Set([cells[0]]);
  const stack = [cells[0]];
  while (stack.length) {
    const cur = stack.pop() as number;
    for (const n of adj[cur])
      if (set.has(n) && !seen.has(n)) {
        seen.add(n);
        stack.push(n);
      }
  }
  return seen.size === set.size;
}

/** What a cell is worth in the pool locked after `locked` others. */
export function cellValue(pz: RiskPoolPuzzle, i: number, locked: number): number {
  return pz.values[i] + (pz.trend.includes(i) ? locked : 0);
}

export function poolSum(cells: number[], pz: RiskPoolPuzzle, locked: number): number {
  return cells.reduce((s, i) => s + cellValue(pz, i, locked), 0);
}

/** Whether `i` is correlated with a cell already in `cells`. */
export function isCorrelated(pz: RiskPoolPuzzle, i: number, cells: number[]): boolean {
  return pz.pairs.some(
    ([a, b]) => (a === i && cells.includes(b)) || (b === i && cells.includes(a)),
  );
}

export function isValidPool(cells: number[], pz: RiskPoolPuzzle, locked = 0): boolean {
  return (
    cells.length >= 2 &&
    new Set(cells).size === cells.length &&
    poolSum(cells, pz, locked) === pz.target &&
    isConnected(cells, pz.adj) &&
    !cells.some((i) => isCorrelated(pz, i, cells))
  );
}

/** `pools` is in locking order: it matters when the board has a claims trend. */
export function isComplete(pz: RiskPoolPuzzle, pools: number[][]): boolean {
  const covered = new Set<number>();
  for (const [at, pool] of pools.entries()) {
    if (!isValidPool(pool, pz, at)) return false;
    for (const i of pool) {
      if (covered.has(i)) return false;
      covered.add(i);
    }
  }
  return covered.size === pz.cells.length;
}

/**
 * The pools that break when pool `index` is broken up. Later pools move down a
 * place, so any of them holding a trend cell no longer adds up.
 */
export function releasedBy(pz: RiskPoolPuzzle, pools: number[][], index: number): number[] {
  return pools
    .map((_, k) => k)
    .filter((k) => k === index || (k > index && pools[k].some((i) => pz.trend.includes(i))));
}

/** Picks a colour index that differs from every pool touching this one. */
export function pickPoolColor(
  cells: number[],
  pools: number[][],
  colors: number[],
  pz: RiskPoolPuzzle,
): number {
  const near = gridNeighbours(pz.cells);
  const touching = new Set<number>();
  const mine = new Set(cells);
  pools.forEach((pool, idx) => {
    if (pool.some((i) => near[i].some((n) => mine.has(n)))) touching.add(colors[idx]);
  });
  for (let k = 0; k < POOL_COLORS; k++) {
    const color = (pools.length + k) % POOL_COLORS;
    if (!touching.has(color)) return color;
  }
  return pools.length % POOL_COLORS;
}

// ── Today's board ──────────────────────────────────────────────────────────

const pairsOf = (s: string): Array<[number, number]> =>
  s ? s.split(",").map((p) => p.split("-").map(Number) as [number, number]) : [];
const numbers = (s: string): number[] => (s ? s.split(",").map(Number) : []);

/** Reads one library line: target|mask|values|walls|pairs|trend|solution. */
export function decodeBoard(line: string, twist: Twist): RiskPoolPuzzle {
  const [target, mask, values, walls, pairs, trend, solution] = line.split("|");
  const rows = mask.split("/");
  const cells = cellsOf(rows);
  const wallList = pairsOf(walls);
  return {
    twist,
    cols: rows[0].length,
    rows: rows.length,
    cells,
    adj: withoutWalls(gridNeighbours(cells), wallList),
    walls: wallList,
    pairs: pairsOf(pairs),
    trend: numbers(trend),
    target: Number(target),
    values: numbers(values),
    solution: solution.split(";").map(numbers),
  };
}

export function encodeBoard(pz: RiskPoolPuzzle): string {
  const mask = Array.from({ length: pz.rows }, () => new Array<string>(pz.cols).fill("."));
  for (const [x, y] of pz.cells) mask[y][x] = "#";
  const pairs = (list: Array<[number, number]>) => list.map((p) => p.join("-")).join(",");
  return [
    pz.target,
    mask.map((r) => r.join("")).join("/"),
    pz.values.join(","),
    pairs(pz.walls),
    pairs(pz.pairs),
    pz.trend.join(","),
    pz.solution.map((g) => g.join(",")).join(";"),
  ].join("|");
}

function squareBoard(date: string): RiskPoolPuzzle {
  const { size, target, values, solution } = generateSquarePool(date);
  const cells = Array.from({ length: size * size }, (_, i): [number, number] => [
    i % size,
    Math.floor(i / size),
  ]);
  return {
    twist: "open",
    cols: size,
    rows: size,
    cells,
    adj: gridNeighbours(cells),
    walls: [],
    pairs: [],
    trend: [],
    target,
    values,
    solution,
  };
}

export function generateRiskPool(date: string): RiskPoolPuzzle {
  if (date < BOARDS_FROM) return squareBoard(date);
  const day = Math.round(
    (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${BOARDS_FROM}T00:00:00Z`)) / 86_400_000,
  );
  // The library holds whole weeks from a Monday, so weekdays stay lined up.
  return decodeBoard(
    RISK_POOL_BOARDS[day % RISK_POOL_BOARDS.length],
    TWIST_BY_WEEKDAY[weekday(date)],
  );
}

// ── Hints ──────────────────────────────────────────────────────────────────

export type Hint = { kind: "reveal"; cells: number[] } | { kind: "break"; pool: number };

/**
 * Reveals a pool from the published solution that fits now; if none does,
 * points at the player's pool that's in the way.
 */
export function nextHint(pz: RiskPoolPuzzle, pools: number[][]): Hint | null {
  const pooled = new Set(pools.flat());
  if (pooled.size === pz.cells.length) return null;
  const free = pz.solution.filter((g) => g.every((i) => !pooled.has(i)));
  const fits = free.find((g) => isValidPool(g, pz, pools.length));
  if (fits) return { kind: "reveal", cells: fits };
  const key = (cells: number[]) => [...cells].sort((a, b) => a - b).join(",");
  const published = new Set(pz.solution.map(key));
  const stray = pools.findIndex((p) => !published.has(key(p)));
  if (stray >= 0) return { kind: "break", pool: stray };
  // Every pool is published, but a trend pool's turn has passed: go back to it.
  const turn = Math.min(
    ...free.map((g) => {
      const trending = g.filter((i) => pz.trend.includes(i)).length;
      const base = g.reduce((s, i) => s + pz.values[i], 0);
      return trending ? (pz.target - base) / trending : Number.POSITIVE_INFINITY;
    }),
  );
  return { kind: "break", pool: Math.min(turn, pools.length - 1) };
}
