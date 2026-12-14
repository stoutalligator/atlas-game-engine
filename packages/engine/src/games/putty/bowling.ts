// Putty bowling: one rack of ten pins at the end of an obstacle lane. Each
// ball is a stroke; clearing every pin finishes the course. Obstacles are
// moving blockers (sliding boxes and turning sweepers), ramps over gaps, pits
// to bowl around, and the pins themselves in different layouts.
//
// x runs across the lane (0 = centre, + = the bowler's right), y runs down it
// from the foul line, z is up. Metres and seconds.

import { type Rng, mulberry32 } from "../../core/rng.js";
import type { Decor, Rect, Vec2 } from "./course.js";
import { type DayLook, type ThemeId, type WeatherId, type Wind, pickLook } from "./themes.js";

export const LANE_WIDTH = 1.05;
export const GUTTER = 0.24;
export const BALL_R = 0.108;
export const PIN_R = 0.06;
export const PIN_H = 0.38;
/** A lying pin, as a disc for collisions. */
const DOWN_R = 0.085;
const BALL_M = 6.4;
const PIN_M = 1.5;
const G = 9.81;
/** Sideways pull of a fully spun ball once it leaves the oil, m/s². */
export const HOOK = 1.25;
const ROLL_DECEL = 0.12;

export type PinLayout = "classic" | "diamond" | "inverted" | "split" | "columns" | "wall";

export interface Blocker {
  kind: "slider" | "sweeper";
  /** Slider: centre of travel. Sweeper: the pivot. */
  cx: number;
  y: number;
  /** Slider box size across and along the lane; sweeper arm length in `w`. */
  w: number;
  d: number;
  h: number;
  /** Slider: half its travel. */
  amp: number;
  /** Slider: seconds per back-and-forth. Sweeper: rad/s (sign = direction). */
  rate: number;
  phase: number;
}

export interface LaneRamp {
  y0: number;
  y1: number;
  height: number;
  /** The gap just past the ramp's lip. */
  gap: number;
}

export interface BowlingLane {
  sport: "bowling";
  seed: number;
  level: number;
  /** Foul line to the head pin. */
  length: number;
  /** Where the oil ends and the ball starts to hook. */
  oil: number;
  layout: PinLayout;
  pins: Vec2[];
  /** Back edge of the pin deck; past it is the pit. */
  deckEnd: number;
  blockers: Blocker[];
  ramps: LaneRamp[];
  /** Holes in the lane. */
  pits: Rect[];
  decor: Decor[];
  theme: ThemeId;
  weather: WeatherId;
  wind: Wind;
  par: number;
}

const HALF = LANE_WIDTH / 2;

// ── layouts ───────────────────────────────────────────────────────────────

const SP = 0.305;
const ROW = SP * 0.866;

function rows(counts: number[], head: number, spread = SP): Vec2[] {
  const out: Vec2[] = [];
  counts.forEach((n, r) => {
    for (let k = 0; k < n; k++) out.push({ x: (k - (n - 1) / 2) * spread, y: head + r * ROW });
  });
  return out;
}

export function pinLayout(layout: PinLayout, head: number): Vec2[] {
  switch (layout) {
    case "classic":
      return rows([1, 2, 3, 4], head);
    case "diamond":
      return rows([1, 2, 4, 2, 1], head, 0.27);
    case "inverted":
      return rows([4, 3, 2, 1], head);
    case "wall":
      return rows([3, 4, 3], head, 0.29);
    case "split": {
      const one = rows([1, 2, 2], head, 0.2);
      return [
        ...one.map((p) => ({ x: p.x - 0.29, y: p.y })),
        ...one.map((p) => ({ x: p.x + 0.29, y: p.y + 0.12 })),
      ];
    }
    case "columns": {
      const out: Vec2[] = [];
      for (let k = 0; k < 5; k++) {
        out.push({ x: -0.17, y: head + k * 0.24 });
        out.push({ x: 0.17, y: head + k * 0.24 + 0.12 });
      }
      return out;
    }
  }
}

// ── generation ────────────────────────────────────────────────────────────

