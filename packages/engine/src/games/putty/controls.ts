// How each item is played, as plain functions from what the player did
// (taps, a drag, a swipe) to a swing. The screen work lives in PuttyPlay;
// these hold the timings and the maths so they can be tested.
//
// Aim offsets are radians added to the camera's heading: positive is left.
// Curve: positive bends right.

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export interface Pt {
  x: number;
  y: number;
  /** Milliseconds. */
  t: number;
}

export interface Played {
  aimOff: number;
  power: number;
  curve: number;
  loft: number;
  spiral: number;
  bendsBack: boolean;
}

const played = (more: Partial<Played>): Played => ({
  aimOff: 0,
  power: 1,
  curve: 0,
  loft: 0.5,
  spiral: 1,
  bendsBack: false,
  ...more,
});

// ── golf: three-tap swing meter ───────────────────────────────────────────

export const METER = {
  /** Seconds for the marker to reach full power on the backswing. */
  back: 1.1,
  /** Furthest it goes (an overswing). */
  over: 1.08,
  /** Speed back down, meter units a second. */
  down: 1.5,
  /** Where the downswing ends if nobody taps. */
  end: -0.3,
  /** Within this of the line is dead straight. */
  sweet: 0.025,
};

/** The marker on the backswing, `s` seconds after the first tap. */
export const meterBack = (s: number) => Math.min(METER.over, s / METER.back);
/** The marker on the downswing, `s` seconds after the power tap. */
export const meterDown = (power: number, s: number) =>
  Math.max(METER.end, power - s * METER.down * (1 + Math.max(0, power - 1) * 4));

/**
 * Power from the second tap, the marker's place at the third. Tapping before
 * the line (early) hooks left, after it (late) slices right; an overswing
 * makes any miss worse.
 */
export function meterSwing(power: number, impact: number): Played {
  const over = Math.max(0, power - 1);
  let err = impact * (1 + over * 10);
  if (Math.abs(err) < METER.sweet) err = 0;
  return played({
    power: clamp(power, 0.03, METER.over),
    curve: err ? clamp(-err / 0.12, -1, 1) : 0,
    aimOff: err ? clamp(err * 0.18, -0.12, 0.12) : 0,
  });
}

// ── softball: toss it up, hit it on the way down ──────────────────────────

export const TOSS = {
  /** Seconds from the toss until it would land back in the hand. */
  time: 1.5,
  /** The best moment to hit, as a share of that. */
  ideal: 0.8,
  /** Seconds off the best moment that make the worst miss. */
  window: 0.2,
};

/** Height of the tossed ball, 0 (hand) … 1 (top), `s` seconds after the toss. */
export const tossHeight = (s: number) => {
  const u = s / TOSS.time;
  return Math.max(-0.3, 4 * u * (1 - u));
};

/**
 * `early` is seconds off the best moment (negative early, positive late);
 * `contact` is where the bat met the ball, in ball radii below its middle
 * (above is negative). Early pulls it left, late pushes it right; under the
 * ball pops it up, over it tops it into a grounder. Null: missed it.
 */
export function softballSwing(early: number, contact: number): Played | null {
  if (Math.abs(contact) > 1.7 || Math.abs(early) > TOSS.window * 2) return null;
  const d = clamp(early / TOSS.window, -1.5, 1.5);
  return played({
    aimOff: -d * 0.16,
    curve: d * 0.4,
    loft: clamp(0.5 + contact * 0.35, 0, 1),
    power: 1 - 0.3 * Math.min(1, Math.abs(d)) ** 2,
  });
}

// ── shared drag helpers ───────────────────────────────────────────────────

/** How far the path bulges to the right of its chord, as a share of the chord. */
export function bulgeRight(pts: Pt[]): number {
  if (pts.length < 3) return 0;
  const a = pts[0];
  const b = pts[pts.length - 1];
  const cx = b.x - a.x;
  const cy = b.y - a.y;
  const L = Math.hypot(cx, cy);
  if (L < 1) return 0;
  const nx = -cy / L;
  const ny = cx / L;
  let best = 0;
  for (const p of pts) {
    const off = (p.x - a.x) * nx + (p.y - a.y) * ny;
    if (Math.abs(off) > Math.abs(best)) best = off;
  }
  return best / L;
}

/** Sideways aim of a swipe up the screen: swiping up and right aims right. */
const swipeAim = (dx: number, dy: number, k: number) => -Math.atan2(dx, -dy) * k;

// ── frisbee: a curved swipe ───────────────────────────────────────────────

/** A swipe up: its length throws, its direction aims, its curve bends the flight. */
export function discSwing(pts: Pt[], stageH: number): Played | null {
  if (pts.length < 2) return null;
  const a = pts[0];
  const b = pts[pts.length - 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dy > -20) return null;
  const bulge = bulgeRight(pts);
  return played({
    power: clamp(Math.hypot(dx, dy) / (stageH * 0.45), 0.05, 1),
    aimOff: swipeAim(dx, dy, 0.6),
    curve: Math.abs(bulge) < 0.04 ? 0 : clamp(-bulge * 3.5, -1, 1),
    bendsBack: true,
  });
}

