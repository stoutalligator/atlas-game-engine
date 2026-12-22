// A bot that plays the daily hole with the bag, used to check a hole can be
// finished in about par: at each spot it tries every item left over a spread
// of aims and powers, and keeps the shot that leaves the fewest strokes by a
// rough estimate of what the rest of the bag can still do from there.

import { type Rng, mulberry32 } from "../../core/rng.js";
import { approachFor, powerFor } from "./assist.js";
import {
  type GolfHole,
  HOLE_RADIUS,
  type Lie,
  type Vec2,
  alongLine,
  lieAt,
  pointAlong,
} from "./hole.js";
import {
  type ItemId,
  type ShotResult,
  type Swing,
  bagOf,
  groundOnly,
  reach,
  simulate,
  swing,
} from "./items.js";

/** Most strokes a hole can take: par plus four. */
export const maxStrokes = (par: number) => par + 4;

/** Strokes still needed from a spot with what's left, roughly. */
export function estimate(h: GolfHole, at: Vec2, bag: ItemId[], lie?: Lie): number {
  const d = Math.hypot(h.pin.x - at.x, h.pin.y - at.y);
  if (d <= HOLE_RADIUS) return 0;
  const l = lie ?? lieAt(h, at.x, at.y);
  const ranges = bag.map((it, k) => reach(it, k === 0 ? l : "fairway", h)).sort((a, b) => b - a);
  // The first shot is from here; later ones from somewhere decent.
  const first = bag.map((it) => reach(it, l, h)).sort((a, b) => b - a);
  let left = d - HOLE_RADIUS;
  let k = 0;
  const pool = [first[0], ...ranges.slice(1)];
  while (left > 0 && k < pool.length) {
    left -= pool[k] ?? 0;
    k++;
  }
  if (left > 0) return maxStrokes(h.par);
  // A last shot from far rarely finishes inside the ring.
  const lastFrom = d - pool.slice(0, k - 1).reduce((s, r) => s + r, 0);
  return k + Math.min(1, Math.max(0, lastFrom - 2) / 30) * 0.8;
}

export interface Plan {
  item: ItemId;
  swing: Swing;
  result: ShotResult;
  cost: number;
}

/** The best shot from a spot, by the estimate. */
export function bestShot(h: GolfHole, from: Vec2, bag: ItemId[], dt = 1 / 60): Plan | null {
  const d = Math.hypot(h.pin.x - from.x, h.pin.y - from.y);
  const toPin = Math.atan2(h.pin.y - from.y, h.pin.x - from.x);
  const lie = lieAt(h, from.x, from.y);
  const { s } = alongLine(h, from.x, from.y);
  // Places worth aiming at: the pin, and points further down the line.
  const targets: number[] = [toPin];
  for (const ahead of [60, 110, 160, 220]) {
    const ss = s + ahead;
    if (ss >= h.length - 15) continue;
    const { p } = pointAlong(h, ss);
    targets.push(Math.atan2(p.y - from.y, p.x - from.x));
  }
  let best: Plan | null = null;
  /** The least a shot could cost that went `far` metres straight at the pin and stopped on the fairway. */
  const hope = (far: number, rest: ItemId[]) => {
    const left = Math.max(0, d - far) / Math.max(1, d);
    const at = { x: h.pin.x + (from.x - h.pin.x) * left, y: h.pin.y + (from.y - h.pin.y) * left };
    return 1 + estimate(h, at, rest, "fairway");
  };
  const seen = new Set<ItemId>();
  // Longest first: once there's a good shot, most of the rest can be passed over unplayed.
  const order = [...bag].sort((a, b) => reach(b, lie, h) - reach(a, lie, h));
  for (const item of order) {
    if (seen.has(item)) continue;
    seen.add(item);
    const rest = bag.filter((_, k) => k !== bag.indexOf(item));
    const r = reach(item, lie, h);
    // A softball is always hit hard: its distance comes from the launch.
    const batted = item === "softball" || item === "baseball" || item === "tennis";
    const powers = batted ? [0.92, 1] : [0.35, 0.55, 0.75, 0.9, 1];
    // A power that should finish at the pin.
    if (r > 0 && !batted)
      powers.push(Math.min(1, d / r), Math.min(1, (d / r) * 0.97), Math.min(1, (d / r) ** 2));
    const lofts =
      item === "soccer"
        ? [0, 1]
        : item === "tennis"
          ? [0.1, 0.5, 0.9]
          : batted
            ? [0.5, 0.75, 0.95]
            : [0.5];
    const curves =
      item === "boomerang"
        ? [0, -0.5, 0.5, -1, 1]
        : item === "frisbee" || item === "soccer"
          ? [0, -0.7, 0.7]
          : [0];
    for (const [ti, base] of targets.entries()) {
      for (const off of ti === 0 ? [-0.03, 0, 0.03] : [-0.06, 0, 0.06]) {
        // With real physics, near the pin: the power a player's assisted shot gets.
        const near =
          h.kit === 3 && !batted && ti === 0 && approachFor(h, from, item, base + off, lie);
        const tries = near
          ? [0.75, 1, powerFor(h, from, item, swing(base + off, 0.5, {}), near.full, dt)]
          : powers;
        for (const power of tries) {
          if (item === "croquet" && d > 40) continue;
          if (groundOnly(item) && r < d * 0.25) continue;
          // (Wind, slopes and roll can take a shot half as far again as its reach.)
          if (best && hope((batted ? 1 : power) * r * 1.5 + 8, rest) >= best.cost - 1e-9) continue;
          for (const loft of lofts) {
            for (const curve of curves) {
              const sw = swing(base + off, power, { loft, curve, bendsBack: curve !== 0 });
              const res = simulate(h, from, item, sw, { record: false, dt });
              let cost: number;
              if (res.outcome === "holed") cost = 1;
              else if (res.outcome === "water" || res.outcome === "oob")
                cost = 2 + estimate(h, from, rest, lie);
              else cost = 1 + estimate(h, res.end, rest, res.lie);
              if (!best || cost < best.cost - 1e-9) best = { item, swing: sw, result: res, cost };
            }
          }
        }
      }
    }
  }
  return best;
}

