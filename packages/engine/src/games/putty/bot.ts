// A bot golfer. It proves a hole can be played and sets its par: it reads the
// hole through a distance-to-cup map, tries a spread of putts with the real
// physics, picks the best, then hits it with human-sized errors in aim,
// strength and timing. Par is what a decent player scores, rounded.

import { mulberry32 } from "../../core/rng.js";
import {
  DIRS,
  type MiniHole,
  SWEEPER_POST,
  type Vec2,
  cellRect,
  inRect,
  inZone,
} from "./course.js";
import { type ShotResult, inSand, inWater, simulateShot, speedForPower } from "./physics.js";

const RES = 0.1;

export interface DistanceField {
  x0: number;
  y0: number;
  w: number;
  h: number;
  /** Metres of rolling to the cup (sand counts extra); Infinity where the ball can't be. */
  d: Float64Array;
}

/** Shortest rolling distance from every point of the felt to the cup. */
export function distanceField(hole: MiniHole): DistanceField {
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  for (const c of hole.cells) {
    const r = cellRect(c);
    x0 = Math.min(x0, r.x0);
    y0 = Math.min(y0, r.y0);
    x1 = Math.max(x1, r.x1);
    y1 = Math.max(y1, r.y1);
  }
  const w = Math.ceil((x1 - x0) / RES) + 1;
  const h = Math.ceil((y1 - y0) / RES) + 1;
  const cost = new Float32Array(w * h).fill(Number.POSITIVE_INFINITY);
  const rects = hole.cells.map((c) => cellRect(c));
  const channels = new Set(hole.water.filter((wr) => hole.ramps.length && isChannel(hole, wr)));
  for (let gy = 0; gy < h; gy++)
    for (let gx = 0; gx < w; gx++) {
      const x = x0 + gx * RES;
      const y = y0 + gy * RES;
      // On the felt, and a ball's width off the rails.
      if (!rects.some((r) => inRect(r, x, y))) continue;
      if (hole.walls.some((s) => segDist(s, x, y) < 0.03)) continue;
      if (inWater(hole, x, y) && !hole.water.some((wr) => channels.has(wr) && inZone(wr, x, y)))
        continue;
      if (hole.posts.some((p) => Math.hypot(p.x - x, p.y - y) < p.r + 0.03)) continue;
      if (hole.sweepers.some((p) => Math.hypot(p.x - x, p.y - y) < SWEEPER_POST + 0.03)) continue;
      if (hole.windmills.some((m) => inBuilding(m, x, y))) continue;
      if (hole.gates.some((g) => inGate(g, x, y))) continue;
      cost[gy * w + gx] = inSand(hole, x, y) ? 2.5 : 1;
    }
  const d = new Float64Array(w * h).fill(Number.POSITIVE_INFINITY);
  const cx = Math.round((hole.cup.x - x0) / RES);
  const cy = Math.round((hole.cup.y - y0) / RES);
  // Dijkstra with a binary heap.
  const heap: number[] = [];
  const pri: number[] = [];
  const push = (i: number, p: number) => {
    heap.push(i);
    pri.push(p);
    let k = heap.length - 1;
    while (k > 0) {
      const up = (k - 1) >> 1;
      if (pri[up] <= pri[k]) break;
      [heap[up], heap[k]] = [heap[k], heap[up]];
      [pri[up], pri[k]] = [pri[k], pri[up]];
      k = up;
    }
  };
  const pop = () => {
    const top = heap[0];
    const tp = pri[0];
    const li = heap.pop() as number;
    const lp = pri.pop() as number;
    if (heap.length) {
      heap[0] = li;
      pri[0] = lp;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1;
        const r = l + 1;
        let m = k;
        if (l < heap.length && pri[l] < pri[m]) m = l;
        if (r < heap.length && pri[r] < pri[m]) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k], heap[m]];
        [pri[m], pri[k]] = [pri[k], pri[m]];
        k = m;
      }
    }
    return [top, tp] as const;
  };
  const start = cy * w + cx;
  d[start] = 0;
  push(start, 0);
  const nb = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, Math.SQRT2],
    [1, -1, Math.SQRT2],
    [-1, 1, Math.SQRT2],
    [-1, -1, Math.SQRT2],
  ];
  while (heap.length) {
    const [i, p] = pop();
    if (p > d[i]) continue;
    const gx = i % w;
    const gy = (i - gx) / w;
    for (const [dx, dy, len] of nb) {
      const nx = gx + dx;
      const ny = gy + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      const c = cost[j];
      if (!Number.isFinite(c)) continue;
      const nd = p + len * RES * c;
      if (nd < d[j]) {
        d[j] = nd;
        push(j, nd);
      }
    }
  }
  return { x0, y0, w, h, d };
}

