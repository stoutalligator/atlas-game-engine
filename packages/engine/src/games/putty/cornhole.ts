// Putty cornhole: toss the bag from where it last came to rest until it drops
// through the board's hole. A lob flies high and sticks where it lands (and
// drifts more in the wind); a slider flies low and skids along the board.

import { mulberry32 } from "../../core/rng.js";
import type { Vec2 } from "./course.js";
import { type FieldHole, airCollision, generateFieldHole, inSand, inWater } from "./field.js";
import type { DayLook } from "./themes.js";

export const BOARD_L = 1.22;
export const BOARD_W = 0.61;
export const BOARD_FRONT = 0.08;
export const BOARD_BACK = 0.3;
export const HOLE_R = 0.076;
/** Hole centre, along the board from its centre. */
export const HOLE_U = BOARD_L / 2 - 0.229;
const G = 9.81;
const SLOPE = (BOARD_BACK - BOARD_FRONT) / BOARD_L;
const SIN_A = SLOPE / Math.hypot(1, SLOPE);
const BOARD_FRICTION = 3.0;
const GRASS_DECEL = 7.5;
/** Release height, and how far ahead of the feet. */
const RELEASE_Z = 0.9;
const RELEASE_AHEAD = 0.3;

export type Arc = "lob" | "slider";
export const ARCS: Record<Arc, { elevation: number; vmax: number; keep: number }> = {
  lob: { elevation: 0.84, vmax: 11, keep: 0.35 },
  slider: { elevation: 0.38, vmax: 12.5, keep: 0.62 },
};

export const tossSpeed = (arc: Arc, p: number) =>
  ARCS[arc].vmax * (0.1 + 0.9 * Math.max(0, Math.min(1, p)));

export function generateCornholeCourse(seed: number, level: number, look?: DayLook): FieldHole {
  return generateFieldHole("cornhole", seed, { level, look });
}

/** Board coordinates: u along (front −, back +), w across (+ = right of the thrower facing it). */
export function boardLocal(h: FieldHole, x: number, y: number): { u: number; w: number } {
  const fx = Math.cos(h.facing);
  const fy = Math.sin(h.facing);
  const dx = x - h.target.x;
  const dy = y - h.target.y;
  return { u: dx * fx + dy * fy, w: dx * fy - dy * fx };
}
export function boardWorld(h: FieldHole, u: number, w: number): Vec2 {
  const fx = Math.cos(h.facing);
  const fy = Math.sin(h.facing);
  return { x: h.target.x + fx * u + fy * w, y: h.target.y + fy * u - fx * w };
}
export const boardSurface = (u: number) => BOARD_FRONT + (u + BOARD_L / 2) * SLOPE;
export const onBoard = (b: { u: number; w: number }) =>
  Math.abs(b.u) <= BOARD_L / 2 && Math.abs(b.w) <= BOARD_W / 2;

/** Ground height under a point (the board top where there is one). */
export function fieldHeight(h: FieldHole, x: number, y: number): number {
  if (h.sport !== "cornhole") return 0;
  const b = boardLocal(h, x, y);
  return onBoard(b) ? boardSurface(b.u) : 0;
}

export type TossEventKind =
  | "toss"
  | "board"
  | "thud"
  | "sand"
  | "splash"
  | "tree"
  | "hedge"
  | "cornhole";
export interface TossEvent {
  t: number;
  kind: TossEventKind;
  speed: number;
}
export interface TossFrame {
  t: number;
  x: number;
  y: number;
  z: number;
  /** Bag turning in the air, radians. */
  spin: number;
}
export interface TossResult {
  outcome: "holed" | "water" | "rest";
  end: Vec2;
  duration: number;
  frames: TossFrame[];
  events: TossEvent[];
}

export interface Toss {
  angle: number;
  power: number;
  arc: Arc;
}

