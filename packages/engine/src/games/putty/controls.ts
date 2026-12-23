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

// ── golf: pull back, then drag up through ─────────────────────────────────

export const GOLF = {
  /** Least pull back before the swing counts, as a share of the stage height. */
  back: 0.04,
  /** Least drag up through, the same way. */
  through: 0.12,
  /** Speed through the ball for full power, stage heights a second. */
  full: 3,
  /** Window for measuring that speed, ms. */
  window: 90,
};

/** The fastest the finger moved over any short stretch of a path, px/s. */
export function peakSpeed(pts: Pt[], windowMs = GOLF.window): number {
  let best = 0;
  let j = 0;
  for (let i = 1; i < pts.length; i++) {
    while (j < i - 1 && pts[i].t - pts[j + 1].t >= windowMs) j++;
    const dt = Math.max(16, pts[i].t - pts[j].t);
    let len = 0;
    for (let k = j + 1; k <= i; k++)
      len += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
    best = Math.max(best, len / (dt / 1000));
  }
  return best;
}

/**
 * A golf swing: pull back (down the screen), then drag up through where the
 * finger went down. The speed through is the power; a straight line up hits
 * it straight, a stroke that bows to one side hooks or slices it away, and
 * one that runs off at an angle pushes or pulls it a little. Null: not a swing.
 */
