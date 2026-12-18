import { expect, test } from "vitest";

import { competitionRanks, playTags, playerStats } from "./stats.js";

const play = (puzzleDate: string, durationSec: number | null, hints: number | null = null) => ({
  puzzleDate,
  durationSec,
  hints,
});

test("equal times share a place and the next place skips (1, 2, 2, 4)", () => {
  expect(competitionRanks([4, 5, 5, 9])).toEqual([1, 2, 2, 4]);
  expect(competitionRanks([7, 7, 7])).toEqual([1, 1, 1]);
  expect(competitionRanks([3])).toEqual([1]);
  expect(competitionRanks([])).toEqual([]);
});

test("personal best needs an earlier, slower finish to beat", () => {
  const today = play("2026-11-04", 40);
  expect(playTags(today, [today])).toEqual([]); // first ever finish
  expect(playTags(today, [play("2026-10-01", 55), today])).toEqual(["Personal best!"]);
  expect(playTags(today, [play("2026-10-01", 40), today])).toEqual([]); // tying isn't beating
  expect(playTags(today, [play("2026-10-01", 30), today])).toEqual([]);
  // A later day (the ±1-day window) doesn't count as "before".
  expect(playTags(today, [play("2026-11-05", 90), today])).toEqual([]);
});

test("no hints only when the game counts hints and none were taken", () => {
  expect(playTags(play("2026-11-04", 40, 0), [])).toEqual(["No hints!"]);
  expect(playTags(play("2026-11-04", 40, 2), [])).toEqual([]);
  expect(playTags(play("2026-11-04", 40, null), [])).toEqual([]); // e.g. Cube Rush
  expect(playTags(play("2026-11-04", 40, 0), [], [], "checks")).toEqual(["No checks!"]); // Box Plot
});

test("streak counts consecutive finished days ending on the play's date", () => {
  const days = ["2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04"].map((d) => play(d, 60));
  expect(playTags(days[3], days)).toEqual(["🔥 4-day streak"]);
  const gap = [play("2026-10-30", 60), play("2026-11-04", 60)];
  expect(playTags(gap[1], gap)).toEqual([]); // a 1-day streak isn't shown
});

test("every tag that applies, best first, extras last", () => {
  const history = [play("2026-11-03", 90), play("2026-11-04", 50, 0)];
  expect(playTags(history[1], history, ["★ Optimal moves!"])).toEqual([
    "Personal best!",
    "No hints!",
    "🔥 2-day streak",
    "★ Optimal moves!",
  ]);
  expect(playTags(play("2026-11-04", 50, 3), [], ["★ Optimal moves!"])).toEqual([
    "★ Optimal moves!",
  ]);
});

test("stats: plays, best time, current streak (today or through yesterday) and longest", () => {
  const history = ["2026-10-01", "2026-10-02", "2026-10-03", "2026-11-02", "2026-11-03"].map(
    (d, i) => play(d, 100 - i),
  );
  expect(playerStats(history, "2026-11-04")).toEqual({
    plays: 5,
    bestSec: 96,
    streak: 2, // today not played yet: the streak through yesterday still counts
    maxStreak: 3,
  });
  expect(playerStats(history, "2026-11-05").streak).toBe(0);
  expect(playerStats([], "2026-11-04")).toEqual({
    plays: 0,
    bestSec: null,
    streak: 0,
    maxStreak: 0,
  });
});