export function simulateToss(
  h: FieldHole,
  from: Vec2,
  toss: Toss,
  opts: { record?: boolean; wind?: boolean; dt?: number; maxTime?: number } = {},
): TossResult {
  const dt = opts.dt ?? 1 / 240;
  const maxTime = opts.maxTime ?? 8;
  const A = ARCS[toss.arc];
  const v = tossSpeed(toss.arc, toss.power);
  const dx = Math.cos(toss.angle);
  const dy = Math.sin(toss.angle);
  const p = { x: from.x + dx * RELEASE_AHEAD, y: from.y + dy * RELEASE_AHEAD, z: RELEASE_Z };
  p.z += fieldHeight(h, from.x, from.y) * 0.5;
  const vel = {
    x: dx * v * Math.cos(A.elevation),
    y: dy * v * Math.cos(A.elevation),
    z: v * Math.sin(A.elevation),
  };
  const wind =
    opts.wind === false
      ? { x: 0, y: 0 }
      : { x: Math.cos(h.wind.angle) * h.wind.speed, y: Math.sin(h.wind.angle) * h.wind.speed };
  const events: TossEvent[] = [{ t: 0, kind: "toss", speed: v }];
  const frames: TossFrame[] = [];
  let phase: "air" | "board" | "ground" = "air";
  let spin = 0;
  let t = 0;
  let next = 0;
  let outcome: TossResult["outcome"] = "rest";
  const hitTrees = new Set<string>();
  const snap = () => frames.push({ t, x: p.x, y: p.y, z: p.z, spin });
  if (opts.record) snap();

  while (t < maxTime) {
    t += dt;
    if (phase === "air") {
      vel.x += (wind.x - vel.x) * 0.06 * dt;
      vel.y += (wind.y - vel.y) * 0.06 * dt;
      vel.z -= G * dt;
      const prevB = boardLocal(h, p.x, p.y);
      const prevZ = p.z;
      p.x += vel.x * dt;
      p.y += vel.y * dt;
      p.z += vel.z * dt;
      spin += dt * 5;
      const hit = airCollision(h, p.x, p.y, p.z, 0.05);
      if (hit) {
        const key = `${hit.kind}${Math.round(hit.nx * 10)}`;
        if (hit.kind === "canopy") {
          vel.x *= 0.12;
          vel.y *= 0.12;
          vel.z = Math.min(vel.z, 0) * 0.3;
          if (!hitTrees.has(key)) events.push({ t, kind: "tree", speed: 1 });
        } else {
          const vn = vel.x * hit.nx + vel.y * hit.ny;
          if (vn < 0) {
            vel.x = (vel.x - 1.3 * vn * hit.nx) * 0.35;
            vel.y = (vel.y - 1.3 * vn * hit.ny) * 0.35;
            events.push({ t, kind: hit.kind === "hedge" ? "hedge" : "tree", speed: -vn });
          }
        }
        hitTrees.add(key);
      }
      const b = boardLocal(h, p.x, p.y);
      if (h.sport === "cornhole" && onBoard(b) && p.z <= boardSurface(b.u) + 0.03) {
        const wasAbove = onBoard(prevB) && prevZ >= boardSurface(prevB.u) - 0.01;
        if (!wasAbove) {
          // Hit the side or front of the board: bounce off it.
          const fx = Math.cos(h.facing);
          const fy = Math.sin(h.facing);
          let nx: number;
          let ny: number;
          if (Math.abs(prevB.u) > BOARD_L / 2) {
            const sgn = Math.sign(prevB.u);
            nx = fx * sgn;
            ny = fy * sgn;
          } else {
            const sgn = Math.sign(prevB.w);
            nx = fy * sgn;
            ny = -fx * sgn;
          }
          p.x -= vel.x * dt;
          p.y -= vel.y * dt;
          const vn = vel.x * nx + vel.y * ny;
          if (vn < 0) {
            vel.x -= 1.25 * vn * nx;
            vel.y -= 1.25 * vn * ny;
          }
          events.push({ t, kind: "board", speed: Math.abs(vn) });
        } else if (Math.hypot(b.u - HOLE_U, b.w) < HOLE_R * 0.85) {
          outcome = "holed";
          events.push({ t, kind: "cornhole", speed: 1 });
          p.z = boardSurface(b.u) - 0.15;
          break;
        } else {
          // Land on the board: the bag keeps some of its speed along it.
          p.z = boardSurface(b.u) + 0.02;
          vel.x *= A.keep;
          vel.y *= A.keep;
          vel.z = 0;
          phase = "board";
          events.push({ t, kind: "board", speed: Math.hypot(vel.x, vel.y) + 1 });
        }
      } else if (p.z <= 0.03) {
        p.z = 0.03;
        if (inWater(h, p.x, p.y)) {
          outcome = "water";
          events.push({ t, kind: "splash", speed: 1 });
          p.z = -0.1;
          break;
        }
        if (inSand(h, p.x, p.y)) {
          events.push({ t, kind: "sand", speed: 1 });
          vel.x = 0;
          vel.y = 0;
        } else events.push({ t, kind: "thud", speed: Math.hypot(vel.x, vel.y, vel.z) / 6 });
        vel.x *= A.keep * 0.55;
        vel.y *= A.keep * 0.55;
        vel.z = 0;
        phase = "ground";
      }
    } else if (phase === "board") {
      // Slide on the tilted board: friction, and gravity pulling towards the front.
      const fx = Math.cos(h.facing);
      const fy = Math.sin(h.facing);
      const sp = Math.hypot(vel.x, vel.y);
      const pull = G * SIN_A;
      if (sp < 0.04 && pull < BOARD_FRICTION * 1.2) {
        vel.x = 0;
        vel.y = 0;
        break;
      }
      const k = Math.max(0, sp - BOARD_FRICTION * dt) / Math.max(sp, 1e-9);
      vel.x = vel.x * k - fx * pull * dt;
      vel.y = vel.y * k - fy * pull * dt;
      p.x += vel.x * dt;
      p.y += vel.y * dt;
      spin += dt * sp * 2;
      const b = boardLocal(h, p.x, p.y);
      if (Math.hypot(b.u - HOLE_U, b.w) < HOLE_R * 0.8) {
        outcome = "holed";
        events.push({ t, kind: "cornhole", speed: 1 });
        p.z = boardSurface(b.u) - 0.15;
        break;
      }
      if (!onBoard(b)) {
        phase = "air";
        vel.z = 0;
      } else p.z = boardSurface(b.u) + 0.02;
    } else {
      const sp = Math.hypot(vel.x, vel.y);
      if (sp < 0.03 || inSand(h, p.x, p.y)) break;
      const k = Math.max(0, sp - GRASS_DECEL * dt) / sp;
      vel.x *= k;
      vel.y *= k;
      const nx = p.x + vel.x * dt;
      const ny = p.y + vel.y * dt;
      const b = boardLocal(h, nx, ny);
      if (h.sport === "cornhole" && onBoard(b)) {
        // Skidded into the board's edge: stop against it.
        vel.x = 0;
        vel.y = 0;
        break;
      }
      p.x = nx;
      p.y = ny;
      if (inWater(h, p.x, p.y)) {
        outcome = "water";
        events.push({ t, kind: "splash", speed: 1 });
        p.z = -0.1;
        break;
      }
    }
    if (opts.record && t >= next) {
      snap();
      next += 1 / 60;
    }
  }
  if (opts.record) snap();
  return { outcome, end: { x: p.x, y: p.y }, duration: t, frames, events };
}