// ── cornhole: a swipe up ──────────────────────────────────────────────────

export function bagSwing(pts: Pt[], stageH: number): Played | null {
  if (pts.length < 2) return null;
  const a = pts[0];
  const b = pts[pts.length - 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dy > -15) return null;
  return played({
    power: clamp(Math.hypot(dx, dy) / (stageH * 0.4), 0.05, 1),
    aimOff: swipeAim(dx, dy, 0.5),
  });
}

// ── soccer: swipe through the ball ────────────────────────────────────────

/**
 * The swipe must pass through the ball. Its speed is the power, its curve
 * bends the kick, and meeting the ball low (below its middle) lofts it.
 */
export function kickSwing(
  pts: Pt[],
  ball: { x: number; y: number; r: number },
  stageH: number,
): Played | null {
  if (pts.length < 2) return null;
  const hitAt = pts.findIndex((p) => Math.hypot(p.x - ball.x, p.y - ball.y) <= ball.r * 1.2);
  if (hitAt < 0) return null;
  const a = pts[0];
  const b = pts[pts.length - 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dy > -20) return null;
  let length = 0;
  for (let i = 1; i < pts.length; i++)
    length += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  const ms = Math.max(30, b.t - a.t);
  const speed = length / (ms / 1000);
  const below = (pts[hitAt].y - ball.y) / ball.r;
  const bulge = bulgeRight(pts);
  return played({
    power: clamp(speed / (stageH * 2.6), 0.08, 1),
    aimOff: swipeAim(dx, dy, 0.6),
    curve: Math.abs(bulge) < 0.04 ? 0 : clamp(-bulge * 3.5, -1, 1),
    loft: clamp(below * 1.1, 0, 1),
    bendsBack: true,
  });
}

// ── football: pull back, let go on the beat ───────────────────────────────

export const SPIRAL = {
  /** Seconds for the needle to sweep across and back. */
  period: 1.1,
};

/** The release needle, −1 … 1, `s` seconds into the pull; 0 is the perfect spiral. */
export const spiralNeedle = (s: number) => Math.sin((s / SPIRAL.period) * Math.PI * 2);

/** A pull back from where the finger went down (dx, dy in pixels; down is positive). */
export function pullAim(dx: number, dy: number, stageH: number, full = 0.3) {
  const pull = Math.hypot(dx, dy);
  if (pull < 12 || dy < -pull * 0.2) return null;
  return {
    power: clamp(pull / (stageH * full), 0, 1) ** 1.1,
    aimOff: Math.atan2(dx * 0.55, dy),
  };
}

export function throwSwing(dx: number, dy: number, needle: number, stageH: number): Played | null {
  const p = pullAim(dx, dy, stageH);
  if (!p) return null;
  return played({ ...p, spiral: clamp(1 - Math.abs(needle), 0, 1) });
}

// ── bow: draw, hold steady, loose ─────────────────────────────────────────

export const BOW = {
  /** Seconds of steady hold before the aim starts to wander. */
  steady: 1.1,
  /** How fast it wanders more after that, radians a second, and the most. */
  grow: 0.035,
  max: 0.16,
};

/** The aim's wander after holding a full-ish draw `held` seconds, at time `now`. */
export function bowSway(held: number, now: number): number {
  const amp = 0.004 + clamp((held - BOW.steady) * BOW.grow, 0, BOW.max);
  return (amp * (Math.sin(now * 2.3) + 0.5 * Math.sin(now * 3.7 + 1))) / 1.5;
}

export function bowSwing(dx: number, dy: number, sway: number, stageH: number): Played | null {
  const p = pullAim(dx, dy, stageH);
  if (!p || p.power < 0.04) return null;
  return played({ power: p.power, aimOff: p.aimOff + sway });
}

// ── croquet: a pendulum ───────────────────────────────────────────────────

export const PENDULUM = {
  /** Seconds holding to bring the mallet all the way back. */
  back: 1.9,
};

/** How far back the mallet is after holding `s` seconds, 0 … 1. */
export const malletBack = (s: number) => clamp(s / PENDULUM.back, 0, 1);

/** Power from the backswing (gentle near the bottom, so short putts can be judged). */
export const malletPower = (back: number) => clamp(back, 0, 1) ** 1.6;

/** Holding then letting go; dragging sideways while holding nudges the aim. */
export function croquetSwing(back: number, dragX: number, stageW: number): Played | null {
  if (back < 0.02) return null;
  return played({ power: malletPower(back), aimOff: clamp(-dragX / stageW, -0.5, 0.5) * 0.3 });
}
