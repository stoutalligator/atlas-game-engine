// Putty disc golf: throw from where the disc landed until it is caught in
// the basket's chains. Three discs with flight numbers (speed, glide, turn,
// fade) and a release tilt: hyzer (curves left) or anhyzer (curves right),
// for a right-handed backhand. The disc flies with lift and drag against the
// air, so the wind matters: a headwind lifts and turns it, a tailwind drops it.

import { mulberry32 } from "../../core/rng.js";
import type { Vec2 } from "./course.js";
import { type FieldHole, airCollision, generateFieldHole, inSand, inWater } from "./field.js";
import type { DayLook } from "./themes.js";

const G = 9.81;
export type DiscId = "driver" | "mid" | "putter";

export interface DiscSpec {
  name: string;
  /** Flight numbers, as printed on a disc. */
  speed: number;
  glide: number;
  turn: number;
  fade: number;
  /** Fastest release, m/s. */
  vmax: number;
  /** Drag and lift coefficients (per metre). */
  cd: number;
  cl: number;
  /** Release angle above level, radians. */
  launch: number;
}

export const DISCS: Record<DiscId, DiscSpec> = {
  driver: {
    name: "Driver",
    speed: 11,
    glide: 5,
    turn: -1,
    fade: 2,
    vmax: 27,
    cd: 0.0035,
    cl: 0.014,
    launch: 0.2,
  },
  mid: {
    name: "Midrange",
    speed: 5,
    glide: 5,
    turn: 0,
    fade: 1,
    vmax: 22,
    cd: 0.006,
    cl: 0.023,
    launch: 0.2,
  },
  putter: {
    name: "Putter",
    speed: 2,
    glide: 3,
    turn: 0,
    fade: 1,
    vmax: 18,
    cd: 0.0025,
    cl: 0.03,
    launch: 0.2,
  },
};

export const BASKET = { chainR: 0.3, low: 0.55, high: 1.3, top: 1.38, catchSpeed: 9.5 };
/** Most tilt, radians, at ±1. */
const MAX_TILT = 0.42;
const RELEASE_Z = 1.0;

export const discSpeed = (d: DiscId, p: number) =>
  DISCS[d].vmax * (0.12 + 0.88 * Math.max(0, Math.min(1, p)) ** 0.6);

export function generateDiscCourse(seed: number, level: number, look?: DayLook): FieldHole {
  return generateFieldHole("disc", seed, { level, look });
}

export interface Throw {
  angle: number;
  power: number;
  disc: DiscId;
  /** −1 hyzer … 1 anhyzer. */
  tilt: number;
}

export type DiscEventKind = "throw" | "chains" | "pole" | "tree" | "skip" | "splash" | "sand";
export interface DiscEvent {
  t: number;
  kind: DiscEventKind;
  speed: number;
}
export interface DiscFrame {
  t: number;
  x: number;
  y: number;
  z: number;
  /** Heading of travel and bank, for drawing. */
  heading: number;
  bank: number;
  spin: number;
}
export interface DiscResult {
  outcome: "holed" | "water" | "rest";
  end: Vec2;
  duration: number;
  frames: DiscFrame[];
  events: DiscEvent[];
}