function lanePits(rng: Rng, y: number, kind: "centre" | "bridge" | "side"): Rect[] {
  const len = 0.7 + rng() * 0.7;
  if (kind === "centre") {
    const w = 0.3 + rng() * 0.14;
    const off = (rng() - 0.5) * 0.16;
    return [{ x0: off - w / 2, y0: y, x1: off + w / 2, y1: y + len }];
  }
  if (kind === "side") {
    const left = rng() < 0.5;
    const w = 0.38 + rng() * 0.08;
    return [
      left
        ? { x0: -HALF, y0: y, x1: -HALF + w, y1: y + len }
        : { x0: HALF - w, y0: y, x1: HALF, y1: y + len },
    ];
  }
  const keep = 0.42 + rng() * 0.14;
  const off = (rng() - 0.5) * 0.2;
  const L = len + 0.8;
  return [
    { x0: -HALF, y0: y, x1: off - keep / 2, y1: y + L },
    { x0: off + keep / 2, y0: y, x1: HALF, y1: y + L },
  ];
}

function slider(rng: Rng, y: number, level: number): Blocker {
  const w = 0.26 + rng() * 0.12;
  return {
    kind: "slider",
    cx: 0,
    y,
    w,
    d: 0.28,
    h: 0.32,
    amp: HALF - w / 2,
    rate: 3.6 - level * 0.22 - rng() * 0.6,
    phase: rng() * Math.PI * 2,
  };
}

function sweeper(rng: Rng, y: number, level: number): Blocker {
  const side = rng() < 0.35 ? 0 : rng() < 0.5 ? -1 : 1;
  return {
    kind: "sweeper",
    cx: side * (HALF + 0.05),
    y,
    w: side === 0 ? 0.44 : 0.9,
    d: 0.07,
    h: 0.22,
    amp: 0,
    rate: (1.1 + level * 0.12 + rng() * 0.5) * (rng() < 0.5 ? 1 : -1) * (side === 0 ? 1 : 0.8),
    phase: rng() * Math.PI * 2,
  };
}

export interface BowlingOptions {
  level: number;
  /** The day's park and weather. */
  look?: DayLook;
}

export function generateBowlingLane(
  seed: number,
  { level, look: day }: BowlingOptions,
): BowlingLane {
  const rng = mulberry32(seed);
  for (let k = 0; k < 4; k++) rng();
  const look = pickLook(rng, level, day);
  const length = Math.round((12.5 + level * 0.35 + rng() * 2.5) * 10) / 10;
  const layouts: PinLayout[] =
    level === 0
      ? ["classic", "classic", "diamond", "wall"]
      : ["classic", "diamond", "inverted", "split", "columns", "wall"];
  const layout = layouts[Math.floor(rng() * layouts.length)];
  const pins = pinLayout(layout, length);
  const lane: BowlingLane = {
    sport: "bowling",
    seed,
    level,
    length,
    oil: length * 0.58,
    layout,
    pins,
    deckEnd: Math.max(...pins.map((p) => p.y)) + 0.45,
    blockers: [],
    ramps: [],
    pits: [],
    decor: [],
    theme: look.theme,
    weather: look.weather,
    wind: look.wind,
    par: 0,
  };

  // Features, nearer the bowler first. Harder days get more of them.
  const count =
    level === 0
      ? rng() < 0.5
        ? 0
        : 1
      : level <= 2
        ? 1
        : level <= 4
          ? 1 + (rng() < 0.5 ? 1 : 0)
          : 2;
  const kinds = ["slider", "sweeper", "pit", "ramp"] as const;
  const allowed = kinds.filter((k) =>
    level <= 1 ? k === "slider" || k === "sweeper" || k === "pit" : true,
  );
  let y = 3.2 + rng() * 1.2;
  const room = length - 2.6;
  let rampDone = false;
  for (let f = 0; f < count && y < room; f++) {
    let kind = allowed[Math.floor(rng() * allowed.length)];
    if (kind === "ramp" && rampDone) kind = "slider";
    if (kind === "slider") {
      lane.blockers.push(slider(rng, y, level));
      y += 2.2 + rng() * 1.6;
    } else if (kind === "sweeper") {
      lane.blockers.push(sweeper(rng, y, level));
      y += 2.4 + rng() * 1.6;
    } else if (kind === "pit") {
      const pk =
        level <= 2
          ? rng() < 0.6
            ? "centre"
            : "side"
          : (["centre", "side", "bridge"] as const)[Math.floor(rng() * 3)];
      const ps = lanePits(rng, y, pk);
      lane.pits.push(...ps);
      y = Math.max(...ps.map((p) => p.y1)) + 2 + rng() * 1.4;
    } else {
      rampDone = true;
      const len = 1.1 + rng() * 0.3;
      const ramp: LaneRamp = {
        y0: y,
        y1: y + len,
        height: 0.16 + rng() * 0.06 + level * 0.008,
        gap: 0.55 + rng() * 0.35 + level * 0.06,
      };
      lane.ramps.push(ramp);
      y = ramp.y1 + ramp.gap + 2 + rng() * 1.4;
    }
  }
  lane.decor = laneDecor(rng, lane);
  return lane;
}

