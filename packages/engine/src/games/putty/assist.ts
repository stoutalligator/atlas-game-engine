// Approach assist: near the pin a player wants the item to finish at the
// hole, not at full range. When the pin is within an item's reach (and not
// too far off) and the shot is aimed roughly at it, the gesture's strength
// stops meaning "share of full power" and means "share of the way to the
// pin": a full, natural gesture finishes at the hole, a softer one short of
// it. The power that does that is found by playing the shot out (slopes,
// wind, the lie and the roll all included), so what's left to the player is
// the line and a clean gesture. Items whose landing spot the player already
// sees and sets directly (football, bow, javelin) keep their own feel.

import { hashString, mulberry32 } from "../../core/rng.js";
import { type GolfHole, type Lie, type Vec2, lieAt } from "./hole.js";
import {
  type ItemId,
  MAX_POWER,
  SPECS,
  type Swing,
  isReal,
  reach,
  simulate,
  swing,
} from "./items.js";

/** Items played with the assist near the pin (not those aimed by a sight or a run-up). */
export const assisted = (item: ItemId) =>
  SPECS[item].control !== "throw" && SPECS[item].control !== "bow" && SPECS[item].control !== "run";

/** The assist works up to this far from the pin, metres. */
export const ASSIST_RANGE = 120;
/** …and when the aim is within this of the pin's direction, radians. */
export const ASSIST_CONE = 0.45;

/**
 * Share of the way to the pin for a gesture of a given strength (its power,
 * 0 to about 1). Full strength reaches the pin; the top of the range is flat,
 * so a slightly weak or strong gesture still finishes close.
 */
const SHAPE: [number, number][] = [
  [0, 0],
  [0.3, 0.38],
  [0.6, 0.75],
  [0.85, 0.96],
  [1, 1],
  [MAX_POWER, 1.05],
];

