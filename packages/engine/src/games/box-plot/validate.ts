import { type ColorPicture, choppiness } from "./library.js";
import { type BoxPlotLine, type BoxPlotPuzzle, buildPuzzle, solvePuzzle } from "./logic.js";

// The content pipeline's gate for Box Plot pictures, square or shaped:
// every rule a picture must pass before a person reviews it. Pure, like
// Doodle's validators, so the host's scripts and tests share it.

export const BOX_PLOT_LIMITS = {
  /** Board cells (void excluded). 12×12 is 144. */
  maxCells: 150,
  minCells: 25,
  /** Lines one cell long give that cell away; a few are fine. */
  maxOneCellLines: 2,
  /**
   * Share of the cells along the inner outline (next to void inside the
   * bounding box) that may be filled. Higher, and the board's shape traces
   * the picture and gives it away.
   */
  maxOutlineFill: 0.4,
  /** A panel cell may belong to at most this many panels. */
  maxPanelsPerCell: 2,
} as const;

/**
 * How many cells a clue needs, at the smallest cell size the board allows
 * (22px, 11px digits). Row clues are laid out across, column clues stacked.
 * Estimates for layout rules, kept a little generous.
 */
export function clueCells(clue: readonly number[], dir: "row" | "col"): number {
  const nums = clue.length ? clue : [0];
  const raw =
    dir === "row"
      ? nums.reduce((t, v) => t + String(v).length * 0.3, 0) + (nums.length - 1) * 0.32 + 0.64
      : nums.length * 0.575 + 0.45;
  return Math.max(1, Math.ceil(raw - 0.1));
}

export interface BoxPlotMetrics {
  width: number;
  height: number;
  cells: number;
  lines: number;
  /** Line-logic sweeps to solve; 0 if it can't be solved without guessing. */
  passes: number;
  choppiness: number;
  oneCellLines: number;
  /** Split corners, and how many of their clues are 0 (allowed, but avoided). */
  corners: number;
  zeroCorners: number;
  /** Share of inner-outline cells that are filled (see BOX_PLOT_LIMITS.maxOutlineFill). */
  outlineFill: number;
}

export interface BoxPlotValidation {
  ok: boolean;
  /** Why it fails, in words a reviewer can read. Empty when ok. */
  problems: string[];
  metrics: BoxPlotMetrics;
}

const at = (p: BoxPlotPuzzle, i: number) =>
  `row ${Math.floor(i / p.width) + 1}, column ${(i % p.width) + 1}`;