function laneDecor(rng: Rng, lane: BowlingLane): Decor[] {
  const out: Decor[] = [];
  const edge = HALF + GUTTER + 0.6;
  for (let t = 0; t < 400 && out.length < 70; t++) {
    const side = rng() < 0.5 ? -1 : 1;
    const x = side * (edge + rng() * 9);
    const y = -4 + rng() * (lane.length + 12);
    const near = Math.abs(x) < edge + 1.6;
    const r = rng();
    const kind = near
      ? r < 0.5
        ? "flowers"
        : r < 0.8
          ? "bush"
          : "rock"
      : r < 0.7
        ? "tree"
        : "bush";
    if (out.some((d) => Math.hypot(d.x - x, d.y - y) < 1)) continue;
    out.push({ kind, x, y, s: 0.8 + rng() * 0.6, v: Math.floor(rng() * 8) });
  }
  return out;
}

// ── moving parts ──────────────────────────────────────────────────────────

export const sliderX = (b: Blocker, t: number) =>
  b.cx + b.amp * Math.sin((t * Math.PI * 2) / b.rate + b.phase);
export const sliderVX = (b: Blocker, t: number) =>
  ((b.amp * Math.PI * 2) / b.rate) * Math.cos((t * Math.PI * 2) / b.rate + b.phase);
export const sweeperAngle = (b: Blocker, t: number) => b.phase + b.rate * t;

/** The sweeper's bar ends at time t: one arm from a side pivot, two from a centre one. */
export function sweeperBar(b: Blocker, t: number): [Vec2, Vec2] {
  const a = sweeperAngle(b, t);
  const dx = Math.cos(a) * b.w;
  const dy = Math.sin(a) * b.w;
  if (b.cx === 0)
    return [
      { x: b.cx - dx, y: b.y - dy },
      { x: b.cx + dx, y: b.y + dy },
    ];
  return [
    { x: b.cx, y: b.y },
    { x: b.cx + dx, y: b.y + dy },
  ];
}

/** Lane surface height under a point (ramps only). */
export function laneHeight(lane: BowlingLane, x: number, y: number): number {
  if (Math.abs(x) > HALF) return 0;
  for (const r of lane.ramps)
    if (y >= r.y0 && y <= r.y1) return (r.height * (y - r.y0)) / (r.y1 - r.y0);
  return 0;
}

export function overPit(lane: BowlingLane, x: number, y: number, margin = 0): boolean {
  for (const p of lane.pits)
    if (x > p.x0 + margin && x < p.x1 - margin && y > p.y0 + margin && y < p.y1 - margin)
      return true;
  for (const r of lane.ramps) if (y > r.y1 + margin && y < r.y1 + r.gap - margin) return true;
  return false;
}

// ── simulation ────────────────────────────────────────────────────────────

export interface Bowl {
  /** Where on the foul line the ball is released. */
  x: number;
  /** Heading from straight down the lane, radians (+ = towards the right). */
  angle: number;
  /** 0–1. */
  power: number;
  /** −1 (hooks left) … 1 (hooks right). */
  spin: number;
}

export const ballSpeed = (p: number) => 3.2 + 4.8 * Math.max(0, Math.min(1, p));
export const MAX_ANGLE = 0.12;
export const MAX_X = HALF - BALL_R - 0.02;

export type BowlEventKind = "release" | "pin" | "blocker" | "gutter" | "pit" | "ramp" | "land";
export interface BowlEvent {
  t: number;
  kind: BowlEventKind;
  speed: number;
}

