// Ball physics for mini golf. A fixed-step simulation, deterministic for the
// same inputs, so the bot, the player and any replay agree.
//
// - Rolling: constant rolling resistance (felt ≈ a 9 on the stimpmeter, sand
//   far slower) plus gravity down the slope of the felt (a rolling ball feels
//   5/7 of it).
// - Rails, posts, windmill blades, sweepers and sliders: bounce with
//   restitution, scrubbing some speed along the surface; moving ones carry
//   their own speed into the bounce.
// - Ramps: the ball climbs (losing speed to gravity), leaves the lip in the air
//   and lands with a small bounce.
// - Cup: holed if it reaches the cup slowly enough for how centred it is
//   (a dead-centre putt drops up to ~1.4 m/s); faster, it lips out.

import {
  BALL_RADIUS,
  CUP_RADIUS,
  DIRS,
  type MiniHole,
  SWEEPER_HALF,
  SWEEPER_POST,
  type Seg,
  type Vec2,
  type Windmill,
  feltAt,
  groundHeight,
  inRect,
  inZone,
  sliderAt,
  sliderHalf,
  sweeperEnds,
  windmillBlocked,
} from "./course.js";

export { groundHeight };

export const G = 9.81;
/** Rolling deceleration on felt and in sand, m/s². */
export const FELT_DECEL = 0.62;
export const SAND_DECEL = 3.4;
export const RAIL_RESTITUTION = 0.72;
export const POST_RESTITUTION = 0.6;
/** Fastest putt, m/s (rolls ~17 m on flat felt). */
export const MAX_SPEED = 4.6;
export const MIN_SPEED = 0.25;
/** The cup reads a little bigger than life, as mini golf cups are forgiving. */
const CAPTURE_RADIUS = CUP_RADIUS + 0.008;

export type ShotOutcome = "rest" | "holed" | "water";
export type ShotEventKind =
  | "wall"
  | "post"
  | "blade"
  | "lip"
  | "cup"
  | "splash"
  | "ramp"
  | "land"
  | "sand";

export interface ShotEvent {
  t: number;
  kind: ShotEventKind;
  /** Impact speed, m/s. */
  speed: number;
}

export interface Frame {
  t: number;
  x: number;
  y: number;
  z: number;
}

export interface ShotResult {
  outcome: ShotOutcome;
  /** Where it ended up (for water: where it went in). */
  end: Vec2;
  duration: number;
  frames: Frame[];
  events: ShotEvent[];
}

export interface SimOptions {
  /** Step, seconds. The player uses 1/240; the bot can go coarser. */
  dt?: number;
  /** Record frames for animation (every `frameEvery` seconds). */
  record?: boolean;
  frameEvery?: number;
  maxTime?: number;
}

/** Putt speed for a pull strength 0–1. */
export const speedForPower = (p: number) =>
  MIN_SPEED + Math.max(0, Math.min(1, p)) * (MAX_SPEED - MIN_SPEED);

/** Gravity's pull along the felt for a rolling ball. */
const ROLL_G = (G * 5) / 7;

export const inSand = (hole: MiniHole, x: number, y: number) =>
  hole.sand.some((s) => inZone(s, x, y));
export const inWater = (hole: MiniHole, x: number, y: number) =>
  hole.water.some((w) => inZone(w, x, y)) && !hole.bridges.some((b) => inRect(b.rect, x, y));

/** The blade line across a windmill's tunnel mouth, just in front of the building. */
function bladeGate(w: Windmill): Seg {
  const f = DIRS[w.dir];
  const s = { x: f.y, y: -f.x };
  const along = -w.depth / 2 - 0.04;
  const hg = w.gap / 2 + 0.02;
  return {
    ax: w.x + f.x * along - s.x * hg,
    ay: w.y + f.y * along - s.y * hg,
    bx: w.x + f.x * along + s.x * hg,
    by: w.y + f.y * along + s.y * hg,
    nx: -f.x,
    ny: -f.y,
  };
}

interface Ball {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  air: boolean;
}