export interface BotRound {
  strokes: number;
  holed: boolean;
  items: ItemId[];
  spots: Vec2[];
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
};

/** Gaussian-ish noise. */
const gauss = (rng: Rng) => (rng() + rng() + rng() + rng() - 2) * 0.866;

/** Play the hole. With noise, each chosen swing is a little off, like a person's. */
export function playHole(h: GolfHole, noise = 0, seed = 1): BotRound {
  const rng = mulberry32(seed);
  let bag = [...bagOf(h)];
  let at = { ...h.tee };
  let strokes = 0;
  const items: ItemId[] = [];
  const spots: Vec2[] = [at];
  const most = maxStrokes(h.par);
  while (bag.length && strokes < most) {
    const plan = bestShot(h, at, bag);
    if (!plan) break;
    let res = plan.result;
    if (noise > 0) {
      const w = WOBBLE[plan.item];
      // Near the pin a person's gesture is played to finish at the hole, so a
      // slightly off one changes the distance far less.
      const near = approachFor(h, at, plan.item, plan.swing.aim) ? 0.4 : 1;
      const sw = {
        ...plan.swing,
        aim: plan.swing.aim + gauss(rng) * w.aim * noise,
        power: Math.max(
          h.kit === 3 ? 0.0005 : 0.02,
          plan.swing.power * (1 + gauss(rng) * w.power * near * noise),
        ),
        curve: Math.max(-1, Math.min(1, plan.swing.curve + gauss(rng) * w.curve * noise)),
        spiral: plan.item === "football" ? Math.max(0, 1 - Math.abs(gauss(rng)) * 0.3 * noise) : 1,
      };
      res = simulate(h, at, plan.item, sw, { record: false, dt: 1 / 120 });
    }
    bag = bag.filter((b) => b !== plan.item);
    items.push(plan.item);
    strokes += res.outcome === "water" || res.outcome === "oob" ? 2 : 1;
    if (res.outcome === "holed") return { strokes, holed: true, items, spots };
    at = res.end;
    spots.push(at);
  }
  return { strokes: most, holed: false, items, spots };
}

export interface HoleCheck {
  ok: boolean;
  /** Strokes with perfect swings. */
  best: number;
  /** Mean strokes with a person's wobble. */
  mean: number;
}

/** Can the hole be finished in about par? */
export function checkHole(h: GolfHole, runs = 6): HoleCheck {
  const best = playHole(h, 0).strokes;
  let total = 0;
  for (let k = 0; k < runs; k++) total += playHole(h, 1, 101 + k).strokes;
  const mean = total / runs;
  return { ok: best <= h.par && mean >= h.par - 1.2 && mean <= h.par + 0.6, best, mean };
}
