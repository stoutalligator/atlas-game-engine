// Each Putty sport as a kit the hole player can drive: where play starts,
// where the camera looks, how a gesture becomes a shot, the shot's playback,
// the preview line, drawing, and which sound each event makes.

import type { Sfx } from "./audio.js";
import {
  BALL_R,
  type BowlFrame,
  type BowlingLane,
  MAX_ANGLE,
  MAX_X,
  simulateBowl,
} from "./bowling.js";
import { drawBowling, drawBowlingPlan } from "./bowlingRender.js";
import { type Arc, HOLE_U, boardWorld, fieldHeight, simulateToss } from "./cornhole.js";
import { type MiniHole, type Vec2, cellCenter, groundHeight } from "./course.js";
import type { Sport } from "./day.js";
import { DISCS, type DiscId, simulateThrow } from "./disc.js";
import type { FieldHole } from "./field.js";
import {
  BAG_COLOR,
  DISC_COLORS,
  type FieldObject,
  drawField,
  drawFieldPlan,
} from "./fieldRender.js";
import { drawPlan, drawScene } from "./miniRender.js";
import { FELT_DECEL, simulateShot, speedForPower } from "./physics.js";
import type { Projector, V3 } from "./render.js";

export type AnyHole = MiniHole | BowlingLane | FieldHole;
export type Outcome = "rest" | "holed" | "water";

export interface ShotOpts {
  arc: Arc;
  disc: DiscId;
  /** −1 hyzer … 1 anhyzer. */
  tilt: number;
  /** Bowling: where on the foul line. */
  laneX: number;
}
export const DEFAULT_OPTS: ShotOpts = { arc: "lob", disc: "driver", tilt: 0, laneX: 0 };

export interface Gesture {
  /** World heading of the shot (from the pull-back). */
  angle: number;
  power: number;
  /** Bowling: aim off straight (+ = right), and spin from the swipe's curve. */
  aim: number;
  spin: number;
}

export interface ShotEvent {
  t: number;
  kind: string;
  speed: number;
}

/** A played shot, ready to animate. */
export interface Shot {
  outcome: Outcome;
  duration: number;
  events: ShotEvent[];
  /** Where the next shot is played from. */
  end: Vec2;
  /** Sport state after the shot (bowling: pins standing). */
  state: unknown;
  /** Extra strokes (a ball in the water). */
  penalty: number;
  banner?: string;
  at(t: number): unknown;
}

export interface FrameState {
  t: number;
  now: number;
  pose: unknown;
  spot: Vec2;
  /** 0–1: the mini golf ball dropping into the cup. */
  sinking: number;
}

export interface Kit {
  sport: Sport;
  /** "putt", "bowl", "toss", "throw". */
  verb: string;
  hint: string;
  /** Camera distance behind, height, look-down, focal length (× view height). */
  cam: { back: number; height: number; pitch: number; focal: number };
  /** Hole-in-one name. */
  ace: string;
  start(hole: AnyHole): { spot: Vec2; state: unknown };
  /** Camera heading from a spot. */
  facing(hole: AnyHole, spot: Vec2, current: number): number;
  restPose(hole: AnyHole, spot: Vec2, state: unknown, opts: ShotOpts): unknown;
  /** Where the camera centres for a pose. */
  focus(hole: AnyHole, pose: unknown): { x: number; y: number; z: number };
  shoot(hole: AnyHole, spot: Vec2, state: unknown, g: Gesture, opts: ShotOpts, t0: number): Shot;
  preview(hole: AnyHole, spot: Vec2, state: unknown, g: Gesture, opts: ShotOpts): V3[];
  draw(ctx: CanvasRenderingContext2D, hole: AnyHole, P: Projector, f: FrameState): void;
  plan(
    ctx: CanvasRenderingContext2D,
    hole: AnyHole,
    w: number,
    h: number,
    pose: unknown,
    t: number,
  ): void;
  sfx: Record<string, Sfx>;
  /** Strokes left this sport can't finish (bowling: pins left). */
  remaining?(state: unknown): number;
}

/** Linear playback of recorded frames. */
function playback<F extends { t: number }>(frames: F[], lerp: (a: F, b: F, u: number) => F) {
  return (t: number): F => {
    if (t <= frames[0].t) return frames[0];
    const last = frames[frames.length - 1];
    if (t >= last.t) return last;
    let lo = 0;
    let hi = frames.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (frames[mid].t <= t) lo = mid;
      else hi = mid;
    }
    const a = frames[lo];
    const b = frames[hi];
    return lerp(a, b, b.t > a.t ? (t - a.t) / (b.t - a.t) : 0);
  };
}
const L = (a: number, b: number, u: number) => a + (b - a) * u;

