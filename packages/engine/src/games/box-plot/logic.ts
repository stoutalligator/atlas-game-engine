import {
  type BoxPlotPanel,
  type ColorPicture,
  LIBRARY,
  isBoardChar,
  isFilledChar,
  pictureForDate,
} from "./library.js";

export const EMPTY = 0;
export const FILLED = 1;
export const MARKED = 2;
export type CellState = typeof EMPTY | typeof FILLED | typeof MARKED;

/**
 * One clued line: an unbroken straight run of board cells. On a square
 * board these are its rows and columns; on a shaped board a row that
 * crosses a gap is two lines, each with its own clue.
 */
export interface BoxPlotLine {
  dir: "row" | "col";
  /** Row-major indexes into the bounding box, in reading order. */
  cells: number[];
  clue: number[];
  /** Where the clue is drawn: "start" = left/top of the line, "end" = right/bottom. */
  side: "start" | "end";
  /**
   * A split corner: the void cell (row-major index) that holds this clue as
   * half of a diagonal split, shared with the line that turns the corner.
   * Corner clues are always a single number.
   */
  corner?: number;
}

export interface BoxPlotPuzzle {
  name: string;
  /** Bounding box. Squares have width === height. */
  width: number;
  height: number;
  /** The longest side, for sizing and the fastest plausible time. */
  size: number;
  /** false = outside the board (void). All true on a square. */
  inside: boolean[][];
  solution: boolean[][];
  /** Each filled cell's colour once solved; null for empty cells. */
  colors: (string | null)[][];
  /** The picture's palette colours, for the reveal's flicker. */
  palette: string[];
  lines: BoxPlotLine[];
  /** Number of board cells (excluding void). */
  cellCount: number;
  /** The rectangles of a linked-panels board; absent on silhouettes. */
  panels?: BoxPlotPanel[];
}

/** Lengths of consecutive filled runs, e.g. [T,T,F,T] → [2,1]. Empty line → []. */
export function runsOf(line: readonly boolean[]): number[] {
  const runs: number[] = [];
  let run = 0;
  for (const v of line) {
    if (v) run++;
    else if (run) {
      runs.push(run);
      run = 0;
    }
  }
  if (run) runs.push(run);
  return runs;
}

/** Pads rows to the bounding box (a short row ends in void). */
function boxOf(rows: readonly string[]) {
  const width = Math.max(...rows.map((r) => r.length));
  return { width, height: rows.length, grid: rows.map((r) => [...r.padEnd(width, " ")]) };
}

/**
 * Silhouette lines: every maximal straight run of board cells. A void cell
 * with the board to its right and below it is a split corner: the row that
 * starts right of it and the column that starts below it share it.
 */
function silhouetteLines(inside: boolean[][], width: number, height: number): BoxPlotLine[] {
  const lines: BoxPlotLine[] = [];
  const scan = (dir: "row" | "col", outer: number, inner: number) => {
    for (let o = 0; o < outer; o++) {
      let run: number[] = [];
      for (let i = 0; i <= inner; i++) {
        const [r, c] = dir === "row" ? [o, i] : [i, o];
        if (i < inner && inside[r][c]) run.push(r * width + c);
        else if (run.length) {
          lines.push({ dir, cells: run, clue: [], side: "start" });
          run = [];
        }
      }
    }
  };
  scan("row", height, width);
  scan("col", width, height);
  for (const l of lines) {
    const first = l.cells[0];
    const r = Math.floor(first / width);
    const c = first % width;
    // The corner is the void cell before the line, if the board also
    // continues on the other side of it (below it for a row, right of it for a column).
    const [cr, cc] = l.dir === "row" ? [r, c - 1] : [r - 1, c];
    if (cr < 0 || cc < 0) continue;
    const other = l.dir === "row" ? inside[cr + 1]?.[cc] : inside[cr]?.[cc + 1];
    if (other) l.corner = cr * width + cc;
  }
  return lines;
}

function panelLines(panels: readonly BoxPlotPanel[], width: number): BoxPlotLine[] {
  const lines: BoxPlotLine[] = [];
  for (const p of panels) {
    for (let r = p.r; r < p.r + p.h; r++)
      lines.push({
        dir: "row",
        cells: Array.from({ length: p.w }, (_, i) => r * width + p.c + i),
        clue: [],
        side: p.rowSide ?? "start",
      });
    for (let c = p.c; c < p.c + p.w; c++)
      lines.push({
        dir: "col",
        cells: Array.from({ length: p.h }, (_, i) => (p.r + i) * width + c),
        clue: [],
        side: p.colSide ?? "start",
      });
  }
  return lines;
}

export function buildPuzzle(picture: ColorPicture): BoxPlotPuzzle {
  const { width, height, grid } = boxOf(picture.rows);
  const inside = grid.map((row) => row.map(isBoardChar));
  const solution = grid.map((row) => row.map(isFilledChar));
  const flat = solution.flat();
  const lines = picture.panels?.length
    ? panelLines(picture.panels, width)
    : silhouetteLines(inside, width, height);
  for (const l of lines) l.clue = runsOf(l.cells.map((i) => flat[i]));
  return {
    name: picture.name,
    width,
    height,
    size: Math.max(width, height),
    inside,
    solution,
    colors: grid.map((row) => row.map((ch) => (isFilledChar(ch) ? picture.palette[ch] : null))),
    palette: [...new Set(Object.values(picture.palette))],
    lines,
    cellCount: inside.flat().filter(Boolean).length,
    panels: picture.panels?.length ? picture.panels : undefined,
  };
}

