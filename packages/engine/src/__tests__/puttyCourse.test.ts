import { describe, expect, it } from "vitest";
import { addDays } from "../core/daily.js";
import { courseScore, courseShareText, toPar, withCourse } from "../games/putty/PuttyCourse.js";
import { puttyStats } from "../games/putty/PuttyDay.js";
import { type RoundSave, freshRound } from "../games/putty/PuttyPlay.js";
import { bestShot, checkHole, maxStrokes } from "../games/putty/bot.js";
import {
  COURSE_PAR,
  LAUNCH_DEALS,
  THREE_HOLES_EPOCH,
  courseOrder,
  dayPlan,
  holeFor,
  holePlan,
  slotOf,
} from "../games/putty/day.js";
import { FEATURES, type GolfHole } from "../games/putty/hole.js";
import { type ItemId, bagOf, holedStrokes, simulate } from "../games/putty/items.js";
import {
  parsePuttyHoleId,
  puttyCandidates,
  puttyCourse,
  puttyHoleId,
} from "../games/putty/schedule.js";
import type { PuttyCourseProof, PuttyProof } from "../games/putty/verify.js";
import { verifyGameResult } from "../server-entry.js";

const DATE = THREE_HOLES_EPOCH;
const EVE = addDays(DATE, -1);

/** The bot's round, as the game saves it. */
function play(h: GolfHole): RoundSave {
  let bag = [...bagOf(h)];
  let at = { ...h.tee };
  let strokes = 0;
  const log: RoundSave["log"] = [];
  const most = maxStrokes(h.par);
  while (bag.length && strokes < most) {
    const plan = bestShot(h, at, bag);
    if (!plan) break;
    const r = simulate(h, at, plan.item, plan.swing);
    bag = bag.filter((b: ItemId) => b !== plan.item);
    const shot = { item: plan.item, from: at, to: r.stop, outcome: r.outcome, swing: plan.swing };
    log.push({ ...shot, ...(r.cup && { cup: true }) });
    if (r.outcome === "holed") {
      strokes = holedStrokes(strokes, !!r.cup);
      return { ...freshRound(h), strokes, log, done: true, holed: true };
    }
    const penalty = r.outcome === "water" || r.outcome === "oob";
    strokes = Math.min(most, strokes + (penalty ? 2 : 1));
    if (!penalty) at = r.end;
  }
  return { ...freshRound(h), strokes: most, log, done: true, holed: false };
}
/** A hole given up: every item used on the spot, or the cap reached. */
function pickedUp(h: GolfHole): RoundSave {
  const log = bagOf(h)
    .slice(0, maxStrokes(h.par))
    .map((item) => ({ item, from: h.tee, to: h.tee, outcome: "rest" as const }));
  return { ...freshRound(h), strokes: log.length, log, done: true, holed: false };
}

const variants = puttyCourse([], DATE);
const holes = variants.map((v) => holeFor(DATE, v));
const rounds = holes.map(play);
const proofOf = (rs: RoundSave[]): PuttyCourseProof => ({
  holes: rs.map(
    (r, i): PuttyProof => ({
      variant: variants[i],
      log: r.log,
      strokes: r.holed ? r.strokes : maxStrokes(holes[i].par),
      holed: r.holed,
      kit: r.kit,
    }),
  ),
});
const check = (proof: unknown, packs: unknown[] = []) =>
  verifyGameResult({ game: "putty", date: DATE, proof, packs });

describe("A day of three holes", () => {
  it("is a par 3, a par 4 and a par 5 of three kinds, for a year", () => {
    const orders = new Set<string>();
    for (let d = 0; d < 366; d++) {
      const date = addDays(DATE, d);
      const order = courseOrder(date);
      expect([...order].sort()).toEqual([0, 1, 2]);
      const plans = order.map((slot) => holePlan(date, slot * 12));
      expect(plans.map((p) => p.par).sort()).toEqual([3, 4, 5]);
      expect(plans.reduce((s, p) => s + p.par, 0)).toBe(COURSE_PAR);
      expect(new Set(plans.map((p) => p.feature)).size).toBe(3);
      for (const p of plans) expect(FEATURES[p.feature].pars).toContain(p.par);
      orders.add(plans.map((p) => p.par).join(""));
      // The day's own hole is what it was; a rare or signature one comes last.
      expect(holePlan(date, 0)).toEqual(dayPlan(date));
      const own = FEATURES[dayPlan(date).feature];
      if (own.rare || own.signature) expect(order[2]).toBe(0);
      for (const slot of [1, 2]) {
        const beside = FEATURES[holePlan(date, slot * 12).feature];
        expect(beside.rare || beside.signature).toBeFalsy();
      }
    }
    expect(orders.size).toBe(6);
  });

  it("leaves the days before with their one hole", () => {
    expect(puttyCourse([], EVE)).toEqual([0]);
    expect(puttyCourse([{ date: EVE, variant: 3, sides: [13, 25] }], EVE)).toEqual([3]);
    expect(parsePuttyHoleId(puttyHoleId(EVE, 12))).toBeNull();
    expect(parsePuttyHoleId(puttyHoleId(DATE, 35))).toEqual({ date: DATE, variant: 35 });
    expect(parsePuttyHoleId(puttyHoleId(DATE, 36))).toBeNull();
  });

  it("plays the holes the host planned, and good ones for any it didn't", () => {
    const own = (vs: number[]) => [...vs].sort((a, b) => a - b);
    expect(own(puttyCourse([], addDays(DATE, 1)))).toEqual([0, 12, 24]);
    expect(own(puttyCourse([], DATE))).toEqual([0, 12, 24]);
    expect(own(puttyCourse([{ date: DATE, variant: 2, sides: [15, 30] }], DATE))).toEqual([
      2, 15, 30,
    ]);
    // Junk, or a hole in the wrong place, is passed over.
    expect(own(puttyCourse([{ date: DATE, variant: 2, sides: [30, "x"] }], DATE))).toEqual([
      2, 12, 24,
    ]);
    expect(puttyCourse([], DATE).map(slotOf)).toEqual(courseOrder(DATE));
  });

  // The first days may be planned before the pipeline can re-check them: the bags
  // dealt again for that, and the defaults.
  for (const date of [DATE, addDays(DATE, 1)])
    it(`can be finished in about par on ${date}, planned or not`, () => {
      const again = Object.keys(LAUNCH_DEALS).flatMap((id) => {
        const at = parsePuttyHoleId(id);
        return at?.date === date ? [at.variant] : [];
      });
      expect(again.length).toBeGreaterThan(0);
      for (const v of new Set([...again, ...puttyCourse([], date)]))
        expect(checkHole(holeFor(date, v)).ok, puttyHoleId(date, v)).toBe(true);
    }, 120_000);

  it("suggests holes for each place by itself", () => {
    const [c] = puttyCandidates(DATE, { slot: 1, count: 1, runs: 3 });
    expect(slotOf(c.variant)).toBe(1);
    expect(c.par).toBe(holePlan(DATE, 12).par);
  });
});