// ── mini golf ─────────────────────────────────────────────────────────────

interface BallPose {
  x: number;
  y: number;
  z: number;
}

const mini: Kit = {
  sport: "mini",
  verb: "putt",
  hint: "Drag back from anywhere, aim, and let go",
  cam: { back: 1.9, height: 1.05, pitch: 0.2, focal: 0.78 },
  ace: "Hole in one!",
  start: (h) => ({ spot: { ...(h as MiniHole).tee }, state: null }),
  facing(h, p, current) {
    const hole = h as MiniHole;
    const centres = hole.path.map((c) => cellCenter(c));
    let k = 0;
    let best = Number.POSITIVE_INFINITY;
    centres.forEach((c, i) => {
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d < best) {
        best = d;
        k = i;
      }
    });
    const last = centres.length - 1;
    const target = k >= last - 1 ? hole.cup : centres[Math.min(last, k + 2)];
    const toCup = Math.hypot(hole.cup.x - p.x, hole.cup.y - p.y);
    const t = toCup < 2.2 ? hole.cup : target;
    if (Math.hypot(t.x - p.x, t.y - p.y) < 0.3) return current;
    return Math.atan2(t.y - p.y, t.x - p.x);
  },
  restPose: (h, s) => ({ x: s.x, y: s.y, z: groundHeight(h as MiniHole, s.x, s.y) }),
  focus: (_h, p) => p as BallPose,
  shoot(h, spot, _s, g, _o, t0) {
    const hole = h as MiniHole;
    const r = simulateShot(hole, spot, g.angle, speedForPower(g.power), t0, { record: true });
    const at = playback(r.frames, (a, b, u) => ({
      t: L(a.t, b.t, u),
      x: L(a.x, b.x, u),
      y: L(a.y, b.y, u),
      z: L(a.z, b.z, u),
    }));
    return {
      outcome: r.outcome,
      duration: r.duration,
      events: r.events,
      end: r.outcome === "water" ? spot : r.end,
      state: null,
      penalty: r.outcome === "water" ? 1 : 0,
      at,
    };
  },
  preview(h, spot, _s, g) {
    const hole = h as MiniHole;
    const v = speedForPower(g.power);
    const len = ((v * v) / (2 * FELT_DECEL)) * 0.3;
    const n = Math.max(2, Math.floor(len / 0.12));
    return Array.from({ length: n }, (_, k) => {
      const d = ((k + 1) / n) * len;
      const x = spot.x + Math.cos(g.angle) * d;
      const y = spot.y + Math.sin(g.angle) * d;
      return [x, y, groundHeight(hole, x, y) + 0.01] as V3;
    });
  },
  draw(ctx, h, P, f) {
    const b = f.pose as BallPose;
    drawScene(ctx, h as MiniHole, P, {
      t: f.t,
      now: f.now,
      ball: { ...b, visible: true },
      sinking: f.sinking,
    });
  },
  plan: (ctx, h, w, hh, pose, t) => drawPlan(ctx, h as MiniHole, w, hh, pose as BallPose, t),
  sfx: {
    wall: "wall",
    post: "post",
    blade: "blade",
    lip: "lip",
    cup: "cup",
    splash: "splash",
    ramp: "ramp",
    land: "land",
    sand: "sand",
  },
};

// ── bowling ───────────────────────────────────────────────────────────────

const pinsAt = (standing: Vec2[]): BowlFrame["pins"] =>
  standing.map((p) => ({ x: p.x, y: p.y, z: 0, tilt: 0, dir: 0, out: false }));

