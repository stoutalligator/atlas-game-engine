import { dayIndex, weekday } from "../../core/daily.js";
import { seededRng, shuffle } from "../../core/rng.js";
import { SIZE_5 } from "./art/size5.js";
import { SIZE_7 } from "./art/size7.js";
import { SIZE_8 } from "./art/size8.js";
import { SIZE_10 } from "./art/size10.js";
import { SIZE_12 } from "./art/size12.js";

// The Box Plot library: pictures whose rows also carry their colours.
// "." is an empty cell, " " is outside the board (void), and every other
// character is a palette key, so one string gives the board's shape, the
// picture the player solves, and the colours it flips to once it's solved.
//
//   { name: "Flame", palette: { R: "#dc2626", O: "#f97316", Y: "#facc15" },
//     rows: ["...R....", "..RR....", …] }
//
// The built-in daily library is all squares. Shaped boards (a union of
// rectangles, with void around them) come from the host's schedule:
//
//   rows: ["   .KK.   ",      a 4-wide top on
//          "  .WWWW.  ",      a 6-wide middle on
//          "BB.WRWW.BB", …]   a 10-wide base
//
// With `panels`, the rectangles overlap instead and each keeps its own rows
// and columns, so a cell where two panels overlap answers to both.

/** One rectangle of a linked-panels board, in cells of the bounding box. */
export interface BoxPlotPanel {
  r: number;
  c: number;
  h: number;
  w: number;
  /** Which side its row clues sit on (default "start" = left). */
  rowSide?: "start" | "end";
  /** Which side its column clues sit on (default "start" = top). */
  colSide?: "start" | "end";
}

export interface ColorPicture {
  name: string;
  /** Palette key → CSS colour. Keys are single characters other than "." and " ". */
  palette: Record<string, string>;
  /** One string per row of the bounding box ("." empty, " " void). */
  rows: string[];
  /** Linked panels: the board's rectangles, each with its own clues. */
  panels?: BoxPlotPanel[];
}

/** Grid sizes the player view supports. */
export const BOX_PLOT_SIZES = [5, 7, 8, 10, 12] as const;
export type BoxPlotSize = (typeof BOX_PLOT_SIZES)[number];

export interface BoxPlotDay {
  size: BoxPlotSize;
  /**
   * Harder days at a size share its pool with an easier day: the easier day
   * takes the smoother half (long runs like "7"), this day the choppier half
   * (broken runs like "1 3 1").
   */
  choppy: boolean;
}

/** Index = weekday (0 Sunday … 6 Saturday). Easy Monday → hardest Sunday. */
export const BOX_PLOT_DAYS: Record<number, BoxPlotDay> = {
  1: { size: 5, choppy: false },
  2: { size: 7, choppy: false },
  3: { size: 8, choppy: false },
  4: { size: 10, choppy: false },
  5: { size: 10, choppy: true },
  6: { size: 12, choppy: false },
  0: { size: 12, choppy: true },
};

/** Weekdays drawing on each size: one, or an easier and a choppier day. */
const daysForSize = (size: number) =>
  Object.entries(BOX_PLOT_DAYS)
    .filter(([, d]) => d.size === size)
    .map(([wd, d]) => ({ wd: Number(wd), ...d }));

/**
 * The line shown once a picture is revealed: "It's an owl." Names are
 * singular things ("Bunch of grapes", not "Grapes") so this always reads.
 */
export function pictureHeadline(name: string): string {
  const noun = name.toLowerCase();
  const article = /^[aeiou]/.test(noun) && !/^(uni|use|eu|one)/.test(noun) ? "an" : "a";
  return `It's ${article} ${noun}.`;
}

/** Whether a picture cell is filled. */
export const isFilledChar = (ch: string) => ch !== "." && ch !== " ";

/** Whether a picture cell is part of the board (not void). */
export const isBoardChar = (ch: string) => ch !== " ";

/**
 * How broken up a picture's clues are: the average number of runs per line
 * (each unbroken stretch of board in a row or column). A solid block scores
 * 1; a checkerboard scores about size / 2.
 */
export function choppiness(rows: readonly string[]): number {
  const width = Math.max(...rows.map((r) => r.length));
  const padded = rows.map((r) => r.padEnd(width, " "));
  const cols = Array.from({ length: width }, (_, c) => padded.map((r) => r[c]).join(""));
  const lines = [...padded, ...cols].flatMap((l) => l.split(" ").filter(Boolean));
  const runs = lines.reduce((t, line) => t + (line.match(/[^.]+/g)?.length ?? 0), 0);
  return runs / lines.length;
}

/** Every picture, any size. */
export const LIBRARY: ColorPicture[] = [...SIZE_5, ...SIZE_7, ...SIZE_8, ...SIZE_10, ...SIZE_12];

/**
 * The pictures a weekday draws from: its size, then — when two days share
 * the size — its half by choppiness. Ties keep library order.
 */
export function poolFor(wd: number, library: ColorPicture[] = LIBRARY): ColorPicture[] {
  const day = BOX_PLOT_DAYS[wd];
  const sized = library.filter((p) => p.rows.length === day.size);
  const sharing = daysForSize(day.size);
  if (sharing.length < 2) return sized;
  const ranked = [...sized].sort((a, b) => choppiness(a.rows) - choppiness(b.rows));
  const half = Math.ceil(ranked.length / 2);
  return day.choppy ? ranked.slice(half) : ranked.slice(0, half);
}

/**
 * Today's picture: each weekday walks its own fixed shuffle of its pool, one
 * step a week, so a picture doesn't repeat until the pool has been used.
 * Falls back to the whole library if a pool is empty.
 */
export function pictureForDate(date: string, library: ColorPicture[] = LIBRARY): ColorPicture {
  const wd = weekday(date);
  const pool = poolFor(wd, library);
  const list = pool.length ? pool : library;
  const order = shuffle(
    seededRng(`box-plot:order:${wd}`),
    list.map((_, i) => i),
  );
  const week = Math.floor(dayIndex(date) / 7);
  return list[order[((week % order.length) + order.length) % order.length]];
}