export function golfSwing(pts: Pt[], stageH: number): Played | null {
  if (pts.length < 3) return null;
  let low = 0;
  for (let i = 1; i < pts.length; i++) if (pts[i].y > pts[low].y) low = i;
  const start = pts[0];
  const bottom = pts[low];
  if (bottom.y - start.y < stageH * GOLF.back) return null;
  const through = pts.slice(low);
  const end = through[through.length - 1];
  if (bottom.y - end.y < stageH * GOLF.through) return null;
  const bulge = bulgeRight(through);
  const dx = end.x - bottom.x;
  const dy = end.y - bottom.y;
  return played({
    power: clamp(peakSpeed(through) / (stageH * GOLF.full), 0.04, 1),
    curve: Math.abs(bulge) < 0.035 ? 0 : clamp(bulge * 4, -1, 1),
    aimOff: clamp(swipeAim(dx, dy, 0.35), -0.15, 0.15),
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
export function softballSwing(early: number, contact: number, tight = 1): Played | null {
  // `tight` < 1 for a smaller ball: less time to get it right.
  const window = TOSS.window * tight;
  if (Math.abs(contact) > 1.7 || Math.abs(early) > window * 2) return null;
  const d = clamp(early / window, -1.5, 1.5);
  return played({
    aimOff: -d * 0.16,
    curve: d * 0.4,
    loft: clamp(0.5 + contact * 0.35, 0, 1),
    power: 1 - 0.3 * Math.min(1, Math.abs(d)) ** 2,
  });
}

// ── volleyball: toss, then bump, set and spike on an even beat ─────────────

export const RALLY = {
  /** Seconds between one touch and the next. */
  beat: 0.8,
  /** Seconds off the beat that make the worst touch still counted; past it the ball is missed. */
  window: 0.26,
  /** Within these it's called perfect, and good. */
  perfect: 0.06,
  good: 0.14,
};
/** The touches after the toss, in order. */
export const TOUCHES = ["Bump", "Set", "Spike"] as const;

/** How high each touch meets the ball: the bump low at the hands, the set overhead, the spike higher still. */
export const MEET = [0, 0.6, 0.78] as const;

/**
 * Height of the ball, 0 (at the hands) … 1 (top of the set), `s` seconds after
 * touch `n` (0 the toss, 1 the bump, 2 the set): it's back where the next
 * touch meets it on the beat. The bump sends it up high for the other two. `from`: how
 * high it was met (a touch off the beat).
 */
export function rallyHeight(n: number, s: number, from = 0): number {
  const to = MEET[n] ?? 0;
  const top = Math.max(n === 0 ? 0.45 : n === 1 ? 0.92 : 1, from + 0.1);
  const u = s / RALLY.beat;
  // The arc through both ends and `top` on the way.
  const a = Math.sqrt(top - from);
  const b = Math.sqrt(top - to);
  return Math.max(-0.3, top - (a - (a + b) * u) ** 2);
}

/** What a touch `off` seconds from the beat is called (negative early). */
export function touchName(off: number): "Perfect" | "Good" | "Early" | "Late" {
  const d = Math.abs(off);
  return d <= RALLY.perfect ? "Perfect" : d <= RALLY.good ? "Good" : off < 0 ? "Early" : "Late";
}

/** How good a touch was: 1 on the beat (or as near as makes no difference), 0 at the edge of a miss. */
const touch = (off: number) =>
  1 - clamp((Math.abs(off) - RALLY.perfect) / (RALLY.window - RALLY.perfect), 0, 1);

/**
 * The spike, from how far off the beat the three touches were. All of them
 * give it its power; the set's timing its height (early low, late high), and
 * the spike's its line (early pulls it left, late pushes it right).
 */
export function rallySwing(offs: readonly number[]): Played | null {
  if (offs.length !== 3 || offs.some((o) => Math.abs(o) > RALLY.window)) return null;
  const [bump, set, spike] = offs;
  const past = (o: number) => Math.sign(o) * (1 - touch(o));
  return played({
    power: 0.5 + 0.12 * touch(bump) + 0.15 * touch(set) + 0.23 * touch(spike),
    loft: clamp(0.5 + past(set) * 0.5, 0, 1),
    aimOff: -past(spike) * 0.16,
    curve: past(spike) * 0.35,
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

/** How near a line from `a` to `b` comes to a point. */
function passes(a: Pt, b: Pt, x: number, y: number): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = clamp(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(a.x + dx * t - x, a.y + dy * t - y);
}

/** How high a soccer ball is always kicked: enough to carry. */
export const SOCCER_LOFT = 0.7;

/**
 * A swipe up through the ball. How far it goes is the power, whatever its speed: from the ball to
 * a little past the middle of the screen is all of it. Its curve bends the kick.
 */
export function kickSwing(
  pts: Pt[],
  ball: { x: number; y: number; r: number },
  stageH: number,
): Played | null {
  if (pts.length < 2) return null;
  const a = pts[0];
  const b = pts[pts.length - 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dy > -20) return null;
  // (Along the way between the points too: a quick swipe has few of them.)
  if (!pts.some((p, i) => i > 0 && passes(pts[i - 1], p, ball.x, ball.y) <= ball.r * 1.5))
    return null;
  const bulge = bulgeRight(pts);
  return played({
    power: clamp((ball.y - b.y) / (stageH * 0.5), 0.08, 1),
    aimOff: swipeAim(dx, dy, 0.6),
    curve: Math.abs(bulge) < 0.04 ? 0 : clamp(-bulge * 3.5, -1, 1),
    loft: SOCCER_LOFT,
    bendsBack: true,
  });
}

// ── field goal: stop the marker on the diamond, then swipe up ───────────────

export const FIELD_GOAL = {
  /** Seconds for the marker to cross the diamond and come back. */
  period: 1.9,
  /** How far either side of the middle is green, then yellow; red from there to the points. */
  green: 0.2,
  yellow: 0.58,
  /** Where the swipe ends, as a share of the way from the ball to the top: a hard kick has all its power from `full`, and from `rise` to `up` it turns into a lob. */
  full: 0.4,
  rise: 0.6,
  up: 0.82,
};

/** The marker, −1 (the left point) … 1 (the right), at a time in seconds. */
export const kickMarker = (s: number) => Math.sin((s / FIELD_GOAL.period) * Math.PI * 2);

export type Strike = "green" | "yellow" | "red";
export const strikeOf = (n: number): Strike =>
  Math.abs(n) <= FIELD_GOAL.green ? "green" : Math.abs(n) <= FIELD_GOAL.yellow ? "yellow" : "red";

/** How straight a kick goes for where the marker stopped: dead straight on the green, then further off that way, and wobblier. */
export function strike(n: number): { aimOff: number; spiral: number } {
  const over = clamp((Math.abs(n) - FIELD_GOAL.green) / (1 - FIELD_GOAL.green), 0, 1);
  if (!over) return { aimOff: 0, spiral: 1 };
  return { aimOff: -Math.sign(n) * (0.04 + 0.4 * over ** 1.4), spiral: 0.8 - 0.8 * over };
}

/**
 * The swipe that follows: a short one is a dinky kick, one to the middle of the screen a hard one
 * that goes furthest, and one on up to the top a high lob. Neither its speed nor its slant matters.
 */
export function fieldGoalSwing(pts: Pt[], ballY: number, marker: number): Played | null {
  if (pts.length < 2) return null;
  const end = pts[pts.length - 1].y;
  if (end - pts[0].y > -20) return null;
  const up = clamp((ballY - end) / ballY, 0, 1);
  const { full, rise, up: high } = FIELD_GOAL;
  return played({
    ...strike(marker),
    power: clamp((up / full) ** 1.5, 0.1, 1),
    loft: up < full ? 0.5 * (up / full) : 0.5 + 0.5 * clamp((up - rise) / (high - rise), 0, 1),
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

// ── javelin: run up, let go before the line ───────────────────────────────

export const RUN = {
  /** Seconds of holding to reach the foul line. */
  time: 1.5,
  /** From this share of the run-up on, the throw is at full speed. */
  full: 0.82,
  /** Past the line by this much it throws itself (a foul). */
  over: 1.18,
  /** Power left in a foul throw. */
  foul: 0.4,
};

/** How far along the run-up after holding `s` seconds: 1 is the foul line. */
export const runUp = (s: number) => Math.max(0, s / RUN.time);

/** Power from where it was let go: building up the run, full near the line, weak past it. */
export const runPower = (u: number) => (u > 1 ? RUN.foul : clamp(u / RUN.full, 0, 1) ** 0.85);

/** Holding to run then letting go; dragging sideways while running aims. */
export function javelinSwing(u: number, dragX: number, stageW: number): Played | null {
  if (u < 0.06) return null;
  return played({ power: runPower(u), aimOff: clamp(-dragX / stageW, -0.5, 0.5) * 0.35 });
}