const bowling: Kit = {
  sport: "bowling",
  verb: "bowl",
  hint: "Slide to a spot, pull back, then swipe up. Curve the swipe to spin it",
  cam: { back: 2.3, height: 1.15, pitch: 0.1, focal: 0.95 },
  ace: "Strike!",
  start: (h) => ({ spot: { x: 0, y: 0 }, state: (h as BowlingLane).pins.map((p) => ({ ...p })) }),
  facing: () => Math.PI / 2,
  restPose(_h, _s, state, opts): BowlFrame {
    return { t: 0, x: opts.laneX, y: 0, z: 0, roll: 0, pins: pinsAt(state as Vec2[]) };
  },
  focus(h, p) {
    const lane = h as BowlingLane;
    const f = p as BowlFrame;
    return { x: f.x * 0.4, y: Math.min(Math.max(0, f.y), lane.length - 3.4), z: 0 };
  },
  shoot(h, _spot, state, g, opts, t0) {
    const lane = h as BowlingLane;
    const r = simulateBowl(
      lane,
      state as Vec2[],
      { x: opts.laneX, angle: g.aim, power: g.power, spin: g.spin },
      t0,
      { record: true },
    );
    const at = playback(r.frames, (a, b, u) => ({
      t: L(a.t, b.t, u),
      x: L(a.x, b.x, u),
      y: L(a.y, b.y, u),
      z: L(a.z, b.z, u),
      roll: L(a.roll, b.roll, u),
      pins: a.pins.map((p, i) => {
        const q = b.pins[i];
        return {
          x: L(p.x, q.x, u),
          y: L(p.y, q.y, u),
          z: L(p.z, q.z, u),
          tilt: L(p.tilt, q.tilt, u),
          dir: q.dir,
          out: q.out,
        };
      }),
    }));
    const n = (state as Vec2[]).length;
    const banner = r.cleared
      ? n === lane.pins.length
        ? "Strike!"
        : "Cleared!"
      : r.ball === "gutter"
        ? "Gutter ball"
        : r.ball === "pit"
          ? "Into the pit"
          : r.knocked === 0
            ? "Missed"
            : `${r.knocked} pin${r.knocked === 1 ? "" : "s"}`;
    return {
      outcome: r.cleared ? "holed" : "rest",
      duration: r.duration,
      events: r.events,
      end: { x: 0, y: 0 },
      state: r.standing,
      penalty: 0,
      banner,
      at,
    };
  },
  preview(h, _s, _st, g, opts) {
    const lane = h as BowlingLane;
    const len = lane.length * 0.3;
    const n = 14;
    return Array.from({ length: n }, (_, k) => {
      const d = ((k + 1) / n) * len;
      return [opts.laneX + Math.sin(g.aim) * d, Math.cos(g.aim) * d, 0.01] as V3;
    });
  },
  draw(ctx, h, P, f) {
    drawBowling(ctx, h as BowlingLane, P, { t: f.t, now: f.now, frame: f.pose as BowlFrame });
  },
  plan: (ctx, h, w, hh, pose, t) =>
    drawBowlingPlan(ctx, h as BowlingLane, w, hh, pose as BowlFrame, t),
  sfx: {
    release: "rumble",
    pin: "pins",
    blocker: "wall",
    gutter: "thunk",
    pit: "thunk",
    ramp: "ramp",
    land: "land",
  },
  remaining: (s) => (s as Vec2[]).length,
};

/** Bowling's limits, for the controls. */
export const BOWL_LIMITS = { maxX: MAX_X, maxAngle: MAX_ANGLE, ballR: BALL_R };

// ── cornhole and disc golf ────────────────────────────────────────────────

const fieldFacing = (h: AnyHole, p: Vec2, current: number) => {
  const hole = h as FieldHole;
  const t = hole.sport === "cornhole" ? boardWorld(hole, HOLE_U, 0) : hole.target;
  if (Math.hypot(t.x - p.x, t.y - p.y) < 0.35) return current;
  return Math.atan2(t.y - p.y, t.x - p.x);
};

const cornhole: Kit = {
  sport: "cornhole",
  verb: "toss",
  hint: "Pick lob or slider, drag back, aim, and let go",
  cam: { back: 1.9, height: 1.6, pitch: 0.16, focal: 0.85 },
  ace: "Cornhole!",
  start: (h) => ({ spot: { ...(h as FieldHole).tee }, state: null }),
  facing: fieldFacing,
  restPose: (h, s): FieldObject => ({
    x: s.x,
    y: s.y,
    z: fieldHeight(h as FieldHole, s.x, s.y) + 0.02,
    spin: 0.4,
    color: BAG_COLOR,
    visible: true,
  }),
  focus: (h, p) => {
    const o = p as FieldObject;
    return { x: o.x, y: o.y, z: Math.max(0, o.z - fieldHeight(h as FieldHole, o.x, o.y)) * 0.7 };
  },
  shoot(h, spot, _s, g, opts) {
    const hole = h as FieldHole;
    const r = simulateToss(
      hole,
      spot,
      { angle: g.angle, power: g.power, arc: opts.arc },
      { record: true },
    );
    const at = playback(
      r.frames.map((f) => ({ ...f, color: BAG_COLOR, visible: true })),
      (a, b, u) => ({
        t: L(a.t, b.t, u),
        x: L(a.x, b.x, u),
        y: L(a.y, b.y, u),
        z: L(a.z, b.z, u),
        spin: L(a.spin, b.spin, u),
        color: BAG_COLOR,
        visible: true,
      }),
    );
    return {
      outcome: r.outcome,
      duration: r.duration,
      events: r.events,
      end: r.outcome === "water" ? spot : r.end,
      state: null,
      penalty: r.outcome === "water" ? 1 : 0,
      at,
    };
  },
  preview(h, spot, _s, g, opts) {
    const r = simulateToss(
      h as FieldHole,
      spot,
      { angle: g.angle, power: g.power, arc: opts.arc },
      { record: true, wind: false },
    );
    const land = r.events.findIndex((e) => e.kind !== "toss");
    const tEnd = (land >= 0 ? r.events[land].t : r.duration) * 0.3;
    return r.frames.filter((f, i) => f.t <= tEnd && i % 3 === 0).map((f) => [f.x, f.y, f.z] as V3);
  },
  draw(ctx, h, P, f) {
    drawField(ctx, h as FieldHole, P, { now: f.now, obj: f.pose as FieldObject, spot: f.spot });
  },
  plan: (ctx, h, w, hh, pose) => drawFieldPlan(ctx, h as FieldHole, w, hh, pose as FieldObject),
  sfx: {
    toss: "whoosh",
    board: "thunk",
    thud: "land",
    sand: "sand",
    splash: "splash",
    tree: "leaves",
    hedge: "leaves",
    cornhole: "cup",
  },
};

