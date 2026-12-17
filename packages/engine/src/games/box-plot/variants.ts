import { type ColorPicture, isBoardChar } from "./library.js";
import { type BoxPlotMetrics, validateBoxPlotSource } from "./validate.js";

// Draft puzzles for the content pipeline: from one source picture, the
// boards worth putting in front of a reviewer. A square picture gives its
// square and, when its corners are empty enough, a silhouette carved from
// them. A picture drawn shaped (void or panels) is its own one draft.
// Pure, so the host's pipeline and the tests share it.

export type BoxPlotKind = "square" | "silhouette" | "panels";
export type BoxPlotDifficulty = "easy" | "medium" | "hard";
export const BOX_PLOT_DIFFICULTIES: readonly BoxPlotDifficulty[] = ["easy", "medium", "hard"];

/** How a draft was made from its source. */
export type BoxPlotVariantKey = "square" | "carved" | "drawn";

export interface BoxPlotCandidate {
  key: BoxPlotVariantKey;
  kind: BoxPlotKind;
  picture: ColorPicture;
  metrics: BoxPlotMetrics;
  /** Rough solving effort (see boxPlotEffort); orders puzzles within a difficulty. */
  effort: number;
  difficulty: BoxPlotDifficulty;
}

export function boxPlotKind(picture: ColorPicture): BoxPlotKind {
  if (picture.panels?.length) return "panels";
  return picture.rows.some((r) => [...r].some((ch) => !isBoardChar(ch))) ||
    new Set(picture.rows.map((r) => r.length)).size > 1 ||
    picture.rows.length !== picture.rows[0]?.length
    ? "silhouette"
    : "square";
}

/**
 * Rough solving effort: the board's cells, weighted up for every extra
 * line-logic sweep it takes and for broken-up clues ("1 3 1" over "5").
 * A 5×5 lands near 25–40, a 12×12 near 150–260.
 */
export function boxPlotEffort(m: Pick<BoxPlotMetrics, "cells" | "passes" | "choppiness">): number {
  const sweeps = 1 + 0.12 * Math.max(0, m.passes - 2);
  const chop = 0.75 + 0.25 * m.choppiness;
  return Math.round(m.cells * sweeps * chop);
}

/** Effort bands: below `easy` is easy, below `medium` is medium, the rest hard. */
export const BOX_PLOT_EFFORT_BANDS = { easy: 70, medium: 135 } as const;

export function boxPlotDifficulty(effort: number): BoxPlotDifficulty {
  if (effort < BOX_PLOT_EFFORT_BANDS.easy) return "easy";
  if (effort < BOX_PLOT_EFFORT_BANDS.medium) return "medium";
  return "hard";
}

/** Carving rules: notches keep this many empty cells from the picture, and are at least this big. */
export const BOX_PLOT_CARVE = {
  margin: 1,
  minSide: 2,
  /** A silhouette must lose at least this share of the square, or it's still a square. */
  minRemoved: 0.12,
} as const;

/**
 * Cuts the largest empty rectangle out of each corner of a square picture,
 * keeping a margin of empty cells between the cut and the picture so the
 * outline never traces it. Returns null when nothing worth cutting.
 */
export function carveSilhouette(
  picture: ColorPicture,
  opts: { margin?: number; minSide?: number } = {},
): ColorPicture | null {
  const margin = opts.margin ?? BOX_PLOT_CARVE.margin;
  const minSide = opts.minSide ?? BOX_PLOT_CARVE.minSide;
  const n = picture.rows.length;
  if (picture.panels?.length || picture.rows.some((r) => r.length !== n)) return null;
  const grid = picture.rows.map((r) => [...r]);
  const open = (r: number, c: number) =>
    r < 0 || c < 0 || r >= n || c >= n || grid[r][c] === "." || grid[r][c] === " ";
  let cut = 0;
  for (let corner = 0; corner < 4; corner++) {
    // Grow from the corner as if it were the top-left one.
    const at = (r: number, c: number) =>
      [corner & 2 ? n - 1 - r : r, corner & 1 ? n - 1 - c : c] as const;
    let best: { h: number; w: number } | null = null;
    for (let h = minSide; h <= n - 3; h++)
      for (let w = minSide; w <= n - 3; w++) {
        if (best && h * w <= best.h * best.w) continue;
        let ok = true;
        for (let r = 0; r < h + margin && ok; r++)
          for (let c = 0; c < w + margin && ok; c++) if (!open(...at(r, c))) ok = false;
        if (ok) best = { h, w };
      }
    if (!best) continue;
    for (let r = 0; r < best.h; r++)
      for (let c = 0; c < best.w; c++) {
        const [rr, cc] = at(r, c);
        if (grid[rr][cc] !== " ") cut++;
        grid[rr][cc] = " ";
      }
  }
  if (cut < BOX_PLOT_CARVE.minRemoved * n * n) return null;
  return { ...picture, rows: grid.map((r) => r.join("")) };
}

function candidate(
  key: BoxPlotVariantKey,
  picture: ColorPicture,
): { candidate: BoxPlotCandidate | null; problems: string[] } {
  const v = validateBoxPlotSource(picture);
  if (!v.ok) return { candidate: null, problems: v.problems };
  const effort = boxPlotEffort(v.metrics);
  return {
    candidate: {
      key,
      kind: boxPlotKind(picture),
      picture,
      metrics: v.metrics,
      effort,
      difficulty: boxPlotDifficulty(effort),
    },
    problems: [],
  };
}

/**
 * The drafts one source gives, each already through validateBoxPlotSource.
 * `problems` lists why a draft was dropped (keyed by its variant key), so the
 * pipeline can report a source that gives nothing.
 */
export function boxPlotCandidates(picture: ColorPicture): {
  candidates: BoxPlotCandidate[];
  problems: Partial<Record<BoxPlotVariantKey, string[]>>;
} {
  const out: BoxPlotCandidate[] = [];
  const problems: Partial<Record<BoxPlotVariantKey, string[]>> = {};
  const add = (key: BoxPlotVariantKey, pic: ColorPicture) => {
    const r = candidate(key, pic);
    if (r.candidate) out.push(r.candidate);
    else problems[key] = r.problems;
  };
  if (boxPlotKind(picture) === "square") {
    add("square", picture);
    const carved = carveSilhouette(picture);
    if (carved) add("carved", carved);
  } else add("drawn", picture);
  return { candidates: out, problems };
}