/** Every rule a picture must pass before review. */
export function validateBoxPlotSource(picture: ColorPicture): BoxPlotValidation {
  const problems: string[] = [];
  const empty: BoxPlotMetrics = {
    width: 0,
    height: 0,
    cells: 0,
    lines: 0,
    passes: 0,
    choppiness: 0,
    oneCellLines: 0,
    corners: 0,
    zeroCorners: 0,
    outlineFill: 0,
  };

  // ── Format ──
  if (!picture.name?.trim()) problems.push("No name.");
  if (!picture.rows?.length) return { ok: false, problems: ["No rows."], metrics: empty };
  for (const [k, v] of Object.entries(picture.palette ?? {}))
    if (k.length !== 1 || k === "." || k === " " || typeof v !== "string")
      problems.push(`Bad palette key "${k}".`);
  const used = new Set(picture.rows.join("").replace(/[. ]/g, ""));
  for (const ch of used) if (!picture.palette?.[ch]) problems.push(`No colour for "${ch}".`);
  if (!used.size) problems.push("The picture is empty.");
  if (problems.length) return { ok: false, problems, metrics: empty };

  const p = buildPuzzle(picture);
  const { width: W, height: H, inside } = p;
  const isIn = (r: number, c: number) => r >= 0 && c >= 0 && r < H && c < W && inside[r][c];

  // ── Size ──
  if (p.cellCount > BOX_PLOT_LIMITS.maxCells)
    problems.push(`${p.cellCount} cells; the most is ${BOX_PLOT_LIMITS.maxCells}.`);
  if (p.cellCount < BOX_PLOT_LIMITS.minCells)
    problems.push(`${p.cellCount} cells; the fewest is ${BOX_PLOT_LIMITS.minCells}.`);
  for (let r = 0; r < H; r++)
    if (!inside[r].some(Boolean)) problems.push(`Row ${r + 1} has no board.`);
  for (let c = 0; c < W; c++)
    if (!inside.some((row) => row[c])) problems.push(`Column ${c + 1} has no board.`);

  // ── Shape: one piece, no holes (a U's open gap is fine) ──
  const flood = (start: [number, number][], ok: (r: number, c: number) => boolean) => {
    const seen = new Set(start.map(([r, c]) => r * W + c));
    const queue = [...start];
    while (queue.length) {
      const [r, c] = queue.pop() as [number, number];
      for (const [dr, dc] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nc < 0 || nr >= H || nc >= W || seen.has(nr * W + nc) || !ok(nr, nc))
          continue;
        seen.add(nr * W + nc);
        queue.push([nr, nc]);
      }
    }
    return seen;
  };
  const firstIn = inside.flat().indexOf(true);
  const piece = flood([[Math.floor(firstIn / W), firstIn % W]], isIn);
  if (piece.size !== p.cellCount) problems.push("The board is in more than one piece.");
  const edgeVoid: [number, number][] = [];
  for (let r = 0; r < H; r++)
    for (let c = 0; c < W; c++)
      if (!inside[r][c] && (r === 0 || c === 0 || r === H - 1 || c === W - 1))
        edgeVoid.push([r, c]);
  const open = flood(edgeVoid, (r, c) => !inside[r][c]);
  const voidCount = W * H - p.cellCount;
  if (open.size !== voidCount)
    problems.push("The board has a hole (only open gaps, like a U, are allowed).");

  // ── Panels ──
  if (p.panels) {
    const count = new Array(W * H).fill(0);
    for (const [k, pn] of p.panels.entries()) {
      if (pn.r < 0 || pn.c < 0 || pn.h < 1 || pn.w < 1 || pn.r + pn.h > H || pn.c + pn.w > W) {
        problems.push(`Panel ${k + 1} goes outside the picture.`);
        continue;
      }
      for (let r = pn.r; r < pn.r + pn.h; r++)
        for (let c = pn.c; c < pn.c + pn.w; c++) count[r * W + c]++;
    }
    count.forEach((n, i) => {
      const r = Math.floor(i / W);
      const c = i % W;
      if (n > 0 !== inside[r][c])
        problems.push(
          `At ${at(p, i)} the rows say ${inside[r][c] ? "board" : "void"} but the panels don't.`,
        );
      if (n > BOX_PLOT_LIMITS.maxPanelsPerCell) problems.push(`${at(p, i)} is in ${n} panels.`);
    });
  }

  // ── Solvable by logic alone ──
  const solved = solvePuzzle(p);
  if (!solved.cells) problems.push("Can't be solved by line logic alone (it would need guessing).");

  // ── Clues: corners, gaps and room ──
  const lines = p.lines;
  const corners = new Map<number, BoxPlotLine[]>();
  for (const l of lines)
    if (l.corner !== undefined) corners.set(l.corner, [...(corners.get(l.corner) ?? []), l]);
  let zeroCorners = 0;
  for (const [cell, pair] of corners)
    for (const l of pair) {
      if (l.clue.length > 1)
        problems.push(
          `The corner at ${at(p, cell)} holds the ${l.dir} clue “${l.clue.join(" ")}”; corner clues must be one number.`,
        );
      if (l.clue.length === 0) zeroCorners++;
    }
  if (!p.panels) problems.push(...clueRoomProblems(p));
  const oneCellLines = lines.filter((l) => l.cells.length === 1).length;
  if (oneCellLines > BOX_PLOT_LIMITS.maxOneCellLines)
    problems.push(
      `${oneCellLines} one-cell lines (each gives a cell away); the most is ${BOX_PLOT_LIMITS.maxOneCellLines}.`,
    );

  // ── Doesn't give the picture away ──
  let rim = 0;
  let rimFilled = 0;
  for (let r = 0; r < H; r++)
    for (let c = 0; c < W; c++) {
      if (!inside[r][c]) continue;
      const touchesVoid = [
        [r - 1, c],
        [r + 1, c],
        [r, c - 1],
        [r, c + 1],
      ].some(([nr, nc]) => nr >= 0 && nc >= 0 && nr < H && nc < W && !inside[nr][nc]);
      if (!touchesVoid) continue;
      rim++;
      if (p.solution[r][c]) rimFilled++;
    }
  const outlineFill = rim ? rimFilled / rim : 0;
  if (outlineFill > BOX_PLOT_LIMITS.maxOutlineFill)
    problems.push(
      `${Math.round(outlineFill * 100)}% of the cells along the outline are filled; the shape gives the picture away (most is ${Math.round(BOX_PLOT_LIMITS.maxOutlineFill * 100)}%).`,
    );

  return {
    ok: problems.length === 0,
    problems,
    metrics: {
      width: W,
      height: H,
      cells: p.cellCount,
      lines: lines.length,
      passes: solved.cells ? solved.passes : 0,
      choppiness: Math.round(choppiness(picture.rows) * 100) / 100,
      oneCellLines,
      corners: corners.size,
      zeroCorners,
      outlineFill: Math.round(outlineFill * 100) / 100,
    },
  };
}

/**
 * Silhouette clue room: each clue sits in the void before its line (left of
 * a row, above a column). Where the void reaches the edge the clue can spill
 * into the margin; an inside gap (a U) must be wide enough. Split corners
 * hold their own clues. No two clues may claim the same void cell.
 */
function clueRoomProblems(p: BoxPlotPuzzle): string[] {
  const out: string[] = [];
  const W = p.width;
  const claimed = new Map<number, string>();
  for (const l of p.lines) if (l.corner !== undefined) claimed.set(l.corner, "a split corner");
  for (const l of p.lines) {
    if (l.corner !== undefined) continue;
    const first = l.cells[0];
    const r = Math.floor(first / W);
    const c = first % W;
    const step = l.dir === "row" ? -1 : -W;
    const room: number[] = [];
    for (let i = first + step, rr = r, cc = c; ; i += step) {
      if (l.dir === "row") cc--;
      else rr--;
      if (rr < 0 || cc < 0) break;
      if (p.inside[rr][cc]) {
        room.push(-1); // the gap is closed: an inside gap
        break;
      }
      room.push(i);
    }
    const closed = room.at(-1) === -1;
    const gap = room.filter((i) => i >= 0);
    const need = clueCells(l.clue, l.dir);
    const name = `the ${l.dir} clue “${(l.clue.length ? l.clue : [0]).join(" ")}” at ${at(p, first)}`;
    if (closed && gap.length < need)
      out.push(`No room for ${name}: the gap is ${gap.length} wide, it needs ${need}.`);
    for (const i of gap.slice(0, need)) {
      const other = claimed.get(i);
      if (other) out.push(`${name[0].toUpperCase()}${name.slice(1)} runs into ${other}.`);
      else claimed.set(i, name);
    }
  }
  return out;
}