function segDist(
  s: { ax: number; ay: number; bx: number; by: number },
  x: number,
  y: number,
): number {
  const dx = s.bx - s.ax;
  const dy = s.by - s.ay;
  const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - s.ax - dx * t, y - s.ay - dy * t);
}

function isChannel(hole: MiniHole, w: { x0: number; y0: number; x1: number; y1: number }): boolean {
  return hole.ramps.some((r) => {
    const d = DIRS[r.dir];
    const cx = (r.rect.x0 + r.rect.x1) / 2 + d.x * hole.cell;
    const cy = (r.rect.y0 + r.rect.y1) / 2 + d.y * hole.cell;
    return inRect({ x0: w.x0 - 0.8, y0: w.y0 - 0.8, x1: w.x1 + 0.8, y1: w.y1 + 0.8 }, cx, cy);
  });
}

function inBuilding(m: MiniHole["windmills"][number], x: number, y: number): boolean {
  const f = DIRS[m.dir];
  const along = (x - m.x) * f.x + (y - m.y) * f.y;
  const across = (x - m.x) * f.y - (y - m.y) * f.x;
  return (
    Math.abs(along) < m.depth / 2 + 0.03 &&
    Math.abs(across) < m.width / 2 &&
    Math.abs(across) > m.gap / 2 - 0.03
  );
}

function inGate(g: MiniHole["gates"][number], x: number, y: number): boolean {
  const f = DIRS[g.dir];
  const along = (x - g.x) * f.x + (y - g.y) * f.y;
  const across = (x - g.x) * f.y - (y - g.y) * f.x;
  if (Math.abs(along) > g.depth / 2 + 0.03 || Math.abs(across) > g.width / 2) return false;
  return !g.arches.some((a) => Math.abs(across - a.at) < a.w / 2 - 0.03);
}

export function fieldAt(f: DistanceField, x: number, y: number): number {
  const gx = Math.round((x - f.x0) / RES);
  const gy = Math.round((y - f.y0) / RES);
  if (gx < 0 || gy < 0 || gx >= f.w || gy >= f.h) return Number.POSITIVE_INFINITY;
  let best = f.d[gy * f.w + gx];
  // Right against a rail the nearest grid point can be off the felt: look around.
  if (!Number.isFinite(best))
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = gx + dx;
        const ny = gy + dy;
        if (nx < 0 || ny < 0 || nx >= f.w || ny >= f.h) continue;
        best = Math.min(best, f.d[ny * f.w + nx] + 0.1);
      }
  return best;
}

/** Expected strokes still to play from a spot `d` metres (by the map) from the cup. */
const strokesFrom = (d: number) =>
  Number.isFinite(d) ? (d < 0.35 ? 1 : 1 + Math.min(3, 0.35 + d * 0.16)) : 6;

export interface BotShot {
  angle: number;
  power: number;
  /** Seconds to wait (for a windmill, sweeper or slider) before hitting. */
  wait: number;
  /** Expected strokes after this one. */
  value: number;
}

function evaluate(field: DistanceField, from: Vec2, res: ShotResult): number {
  if (res.outcome === "holed") return 0;
  if (res.outcome === "water") return 1 + strokesFrom(fieldAt(field, from.x, from.y));
  return strokesFrom(fieldAt(field, res.end.x, res.end.y));
}

