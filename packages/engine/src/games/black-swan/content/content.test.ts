import { describe, expect, it } from "vitest";

import { dedupeAliases, formKey } from "./aliases.js";
import { QUESTIONS, questionBySlug } from "./outlier/questions.js";
import { PLAN_HISTORY_DAYS, planDay, shiftDate } from "./plan.js";
import { isPlayableDate } from "./rules.js";

const pool = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `q${i}`,
    category: ["geo", "science", "pop"][i % 3],
  }));

describe("planDay", () => {
  it("fills a full day and is the same every time", () => {
    const a = planDay("2026-12-20", 7, pool(40), []);
    expect(a).toHaveLength(7);
    expect(new Set(a).size).toBe(7);
    expect(planDay("2026-12-20", 7, pool(40), [])).toEqual(a);
  });

  it("prefers what ran longest ago and keeps fixed slots", () => {
    const uses = pool(10).map((q, i) => ({
      date: shiftDate("2026-12-20", -(i + 1)),
      questionId: q.id,
    }));
    const day = planDay("2026-12-20", 3, pool(10), uses, [undefined, "q0"]);
    expect(day[1]).toBe("q0");
    expect(day).not.toContain("q1");
  });

  it("takes one question per family", () => {
    const fam = [
      { id: "a1", category: "x", slug: "f--1" },
      { id: "a2", category: "x", slug: "f--2" },
      { id: "b", category: "y" },
    ];
    const day = planDay("2026-12-20", 2, fam, []);
    expect(day.filter((id) => id.startsWith("a"))).toHaveLength(1);
  });

  it("shifts dates across month ends", () => {
    expect(shiftDate("2026-12-31", 1)).toBe("2027-01-01");
    expect(PLAN_HISTORY_DAYS).toBeGreaterThan(0);
  });
});

describe("aliases", () => {
  it("gives a shared alias to the best-known answer only", () => {
    const out = dedupeAliases([
      { label: "Superman (1978)", aliases: ["Superman"], familiarity: 9 },
      { label: "Superman (2025)", aliases: ["Superman"], familiarity: 5 },
    ]);
    expect(out[0].aliases).toEqual(["Superman"]);
    expect(out[1].aliases).toEqual([]);
  });

  it("never lets an alias take another answer's label", () => {
    const out = dedupeAliases([
      { label: "Georgia", aliases: [], familiarity: 1 },
      { label: "Peach State", aliases: ["georgia"], familiarity: 9 },
    ]);
    expect(out[1].aliases).toEqual([]);
    expect(formKey("Géorgia ")).toBe(formKey("georgia"));
  });
});

describe("question rules", () => {
  it("have unique slugs and each resolves by slug", () => {
    const slugs = QUESTIONS.map((q) => q.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const s of slugs) expect(questionBySlug(s)?.slug).toBe(s);
    expect(QUESTIONS.length).toBeGreaterThan(50);
  });
});

describe("isPlayableDate", () => {
  it("allows a day either side of UTC today", () => {
    const now = new Date("2026-12-17T12:00:00Z");
    expect(isPlayableDate("2026-12-16", now)).toBe(true);
    expect(isPlayableDate("2026-12-18", now)).toBe(true);
    expect(isPlayableDate("2026-12-19", now)).toBe(false);
    expect(isPlayableDate("nope", now)).toBe(false);
  });
});
