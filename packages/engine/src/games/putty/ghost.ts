// A finished round played again: every shot is made anew from its saved swing,
// so a round can be watched long after it was played (yours, or the day's best
// as a ghost). Shots come out the same every time, so nothing but the swings is
// kept; a round whose shots don't come out as it says can't be watched.

import type { GolfHole, Vec2 } from "./hole.js";
import {
  type ItemId,
  MAX_POWER,
  type Outcome,
  type ShotResult,
  type Swing,
  bagOf,
  cupCounts,
  simulate,
} from "./items.js";

export interface RoundShot {
  item: ItemId;
  from: Vec2;
  to: Vec2;
  outcome: Outcome;
  cup?: boolean;
  swing?: Swing;
}

/** What a host keeps of a checked round, to be watched later. */
export interface KeptRound {
  /** The kit its hole was played with. */
  kit: number;
  log: (RoundShot & { swing: Swing })[];
}

/** One hole of a course as a host keeps it: always its strokes, and its shots if they can be watched. */
export type KeptHole = { strokes: number } & Partial<KeptRound>;

/** What a host keeps of a checked course of three. `whole`: every hole of it can be watched. */
export interface KeptCourse {
  holes: KeptHole[];
  whole: boolean;
}

/** The day's best round, as a host hands it to a player who has finished the day. */
export interface PuttyBestRound {
  /** Whose it is, as leaderboards show them. */
  name: string;
  /** It's the player's own. */
  mine: boolean;
  /** Strokes in all. */
  strokes: number;
  /** Each hole, in the order played (one before `THREE_HOLES_EPOCH`). */
  holes: (KeptRound & { strokes: number })[];
}

/** One shot of a round being watched. */
export interface Take {
  item: ItemId;
  res: ShotResult;
}

/** How far from where it says it stopped a shot played again may stop, metres (browsers' sums differ a hair). */
const SAME = 0.5;

const within = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === "number" && v >= lo && v <= hi;

/** A swing from outside, checked and stripped to its own fields; null if a player couldn't have made it. */
export function readSwing(v: unknown): Swing | null {
  if (!v || typeof v !== "object") return null;
  const { aim, power, curve, loft, spiral, bendsBack } = v as Record<string, unknown>;
  if (!within(aim, -100, 100) || !within(power, 0, MAX_POWER) || !within(curve, -1, 1)) return null;
  if (!within(loft, 0, 1) || !within(spiral, 0, 1) || typeof bendsBack !== "boolean") return null;
  return { aim, power, curve, loft, spiral, bendsBack };
}

/** The round's shots played again; null if any has no swing or comes out another way. */
export function playAgain(hole: GolfHole, log: readonly RoundShot[]): Take[] | null {
  const takes: Take[] = [];
  for (const shot of log) {
    const sw = readSwing(shot.swing);
    if (!sw || !bagOf(hole).includes(shot.item)) return null;
    const res = simulate(hole, shot.from, shot.item, sw);
    if (res.outcome !== shot.outcome) return null;
    if (Math.hypot(res.stop.x - shot.to.x, res.stop.y - shot.to.y) > SAME) return null;
    if (cupCounts(hole) && !!res.cup !== !!shot.cup) return null;
    takes.push({ item: shot.item, res });
  }
  return takes.length ? takes : null;
}

/** What to keep of a round already checked by `verifyPuttyRound`, or null if it can't be watched. */
export function keepRound(hole: GolfHole, log: readonly RoundShot[]): KeptRound | null {
  if (!hole.kit || !playAgain(hole, log)) return null;
  const at = (p: Vec2) => ({ x: p.x, y: p.y });
  return {
    kit: hole.kit,
    log: log.map((s) => ({
      item: s.item,
      from: at(s.from),
      to: at(s.to),
      outcome: s.outcome,
      ...(s.cup && { cup: true }),
      swing: readSwing(s.swing) as Swing,
    })),
  };
}
