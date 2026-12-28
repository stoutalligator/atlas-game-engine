// Re-checks a finished Putty round on a server. Shots are played by hand with
// real physics, so the server can't replay the gestures; instead it checks the
// shot log is a round that could have happened on this hole: each item used
// once, each shot starting where the last one left the ball (or from the same
// spot after water or out of bounds), no shot further than its item can go,
// the strokes adding up, and a holed round ending in the cup.

import { maxStrokes } from "./bot.js";
import { holeFor } from "./day.js";
import { type KeptCourse, type KeptRound, type RoundShot, keepRound } from "./ghost.js";
import { type GolfHole, HOLE_RADIUS, type Vec2 } from "./hole.js";
import {
  type ItemId,
  type Outcome,
  bagOf,
  cupCounts,
  holedStrokes,
  planeTailwind,
  reach,
} from "./items.js";
import { fitsCup } from "./physics.js";

export interface PuttyProof {
  /** Which of the date's holes was played. */
  variant: number;
  log: RoundShot[];
  strokes: number;
  holed: boolean;
  /** The kit its hole was played with (rounds from engines before `RULES_EPOCH`'s rules have none). */
  kit?: number;
}

/** A day of three holes: a proof for each, in the order they're played. */
export interface PuttyCourseProof {
  holes: PuttyProof[];
}

export interface PuttyVerified {
  holed: boolean;
  /** Strokes, or the cap (par + 4) when not holed. */
  strokes: number;
  shots: number;
  par: number;
  /** Metres from the tee to where the first shot stopped; null if it found water or went out. */
  firstShot: number | null;
  /** The round to keep for others to watch: null if its swings don't bear it out. */
  round: KeptRound | null;
}

const OUTCOMES: readonly string[] = ["rest", "holed", "water", "oob"];
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object";
const isVec = (v: unknown): v is Vec2 => isObj(v) && Number.isFinite(v.x) && Number.isFinite(v.y);
const near = (a: Vec2, b: Vec2, d: number) => Math.hypot(a.x - b.x, a.y - b.y) <= d;

/**
 * The furthest a shot with `item` could go: well past its reach, since wind,
 * slopes and a curve add distance (full-power shots from tees measure up to
 * about 1.65 × reach).
 */
const furthest = (item: ItemId, h: GolfHole) =>
  reach(item, "fairway", h) * 1.8 * (item === "plane" ? planeTailwind(h) : 1) + 20;

/** Checks a round's log against the hole. Null if it couldn't have happened. */
export function verifyPuttyRound(hole: GolfHole, proof: unknown): PuttyVerified | null {
  if (!isObj(proof) || !Array.isArray(proof.log)) return null;
  const log = proof.log as unknown[];
  const bag = bagOf(hole);
  if (log.length === 0 || log.length > bag.length) return null;
  const most = maxStrokes(hole.par);
  const used = new Set<string>();
  let spot: Vec2 = hole.tee;
  let strokes = 0;
  for (let i = 0; i < log.length; i++) {
    const shot = log[i];
    if (!isObj(shot) || !isVec(shot.from) || !isVec(shot.to)) return null;
    const { item, outcome } = shot;
    if (typeof item !== "string" || !(bag as readonly string[]).includes(item)) return null;
    if (used.has(item)) return null;
    used.add(item);
    if (typeof outcome !== "string" || !OUTCOMES.includes(outcome)) return null;
    if (!near(shot.from, spot, 0.05)) return null;
    if (!near(shot.from, shot.to, furthest(item as ItemId, hole))) return null;
    // Only the last shot can go in, and the round stops at the cap.
    if (outcome === "holed" && i !== log.length - 1) return null;
    if (strokes >= most) return null;
    if (outcome === "holed") {
      if (!near(shot.to, hole.pin, HOLE_RADIUS + 0.05)) return null;
      // In the cup itself: only something that fits, at the bottom of it.
      const cup = shot.cup === true;
      if (cup && !(cupCounts(hole) && fitsCup(item as ItemId) && near(shot.to, hole.pin, 0.02)))
        return null;
      strokes = holedStrokes(strokes, cup);
    } else {
      const penalty = outcome === "water" || outcome === "oob";
      strokes = Math.min(most, strokes + (penalty ? 2 : 1));
      if (!penalty) spot = shot.to;
    }
  }
  const holed = (log[log.length - 1] as { outcome: string }).outcome === "holed";
  // A round that isn't holed ends only at the cap or with the bag empty.
  if (!holed && strokes < most && log.length < bag.length) return null;
  const final = holed ? strokes : most;
  if (proof.holed !== holed || proof.strokes !== final) return null;
  const first = log[0] as { from: Vec2; to: Vec2; outcome: Outcome };
  const firstShot =
    first.outcome === "water" || first.outcome === "oob"
      ? null
      : Math.hypot(first.to.x - first.from.x, first.to.y - first.from.y);
  const round = keepRound(hole, log as RoundShot[]);
  return { holed, strokes: final, shots: log.length, par: hole.par, firstShot, round };
}

export interface PuttyCourseVerified {
  /** Strokes in all: a hole not holed counts its cap. */
  strokes: number;
  par: number;
  /** Holes holed out, of all the holes played. */
  holed: number;
  holes: number;
  /** The longest first shot of the day's holes, metres; null if none stayed in play. */
  firstShot: number | null;
  round: KeptCourse;
}

/** Checks a day of three against its holes (variants, in the order they're played). */
export function verifyPuttyCourse(
  date: string,
  variants: readonly number[],
  proof: unknown,
): PuttyCourseVerified | null {
  if (!isObj(proof) || !Array.isArray(proof.holes)) return null;
  const played = proof.holes as unknown[];
  if (played.length !== variants.length) return null;
  const out: PuttyVerified[] = [];
  for (const [i, variant] of variants.entries()) {
    const p = played[i];
    if (!isObj(p) || p.variant !== variant) return null;
    const v = verifyPuttyRound(holeFor(date, variant), p);
    if (!v) return null;
    out.push(v);
  }
  const drives = out.flatMap((v) => (v.firstShot === null ? [] : [v.firstShot]));
  return {
    strokes: out.reduce((s, v) => s + v.strokes, 0),
    par: out.reduce((s, v) => s + v.par, 0),
    holed: out.filter((v) => v.holed).length,
    holes: out.length,
    firstShot: drives.length ? Math.max(...drives) : null,
    round: {
      holes: out.map((v) => ({ strokes: v.strokes, ...v.round })),
      whole: out.every((v) => v.round),
    },
  };
}