const sameRuns = (a: number[], b: number[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

export function lineMatches(cells: readonly CellState[], clue: number[]): boolean {
  return sameRuns(runsOf(cells.map((c) => c === FILLED)), clue);
}

/** Whether one line of the player's (row-major) cells matches its clue. */
export const lineDone = (line: BoxPlotLine, cells: readonly CellState[]) =>
  lineMatches(
    line.cells.map((i) => cells[i]),
    line.clue,
  );

/**
 * Solved when every line matches its clue (alternate solutions count).
 * `cells` is the bounding box, by rows.
 */
export function isSolved(puzzle: BoxPlotPuzzle, cells: readonly (readonly CellState[])[]): boolean {
  const flat = cells.flat();
  return puzzle.lines.every((l) => lineDone(l, flat));
}

// ── Check ──────────────────────────────────────────────────────────────

/** Seconds between checks, counted in active play (like Word Web's hint timer). */
export const CHECK_COOLDOWN_SEC = 10;

/**
 * Row-major indexes of the player's mistakes: a fill where the picture is
 * empty, or a ✕ where it's filled. Blank cells are never mistakes.
 */
export function findMistakes(puzzle: BoxPlotPuzzle, cells: readonly CellState[]): number[] {
  const out: number[] = [];
  cells.forEach((cell, i) => {
    const want = puzzle.solution[Math.floor(i / puzzle.width)][i % puzzle.width];
    if ((cell === FILLED && !want) || (cell === MARKED && want)) out.push(i);
  });
  return out;
}

// ── Line solver (used to guarantee no guessing is needed) ─────────────────

type Known = 0 | 1 | null;

/** All placements of `clue` in a line of length n consistent with `known`. */
function placements(clue: number[], known: Known[]): boolean[][] {
  const n = known.length;
  const out: boolean[][] = [];
  const line: boolean[] = new Array(n).fill(false);

  const fits = (from: number, to: number, value: boolean) => {
    for (let i = from; i < to; i++) {
      const k = known[i];
      if (k !== null && k !== (value ? 1 : 0)) return false;
    }
    return true;
  };

  const place = (idx: number, start: number) => {
    if (idx === clue.length) {
      if (fits(start, n, false)) out.push([...line]);
      return;
    }
    const len = clue[idx];
    const remaining = clue.slice(idx + 1).reduce((s, v) => s + v + 1, 0);
    for (let pos = start; pos + len + remaining <= n; pos++) {
      if (!fits(start, pos, false)) break;
      if (!fits(pos, pos + len, true)) continue;
      if (pos + len < n && known[pos + len] === 1) continue;
      for (let i = pos; i < pos + len; i++) line[i] = true;
      place(idx + 1, pos + len + 1);
      for (let i = pos; i < pos + len; i++) line[i] = false;
    }
  };

  place(0, 0);
  return out;
}

export interface LineSolveResult {
  /** The solved cells (row-major, void cells false), or null if guessing would be needed. */
  cells: boolean[] | null;
  /** Sweeps over every line until nothing changed: a rough difficulty signal. */
  passes: number;
}

/**
 * Line logic over any set of lines (cells are indexes 0…cellCount-1; cells
 * in no line are ignored). Solves only if every lined cell is forced.
 */
export function solveLines(
  cellCount: number,
  lines: readonly { cells: readonly number[]; clue: number[] }[],
): LineSolveResult {
  const known: Known[] = new Array(cellCount).fill(null);
  let passes = 0;
  let changed = true;
  while (changed) {
    changed = false;
    passes++;
    for (const l of lines) {
      const options = placements(
        l.clue,
        l.cells.map((i) => known[i]),
      );
      if (options.length === 0) return { cells: null, passes };
      l.cells.forEach((cell, i) => {
        if (known[cell] !== null) return;
        const first = options[0][i];
        if (options.every((o) => o[i] === first)) {
          known[cell] = first ? 1 : 0;
          changed = true;
        }
      });
    }
  }
  const lined = new Set(lines.flatMap((l) => l.cells));
  for (const i of lined) if (known[i] === null) return { cells: null, passes };
  return { cells: known.map((v) => v === 1), passes };
}

/** Solves a puzzle by line logic alone. */
export const solvePuzzle = (p: BoxPlotPuzzle) => solveLines(p.width * p.height, p.lines);

/**
 * Rectangular boards from row and column clues: the grid, or null if
 * guessing would be needed.
 */
export function lineSolve(rowClues: number[][], colClues: number[][]): boolean[][] | null {
  const rows = rowClues.length;
  const cols = colClues.length;
  const lines = [
    ...rowClues.map((clue, r) => ({
      clue,
      cells: Array.from({ length: cols }, (_, c) => r * cols + c),
    })),
    ...colClues.map((clue, c) => ({
      clue,
      cells: Array.from({ length: rows }, (_, r) => r * cols + c),
    })),
  ];
  const { cells } = solveLines(rows * cols, lines);
  return cells && Array.from({ length: rows }, (_, r) => cells.slice(r * cols, r * cols + cols));
}

// ── Daily selection ────────────────────────────────────────────────────────

/**
 * Today's puzzle from the built-in library: the weekday sets the size and
 * difficulty (library.ts BOX_PLOT_DAYS), and each weekday walks its own
 * pool without repeats. A host with a schedule passes its picture instead.
 */
export function boxPlotForDate(date: string, library: ColorPicture[] = LIBRARY): BoxPlotPuzzle {
  return buildPuzzle(pictureForDate(date, library));
}