describe("A course's score", () => {
  const { strokes } = courseScore(holes, rounds);

  it("adds up the holes, a hole not holed counting its cap", () => {
    expect(rounds.every((r) => r.holed)).toBe(true);
    expect(check(proofOf(rounds))).toMatchObject({
      solved: true,
      moves: strokes,
      par: COURSE_PAR,
      correct: 3,
      total: 3,
    });
    const lost = [rounds[0], pickedUp(holes[1]), rounds[2]];
    const v = check(proofOf(lost));
    expect(v).toMatchObject({ solved: true, correct: 2, total: 3 });
    expect(v?.moves).toBe(rounds[0].strokes + maxStrokes(holes[1].par) + rounds[2].strokes);
  });

  it("counts the longest of the three first shots", () => {
    const drives = rounds.map((r) => {
      const [f] = r.log;
      return f.outcome === "water" || f.outcome === "oob"
        ? 0
        : Math.hypot(f.to.x - f.from.x, f.to.y - f.from.y);
    });
    expect(check(proofOf(rounds))?.firstShot).toBeCloseTo(Math.max(...drives), 6);
  });

  it("keeps every hole's strokes, and says if all of it can be watched", () => {
    expect(check(proofOf(rounds))?.round).toMatchObject({
      whole: true,
      holes: rounds.map((r) => ({ strokes: r.strokes, kit: 4 })),
    });
    const [first, ...rest] = rounds;
    const blind = { ...first, log: first.log.map(({ swing: _, ...l }) => l) };
    const round = check(proofOf([blind, ...rest]))?.round;
    expect(round).toMatchObject({ whole: false });
    expect(round && "holes" in round && round.holes[0]).toEqual({ strokes: first.strokes });
  });

  it("refuses a course that isn't the day's, or isn't all of it", () => {
    const proof = proofOf(rounds);
    expect(check({ holes: proof.holes.slice(0, 2) })).toBeNull();
    expect(check({ holes: [...proof.holes].reverse() })).toBeNull();
    expect(check({ holes: [proof.holes[0], proof.holes[0], proof.holes[0]] })).toBeNull();
    expect(check({ holes: [null, null, null] })).toBeNull();
    const fewer = proof.holes.map((h, i) => (i ? h : { ...h, strokes: h.strokes - 1 }));
    expect(check({ holes: fewer })).toBeNull();
    expect(check(proof, [{ date: DATE, variant: 1 }])).toBeNull();
  });

  it("takes one hole alone only from an engine that had just the one", () => {
    const old = holeFor(DATE, 0, true);
    const r = play(old);
    const one = {
      variant: 0,
      log: r.log,
      strokes: r.holed ? r.strokes : maxStrokes(old.par),
      holed: r.holed,
    };
    const v = check(one);
    expect(v?.moves).toBe(one.strokes);
    expect(v?.total).toBeUndefined();
    const i = variants.indexOf(0);
    expect(check(proofOf(rounds).holes[i])).toBeNull();
  });

  it("reads well when shared, and in the player's averages", () => {
    expect([toPar(-2), toPar(0), toPar(3)]).toEqual(["−2", "E", "+3"]);
    const lines = courseShareText(10, holes, rounds).split("\n");
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe(`ATLAS Putty #10 · ${strokes} strokes (${toPar(strokes - COURSE_PAR)})`);
    // A one-hole day two over, then three holes one over between them.
    const past = { [EVE]: { strokes: 6, holed: true, par: 4 } };
    const over = { ...rounds[0], strokes: rounds[0].strokes + 13 - strokes };
    const stats = puttyStats(withCourse(past, DATE, holes, [over, rounds[1], rounds[2]]), DATE);
    expect(stats).toMatchObject({ played: 2, streak: 2, best: 1, avgToPar: 0.75 });
  });
});