export function simulateThrow(
  h: FieldHole,
  from: Vec2,
  th: Throw,
  opts: { record?: boolean; wind?: boolean; dt?: number; maxTime?: number } = {},
): DiscResult {
  const dt = opts.dt ?? 1 / 240;
  const maxTime = opts.maxTime ?? 12;
  const D = DISCS[th.disc];
  const v0 = discSpeed(th.disc, th.power);
  // Short throws are lobbed gently rather than fired flat.
  const launch = D.launch + Math.max(0, 0.35 - th.power) * 0.5;
  const dx = Math.cos(th.angle);
  const dy = Math.sin(th.angle);
  const p = { x: from.x + dx * 0.4, y: from.y + dy * 0.4, z: RELEASE_Z };
  const v = {
    x: dx * v0 * Math.cos(launch),
    y: dy * v0 * Math.cos(launch),
    z: v0 * Math.sin(launch),
  };
  const wind =
    opts.wind === false
      ? { x: 0, y: 0 }
      : { x: Math.cos(h.wind.angle) * h.wind.speed, y: Math.sin(h.wind.angle) * h.wind.speed };
  const nominal = D.vmax * 0.85;
  const baseBank = Math.max(-1, Math.min(1, th.tilt)) * MAX_TILT;
  let bank = baseBank;
  const events: DiscEvent[] = [{ t: 0, kind: "throw", speed: v0 }];
  const frames: DiscFrame[] = [];
  let phase: "air" | "ground" = "air";
  let outcome: DiscResult["outcome"] = "rest";
  let spin = 0;
  let t = 0;
  let next = 0;
  let heading = th.angle;
  const hitOnce = new Set<string>();
  const snap = () => frames.push({ t, x: p.x, y: p.y, z: p.z, heading, bank, spin });
  if (opts.record) snap();

  while (t < maxTime) {
    t += dt;
    if (phase === "air") {
      const rx = v.x - wind.x;
      const ry = v.y - wind.y;
      const rz = v.z;
      const s = Math.hypot(rx, ry, rz);
      const sh = Math.hypot(rx, ry) || 1e-9;
      heading = Math.atan2(v.y, v.x);
      // Turn at high speed rolls the disc right; fade at low speed rolls it left.
      const ratio = s / nominal;
      const turnBank = -D.turn * 0.14 * Math.max(0, Math.min(1, (ratio - 0.9) / 0.25));
      const fadeBank =
        -D.fade * 0.16 * Math.max(0, Math.min(1, (0.98 - ratio) / 0.4)) * Math.min(1, s / 6);
      bank += (baseBank + turnBank + fadeBank - bank) * Math.min(1, dt * 2.5);
      const lift = D.cl * (D.glide / 5) ** 0.5 * sh * sh;
      // Lift tilts with the bank: up, and sideways towards the low edge.
      const rgx = ry / sh;
      const rgy = -rx / sh;
      v.x += (-D.cd * s * rx + lift * Math.sin(bank) * rgx) * dt;
      v.y += (-D.cd * s * ry + lift * Math.sin(bank) * rgy) * dt;
      v.z += (-D.cd * s * rz + lift * Math.cos(bank) - G) * dt;
      p.x += v.x * dt;
      p.y += v.y * dt;
      p.z += v.z * dt;
      spin += dt * 30;
      // The basket.
      const bx = p.x - h.target.x;
      const by = p.y - h.target.y;
      const bd = Math.hypot(bx, by);
      if (bd < BASKET.chainR && p.z > BASKET.low - 0.05 && p.z < BASKET.high) {
        const hs = Math.hypot(v.x, v.y);
        if (hs < BASKET.catchSpeed) {
          outcome = "holed";
          events.push({ t, kind: "chains", speed: hs });
          p.z = BASKET.low + 0.05;
          p.x = h.target.x + bx * 0.6;
          p.y = h.target.y + by * 0.6;
          break;
        }
        if (!hitOnce.has("spit")) {
          events.push({ t, kind: "chains", speed: hs * 0.3 });
          hitOnce.add("spit");
        }
        v.x *= -0.15;
        v.y *= -0.15;
      } else if (bd < 0.04 && p.z < BASKET.low) {
        v.x *= -0.2;
        v.y *= -0.2;
        events.push({ t, kind: "pole", speed: 1 });
      }
      const hit = airCollision(h, p.x, p.y, p.z, 0.1);
      if (hit) {
        if (hit.kind === "canopy") {
          v.x *= 0.82;
          v.y *= 0.82;
          v.z = Math.min(v.z, 0);
          bank *= 0.9;
        } else {
          const vn = v.x * hit.nx + v.y * hit.ny;
          if (vn < 0) {
            v.x = (v.x - 1.2 * vn * hit.nx) * 0.3;
            v.y = (v.y - 1.2 * vn * hit.ny) * 0.3;
          }
        }
        const key = `${hit.kind}${Math.round(p.x)},${Math.round(p.y)}`;
        if (!hitOnce.has(key)) {
          events.push({ t, kind: "tree", speed: Math.hypot(v.x, v.y) });
          hitOnce.add(key);
        }
      }
      if (p.z <= 0.02) {
        p.z = 0.02;
        if (inWater(h, p.x, p.y)) {
          outcome = "water";
          events.push({ t, kind: "splash", speed: 1 });
          p.z = -0.05;
          break;
        }
        const sand = inSand(h, p.x, p.y);
        events.push({ t, kind: sand ? "sand" : "skip", speed: Math.hypot(v.x, v.y) / 10 });
        const keep = sand ? 0.05 : 0.32;
        v.x *= keep;
        v.y *= keep;
        v.z = 0;
        bank = 0;
        phase = "ground";
      }
    } else {
      const sp = Math.hypot(v.x, v.y);
      if (sp < 0.05) break;
      const k = Math.max(0, sp - 6 * dt) / sp;
      v.x *= k;
      v.y *= k;
      p.x += v.x * dt;
      p.y += v.y * dt;
      spin += dt * sp * 4;
      if (inWater(h, p.x, p.y)) {
        outcome = "water";
        events.push({ t, kind: "splash", speed: 1 });
        p.z = -0.05;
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

const restCost = (h: FieldHole, r: DiscResult) => {
  if (r.outcome === "holed") return -1000;
  if (r.outcome === "water") return 10000;
  const d = Math.hypot(r.end.x - h.target.x, r.end.y - h.target.y);
  // Inside about 6 m a putt is likely: count it as nearly done.
  return d < 6 ? d * 0.5 : d;
};

export function chooseThrow(h: FieldHole, from: Vec2): Throw & { cost: number } {
  const direct = Math.atan2(h.target.y - from.y, h.target.x - from.x);
  const dist = Math.hypot(h.target.x - from.x, h.target.y - from.y);
  let best: Throw & { cost: number } = {
    angle: direct,
    power: 0.5,
    disc: "putter",
    tilt: 0,
    cost: Number.POSITIVE_INFINITY,
  };
  const discs: DiscId[] =
    dist < 15 ? ["putter"] : dist < 45 ? ["putter", "mid"] : ["mid", "driver"];
  for (const disc of discs)
    for (const tilt of [-0.6, 0, 0.6])
      for (let ai = -10; ai <= 10; ai++) {
        const angle = direct + ai * 0.035;
        for (let pi = 1; pi <= 16; pi++) {
          const power = pi / 16;
          const r = simulateThrow(h, from, { angle, power, disc, tilt }, { dt: 1 / 60 });
          const cost = restCost(h, r) + Math.abs(ai) * 0.01;
          if (cost < best.cost) best = { angle, power, disc, tilt, cost };
        }
      }
  return best;
}

export function playDiscRound(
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
    const s = chooseThrow(h, at);
    const r = simulateThrow(h, at, {
      angle: s.angle + gauss() * 0.018,
      power: Math.max(0.02, Math.min(1, s.power * (1 + gauss() * 0.04))),
      disc: s.disc,
      tilt: s.tilt + gauss() * 0.08,
    });
    strokes += r.outcome === "water" ? 2 : 1;
    if (r.outcome === "holed") return { strokes, holed: true };
    if (r.outcome !== "water") at = r.end;
  }
  return { strokes: cap, holed: false };
}

/** Par for an open-field course from a few noisy bot rounds (cornhole or disc golf). */
export function rateFieldPar(
  h: FieldHole,
  play: (h: FieldHole, seed: number) => { strokes: number; holed: boolean },
  rounds = 3,
): { par: number; mean: number; playable: boolean } {
  const res = Array.from({ length: rounds }, (_, k) => play(h, h.seed + k * 7919));
  const mean = res.reduce((s, r) => s + r.strokes, 0) / rounds;
  return {
    par: Math.max(2, Math.min(5, Math.round(mean + 0.2))),
    mean,
    playable: res.every((r) => r.holed),
  };
}
