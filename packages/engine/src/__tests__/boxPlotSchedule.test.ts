import { describe, expect, it } from "vitest";
import { weekday } from "../core/daily.js";

function must<T>(v: T | null | undefined): T {
  if (v == null) throw new Error("missing");
  return v;
}
import { SHAPED_SAMPLES } from "../games/box-plot/art/shapedSamples.js";
import { LIBRARY } from "../games/box-plot/library.js";
import { buildPuzzle, solvePuzzle } from "../games/box-plot/logic.js";
import {
  BOX_PLOT_WEEK,
  type BoxPlotPoolItem,
  boxPlotInventoryLevel,
  boxPlotReserveByWeekday,
  boxPlotScheduledPicture,
  fitsSlot,
  planBoxPlotSchedule,
} from "../games/box-plot/schedule.js";
import {
  boxPlotCandidates,
  boxPlotDifficulty,
  boxPlotKind,
  carveSilhouette,
} from "../games/box-plot/variants.js";
import { verifyGameResult } from "../server-entry.js";

const filled = (p: ReturnType<typeof buildPuzzle>) => {
  const cells = solvePuzzle(p).cells;
  if (!cells) throw new Error("unsolvable");
  return cells.map((v) => (v ? 1 : 0));
};

describe("Box Plot drafts", () => {
  it("knows each kind", () => {
    expect(boxPlotKind(LIBRARY[0])).toBe("square");
    expect(boxPlotKind(must(SHAPED_SAMPLES.find((p) => p.name === "Snowman")))).toBe("silhouette");
    expect(boxPlotKind(must(SHAPED_SAMPLES.find((p) => p.panels)))).toBe("panels");
  });

  it("carves corners with a margin, never touching the picture", () => {
    const carved = LIBRARY.map((p) => [p, carveSilhouette(p)] as const).filter(([, c]) => c);
    expect(carved.length).toBeGreaterThan(20);
    for (const [orig, c] of carved) {
      must(c).rows.forEach((row, r) =>
        [...row].forEach((ch, col) => {
          if (ch === " ") {
            expect(orig.rows[r][col]).toBe(".");
            // A cut cell never sits right next to a filled one.
            for (const [dr, dc] of [
              [0, 1],
              [1, 0],
              [0, -1],
              [-1, 0],
            ])
              expect(".  ".includes(orig.rows[r + dr]?.[col + dc] ?? " ")).toBe(true);
          } else expect(ch).toBe(orig.rows[r][col]);
        }),
      );
    }
  });

  it("gives only drafts that pass the validator, with a difficulty", () => {
    let squares = 0;
    let carved = 0;
    for (const p of LIBRARY) {
      const { candidates } = boxPlotCandidates(p);
      for (const c of candidates) {
        expect(c.metrics.passes).toBeGreaterThan(0);
        expect(boxPlotDifficulty(c.effort)).toBe(c.difficulty);
        if (c.key === "square") squares++;
        if (c.key === "carved") {
          carved++;
          expect(c.kind).toBe("silhouette");
        }
      }
    }
    expect(squares).toBe(LIBRARY.length);
    expect(carved).toBeGreaterThan(20);
    // Difficulty grows with size.
    const diff = (size: number) =>
      boxPlotCandidates(must(LIBRARY.find((p) => p.rows.length === size))).candidates[0].difficulty;
    expect(diff(5)).toBe("easy");
    expect(diff(12)).toBe("hard");
  });

  it("drafts a drawn shape as itself", () => {
    const { candidates } = boxPlotCandidates(SHAPED_SAMPLES[0]);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].key).toBe("drawn");
  });
});

const item = (id: string, over: Partial<BoxPlotPoolItem> = {}): BoxPlotPoolItem => ({
  id,
  sourceId: `src-${id}`,
  kind: "square",
  size: 5,
  difficulty: "easy",
  effort: 30,
  approvedAt: "2026-01-01T00:00:00Z",
  ...over,
});

/** A pool with a few puzzles for every weekday. */
function fullPool(perSlot = 3): BoxPlotPoolItem[] {
  const out: BoxPlotPoolItem[] = [];
  for (let i = 0; i < perSlot; i++) {
    out.push(item(`m${i}`));
    out.push(item(`t${i}`, { size: 7, effort: 55 }));
    out.push(item(`w${i}`, { kind: "silhouette", size: 9, difficulty: "medium", effort: 90 }));
    out.push(item(`th${i}`, { size: 10, difficulty: "medium", effort: 120 }));
    out.push(item(`f${i}`, { kind: "panels", size: 11, difficulty: "hard", effort: 150 }));
    out.push(item(`s${i}`, { size: 12, difficulty: "hard", effort: 170 + i }));
  }
  return out;
}

