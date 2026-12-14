import { describe, expect, it } from "vitest";
import { SHAPED_SAMPLES } from "../games/box-plot/art/shapedSamples.js";
import { type ColorPicture, LIBRARY, choppiness } from "../games/box-plot/library.js";
import {
  type CellState,
  EMPTY,
  FILLED,
  MARKED,
  buildPuzzle,
  findMistakes,
  isSolved,
  solvePuzzle,
} from "../games/box-plot/logic.js";
import { BOX_PLOT_LIMITS, clueCells, validateBoxPlotSource } from "../games/box-plot/validate.js";
import { verifyGameResult } from "../server-entry.js";

const sample = (name: string) => {
  const s = SHAPED_SAMPLES.find((p) => p.name === name);
  if (!s) throw new Error(name);
  return s;
};
const pic = (rows: string[], extra: Partial<ColorPicture> = {}): ColorPicture => ({
  name: "Test",
  palette: { X: "#000" },
  rows,
  ...extra,
});
const solvedCells = (p: ReturnType<typeof buildPuzzle>) =>
  p.solution.map((row) => row.map((v): CellState => (v ? FILLED : EMPTY)));

describe("box plot: shaped boards", () => {
  it("a square builds one line per row and column, exactly as before", () => {
    const p = buildPuzzle(pic(["XX.", ".X.", "XXX"]));
    expect([p.width, p.height, p.size, p.cellCount]).toEqual([3, 3, 3, 9]);
    expect(p.lines.filter((l) => l.dir === "row").map((l) => l.clue)).toEqual([[2], [1], [3]]);
    expect(p.lines.filter((l) => l.dir === "col").map((l) => l.clue)).toEqual([[1, 1], [3], [1]]);
    expect(p.lines.every((l) => l.side === "start" && l.corner === undefined)).toBe(true);
  });

  it("a row that crosses a gap becomes two lines, each with its own clue", () => {
    // A U: the top row's gap splits it.
    const p = buildPuzzle(pic(["X.   XX", "XX   .X", "XXXXXXX"]));
    const top = p.lines.filter((l) => l.dir === "row" && l.cells[0] < p.width);
    expect(top.map((l) => [l.cells, l.clue])).toEqual([
      [[0, 1], [1]],
      [[5, 6], [2]],
    ]);
    // Void cells belong to no line.
    expect(p.lines.some((l) => l.cells.includes(2))).toBe(false);
  });

  it("a void cell with the board to its right and below it is a split corner", () => {
    const p = buildPuzzle(sample("Snowman"));
    const corners = new Map<number, string[]>();
    for (const l of p.lines)
      if (l.corner !== undefined) corners.set(l.corner, [...(corners.get(l.corner) ?? []), l.dir]);
    // Row 4, column 3 (under the hat's left edge) and row 10, column 2.
    expect([...corners.keys()].sort((a, b) => a - b)).toEqual([3 * 10 + 2, 9 * 10 + 1]);
    for (const dirs of corners.values()) expect(dirs.sort()).toEqual(["col", "row"]);
    // A top-right step is not a corner: its clues never meet.
    expect(corners.has(3 * 10 + 7)).toBe(false);
  });

  it("linked panels keep their own lines, so an overlap cell is in two rows and two columns", () => {
    const p = buildPuzzle(sample("Pair of fish"));
    const cell = 5 * p.width + 5; // inside the 3×3 window
    const through = p.lines.filter((l) => l.cells.includes(cell));
    expect(through.map((l) => l.dir).sort()).toEqual(["col", "col", "row", "row"]);
    expect(through.map((l) => l.side).sort()).toEqual(["end", "end", "start", "start"]);
    expect(p.lines.some((l) => l.corner !== undefined)).toBe(false);
  });

  it("every shaped sample passes the validator and solves by logic alone", () => {
    for (const s of SHAPED_SAMPLES) {
      expect([s.name, validateBoxPlotSource(s).problems]).toEqual([s.name, []]);
      const p = buildPuzzle(s);
      const solved = solvePuzzle(p).cells;
      expect(solved).toEqual(p.solution.flat());
      expect(isSolved(p, solvedCells(p))).toBe(true);
    }
  });

  it("every library picture passes the validator too", () => {
    const failing = LIBRARY.map((p) => [p.name, validateBoxPlotSource(p).problems] as const).filter(
      ([, problems]) => problems.length,
    );
    expect(failing).toEqual([]);
  });

  it("Check ignores void cells and alternate solutions still count", () => {
    const p = buildPuzzle(sample("Rocket"));
    const cells = p.solution.flat().map((v): CellState => (v ? FILLED : EMPTY));
    expect(findMistakes(p, cells)).toEqual([]);
    const voidCell = p.inside.flat().indexOf(false);
    const wrong = [...cells];
    wrong[voidCell] = MARKED; // a stray mark in the void is never a mistake
    expect(findMistakes(p, wrong)).toEqual([]);
  });

  it("choppiness counts runs per stretch of board, ignoring void", () => {
    expect(choppiness(["XXXXX", "XXXXX", "XXXXX", "XXXXX", "XXXXX"])).toBe(1);
    expect(choppiness(["X.X.X", ".....", "X.X.X", ".....", "X.X.X"])).toBe(1.8);
    // Two stretches per gapped row, one run each.
    expect(choppiness(["X X", "XXX"])).toBe(1);
  });

  it("estimates clue room at the smallest cell size", () => {
    expect(clueCells([4], "row")).toBe(1);
    expect(clueCells([1, 1], "row")).toBe(2);
    expect(clueCells([1, 4, 1], "row")).toBe(3);
    expect(clueCells([3], "col")).toBe(1);
    expect(clueCells([3, 1, 4], "col")).toBe(3);
  });

  it("the server re-checks a shaped board from the host's picture", () => {
    const snowman = sample("Snowman");
    const p = buildPuzzle(snowman);
    const cells = p.solution.flat().map((v) => (v ? 1 : 0));
    expect(
      verifyGameResult({
        game: "box-plot",
        date: "2026-12-14",
        proof: { cells },
        boxPlotPicture: snowman,
      }),
    ).toEqual({ solved: true, hints: 0, size: 16, cells: 112 });
    // Without the picture, the date's library square is used and this proof doesn't fit it.
    expect(verifyGameResult({ game: "box-plot", date: "2026-12-14", proof: { cells } })).toBeNull();
  });
});