export function shareOfPin(p: number): number {
  const x = Math.max(0, Math.min(MAX_POWER, p));
  for (let i = 1; i < SHAPE.length; i++) {
    const [x1, y1] = SHAPE[i];
    if (x <= x1) {
      const [x0, y0] = SHAPE[i - 1];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return SHAPE[SHAPE.length - 1][1];
}

/** A little past the cup, as a putt should be. */
const PAST = 0.3;

export interface Approach {
  /** Distance to the pin, metres. */
  pin: number;
  /** Where a full gesture should finish, metres along the aim. */
  full: number;
}

/** Whether the assist is on for this shot, and how far a full gesture goes. */
export function approachFor(
  h: GolfHole,
  from: Vec2,
  item: ItemId,
  aim: number,
  lie: Lie = lieAt(h, from.x, from.y),
): Approach | null {
  if (!assisted(item)) return null;
  const d = Math.hypot(h.pin.x - from.x, h.pin.y - from.y);
  if (d > ASSIST_RANGE || d > reach(item, lie, h) * 1.05) return null;
  const toPin = Math.atan2(h.pin.y - from.y, h.pin.x - from.x);
  const off = Math.atan2(Math.sin(aim - toPin), Math.cos(aim - toPin));
  if (d > 4 && Math.abs(off) > ASSIST_CONE) return null;
  return { pin: d, full: d + PAST };
}

/** Where the assisted shot is meant to finish, metres along the aim, for a gesture strength. */
export const targetFor = (a: Approach, p: number) => a.full * shareOfPin(p);

/**
 * With real physics a shot near the pin can rattle the stick or drop, which
 * says nothing about how far it was going: trial shots are played with the
 * cup out of the way. (Kept, one per hole, as the hole's own lookups are.)
 */
const cupless = new WeakMap<GolfHole, GolfHole>();
function trialHole(h: GolfHole): GolfHole {
  if (!isReal(h)) return h;
  let t = cupless.get(h);
  if (!t) {
    t = { ...h, pin: { x: h.pin.x, y: h.pin.y + 1e5 } };
    cupless.set(h, t);
  }
  return t;
}

/**
 * The power that sends the shot `target` metres along its aim: a first guess
 * from the item's reach, then closing in on it by playing the shot out (a
 * handful of times, so it's quick on a phone).
 */
export function powerFor(
  h: GolfHole,
  from: Vec2,
  item: ItemId,
  sw: Swing,
  target: number,
  dt?: number,
): number {
  const ux = Math.cos(sw.aim);
  const uy = Math.sin(sw.aim);
  let best = { p: 0, err: target };
  const on = trialHole(h);
  const along = (power: number) => {
    const r = simulate(on, from, item, { ...sw, power }, { record: false, dt });
    const d = (r.stop.x - from.x) * ux + (r.stop.y - from.y) * uy;
    if (Math.abs(d - target) < best.err) best = { p: power, err: Math.abs(d - target) };
    return d;
  };
  // Bracket it: nothing goes nowhere; grow a guess until it gets there.
  let lo = 0;
  let loD = 0;
  let hi = Math.min(
    MAX_POWER,
    (1.1 * target) / Math.max(1, reach(item, lieAt(h, from.x, from.y), h)),
  );
  let hiD = along(hi);
  while (hiD < target && hi < MAX_POWER) {
    lo = hi;
    loD = hiD;
    hi = Math.min(MAX_POWER, hi * 1.6 + 0.02);
    hiD = along(hi);
  }
  if (hiD < target) return MAX_POWER;
  // Regula falsi (Illinois): a straight-line guess between the ends, pulling
  // in whichever end stays put so it can't stall.
  let side = 0;
  for (let k = 0; k < 8 && best.err > 0.05; k++) {
    const p = hiD === loD ? (lo + hi) / 2 : lo + ((target - loD) * (hi - lo)) / (hiD - loD);
    const d = along(Math.min(hi, Math.max(lo, p)));
    if (d >= target) {
      hi = p;
      hiD = d;
      if (side === 1) loD = target - (target - loD) / 2;
      side = 1;
    } else {
      lo = p;
      loD = d;
      if (side === -1) hiD = target + (hiD - target) / 2;
      side = -1;
    }
  }
  return best.p;
}

/**
 * How far off a well-played approach still finishes, growing with distance:
 * nothing on a short putt, under a metre from twenty, about three from fifty. Shares of the
 * distance, and radians off line.
 */
export const spreadAt = (d: number) => {
  const t = Math.max(0, Math.min(1, (d - 6) / 30)) ** 0.8;
  return { length: 0.06 * t, line: 0.026 * t };
};

/** A field goal kick met on the green goes exactly where it's aimed. */
const flush = (item: ItemId, sw: Swing) => item === "fieldgoal" && sw.spiral >= 1;

/**
 * The swing to play for a gesture, assisted near the pin: its strength sets
 * how far towards the hole, the power is found to finish there, and a longer
 * approach scatters a little (fixed by the shot itself).
 */
export function assistedSwing(
  h: GolfHole,
  from: Vec2,
  item: ItemId,
  sw: Swing,
  dt?: number,
): Swing {
  const a = approachFor(h, from, item, sw.aim);
  if (!a) return sw;
  const rng = mulberry32(
    hashString(
      `assist:${item}:${from.x.toFixed(2)}:${from.y.toFixed(2)}:${sw.aim.toFixed(4)}:${sw.power.toFixed(4)}`,
    ),
  );
  // Roughly normal, standard deviation 1.
  const gauss = () => (rng() + rng() + rng() + rng() - 2) * Math.sqrt(3);
  const sp = spreadAt(a.pin);
  const aim = sw.aim + gauss() * sp.line * (flush(item, sw) ? 0 : 1);
  const target = targetFor(a, sw.power) * (1 + gauss() * sp.length);
  const out = { ...sw, aim };
  return { ...out, power: powerFor(h, from, item, out, target, dt) };
}

/**
 * The path along the ground of an assisted putt near the pin, for its aim
 * line: played over the slopes as the shot will be, as if the cup weren't there.
 */
export function puttPath(
  h: GolfHole,
  from: Vec2,
  item: ItemId,
  aim: number,
  strength: number,
): Vec2[] {
  const a = approachFor(h, from, item, aim);
  if (!a) return [];
  const sw = swing(aim, strength);
  const power = powerFor(h, from, item, sw, targetFor(a, strength), 1 / 120);
  return simulate(trialHole(h), from, item, { ...sw, power }, { dt: 1 / 120 }).frames;
}

/** How far off a person's swing usually is with each item: aim (radians), power (share) and curve. */
export const WOBBLE: Record<ItemId, { aim: number; power: number; curve: number }> = {
  driver: { aim: 0.035, power: 0.06, curve: 0.25 },
  softball: { aim: 0.04, power: 0.05, curve: 0.2 },
  baseball: { aim: 0.06, power: 0.06, curve: 0.3 },
  tennis: { aim: 0.05, power: 0.05, curve: 0.25 },
  frisbee: { aim: 0.04, power: 0.08, curve: 0.15 },
  football: { aim: 0.05, power: 0.08, curve: 0 },
  soccer: { aim: 0.04, power: 0.1, curve: 0.15 },
  bow: { aim: 0.025, power: 0.06, curve: 0 },
  javelin: { aim: 0.035, power: 0.08, curve: 0 },
  cornhole: { aim: 0.04, power: 0.1, curve: 0 },
  croquet: { aim: 0.025, power: 0.1, curve: 0 },
  lacrosse: { aim: 0.05, power: 0.08, curve: 0 },
  boomerang: { aim: 0.05, power: 0.1, curve: 0.2 },
  puck: { aim: 0.035, power: 0.1, curve: 0 },
  plane: { aim: 0.06, power: 0.1, curve: 0.1 },
  wedge: { aim: 0.02, power: 0.05, curve: 0.12 },
  aeroring: { aim: 0.04, power: 0.08, curve: 0.15 },
  flyer: { aim: 0.04, power: 0.08, curve: 0.15 },
  vortex: { aim: 0.05, power: 0.08, curve: 0 },
  volleyball: { aim: 0.05, power: 0.07, curve: 0.2 },
  fieldgoal: { aim: 0.05, power: 0.08, curve: 0 },
};

/** No two shots are quite alike: the share of a person's usual wobble added to every full shot. */
const NATURAL = 0.4;

/**
 * The swing as it really comes off: a touch left or right, long or short, a
 * little more or less bend. Shots assisted at the pin already scatter by their
 * distance (`spreadAt`), and tap-ins stay true.
 */
export function naturalSwing(
  h: GolfHole,
  from: Vec2,
  item: ItemId,
  sw: Swing,
  rng: () => number = Math.random,
): Swing {
  if (!isReal(h) || Math.hypot(h.pin.x - from.x, h.pin.y - from.y) < 6) return sw;
  if (approachFor(h, from, item, sw.aim)) return sw;
  // Roughly normal, and never a freak: at most twice the usual either way.
  const off = () =>
    NATURAL * Math.max(-2, Math.min(2, (rng() + rng() + rng() + rng() - 2) * Math.sqrt(3)));
  const w = WOBBLE[item];
  // A boomerang always comes back the way it was thrown.
  const curve = sw.curve + off() * w.curve;
  return {
    ...sw,
    aim: sw.aim + off() * w.aim * (flush(item, sw) ? 0 : 1),
    power: Math.min(MAX_POWER, sw.power * (1 + off() * w.power)),
    curve:
      curve * sw.curve < 0 && item === "boomerang" ? sw.curve : Math.max(-1, Math.min(1, curve)),
    loft: Math.max(0, Math.min(1, sw.loft + off() * 0.08)),
  };
}

/** Just the power of `assistedSwing`. */
export const assistedPower = (h: GolfHole, from: Vec2, item: ItemId, sw: Swing, dt?: number) =>
  assistedSwing(h, from, item, sw, dt).power;
