// The highlight reel: the last shot again from a few angles, after a round
// under par. There is no golfer to show, so every clip starts just after the
// hit and is about the ball, as golf on TV follows it. Cameras are worked out
// before the reel plays: each angle is tried against the course (hills, banks,
// trees), the first with a clear view is used, and none ever goes near the turf.

import { type GolfHole, type Vec2, groundZ, solidAt, treeAt } from "./hole.js";
import { type ShotResult, frameAt } from "./items.js";
import type { Camera, V3 } from "./render.js";

export interface Clip {
  name: string;
  /** The part of the shot it shows, seconds into it. */
  from: number;
  to: number;
  /** Seconds it stays on the last moment. */
  hold: number;
  /** Playback speed at a moment of the shot. */
  rate: (el: number) => number;
  cam: (el: number) => Camera;
}

/** No camera is ever closer to the ground than this, metres: clear of the longest grass. */
export const REEL_CLEAR = 1;
/** Share of a clip the ball must be in plain view for its angle to be used. */
const CLEAR_VIEW = 0.9;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** The highest ground at a point and close round it. */
function groundRound(h: GolfHole, x: number, y: number, r = 0.8): number {
  let z = groundZ(h, x, y);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    z = Math.max(z, groundZ(h, x + Math.cos(a) * r, y + Math.sin(a) * r));
  }
  return z;
}

/** Whether a point can be seen from an eye: no ground and no tree between them. */
export function inView(h: GolfHole, eye: V3, at: V3): boolean {
  const rock = (x: number, y: number, z: number, r: number) => !!solidAt(h, x, y, z, r);
  if (treeAt(h, eye[0], eye[1], eye[2], 0.6) || rock(...eye, 0.8)) return false;
  const d = Math.hypot(at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]);
  const n = Math.min(60, Math.max(6, Math.ceil(d / 0.8)));
  for (let k = 1; k < n; k++) {
    const u = k / n;
    // (The last bit is the ball's own patch of grass.)
    if (d * (1 - u) < 0.4) break;
    const x = eye[0] + (at[0] - eye[0]) * u;
    const y = eye[1] + (at[1] - eye[1]) * u;
    const z = eye[2] + (at[2] - eye[2]) * u;
    if (z < groundZ(h, x, y) + 0.02 || treeAt(h, x, y, z, 0.05) || rock(x, y, z, 0)) return false;
  }
  return true;
}

const lookAt = (eye: V3, at: V3): Camera => ({
  x: eye[0],
  y: eye[1],
  z: eye[2],
  yaw: Math.atan2(at[1] - eye[1], at[0] - eye[0]),
  pitch: Math.atan2(eye[2] - at[2], Math.max(0.01, Math.hypot(at[0] - eye[0], at[1] - eye[1]))),
});

/** The best of some cameras: the first with a clear view nearly all the way, or the clearest. */
function best(
  h: GolfHole,
  res: ShotResult,
  from: number,
  to: number,
  cams: ((el: number) => Camera)[],
): { cam: (el: number) => Camera; seen: number } {
  let pick = { cam: cams[0], seen: -1 };
  for (const cam of cams) {
    let seen = 0;
    let all = 0;
    for (let k = 0; k <= 14; k++) {
      const el = from + ((to - from) * k) / 14;
      const c = cam(el);
      const b = frameAt(res, el);
      // How it finishes matters most.
      const weight = k >= 12 ? 3 : 1;
      all += weight;
      const z = Math.max(b.z, groundZ(h, b.x, b.y)) + 0.08;
      if (inView(h, [c.x, c.y, c.z], [b.x, b.y, z])) seen += weight;
    }
    const share = seen / all;
    if (share > pick.seen) pick = { cam, seen: share };
    if (share >= CLEAR_VIEW) break;
  }
  return pick;
}

/** The ball as the camera follows it: never below the grass (in the cup). */
function ballAt(h: GolfHole, res: ShotResult, el: number): V3 {
  const f = frameAt(res, clamp(el, 0, res.duration));
  return [f.x, f.y, Math.max(f.z, groundZ(h, f.x, f.y))];
}