/** The bot's chosen putt from `from` at hole-time `t`. */
export function chooseShot(hole: MiniHole, field: DistanceField, from: Vec2, t: number): BotShot {
  const sim = (angle: number, power: number, wait: number) =>
    simulateShot(hole, from, angle, speedForPower(power), t + wait, { dt: 1 / 120, maxTime: 14 });
  // Aim spread: all round, plus a fan towards where the map says to go.
  const toward = downhillDirection(field, from);
  const angles: number[] = [];
  for (let k = 0; k < 32; k++) angles.push((k / 32) * Math.PI * 2);
  for (let k = -8; k <= 8; k++) angles.push(toward + k * 0.035);
  const powers = [0.06, 0.12, 0.2, 0.28, 0.37, 0.47, 0.58, 0.7, 0.84, 1];
  const ranked: BotShot[] = [];
  for (const angle of angles)
    for (const power of powers) {
      const res = sim(angle, power, 0);
      ranked.push({ angle, power, wait: 0, value: evaluate(field, from, res) });
    }
  ranked.sort((a, b) => a.value - b.value);
  // Refine the best few, and try waiting for windmill blades.
  const moving = hole.windmills.length + hole.sweepers.length + hole.sliders.length;
  const waits = moving ? [0, 0.4, 0.8, 1.2, 1.6, 2.0, 2.4] : [0];
  let best = ranked[0];
  for (const c of ranked.slice(0, 5))
    for (const da of [-0.02, -0.01, 0, 0.01, 0.02])
      for (const dp of [-0.04, 0, 0.04])
        for (const wait of waits) {
          const angle = c.angle + da;
          const power = Math.max(0.02, Math.min(1, c.power + dp));
          const value = evaluate(field, from, sim(angle, power, wait));
          if (value < best.value - 1e-9) best = { angle, power, wait, value };
        }
  return best;
}

/** Direction of steepest descent of the map (towards the cup along the lanes). */
function downhillDirection(f: DistanceField, p: Vec2): number {
  let best = 0;
  let bestD = Number.POSITIVE_INFINITY;
  for (let k = 0; k < 48; k++) {
    const a = (k / 48) * Math.PI * 2;
    for (const r of [0.6, 1.2]) {
      const d = fieldAt(f, p.x + Math.cos(a) * r, p.y + Math.sin(a) * r) + r * 0.05;
      if (d < bestD) {
        bestD = d;
        best = a;
      }
    }
  }
  return best;
}

export interface BotRound {
  strokes: number;
  holed: boolean;
}

/** One round by the bot, with human-sized errors (seeded). */
export function playRound(hole: MiniHole, field: DistanceField, seed: number, cap = 9): BotRound {
  const rng = mulberry32(seed);
  const gauss = () => {
    const u = Math.max(1e-9, rng());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
  };
  let pos = { ...hole.tee };
  let t = 0;
  let strokes = 0;
  while (strokes < cap) {
    const shot = chooseShot(hole, field, pos, t);
    const angle = shot.angle + gauss() * 0.024;
    const power = Math.max(0.02, Math.min(1, shot.power * (1 + gauss() * 0.05)));
    const wait = Math.max(0, shot.wait + gauss() * 0.1);
    const res = simulateShot(hole, pos, angle, speedForPower(power), t + wait);
    t += wait + res.duration + 2;
    strokes++;
    if (res.outcome === "holed") return { strokes, holed: true };
    if (res.outcome === "water") strokes++;
    else pos = res.end;
  }
  return { strokes: cap, holed: false };
}

/** Par from a few bot rounds: what a decent player scores, between 2 and 5. */
export function ratePar(
  hole: MiniHole,
  rounds = 3,
): { par: number; mean: number; playable: boolean } {
  const field = distanceField(hole);
  if (!Number.isFinite(fieldAt(field, hole.tee.x, hole.tee.y)))
    return { par: 0, mean: Number.POSITIVE_INFINITY, playable: false };
  const results = Array.from({ length: rounds }, (_, k) =>
    playRound(hole, field, hole.seed + k * 7919),
  );
  const playable = results.every((r) => r.holed);
  const mean = results.reduce((s, r) => s + r.strokes, 0) / rounds;
  return { par: Math.max(2, Math.min(5, Math.round(mean + 0.2))), mean, playable };
}

/** The hardest a hole may play (bot average) before it is regenerated. */
export const MAX_BOT_MEAN = 5.2;

/** Whether a rated hole is fit for a day: finishable and not a slog. */
export const holeAccepted = (r: { playable: boolean; mean: number }) =>
  r.playable && r.mean <= MAX_BOT_MEAN;