describe("box plot: validator rejects", () => {
  const problems = (p: ColorPicture) => validateBoxPlotSource(p).problems.join("\n");

  it("a corner clue of more than one number", () => {
    // The first snowman: its column 3 read “3 1 4” from the corner.
    const first = {
      ...sample("Snowman"),
      rows: [
        "   .KK.   ",
        "   .KK.   ",
        "   KRRK   ",
        "   KKKK   ",
        "  .WWWW.  ",
        "  WKWWKW  ",
        "  WWWOOW  ",
        "  WWWWWW  ",
        "  .WWWW.  ",
        "  RRRRRR  ",
        "BB.WRWW.BB",
        "..BWRWWB..",
        "..WWWKWW..",
        "..WWWWWW..",
        "..WWWKWW..",
        "...WWWW...",
      ],
    };
    expect(problems(first)).toMatch(/corner at row 4, column 3 holds the col clue “3 1 4”/);
  });

  it("counts 0 corner clues without rejecting them", () => {
    const v = validateBoxPlotSource(
      // Row 2 (right of the corner) and column 2 (below it) are both empty.
      pic(["  .X.X.", "  .....", "X.XXX.X", "X.X.X.X", "X.XXX.X", "X.XXX.X"]),
    );
    expect(v.metrics.corners).toBe(1);
    expect(v.metrics.zeroCorners).toBe(2);
    expect(v.problems.join()).not.toMatch(/corner/);
  });

  it("a shape that traces the picture", () => {
    const traced = pic(["  XXX", "  XXX", "XXXXX", "XXXXX", "XXXXX", "XXXXX"]);
    expect(problems(traced)).toMatch(/gives the picture away/);
  });

  it("holes, separate pieces, and boards too big or small", () => {
    expect(problems(pic(["XXXXXX", "X.. .X", "X....X", "XXXXXX", "X....X", "XXXXXX"]))).toMatch(
      /hole/,
    );
    expect(problems(pic(["XXX  XXX", "X.X  X.X", "XXX  XXX"]))).toMatch(/more than one piece/);
    const big = Array.from({ length: 13 }, () => "X".repeat(12));
    expect(problems(pic(big))).toMatch(
      new RegExp(`156 cells; the most is ${BOX_PLOT_LIMITS.maxCells}`),
    );
    expect(problems(pic(["XX", "X."]))).toMatch(/the fewest is/);
  });

  it("a U whose gap is too narrow for the clue inside it", () => {
    const narrow = pic([
      "X.X.X X.X.X",
      "XXXXX XXXXX",
      "X...X .X..X",
      "XXXXXXXXXXX",
      "X.........X",
      "XXXXXXXXXXX",
    ]);
    expect(problems(narrow)).toMatch(/No room for the row clue “1 1 1”/);
  });

  it("puzzles that need guessing", () => {
    const ambiguous = pic(["X.....", ".X....", "......", "......", "......", "......"]);
    expect(problems(ambiguous)).toMatch(/line logic alone/);
  });

  it("panels that don't match the rows", () => {
    const fish = sample("Pair of fish");
    const off = { ...fish, panels: [fish.panels?.[0], { r: 4, c: 4, h: 6, w: 7 }] } as ColorPicture;
    expect(problems(off)).toMatch(/the rows say board but the panels don't/);
  });
});
