import { describe, expect, it } from "vitest";
import { GAME_IDS, getGameInfo } from "../catalog.js";
import { bestShot, maxStrokes } from "../games/putty/bot.js";
import { holeFor } from "../games/putty/day.js";
import type { GolfHole, Vec2 } from "../games/putty/hole.js";
import { type ItemId, type Outcome, bagOf } from "../games/putty/items.js";
import {
  PUTTY_VARIANTS,
  parsePuttyHoleId,
  puttyCandidates,
  puttyFingerprint,
  puttyHoleId,
  puttyHoleSummary,
  puttyScheduledVariant,
} from "../games/putty/schedule.js";
import { type PuttyProof, verifyPuttyRound } from "../games/putty/verify.js";
import { minPlausibleSeconds, verifyGameResult } from "../server-entry.js";

/** The bot's round as the game logs it. */
function botRound(h: GolfHole, variant: number): PuttyProof {
  let bag = [...bagOf(h)];
  let at: Vec2 = { ...h.tee };
  let strokes = 0;
  const log: { item: ItemId; from: Vec2; to: Vec2; outcome: Outcome }[] = [];
  const most = maxStrokes(h.par);
  while (bag.length && strokes < most) {
    const plan = bestShot(h, at, bag);
    if (!plan) break;
    const r = plan.result;
    bag = bag.filter((b) => b !== plan.item);
    log.push({ item: plan.item, from: at, to: r.stop, outcome: r.outcome });
    if (r.outcome === "holed") return { variant, log, strokes: strokes + 1, holed: true };
    const penalty = r.outcome === "water" || r.outcome === "oob";
    strokes = Math.min(most, strokes + (penalty ? 2 : 1));
    at = r.end;
  }
  return { variant, log, strokes: most, holed: false };
}

const DATE = "2026-12-16";

describe("Putty in the catalog", () => {
  it("is a listed game with its own page details", () => {
    expect(GAME_IDS).toContain("putty");
    const info = getGameInfo("putty");
    expect(info.needsContent).toBe(false);
    expect(info.howToPlay.length).toBeGreaterThan(3);
  });
});

describe("Putty schedule", () => {
  it("round-trips hole ids", () => {
    expect(puttyHoleId(DATE, 3)).toBe("2026-12-16~3");
    expect(parsePuttyHoleId("2026-12-16~3")).toEqual({ date: DATE, variant: 3 });
    expect(parsePuttyHoleId("2026-12-16~99")).toBeNull();
    expect(parsePuttyHoleId("nope")).toBeNull();
  });

  it("reads the scheduled variant for a date and ignores junk rows", () => {
    const rows = [null, 4, { date: DATE, variant: "2" }, { date: DATE, variant: 2 }];
    expect(puttyScheduledVariant(rows, DATE)).toBe(2);
    expect(puttyScheduledVariant(rows, "2026-12-17")).toBeNull();
    expect(puttyScheduledVariant([{ date: DATE, variant: PUTTY_VARIANTS }], DATE)).toBeNull();
  });

  it("fingerprints a hole by its shape", () => {
    const a = puttyFingerprint(holeFor(DATE, 0));
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(puttyFingerprint(holeFor(DATE, 0))).toBe(a);
    expect(puttyFingerprint(holeFor(DATE, 1))).not.toBe(a);
  });

  it("summarises a hole for review", () => {
    const s = puttyHoleSummary(DATE, 0);
    expect(s.id).toBe(`${DATE}~0`);
    expect(s.par).toBe(holeFor(DATE, 0).par);
    expect(s.length).toBeGreaterThan(50);
    expect(s.featureName.length).toBeGreaterThan(2);
  });

  it("suggests only holes the bot can play in about par", () => {
    const found = puttyCandidates(DATE, { count: 2, runs: 3 });
    expect(found.length).toBeGreaterThan(0);
    for (const c of found) {
      expect(c.check.ok).toBe(true);
      expect(c.date).toBe(DATE);
    }
    const again = puttyCandidates(DATE, { count: 1, runs: 3, skip: [found[0].variant] });
    expect(again.every((c) => c.variant !== found[0].variant)).toBe(true);
  });
});

describe("Putty round verification", () => {
  const hole = holeFor(DATE, 0);
  const proof = botRound(hole, 0);

  it("accepts a round that was played", () => {
    expect(verifyPuttyRound(hole, proof)).toMatchObject({
      holed: proof.holed,
      strokes: proof.strokes,
      shots: proof.log.length,
      par: hole.par,
    });
  });

  it("measures the first shot from the tee", () => {
    const [first] = proof.log;
    const stayed = first.outcome === "rest" || first.outcome === "holed";
    expect(verifyPuttyRound(hole, proof)?.firstShot).toBe(
      stayed ? Math.hypot(first.to.x - hole.tee.x, first.to.y - hole.tee.y) : null,
    );
  });

  it("rejects edited rounds", () => {
    const fewer = { ...proof, strokes: proof.strokes - 1 };
    expect(verifyPuttyRound(hole, fewer)).toBeNull();
    // Skip a shot: the next one no longer starts where the last stopped.
    if (proof.log.length > 2) {
      const skipped = {
        ...proof,
        log: [proof.log[0], ...proof.log.slice(2)],
        strokes: proof.strokes - 1,
      };
      expect(verifyPuttyRound(hole, skipped)).toBeNull();
    }
    // An item used twice.
    const twice = { ...proof, log: proof.log.map((l) => ({ ...l, item: proof.log[0].item })) };
    if (proof.log.length > 1) expect(verifyPuttyRound(hole, twice)).toBeNull();
    // Straight in from the tee with a bean bag.
    const ace = {
      variant: 0,
      log: [{ item: "cornhole", from: hole.tee, to: hole.pin, outcome: "holed" }],
      strokes: 1,
      holed: true,
    };
    expect(verifyPuttyRound(hole, ace)).toBeNull();
    expect(verifyPuttyRound(hole, null)).toBeNull();
  });

  it("verifies through the server entry, on the scheduled hole only", () => {
    const v = verifyGameResult({ game: "putty", date: DATE, proof });
    expect(v).toMatchObject({ solved: proof.holed, moves: proof.strokes, par: hole.par });
    expect(minPlausibleSeconds("putty", v ?? { solved: false })).toBeGreaterThan(4);
    // The host scheduled variant 1: a variant 0 round doesn't count.
    expect(
      verifyGameResult({ game: "putty", date: DATE, proof, packs: [{ date: DATE, variant: 1 }] }),
    ).toBeNull();
  });
});

describe("Putty's saved round", () => {
  it("still verifies with spots rounded to the centimetre, as the game saves them", () => {
    const cm = (v: Vec2) => ({ x: Math.round(v.x * 100) / 100, y: Math.round(v.y * 100) / 100 });
    for (const date of ["2026-12-16", "2026-12-19", "2027-01-04"]) {
      const proof = botRound(holeFor(date, 0), 0);
      const saved = {
        ...proof,
        log: proof.log.map((l) => ({ ...l, from: cm(l.from), to: cm(l.to) })),
      };
      expect(verifyPuttyRound(holeFor(date, 0), saved)?.holed).toBe(proof.holed);
      expect(JSON.stringify(saved).length).toBeLessThan(JSON.stringify(proof).length);
    }
  });
});