const discColor = (d: DiscId) => DISC_COLORS[d];

const disc: Kit = {
  sport: "disc",
  verb: "throw",
  hint: "Pick a disc and tilt, drag back, aim, and let go",
  cam: { back: 3, height: 1.75, pitch: 0.07, focal: 0.95 },
  ace: "Ace!",
  start: (h) => ({ spot: { ...(h as FieldHole).tee }, state: null }),
  facing: fieldFacing,
  restPose: (h, s, _st, opts): FieldObject => {
    const tee = (h as FieldHole).tee;
    // On the tee the disc is in hand; anywhere else it lies where it landed.
    const away = Math.hypot(s.x - tee.x, s.y - tee.y) > 0.5;
    return {
      x: s.x,
      y: s.y,
      z: 0.02,
      spin: 0,
      heading: 0,
      bank: 0,
      color: discColor(opts.disc),
      visible: away,
    };
  },
  focus: (_h, p) => {
    const o = p as FieldObject;
    return { x: o.x, y: o.y, z: o.visible ? Math.max(0, o.z - 0.6) * 0.95 : 0 };
  },
  shoot(h, spot, _s, g, opts) {
    const hole = h as FieldHole;
    const r = simulateThrow(
      hole,
      spot,
      { angle: g.angle, power: g.power, disc: opts.disc, tilt: opts.tilt },
      { record: true },
    );
    const color = discColor(opts.disc);
    const at = playback(
      r.frames.map((f) => ({ ...f, color, visible: true })),
      (a, b, u) => ({
        t: L(a.t, b.t, u),
        x: L(a.x, b.x, u),
        y: L(a.y, b.y, u),
        z: L(a.z, b.z, u),
        spin: L(a.spin, b.spin, u),
        heading: b.heading,
        bank: L(a.bank, b.bank, u),
        color,
        visible: true,
      }),
    );
    const d = Math.hypot(r.end.x - spot.x, r.end.y - spot.y);
    return {
      outcome: r.outcome,
      duration: r.duration,
      events: r.events,
      end: r.outcome === "water" ? spot : r.end,
      state: null,
      penalty: r.outcome === "water" ? 1 : 0,
      banner: r.outcome === "rest" && d > 25 ? `${Math.round(d)} m` : undefined,
      at,
    };
  },
  preview(h, spot, _s, g, opts) {
    const r = simulateThrow(
      h as FieldHole,
      spot,
      { angle: g.angle, power: g.power, disc: opts.disc, tilt: opts.tilt },
      { record: true, wind: false, dt: 1 / 120 },
    );
    const land = r.events.findIndex((e) => e.kind !== "throw");
    const tEnd = (land >= 0 ? r.events[land].t : r.duration) * 0.3;
    return r.frames.filter((f, i) => f.t <= tEnd && i % 2 === 0).map((f) => [f.x, f.y, f.z] as V3);
  },
  draw(ctx, h, P, f) {
    drawField(ctx, h as FieldHole, P, { now: f.now, obj: f.pose as FieldObject, spot: f.spot });
  },
  plan: (ctx, h, w, hh, pose) => drawFieldPlan(ctx, h as FieldHole, w, hh, pose as FieldObject),
  sfx: {
    throw: "whoosh",
    chains: "chains",
    pole: "post",
    tree: "leaves",
    skip: "land",
    splash: "splash",
    sand: "sand",
  },
};

export const KITS: Record<Sport, Kit> = { mini, bowling, cornhole, disc };
export const DISC_NAMES: Record<DiscId, string> = {
  driver: DISCS.driver.name,
  mid: "Mid",
  putter: DISCS.putter.name,
};