/** Push the ball out of a segment and bounce it. Returns the impact speed, or 0 if no contact. */
function collideSeg(b: Ball, s: Seg, e: number): number {
  const dx = s.bx - s.ax;
  const dy = s.by - s.ay;
  const len2 = dx * dx + dy * dy;
  let t = ((b.x - s.ax) * dx + (b.y - s.ay) * dy) / len2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const cx = s.ax + dx * t;
  const cy = s.ay + dy * t;
  let nx = b.x - cx;
  let ny = b.y - cy;
  const d = Math.hypot(nx, ny);
  if (d >= BALL_RADIUS) return 0;
  if (d < 1e-9) {
    nx = s.nx;
    ny = s.ny;
  } else {
    nx /= d;
    ny /= d;
  }
  const vn = b.vx * nx + b.vy * ny;
  b.x = cx + nx * BALL_RADIUS;
  b.y = cy + ny * BALL_RADIUS;
  if (vn >= 0) return 0;
  // Reflect the normal part, scrub a little of the tangential part.
  const tx = b.vx - vn * nx;
  const ty = b.vy - vn * ny;
  b.vx = tx * 0.93 - vn * e * nx;
  b.vy = ty * 0.93 - vn * e * ny;
  return -vn;
}

function collidePost(b: Ball, p: { x: number; y: number; r: number }): number {
  const dx = b.x - p.x;
  const dy = b.y - p.y;
  const d = Math.hypot(dx, dy);
  const min = p.r + BALL_RADIUS;
  if (d >= min || d < 1e-9) return 0;
  const nx = dx / d;
  const ny = dy / d;
  b.x = p.x + nx * min;
  b.y = p.y + ny * min;
  const vn = b.vx * nx + b.vy * ny;
  if (vn >= 0) return 0;
  const tx = b.vx - vn * nx;
  const ty = b.vy - vn * ny;
  b.vx = tx * 0.95 - vn * POST_RESTITUTION * nx;
  b.vy = ty * 0.95 - vn * POST_RESTITUTION * ny;
  return -vn;
}

/** Bounce off a surface moving at (ux, uy), along unit normal n, after pushing the ball out. */
function bounceMoving(b: Ball, nx: number, ny: number, ux: number, uy: number, e: number): number {
  const rx = b.vx - ux;
  const ry = b.vy - uy;
  const vn = rx * nx + ry * ny;
  if (vn >= 0) return 0;
  const tx = rx - vn * nx;
  const ty = ry - vn * ny;
  b.vx = ux + tx * 0.93 - vn * e * nx;
  b.vy = uy + ty * 0.93 - vn * e * ny;
  return -vn;
}

/** A turning bar: a thick segment whose points move with the spin. */
function collideSweeper(b: Ball, s: MiniHole["sweepers"][number], t: number): number {
  const [p, q] = sweeperEnds(s, t);
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  let u = ((b.x - p.x) * dx + (b.y - p.y) * dy) / (dx * dx + dy * dy);
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  const cx = p.x + dx * u;
  const cy = p.y + dy * u;
  let nx = b.x - cx;
  let ny = b.y - cy;
  const d = Math.hypot(nx, ny);
  const min = SWEEPER_HALF + BALL_RADIUS;
  if (d >= min) return 0;
  if (d < 1e-9) {
    nx = -dy;
    ny = dx;
  }
  const l = Math.hypot(nx, ny);
  nx /= l;
  ny /= l;
  b.x = cx + nx * min;
  b.y = cy + ny * min;
  // Velocity of the bar where it touches: ω × r.
  const ux = -s.speed * (cy - s.y);
  const uy = s.speed * (cx - s.x);
  return bounceMoving(b, nx, ny, ux, uy, 0.55);
}

/** A sliding block: an axis-aligned box moving across the lane. */
function collideSlider(b: Ball, s: MiniHole["sliders"][number], t: number): number {
  const at = sliderAt(s, t);
  const { hx, hy } = sliderHalf(s);
  const qx = Math.max(at.x - hx, Math.min(at.x + hx, b.x));
  const qy = Math.max(at.y - hy, Math.min(at.y + hy, b.y));
  let nx = b.x - qx;
  let ny = b.y - qy;
  const d = Math.hypot(nx, ny);
  if (d >= BALL_RADIUS) return 0;
  if (d < 1e-9) {
    // Inside: out the nearest face.
    const ex = hx - Math.abs(b.x - at.x);
    const ey = hy - Math.abs(b.y - at.y);
    if (ex < ey) {
      nx = Math.sign(b.x - at.x) || 1;
      ny = 0;
      b.x = at.x + nx * (hx + BALL_RADIUS);
    } else {
      nx = 0;
      ny = Math.sign(b.y - at.y) || 1;
      b.y = at.y + ny * (hy + BALL_RADIUS);
    }
  } else {
    nx /= d;
    ny /= d;
    b.x = qx + nx * BALL_RADIUS;
    b.y = qy + ny * BALL_RADIUS;
  }
  return bounceMoving(b, nx, ny, at.vx, at.vy, 0.6);
}