/** A pin as drawn: position, height off the deck, how far it has toppled and which way, whether it is out. */
export interface PinFrame {
  x: number;
  y: number;
  z: number;
  tilt: number;
  dir: number;
  out: boolean;
}

export interface BowlFrame {
  t: number;
  x: number;
  y: number;
  z: number;
  roll: number;
  pins: PinFrame[];
}

export interface BowlResult {
  /** Pins standing after the ball. */
  standing: Vec2[];
  knocked: number;
  cleared: boolean;
  /** What happened to the ball. */
  ball: "pins" | "gutter" | "pit" | "missed";
  duration: number;
  frames: BowlFrame[];
  events: BowlEvent[];
}

interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
  z: number;
  vz: number;
  down: boolean;
  out: boolean;
  tilt: number;
  dir: number;
}

export interface BowlOptions {
  record?: boolean;
  dt?: number;
  maxTime?: number;
}

/**
 * Rolls one ball at the pins still standing. Deterministic. `t0` is the lane
 * clock at release, which places the moving blockers.
 */
export function simulateBowl(
  lane: BowlingLane,
  standing: Vec2[],
  bowl: Bowl,
  t0: number,
  opts: BowlOptions = {},
): BowlResult {
  const dt = opts.dt ?? 1 / 240;
  const maxTime = opts.maxTime ?? 9;
  const record = opts.record ?? false;
  const speed = ballSpeed(bowl.power);
  const angle = Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, bowl.angle));
  const spin = Math.max(-1, Math.min(1, bowl.spin));
  const ball = {
    x: Math.max(-MAX_X, Math.min(MAX_X, bowl.x)),
    y: 0,
    z: 0,
    vx: Math.sin(angle) * speed,
    vy: Math.cos(angle) * speed,
    vz: 0,
    air: false,
    gutter: false,
    gone: false,
    roll: 0,
    onRamp: -1,
  };
  const pins: Body[] = standing.map((p) => ({
    x: p.x,
    y: p.y,
    vx: 0,
    vy: 0,
    z: 0,
    vz: 0,
    down: false,
    out: false,
    tilt: 0,
    dir: 0,
  }));
  const events: BowlEvent[] = [{ t: 0, kind: "release", speed }];
  const frames: BowlFrame[] = [];
  let fate: BowlResult["ball"] = "missed";
  let touched = false;
  let lastPinSound = -1;
  let t = 0;
  let nextFrame = 0;
  let quiet = 0;

  const snap = () => {
    frames.push({
      t,
      x: ball.x,
      y: ball.y,
      z: ball.z,
      roll: ball.roll,
      pins: pins.map((p) => ({ x: p.x, y: p.y, z: p.z, tilt: p.tilt, dir: p.dir, out: p.out })),
    });
  };

  const knock = (p: Body, sp: number, nx: number, ny: number) => {
    if (!p.down) {
      p.down = true;
      p.dir = Math.atan2(ny, nx);
      p.vz = 0.3 + Math.min(1.6, sp * 0.22);
    }
    if (t - lastPinSound > 0.04) {
      events.push({ t, kind: "pin", speed: sp });
      lastPinSound = t;
    }
  };

  /** Circle–circle contact with impulse. */
  const collide = (
    a: { x: number; y: number; vx: number; vy: number },
    ra: number,
    ma: number,
    b: Body,
    rb: number,
    e: number,
  ): number => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.hypot(dx, dy);
    const min = ra + rb;
    if (d >= min || d < 1e-9) return 0;
    const nx = dx / d;
    const ny = dy / d;
    const vn = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
    const im = 1 / ma + 1 / PIN_M;
    const over = min - d;
    a.x -= nx * over * (1 / ma / im);
    a.y -= ny * over * (1 / ma / im);
    b.x += nx * over * (1 / PIN_M / im);
    b.y += ny * over * (1 / PIN_M / im);
    if (vn <= 0) return 0;
    const J = ((1 + e) * vn) / im;
    a.vx -= (J / ma) * nx;
    a.vy -= (J / ma) * ny;
    b.vx += (J / PIN_M) * nx;
    b.vy += (J / PIN_M) * ny;
    knock(b, vn, nx, ny);
    return vn;
  };

  /** Ball against a moving blocker; returns the impact speed. */
  const hitBlocker = (b: Blocker, tt: number): number => {
    if (ball.z > b.h || ball.gutter) return 0;
    let cx: number;
    let cy: number;
    let ux = 0;
    let uy = 0;
    if (b.kind === "slider") {
      const bx = sliderX(b, tt);
      cx = Math.max(bx - b.w / 2, Math.min(bx + b.w / 2, ball.x));
      cy = Math.max(b.y - b.d / 2, Math.min(b.y + b.d / 2, ball.y));
      ux = sliderVX(b, tt);
    } else {
      const [p, q] = sweeperBar(b, tt);
      const ex = q.x - p.x;
      const ey = q.y - p.y;
      const L2 = ex * ex + ey * ey;
      const s = Math.max(0, Math.min(1, ((ball.x - p.x) * ex + (ball.y - p.y) * ey) / L2));
      cx = p.x + ex * s;
      cy = p.y + ey * s;
      // Bar speed at the contact point: ω × r from the pivot.
      ux = -b.rate * (cy - b.y);
      uy = b.rate * (cx - b.cx);
    }
    const dx = ball.x - cx;
    const dy = ball.y - cy;
    const d = Math.hypot(dx, dy);
    const r = BALL_R + (b.kind === "sweeper" ? b.d / 2 : 0);
    if (d >= r) return 0;
    const nx = d > 1e-9 ? dx / d : 0;
    const ny = d > 1e-9 ? dy / d : -1;
    ball.x = cx + nx * r;
    ball.y = cy + ny * r;
    const rvx = ball.vx - ux;
    const rvy = ball.vy - uy;
    const vn = rvx * nx + rvy * ny;
    if (vn >= 0) return 0;
    const e = 0.35;
    ball.vx = rvx - (1 + e) * vn * nx + ux;
    ball.vy = rvy - (1 + e) * vn * ny + uy;
    return -vn;
  };

  if (record) snap();
  while (t < maxTime) {
    t += dt;
    const tt = t0 + t;

    // ── ball ──
    if (!ball.gone) {
      if (ball.air) {
        ball.vz -= G * dt;
        ball.x += ball.vx * dt;
        ball.y += ball.vy * dt;
        ball.z += ball.vz * dt;
        if (ball.z <= 0) {
          ball.z = 0;
          ball.vz = 0;
          ball.air = false;
          events.push({ t, kind: "land", speed: Math.hypot(ball.vx, ball.vy) });
        }
      } else if (ball.gutter) {
        ball.vy = Math.max(0.6, ball.vy - ROLL_DECEL * dt);
        ball.y += ball.vy * dt;
      } else {
        const sp = Math.hypot(ball.vx, ball.vy);
        // Hook: once off the oil, the spin pulls the ball sideways, across its path.
        const dry = Math.max(0, Math.min(1, (ball.y - lane.oil + 1) / 2));
        if (sp > 0.05 && dry > 0 && spin !== 0) {
          const a = spin * HOOK * dry;
          ball.vx += (ball.vy / sp) * a * dt;
          ball.vy -= (ball.vx / sp) * a * dt * 0.15;
        }
        const k = Math.max(0, sp - ROLL_DECEL * dt) / Math.max(sp, 1e-9);
        ball.vx *= k;
        ball.vy *= k;
        // Up a ramp, gravity slows it.
        const ramp = lane.ramps.findIndex((r) => ball.y >= r.y0 && ball.y <= r.y1);
        if (ramp >= 0) {
          const r = lane.ramps[ramp];
          if (ball.onRamp !== ramp) events.push({ t, kind: "ramp", speed: sp });
          ball.onRamp = ramp;
          ball.vy -= ((G * r.height) / (r.y1 - r.y0)) * dt * 0.7;
        }
        const prevY = ball.y;
        ball.x += ball.vx * dt;
        ball.y += ball.vy * dt;
        ball.z = laneHeight(lane, ball.x, ball.y);
        // Off the ramp's lip: airborne.
        for (const r of lane.ramps) {
          if (prevY <= r.y1 && ball.y > r.y1 && Math.abs(ball.x) <= HALF) {
            ball.air = true;
            ball.z = r.height;
            ball.vz = ball.vy * (r.height / (r.y1 - r.y0)) * 1.1;
          }
        }
        if (ball.vy < 0.05 && sp < 0.1) {
          ball.gone = true;
          fate = touched ? "pins" : "missed";
        }
      }
      ball.roll += (Math.hypot(ball.vx, ball.vy) * dt) / BALL_R;
      if (!ball.air && !ball.gutter && Math.abs(ball.x) > HALF) {
        ball.gutter = true;
        ball.x = Math.sign(ball.x) * (HALF + GUTTER / 2);
        ball.vx = 0;
        ball.z = -0.07;
        if (!touched) fate = "gutter";
        events.push({ t, kind: "gutter", speed: ball.vy });
      }
      if (
        !ball.air &&
        ball.z <= 0.001 &&
        (overPit(lane, ball.x, ball.y, 0.03) || (ball.gutter && overPit(lane, 0, ball.y)))
      ) {
        ball.gone = true;
        if (!touched) fate = "pit";
        events.push({ t, kind: "pit", speed: 1 });
      }
      for (const b of lane.blockers) {
        const hit = hitBlocker(b, tt);
        if (hit > 0.2) events.push({ t, kind: "blocker", speed: hit });
      }
      if (ball.y > lane.deckEnd + 0.2) {
        ball.gone = true;
        if (fate === "missed" && touched) fate = "pins";
      }
      if (!ball.gutter && !ball.gone)
        for (const p of pins) {
          if (p.out) continue;
          if (collide(ball, BALL_R, BALL_M, p, p.down ? DOWN_R : PIN_R, 0.7) > 0) touched = true;
        }
      if (ball.gone && record) {
        // Let it drop out of sight.
        ball.z = -0.4;
      }
    }

    // ── pins ──
    let moving = false;
    for (let i = 0; i < pins.length; i++) {
      const p = pins[i];
      if (p.out) continue;
      if (p.down) {
        p.tilt = Math.min(Math.PI / 2, p.tilt + dt * 7);
        if (p.z > 0 || p.vz > 0) {
          p.vz -= G * dt;
          p.z = Math.max(0, p.z + p.vz * dt);
          if (p.z === 0) p.vz = 0;
        }
        const sp = Math.hypot(p.vx, p.vy);
        const k = Math.max(0, sp - 2.6 * dt) / Math.max(sp, 1e-9);
        p.vx *= k;
        p.vy *= k;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (sp > 0.02 || p.z > 0) moving = true;
        // Side boards behind the gutters throw pins back in.
        const wall = HALF + GUTTER;
        if (Math.abs(p.x) > wall - DOWN_R && p.y > lane.length - 1.2) {
          p.x = Math.sign(p.x) * (wall - DOWN_R);
          p.vx = -p.vx * 0.5;
        }
        if (p.y > lane.deckEnd + 0.15 || Math.abs(p.x) > HALF + 0.04 || overPit(lane, p.x, p.y)) {
          if (
            Math.abs(p.x) > HALF + 0.04 &&
            Math.abs(p.x) < wall - DOWN_R &&
            p.y <= lane.deckEnd + 0.15
          ) {
            // In the gutter: out of play, but it can still bounce back off the side board.
            p.z = -0.05;
          } else {
            p.out = true;
            p.z = -0.3;
          }
        }
      }
      for (let j = i + 1; j < pins.length; j++) {
        const q = pins[j];
        if (q.out) continue;
        if (!p.down && !q.down) continue;
        const a = p.down ? p : q;
        const b = p.down ? q : p;
        if (Math.abs(a.x - b.x) > 0.2 || Math.abs(a.y - b.y) > 0.2) continue;
        const ra = DOWN_R;
        const rb = b.down ? DOWN_R : PIN_R;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d >= ra + rb || d < 1e-9) continue;
        const nx = dx / d;
        const ny = dy / d;
        const vn = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        const over = ra + rb - d;
        a.x -= (nx * over) / 2;
        a.y -= (ny * over) / 2;
        b.x += (nx * over) / 2;
        b.y += (ny * over) / 2;
        if (vn <= 0) continue;
        const J = (1.55 * vn) / 2;
        a.vx -= J * nx;
        a.vy -= J * ny;
        b.vx += J * nx;
        b.vy += J * ny;
        if (vn > 0.12) knock(b, vn, nx, ny);
      }
    }

    if (record && t >= nextFrame) {
      snap();
      nextFrame += 1 / 60;
    }
    if (ball.gone && !moving) {
      quiet += dt;
      if (quiet > 0.35) break;
    } else quiet = 0;
  }
  if (record) snap();
  const left = pins.filter((p) => !p.down && !p.out);
  return {
    standing: left.map((p) => ({ x: p.x, y: p.y })),
    knocked: standing.length - left.length,
    cleared: left.length === 0,
    ball: fate,
    duration: t,
    frames,
    events,
  };
}