/** A camera travelling beside the ball, `side` (±1) of its line. */
function beside(
  h: GolfHole,
  res: ShotResult,
  line: number,
  side: number,
  far: number,
  up: number,
): (el: number) => Camera {
  const STEP = 0.08;
  const n = Math.ceil(res.duration / STEP) + 1;
  const raw: V3[] = [];
  for (let k = 0; k <= n; k++) {
    const b = ballAt(h, res, k * STEP);
    const high = Math.max(0, b[2] - groundZ(h, b[0], b[1]));
    // Further off the higher it goes, and a little ahead of it, looking back across.
    const off = far + Math.min(14, high * 0.35);
    const a = line + side * (Math.PI / 2 - 0.35);
    const x = b[0] + Math.cos(a) * off;
    const y = b[1] + Math.sin(a) * off;
    raw.push([x, y, Math.max(groundRound(h, x, y) + up, b[2] - high * 0.35 + up * 0.5)]);
  }
  // Smoothed along the way, so bumps and bounces don't shake it.
  const path = raw.map((_, k) => {
    const s: V3 = [0, 0, 0];
    let w = 0;
    for (let j = Math.max(0, k - 6); j <= Math.min(raw.length - 1, k + 6); j++) {
      const q = 7 - Math.abs(j - k);
      for (let i = 0; i < 3; i++) s[i] += raw[j][i] * q;
      w += q;
    }
    return s.map((v) => v / w) as V3;
  });
  return (el) => {
    const u = clamp(el / STEP, 0, path.length - 1.001);
    const k = Math.floor(u);
    const a = path[k];
    const b = path[k + 1] ?? a;
    const eye = a.map((v, i) => v + (b[i] - v) * (u - k)) as V3;
    eye[2] = Math.max(eye[2], groundRound(h, eye[0], eye[1]) + REEL_CLEAR);
    return lookAt(eye, ballAt(h, res, el));
  };
}

/** A camera on a stand, turning to follow the ball (and drawn to the pin as it gets there). */
function standing(h: GolfHole, res: ShotResult, at: Vec2, up: number): (el: number) => Camera {
  const eye: V3 = [at.x, at.y, groundRound(h, at.x, at.y) + Math.max(REEL_CLEAR, up)];
  const pin: V3 = [h.pin.x, h.pin.y, groundZ(h, h.pin.x, h.pin.y)];
  return (el) => {
    const b = ballAt(h, res, el);
    const d = Math.hypot(b[0] - pin[0], b[1] - pin[1]);
    const pull = 0.4 * clamp(1 - d / 12, 0, 1);
    return lookAt(eye, b.map((v, i) => v + (pin[i] - v) * pull) as V3);
  };
}

/** How long each clip runs at full speed, seconds, and how slow its finish is shown. */
const SIDE_TIME = 3;
const GREEN_TIME = 3;
const SLOW_FROM = 0.9;
const SLOW = 0.36;

/** The reel for a shot that ended the hole: from the side, from the green, and (`big`) from above. */
export function planReel(h: GolfHole, res: ShotResult, big: boolean): Clip[] {
  const end = res.duration;
  if (res.frames.length < 4 || end < 0.4) return [];
  const { pin } = h;
  const first = res.frames[0];
  const line = Math.atan2(pin.y - first.y, pin.x - first.x);
  // The way it comes in to the pin.
  const late = frameAt(res, Math.max(0, end - GREEN_TIME));
  const inward =
    Math.hypot(pin.x - late.x, pin.y - late.y) > 0.5
      ? Math.atan2(pin.y - late.y, pin.x - late.x)
      : line;
  const round = (turn: number, far: number): Vec2 => ({
    x: pin.x + Math.cos(inward + turn) * far,
    y: pin.y + Math.sin(inward + turn) * far,
  });
  const from = Math.min(0.1, end * 0.1);
  const lateFrom = Math.max(from, end - GREEN_TIME);
  const clips: Clip[] = [];

  const side = best(h, res, from, end, [
    ...[1, -1].map((s) => beside(h, res, line, s, 6, 1.5)),
    ...[1, -1].map((s) => beside(h, res, line, s, 4.5, 3)),
    ...[1, -1].map((s) => beside(h, res, line, s, 9, 9)),
    beside(h, res, line, 1, 6, 18),
  ]);
  const pace = clamp((end - from) / SIDE_TIME, 1, 4);
  clips.push({ name: "Ball cam", from, to: end, hold: 0.4, rate: () => pace, cam: side.cam });

  const green = best(h, res, lateFrom, end, [
    ...[0.35, -0.35, 0.9, -0.9].map((t) => standing(h, res, round(t, 4.5), 1.1)),
    ...[1.5, -1.5, 2.2, -2.2].map((t) => standing(h, res, round(t, 5), 1.8)),
    ...[0.3, -0.3, 1.6, -1.6, Math.PI].map((t) => standing(h, res, round(t, 7), 6)),
  ]);
  clips.push({
    name: "Greenside",
    from: lateFrom,
    to: end,
    hold: 0.8,
    rate: (el) => (el > end - SLOW_FROM ? SLOW : 1),
    cam: green.cam,
  });

  if (big) {
    const above = best(
      h,
      res,
      lateFrom,
      end,
      [Math.PI, 2.4, -2.4, 1.6, -1.6, 0.8, -0.8, 0].map((t) => standing(h, res, round(t, 5), 12)),
    );
    clips.push({
      name: "From above",
      from: lateFrom,
      to: end,
      hold: 0.8,
      rate: (el) => (el > end - SLOW_FROM ? 0.6 : 1.15),
      cam: above.cam,
    });
  }
  return clips;
}

/** How long a reel takes to play, seconds. */
export function reelTime(clips: readonly Clip[]): number {
  let t = 0;
  for (const c of clips) {
    for (let el = c.from; el < c.to; el += c.rate(el) / 60) t += 1 / 60;
    t += c.hold;
  }
  return t;
}
