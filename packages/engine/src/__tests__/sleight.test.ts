import { describe, expect, it } from "vitest";

import { ACTS } from "../games/sleight/acts.js";
import { MAX_ROSES, RULES, actForDate, rosesFor } from "../games/sleight/logic.js";
import { verifyGameResult } from "../server-entry.js";

describe("every act", () => {
  it.each(ACTS.map((a) => [a.title, a] as const))("%s can be played as written", (_, act) => {
    let from = act.opener;
    for (const [word, , trick] of act.steps) {
      expect(RULES[trick](from, word), `${from} → ${word} by ${trick}`).toBe(true);
      from = word;
    }
    const tricks = act.steps.map((s) => s[2]);
    expect(tricks).toHaveLength(6);
    expect(new Set(tricks).size).toBe(6);
    expect(tricks.at(-1)).toBe("rabbit");
  });
});

describe("the bank", () => {
  it("holds at least three months, each with its own name", () => {
    expect(ACTS.length).toBeGreaterThanOrEqual(90);
    expect(new Set(ACTS.map((a) => a.title)).size).toBe(ACTS.length);
  });

  it("no clue gives its own answer away", () => {
    for (const act of ACTS)
      for (const [word, clue] of act.steps)
        expect(clue.toLowerCase().split(/[^a-z]+/), `${act.title}: ${word}`).not.toContain(word);
  });
});

describe("scoring", () => {
  const date = "2027-01-01";
  const words = actForDate(date).steps.map(([w]) => w);
  const none = words.map(() => 0);
  const verify = (proof: unknown) => verifyGameResult({ game: "sleight", date, proof });

  it("a peek or a wrong guess costs a rose, and a word never goes below none", () => {
    expect(rosesFor(0, 0)).toBe(3);
    expect(rosesFor(1, 1)).toBe(1);
    expect(rosesFor(2, 5)).toBe(0);
    expect(rosesFor(3, 0)).toBe(0);
  });

  it("the server counts the roses itself", () => {
    expect(verify({ words, peeks: none, misses: none })).toMatchObject({ correct: MAX_ROSES });
    expect(verify({ words, peeks: [1, 0, 0, 0, 0, 0], misses: [0, 2, 0, 0, 0, 0] })).toMatchObject({
      correct: MAX_ROSES - 3,
      hints: 1,
    });
  });

  it("rejects an unfinished or made-up act", () => {
    expect(verify({ words: words.slice(1), peeks: none, misses: none })).toBeNull();
    expect(verify({ words: words.map(() => "cat"), peeks: none, misses: none })).toBeNull();
    expect(verify({ words, peeks: none, misses: [-1, 0, 0, 0, 0, 0] })).toBeNull();
  });
});