// ── bot ───────────────────────────────────────────────────────────────────

export interface BotBowl extends Bowl {
  wait: number;
  score: number;
}

/** The bot's best ball at the pins standing, trying a grid of lines, spins, speeds and timings. */
export function chooseBowl(lane: BowlingLane, standing: Vec2[], t: number): BotBowl {
  const periods = lane.blockers.map((b) =>
    b.kind === "slider" ? Math.abs(b.rate) : Math.PI / Math.abs(b.rate),
  );
  const period = periods.length ? Math.min(...periods) : 0;
  const waits = period ? [0, 0.25, 0.5, 0.75].map((f) => f * period) : [0];
  let best: BotBowl = { x: 0, angle: 0, power: 0.85, spin: 0, wait: 0, score: -1 };
  // Aim at the middle of what is left.
  const cx = standing.reduce((s, p) => s + p.x, 0) / Math.max(1, standing.length);
  for (const spin of [-0.7, 0, 0.7])
    for (const power of [0.6, 0.85, 1])
      for (let xi = -3; xi <= 3; xi++)
        for (let ai = -4; ai <= 4; ai++) {
          const x = xi * 0.12;
          const angle = ai * 0.015;
          // Skip lines that start far from where the pins are and head the wrong way.
          if (Math.abs(x + Math.sin(angle) * lane.length - cx) > 0.9) continue;
          for (const wait of waits) {
            const r = simulateBowl(lane, standing, { x, angle, power, spin }, t + wait, {
              dt: 1 / 120,
              maxTime: 6,
            });
            const score = r.knocked + (r.cleared ? 5 : 0) - wait * 0.01;
            if (score > best.score) best = { x, angle, power, spin, wait, score };
          }
        }
  return best;
}