/**
 * Hits the ball from `start` at `angle` (radians, world space) with `speed`,
 * `t0` seconds after the hole started (windmills turn on that clock).
 */
export function simulateShot(
  hole: MiniHole,
  start: Vec2,
  angle: number,
  speed: number,
  t0: number,
  opts: SimOptions = {},
): ShotResult {
  const dt = opts.dt ?? 1 / 240;
  const sub = 2;
  const h = dt / sub;
  const maxTime = opts.maxTime ?? 25;
  const frameEvery = opts.frameEvery ?? 1 / 60;
  const b: Ball = {
    x: start.x,
    y: start.y,
    z: groundHeight(hole, start.x, start.y),
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    vz: 0,
    air: false,
  };
  const frames: Frame[] = [];
  const events: ShotEvent[] = [];
  const gates = hole.windmills.map((w) => ({ w, seg: bladeGate(w) }));
  let t = 0;
  let nextFrame = 0;
  let overCup = false;
  let wasSand = inSand(hole, b.x, b.y);
  let lastWallT = -1;
  const rec = () => {
    if (opts.record) frames.push({ t, x: b.x, y: b.y, z: b.z });
  };
  rec();

  const finish = (outcome: ShotOutcome, end: Vec2 = { x: b.x, y: b.y }): ShotResult => {
    if (opts.record)
      frames.push({
        t,
        x: end.x,
        y: end.y,
        z: outcome === "holed" ? groundHeight(hole, end.x, end.y) - 0.06 : b.z,
      });
    return { outcome, end, duration: t, frames, events };
  };

  while (t < maxTime) {
    for (let s = 0; s < sub; s++) {
      if (b.air) {
        b.vz -= G * h;
        b.x += b.vx * h;
        b.y += b.vy * h;
        b.z += b.vz * h;
        const ground = groundHeight(hole, b.x, b.y);
        if (b.z <= ground) {
          if (inWater(hole, b.x, b.y)) {
            events.push({ t, kind: "splash", speed: -b.vz });
            return finish("water");
          }
          events.push({ t, kind: "land", speed: -b.vz });
          b.z = ground;
          if (-b.vz < 0.6) {
            b.air = false;
            b.vz = 0;
          } else b.vz = -b.vz * 0.3;
          b.vx *= 0.88;
          b.vy *= 0.88;
        }
      } else {
        const v = Math.hypot(b.vx, b.vy);
        const sand = inSand(hole, b.x, b.y);
        if (sand && !wasSand) events.push({ t, kind: "sand", speed: v });
        wasSand = sand;
        const decel = sand ? SAND_DECEL : FELT_DECEL;
        // Climbing or rolling down a ramp, or the lie of the felt.
        const ramp = hole.ramps.find((r) => inRect(r.rect, b.x, b.y));
        const lie = ramp ? null : feltAt(hole, b.x, b.y);
        const slope = lie ? { x: -ROLL_G * lie[1], y: -ROLL_G * lie[2] } : { x: 0, y: 0 };
        let ax = slope.x;
        let ay = slope.y;
        if (ramp) {
          const d = DIRS[ramp.dir];
          const len =
            ramp.dir % 2 === 0 ? ramp.rect.y1 - ramp.rect.y0 : ramp.rect.x1 - ramp.rect.x0;
          const pull = (G * ramp.height) / len;
          ax -= d.x * pull;
          ay -= d.y * pull;
        }
        if (v < 0.015) {
          // Resting: stays unless the tilt beats static friction.
          if (Math.hypot(ax, ay) <= decel * 1.15) return finish("rest");
        }
        if (v > 1e-6) {
          ax -= (b.vx / v) * decel;
          ay -= (b.vy / v) * decel;
        }
        const nvx = b.vx + ax * h;
        const nvy = b.vy + ay * h;
        // Friction alone never reverses the ball.
        if (
          v > 1e-6 &&
          nvx * b.vx + nvy * b.vy < 0 &&
          Math.hypot(slope.x, slope.y) < decel &&
          !ramp
        ) {
          b.vx = 0;
          b.vy = 0;
          return finish("rest");
        }
        b.vx = nvx;
        b.vy = nvy;
        const px = b.x;
        const py = b.y;
        b.x += b.vx * h;
        b.y += b.vy * h;
        b.z = groundHeight(hole, b.x, b.y);
        // Off the top of a ramp: airborne.
        if (ramp && !inRect(ramp.rect, b.x, b.y)) {
          const d = DIRS[ramp.dir];
          const along = b.vx * d.x + b.vy * d.y;
          const exitedTop = (px - b.x) * d.x + (py - b.y) * d.y < 0 && along > 0;
          if (exitedTop) {
            const len =
              ramp.dir % 2 === 0 ? ramp.rect.y1 - ramp.rect.y0 : ramp.rect.x1 - ramp.rect.x0;
            b.air = true;
            b.z = ramp.base + ramp.height;
            b.vz = along * (ramp.height / len) * 1.15;
            events.push({ t, kind: "ramp", speed: along });
          }
        }
        if (!b.air && inWater(hole, b.x, b.y)) {
          events.push({ t, kind: "splash", speed: v });
          return finish("water");
        }
        // The cup.
        if (!b.air) {
          const d = Math.hypot(b.x - hole.cup.x, b.y - hole.cup.y);
          if (d < CAPTURE_RADIUS) {
            const vmax = 1.25 * Math.sqrt(Math.max(0, 1 - (d / CAPTURE_RADIUS) ** 2)) + 0.18;
            if (v <= vmax) {
              events.push({ t, kind: "cup", speed: v });
              return finish("holed", { ...hole.cup });
            }
            if (!overCup) {
              // Too fast: it rides the lip, kicked away from the side it caught.
              overCup = true;
              const ux = b.vx / v;
              const uy = b.vy / v;
              const side = (b.x - hole.cup.x) * -uy + (b.y - hole.cup.y) * ux;
              const turn = Math.max(
                -0.7,
                Math.min(0.7, (side / CAPTURE_RADIUS) * 0.7 + (side >= 0 ? 0.08 : -0.08)),
              );
              const c = Math.cos(turn);
              const sn = Math.sin(turn);
              const sp = v * 0.82;
              b.vx = (ux * c - uy * sn) * sp;
              b.vy = (ux * sn + uy * c) * sp;
              events.push({ t, kind: "lip", speed: v });
            }
          } else overCup = false;
        }
      }
      // Rails, windmill walls, posts, blades.
      for (const w of hole.walls) {
        const hit = collideSeg(b, w, RAIL_RESTITUTION);
        if (hit > 0.05 && t - lastWallT > 0.03) {
          events.push({ t, kind: "wall", speed: hit });
          lastWallT = t;
        }
      }
      for (const p of hole.posts) {
        const hit = collidePost(b, p);
        if (hit > 0.05) events.push({ t, kind: "post", speed: hit });
      }
      for (const g of gates) {
        if (!windmillBlocked(g.w, t0 + t)) continue;
        const hit = collideSeg(b, g.seg, 0.45);
        if (hit > 0.02) events.push({ t, kind: "blade", speed: hit });
      }
      for (const sw of hole.sweepers) {
        const hit =
          collidePost(b, { x: sw.x, y: sw.y, r: SWEEPER_POST }) || collideSweeper(b, sw, t0 + t);
        if (hit > 0.05) events.push({ t, kind: "blade", speed: hit });
      }
      for (const sl of hole.sliders) {
        const hit = collideSlider(b, sl, t0 + t);
        if (hit > 0.05) events.push({ t, kind: "post", speed: hit });
      }
      t += h;
    }
    if (t >= nextFrame) {
      rec();
      nextFrame += frameEvery;
    }
  }
  return finish("rest");
}