describe("planBoxPlotSchedule", () => {
  it("fills two weeks to the weekly shape", () => {
    const pool = fullPool();
    const byId = new Map(pool.map((v) => [v.id, v]));
    const plan = planBoxPlotSchedule(pool, { start: "2026-12-14" });
    expect(plan.added).toHaveLength(14);
    expect(plan.warnings).toEqual([]);
    for (const [date, id] of Object.entries(plan.schedule))
      expect(fitsSlot(must(byId.get(id)), BOX_PLOT_WEEK[weekday(date)])).toBe(true);
    expect(new Set(Object.values(plan.schedule)).size).toBe(14);
    // Sunday takes the hardest.
    const sunday = Object.entries(plan.schedule).find(([d]) => weekday(d) === 0);
    expect(must(byId.get(must(sunday)[1])).effort).toBeGreaterThanOrEqual(170);
  });

  it("keeps planned days and cools sources down", () => {
    const pool = [item("a"), item("b", { sourceId: "src-a" }), item("c")];
    const plan = planBoxPlotSchedule(pool, {
      start: "2026-12-21",
      days: 1,
      history: { "2026-12-14": "a" },
    });
    expect(plan.schedule["2026-12-14"]).toBe("a");
    expect(plan.schedule["2026-12-21"]).toBe("c");
  });

  it("warns and substitutes when a slot is empty, and leaves days to the library when nothing is left", () => {
    const plan = planBoxPlotSchedule([item("only", { kind: "silhouette" })], {
      start: "2026-12-14", // a Monday: wants a 5×5 square
      days: 2,
    });
    expect(plan.schedule["2026-12-14"]).toBe("only");
    expect(plan.warnings[0]).toMatch(/another kind/);
    expect(plan.warnings[1]).toMatch(/library fills in/);
  });

  it("can leave a day open instead of substituting", () => {
    const plan = planBoxPlotSchedule([item("only", { kind: "silhouette" })], {
      start: "2026-12-14",
      days: 1,
      fallback: false,
    });
    expect(plan.added).toEqual([]);
    expect(plan.warnings[0]).toMatch(/left open/);
  });

  it("puts puzzles with a 0 corner after the others", () => {
    const plan = planBoxPlotSchedule(
      [
        item("zero", { kind: "silhouette", zeroCorner: true, approvedAt: "2025-01-01T00:00:00Z" }),
        item("clean", { kind: "silhouette" }),
      ],
      { start: "2026-12-16", days: 1 }, // Wednesday
    );
    expect(plan.schedule["2026-12-16"]).toBe("clean");
  });

  it("rates the reserve by its thinnest weekday", () => {
    const pool = fullPool(9);
    const reserve = boxPlotReserveByWeekday(pool, new Set());
    expect(reserve[1]).toBe(9);
    expect(boxPlotInventoryLevel(reserve)).toBe("healthy");
    expect(boxPlotInventoryLevel({ ...reserve, 3: 3 })).toBe("warning");
    expect(boxPlotInventoryLevel({ ...reserve, 3: 0 })).toBe("critical");
  });
});

describe("scheduled pictures", () => {
  const giraffe = must(SHAPED_SAMPLES.find((p) => p.name === "Giraffe"));
  const packs = [{ date: "2026-12-16", picture: giraffe }, { date: "bad" }, null];

  it("finds the day's picture and ignores junk", () => {
    expect(boxPlotScheduledPicture(packs, "2026-12-16")).toBe(giraffe);
    expect(boxPlotScheduledPicture(packs, "2026-12-17")).toBeNull();
    expect(
      boxPlotScheduledPicture([{ date: "2026-12-16", picture: { name: 1 } }], "2026-12-16"),
    ).toBeNull();
  });

  it("verifies against the scheduled picture", () => {
    const pz = buildPuzzle(giraffe);
    const proof = { cells: filled(pz), hints: 0 };
    expect(verifyGameResult({ game: "box-plot", date: "2026-12-16", proof, packs })).toMatchObject({
      solved: true,
      cells: pz.cellCount,
    });
    // Without the schedule the library's picture plays, which this doesn't solve.
    expect(verifyGameResult({ game: "box-plot", date: "2026-12-16", proof })).toBeNull();
  });
});