// ── bot ───────────────────────────────────────────────────────────────────

/** How good a resting spot is: distance to the hole, worse in sand, much worse in water. */
const spotCost = (h: FieldHole, r: TossResult) => {
  if (r.outcome === "holed") return -100;
  if (r.outcome === "water") return 1000;
  const b = boardLocal(h, r.end.x, r.end.y);
  const hole = boardWorld(h, HOLE_U, 0);
  let d = Math.hypot(r.end.x - hole.x, r.end.y - hole.y);
  if (onBoard(b)) d *= 0.6;
  if (inSand(h, r.end.x, r.end.y)) d += 0.3;
  return d;
};

export function chooseToss(h: FieldHole, from: Vec2): Toss & { cost: number } {
  const hole = boardWorld(h, HOLE_U, 0);
  const direct = Math.atan2(hole.y - from.y, hole.x - from.x);
  let best = { angle: direct, power: 0.5, arc: "lob" as Arc, cost: Number.POSITIVE_INFINITY };
  for (const arc of ["lob", "slider"] as Arc[])
    for (let ai = -14; ai <= 14; ai++) {
      const angle = direct + ai * (ai > 6 || ai < -6 ? 0.04 : 0.012);
      for (let pi = 1; pi <= 30; pi++) {
        const power = pi / 30;
        const r = simulateToss(h, from, { angle, power, arc }, { dt: 1 / 120 });
        const cost = spotCost(h, r) + Math.abs(ai) * 0.002;
        if (cost < best.cost) best = { angle, power, arc, cost };
      }
    }
  return best;
}

export function playTossRound(
  h: FieldHole,
  seed: number,
  cap = 8,
): { strokes: number; holed: boolean } {
  const rng = mulberry32(seed);
  const gauss = () =>
    Math.sqrt(-2 * Math.log(Math.max(1e-9, rng()))) * Math.cos(2 * Math.PI * rng());
  let at = { ...h.tee };
  let strokes = 0;
  while (strokes < cap) {
    const s = chooseToss(h, at);
    const r = simulateToss(h, at, {
      angle: s.angle + gauss() * 0.014,
      power: Math.max(0.02, Math.min(1, s.power * (1 + gauss() * 0.035))),
      arc: s.arc,
    });
    strokes += r.outcome === "water" ? 2 : 1;
    if (r.outcome === "holed") return { strokes, holed: true };
    if (r.outcome !== "water") at = r.end;
  }
  return { strokes: cap, holed: false };
}
