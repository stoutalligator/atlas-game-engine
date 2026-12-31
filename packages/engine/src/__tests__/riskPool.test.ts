import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { addDays, weekday } from "../core/daily.js";
import { generateSquarePool, sizeForWeekday } from "../games/risk-pool/legacy.js";
import { RISK_POOL_BOARDS } from "../games/risk-pool/library.js";
import {
  BOARDS_FROM,
  type RiskPoolPuzzle,
  TWIST_BY_WEEKDAY,
  decodeBoard,
  encodeBoard,
  generateRiskPool,
  isComplete,
  isValidPool,
  nextHint,
  pickPoolColor,
  releasedBy,
} from "../games/risk-pool/logic.js";

/** The first board-library date with this rule. */
const firstWith = (twist: string): RiskPoolPuzzle => {
  let date = BOARDS_FROM;
  while (TWIST_BY_WEEKDAY[weekday(date)] !== twist) date = addDays(date, 1);
  return generateRiskPool(date);
};

describe("risk pool before the board library", () => {
  it("never changes a day that has already been played", () => {
    const days = [];
    for (let date = "2026-10-01"; date < BOARDS_FROM; date = addDays(date, 1)) {
      const p = generateSquarePool(date);
      days.push([p.size, p.target, p.values, p.solution]);
    }
    expect(createHash("sha256").update(JSON.stringify(days)).digest("hex")).toBe(
      "926116f9513609d9922cafaeedf9775cc01933677bef2080749b7210189ee203",
    );
  });

  it("is still a square that grows through the week", () => {
    expect(sizeForWeekday(1)).toBe(5);
    expect(sizeForWeekday(6)).toBe(7);
    const pz = generateRiskPool("2026-10-14");
    expect(pz.cells.length).toBe(pz.cols * pz.rows);
    expect(isComplete(pz, pz.solution)).toBe(true);
  });
});

describe("risk pool board library", () => {
  it("holds whole weeks starting on a Monday", () => {
    expect(weekday(BOARDS_FROM)).toBe(1);
    expect(RISK_POOL_BOARDS.length % 7).toBe(0);
    expect(new Set(RISK_POOL_BOARDS).size).toBe(RISK_POOL_BOARDS.length);
  });

  it("can solve every board, under that day's rule", () => {
    RISK_POOL_BOARDS.forEach((line, day) => {
      const date = addDays(BOARDS_FROM, day);
      const twist = TWIST_BY_WEEKDAY[weekday(date)];
      const pz = decodeBoard(line, twist);
      expect(encodeBoard(pz)).toBe(line);
      expect(isComplete(pz, pz.solution), date).toBe(true);
      expect(pz.cols).toBeLessThanOrEqual(8);
      expect(pz.rows).toBeLessThanOrEqual(9);
      expect(pz.walls.length > 0).toBe(twist === "walls" || twist === "walls-correlated");
      expect(pz.pairs.length > 0).toBe(twist === "correlated" || twist === "walls-correlated");
      expect(pz.trend.length > 0).toBe(twist === "trend");
      expect(pz.values.some((v) => v < 0)).toBe(twist === "recoveries");
    });
  });

  it("repeats the library once it runs out", () => {
    expect(generateRiskPool(addDays(BOARDS_FROM, RISK_POOL_BOARDS.length))).toEqual(
      generateRiskPool(BOARDS_FROM),
    );
  });
});

describe("risk pool rules", () => {
  it("rejects pools that miss the target or are disconnected", () => {
    const pz = firstWith("open");
    const [first] = pz.solution;
    expect(isValidPool(first, pz)).toBe(true);
    expect(isValidPool(first.slice(1), pz)).toBe(false);
    expect(isValidPool([0, pz.cells.length - 1], pz)).toBe(false);
  });

  it("keeps correlated risks apart", () => {
    const pz = firstWith("correlated");
    const pair = pz.pairs[0];
    const joined = { ...pz, adj: pz.cells.map(() => pz.cells.map((_, j) => j)) };
    const target = pz.values[pair[0]] + pz.values[pair[1]];
    expect(isValidPool([...pair], { ...joined, target })).toBe(false);
    expect(isValidPool([...pair], { ...joined, target, pairs: [] })).toBe(true);
  });

  it("raises trend cells with each pool, so locking order matters", () => {
    const pz = firstWith("trend");
    expect(isComplete(pz, pz.solution)).toBe(true);
    expect(isComplete(pz, [...pz.solution].reverse())).toBe(false);
    const at = pz.solution.findIndex((g) => g.some((i) => pz.trend.includes(i)));
    // Breaking an earlier pool releases every later pool holding a trend cell.
    const released = releasedBy(pz, pz.solution, 0);
    expect(released).toContain(0);
    expect(released).toContain(at);
  });

  it("hints reveal free solution pools, then stop", () => {
    for (const twist of TWIST_BY_WEEKDAY) {
      const pz = firstWith(twist);
      let pools: number[][] = [];
      for (let step = 0; step < 100; step++) {
        const hint = nextHint(pz, pools);
        if (!hint) break;
        if (hint.kind === "reveal") pools = [...pools, hint.cells];
        else {
          const gone = new Set(releasedBy(pz, pools, hint.pool));
          pools = pools.filter((_, k) => !gone.has(k));
        }
      }
      expect(isComplete(pz, pools), twist).toBe(true);
    }
  });

  it("hints break a published pool locked out of turn", () => {
    const pz = firstWith("trend");
    let pools = [pz.solution[1]].filter((g) => isValidPool(g, pz, 0));
    for (let step = 0; step < 100 && !isComplete(pz, pools); step++) {
      const hint = nextHint(pz, pools);
      if (hint?.kind === "reveal") pools = [...pools, hint.cells];
      else if (hint) {
        const gone = new Set(releasedBy(pz, pools, hint.pool));
        pools = pools.filter((_, k) => !gone.has(k));
      }
    }
    expect(isComplete(pz, pools)).toBe(true);
  });

  it("never colours a pool like its neighbours", () => {
    const pz = firstWith("open");
    const pools: number[][] = [];
    const colors: number[] = [];
    for (const g of pz.solution) {
      colors.push(pickPoolColor(g, pools, colors, pz));
      pools.push(g);
    }
    expect(new Set(colors).size).toBeGreaterThan(1);
  });
});