export interface BowlRound {
  balls: number;
  cleared: boolean;
}

/** One bot round with human-like noise; picks up at `cap` balls. */
export function playBowlRound(lane: BowlingLane, seed: number, cap = 7): BowlRound {
  const rng = mulberry32(seed);
  const gauss = () => {
    const u = Math.max(1e-9, rng());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
  };
  let standing = lane.pins.map((p) => ({ ...p }));
  let t = 2;
  for (let n = 1; n <= cap; n++) {
    const s = chooseBowl(lane, standing, t);
    const bowl: Bowl = {
      x: s.x + gauss() * 0.02,
      angle: s.angle + gauss() * 0.005,
      power: Math.max(0.2, Math.min(1, s.power * (1 + gauss() * 0.04))),
      spin: Math.max(-1, Math.min(1, s.spin + gauss() * 0.1)),
    };
    const t0 = t + Math.max(0, s.wait + gauss() * 0.05);
    const r = simulateBowl(lane, standing, bowl, t0);
    standing = r.standing;
    if (r.cleared) return { balls: n, cleared: true };
    t = t0 + r.duration + 3;
  }
  return { balls: cap, cleared: false };
}

export function rateBowlingPar(
  lane: BowlingLane,
  rounds = 3,
): { par: number; mean: number; playable: boolean } {
  const res = Array.from({ length: rounds }, (_, k) => playBowlRound(lane, lane.seed + k * 7919));
  const mean = res.reduce((s, r) => s + r.balls, 0) / rounds;
  return {
    par: Math.max(2, Math.min(4, Math.round(mean + 0.2))),
    mean,
    playable: res.every((r) => r.cleared),
  };
}

export const bowlingAccepted = (r: { playable: boolean; mean: number }) =>
  r.playable && r.mean <= 3.6;
