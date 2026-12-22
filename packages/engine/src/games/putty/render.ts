// Putty's camera (a hand-rolled perspective, shared by the 3D course and what's
// drawn flat over it), polygon and colour helpers, and the falling weather.

import { mulberry32 } from "../../core/rng.js";
import type { WeatherId } from "./themes.js";

export interface Camera {
  x: number;
  y: number;
  z: number;
  /** Heading, radians (0 = +x, π/2 = +y). */
  yaw: number;
  /** Look-down angle, radians. */
  pitch: number;
}

export interface View {
  /** CSS pixels. */
  w: number;
  h: number;
  focal: number;
  cx: number;
  cy: number;
}

export type V3 = [number, number, number];

/** Camera basis vectors. */
function basis(c: Camera) {
  const cp = Math.cos(c.pitch);
  const sp = Math.sin(c.pitch);
  const cy = Math.cos(c.yaw);
  const sy = Math.sin(c.yaw);
  const f: V3 = [cp * cy, cp * sy, -sp];
  const r: V3 = [sy, -cy, 0];
  // u = r × f
  const u: V3 = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  return { f, r, u };
}

const NEAR = 0.08;

export interface Projector {
  cam: Camera;
  view: View;
  /** World → camera space [right, up, forward]. */
  toCam(p: V3): V3;
  /** Camera space → screen [x, y]; forward must be > 0. */
  toScreen(c: V3): [number, number];
  /** World → screen, or null behind the camera. */
  project(p: V3): [number, number, number] | null;
}

export function makeProjector(cam: Camera, view: View): Projector {
  const { f, r, u } = basis(cam);
  const toCam = (p: V3): V3 => {
    const dx = p[0] - cam.x;
    const dy = p[1] - cam.y;
    const dz = p[2] - cam.z;
    return [
      dx * r[0] + dy * r[1] + dz * r[2],
      dx * u[0] + dy * u[1] + dz * u[2],
      dx * f[0] + dy * f[1] + dz * f[2],
    ];
  };
  const toScreen = (c: V3): [number, number] => [
    view.cx + (view.focal * c[0]) / c[2],
    view.cy - (view.focal * c[1]) / c[2],
  ];
  return {
    cam,
    view,
    toCam,
    toScreen,
    project(p) {
      const c = toCam(p);
      if (c[2] < NEAR) return null;
      const s = toScreen(c);
      return [s[0], s[1], c[2]];
    },
  };
}

/** Clip a camera-space polygon to the near plane. */
function clipNear(poly: V3[]): V3[] {
  const out: V3[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const ina = a[2] >= NEAR;
    const inb = b[2] >= NEAR;
    if (ina) out.push(a);
    if (ina !== inb) {
      const t = (NEAR - a[2]) / (b[2] - a[2]);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, NEAR]);
    }
  }
  return out;
}

/** Trace a world-space polygon as a canvas path (clipped). Returns false if nothing is visible. */
export function tracePoly(ctx: CanvasRenderingContext2D, P: Projector, pts: V3[]): boolean {
  const c = clipNear(pts.map(P.toCam));
  if (c.length < 3) return false;
  ctx.beginPath();
  c.forEach((p, i) => {
    const s = P.toScreen(p);
    if (i === 0) ctx.moveTo(s[0], s[1]);
    else ctx.lineTo(s[0], s[1]);
  });
  ctx.closePath();
  return true;
}

