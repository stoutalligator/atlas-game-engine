import { describe, expect, it } from "vitest";
import { bestShot, maxStrokes } from "../games/putty/bot.js";
import { holeFor } from "../games/putty/day.js";
import { type RoundShot, keepRound, playAgain, readSwing } from "../games/putty/ghost.js";
import type { GolfHole } from "../games/putty/hole.js";
import { bagOf, holedStrokes, simulate } from "../games/putty/items.js";
import { verifyPuttyRound } from "../games/putty/verify.js";

const DATE = "2026-12-24";
const VARIANT = 0;
const cm = (p: { x: number; y: number }) => ({
  x: Math.round(p.x * 100) / 100,
  y: Math.round(p.y * 100) / 100,
});

/** The bot's round, saved as the game saves one: spots to the centimetre, and through JSON. */
function round(h: GolfHole) {
  let bag = [...bagOf(h)];
  let at = cm(h.tee);
  let strokes = 0;
  const log: RoundShot[] = [];
  while (bag.length && strokes < maxStrokes(h.par)) {
    const plan = bestShot(h, at, bag);
    if (!plan) break;
    const r = simulate(h, at, plan.item, plan.swing);
    bag = bag.filter((b) => b !== plan.item);
    log.push({
      item: plan.item,
      from: at,
      to: cm(r.stop),
      outcome: r.outcome,
      ...(r.cup && { cup: true }),
      swing: plan.swing,
    });
    if (r.outcome === "holed") {
      strokes = holedStrokes(strokes, !!r.cup);
      return { log: JSON.parse(JSON.stringify(log)) as RoundShot[], strokes, holed: true };
    }
    const penalty = r.outcome === "water" || r.outcome === "oob";
    strokes += penalty ? 2 : 1;
    if (!penalty) at = cm(r.end);
  }
  return { log, strokes: maxStrokes(h.par), holed: false };
}

const hole = holeFor(DATE, VARIANT);
const played = round(hole);
const check = (log: RoundShot[], strokes = played.strokes) =>
  verifyPuttyRound(hole, { variant: VARIANT, log, strokes, holed: true, kit: hole.kit });
const but = (k: number, more: Partial<RoundShot>) =>
  played.log.map((s, i) => (i === k ? { ...s, ...more } : s));

describe("Putty's ghost", () => {
  it("plays a saved round again, shot for shot", () => {
    expect(played.holed).toBe(true);
    const takes = playAgain(hole, played.log);
    expect(takes?.length).toBe(played.log.length);
    takes?.forEach((t, i) => {
      expect(t.item).toBe(played.log[i].item);
      expect(t.res.outcome).toBe(played.log[i].outcome);
      expect(cm(t.res.stop)).toEqual(played.log[i].to);
    });
  });

  it("keeps a checked round with its swings and nothing else", () => {
    const extra = played.log.map((s) => ({ ...s, path: [[0, 0, 0]], note: "x" }));
    const kept = check(extra)?.round;
    expect(kept?.kit).toBe(hole.kit);
    expect(kept?.log).toEqual(played.log);
  });

  it("still scores a round it can't play again, but keeps nothing to watch", () => {
    for (const log of [
      but(0, { swing: undefined }),
      but(0, { swing: { ...played.log[0].swing, power: 0.2 } as RoundShot["swing"] }),
      but(0, { swing: { ...played.log[0].swing, power: 9 } as RoundShot["swing"] }),
    ]) {
      const score = check(log);
      expect(score?.strokes).toBe(played.strokes);
      expect(score?.round).toBeNull();
    }
  });

  it("refuses swings no player could make", () => {
    const sw = played.log[0].swing;
    expect(readSwing(sw)).toEqual(sw);
    for (const bad of [
      null,
      3,
      {},
      { ...sw, aim: Number.NaN },
      { ...sw, curve: 2 },
      { ...sw, bendsBack: 1 },
    ])
      expect(readSwing(bad)).toBeNull();
    expect(keepRound({ ...hole, kit: undefined } as GolfHole, played.log)).toBeNull();
  });
});