export function fillPoly(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  pts: V3[],
  fill: string,
  stroke?: string,
  lw = 1,
) {
  if (!tracePoly(ctx, P, pts)) return;
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

// ── colour helpers ────────────────────────────────────────────────────────

/** "#rrggbb" or "rgb(r,g,b)" → [r, g, b]. */
/** A colour, "#rrggbb" or "rgb(r,g,b)", as its channels. */
export function hexToRgb(hex: string): [number, number, number] {
  if (hex.startsWith("rgb")) {
    const [r, g, b] = hex
      .slice(hex.indexOf("(") + 1, -1)
      .split(",")
      .map(Number);
    return [r, g, b];
  }
  const h = hex.replace("#", "");
  return [
    Number.parseInt(h.slice(0, 2), 16),
    Number.parseInt(h.slice(2, 4), 16),
    Number.parseInt(h.slice(4, 6), 16),
  ];
}
/** Lighten (amt > 0) or darken (amt < 0) by up to 1. */
export function shade(hex: string, amt: number): string {
  const [r, g, b] = hexToRgb(hex);
  const f = (c: number) => Math.round(amt >= 0 ? c + (255 - c) * amt : c * (1 + amt));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}
export function mix(a: string, b: string, t: number): string {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return `rgb(${Math.round(A[0] + (B[0] - A[0]) * t)},${Math.round(A[1] + (B[1] - A[1]) * t)},${Math.round(A[2] + (B[2] - A[2]) * t)})`;
}

// ── scene ─────────────────────────────────────────────────────────────────

/** What every Putty scene shares: the park, the sky and the seed for its scenery. */

export function tracePolyline(ctx: CanvasRenderingContext2D, P: Projector, pts: V3[]) {
  ctx.beginPath();
  let pen = false;
  for (let i = 0; i < pts.length; i++) {
    const c = P.toCam(pts[i]);
    if (c[2] < NEAR) {
      pen = false;
      continue;
    }
    const s = P.toScreen(c);
    if (!pen) ctx.moveTo(s[0], s[1]);
    else ctx.lineTo(s[0], s[1]);
    pen = true;
  }
}

interface Drop {
  x: number;
  y: number;
  l: number;
  s: number;
}
let falling: { seed: number; drops: Drop[] } | null = null;
/** Seeded drops, flakes, embers or bubbles for a hole. */
function dropsFor(seed: number): Drop[] {
  if (falling?.seed === seed) return falling.drops;
  const rnd = mulberry32(seed);
  const drops = Array.from({ length: 140 }, () => ({
    x: rnd(),
    y: rnd(),
    l: 0.6 + rnd() * 0.8,
    s: 0.8 + rnd() * 0.6,
  }));
  falling = { seed, drops };
  return drops;
}

/** What falls (or drifts up) through the view: rain, snow, ash, bubbles. */
export function drawWeather(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  weather: WeatherId,
  seed: number,
  now: number,
) {
  const drops = dropsFor(seed);
  const { w, h } = P.view;
  if (weather === "rain") {
    ctx.save();
    ctx.strokeStyle = "rgba(220,235,250,0.55)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const d of drops) {
      const y = ((d.y + now * 1.6 * d.s) % 1) * h;
      const x = ((d.x + now * 0.12) % 1) * w;
      ctx.moveTo(x, y);
      ctx.lineTo(x - 3, y + 14 * d.l);
    }
    ctx.stroke();
    ctx.restore();
  }
  if (weather === "ash") {
    // Embers drifting up and flakes of ash drifting down.
    ctx.save();
    for (const [i, d] of drops.entries()) {
      const ember = i % 3 === 0;
      const y = ember
        ? (1 - ((d.y + now * 0.05 * d.s) % 1)) * h
        : ((d.y + now * 0.03 * d.s * d.l) % 1) * h;
      const x = (((d.x + Math.sin(now * 0.7 + d.y * 17) * 0.015) % 1) + 1) % 1;
      ctx.globalAlpha = ember ? 0.55 + 0.4 * Math.sin(now * 5 + i) ** 2 : 0.5;
      ctx.fillStyle = ember ? "#ffb347" : "#8a7f7a";
      ctx.beginPath();
      ctx.arc(x * w, y, ember ? 0.8 + d.l : 0.7 + d.l * 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  if (weather === "underwater") {
    // Bubbles wobbling up.
    ctx.save();
    ctx.strokeStyle = "rgba(230,250,255,0.6)";
    ctx.lineWidth = 1;
    for (const [i, d] of drops.entries()) {
      if (i % 3) continue;
      const y = (1 - ((d.y + now * 0.05 * d.s) % 1)) * h;
      const x = (((d.x + Math.sin(now * 1.6 + d.y * 23) * 0.01) % 1) + 1) % 1;
      ctx.beginPath();
      ctx.arc(x * w, y, 1.2 + d.l * 2.2, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }
  if (weather === "snow") {
    // Flakes drifting down, nearer ones bigger and faster, swaying as they fall.
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    for (const d of drops) {
      const y = ((d.y + now * 0.07 * d.s * d.l) % 1) * h;
      const x = (((d.x + Math.sin(now * 0.8 + d.y * 20) * 0.012 + now * 0.01) % 1) + 1) % 1;
      ctx.beginPath();
      ctx.arc(x * w, y, 1 + d.l * 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
