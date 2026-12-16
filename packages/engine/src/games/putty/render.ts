// Putty's renderer basics: a hand-rolled perspective camera (like Outlier's
// starfield, no 3D engine), polygon and colour helpers with simple sun
// shading, the sky, hills and weather every park shares, and the trees and
// rocks around it. The hole itself is drawn over this in holeRender.ts.

import type { Decor } from "./hole.js";
import {
  THEMES,
  type Theme,
  type ThemeId,
  WEATHER,
  type Weather,
  type WeatherId,
} from "./themes.js";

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
export interface Look {
  seed: number;
  theme: ThemeId;
  weather: WeatherId;
  /** Which way the open sea lies (world radians), if there is one, or "all" round: water to the horizon there. */
  sea?: number | "all";
  /** Which way the hole runs from the tee (world radians): the Earth hangs over it on the Moon. */
  ahead?: number;
}

interface Scenery {
  seed: number;
  hills: number[][];
  clouds: { az: number; el: number; s: number }[];
  drops: { x: number; y: number; l: number; s: number }[];
  /** Fixed in the sky (for a night with no air: the Moon's). */
  stars: { az: number; el: number; s: number }[];
}
let scenery: Scenery | null = null;

function sceneryFor(seed: number): Scenery {
  if (scenery && scenery.seed === seed) return scenery;
  // Seeded scenery around the horizon.
  let s = seed >>> 0;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const hills = [0, 1].map((layer) =>
    Array.from({ length: 48 }, () => (0.4 + rnd() * 0.6) * (layer ? 1 : 0.7)),
  );
  const clouds = Array.from({ length: 10 }, () => ({
    az: rnd() * Math.PI * 2,
    el: 0.05 + rnd() * 0.22,
    s: 0.6 + rnd() * 0.9,
  }));
  const drops = Array.from({ length: 140 }, () => ({
    x: rnd(),
    y: rnd(),
    l: 0.6 + rnd() * 0.8,
    s: 0.8 + rnd() * 0.6,
  }));
  const stars = Array.from({ length: 160 }, () => ({
    az: rnd() * Math.PI * 2,
    el: 0.01 + rnd() ** 0.8 * 0.6,
    s: 0.4 + rnd() * 1.1,
  }));
  scenery = { seed, hills, clouds, drops, stars };
  return scenery;
}

/** Sky, sun, clouds, hills and the ground to the horizon. */
export function drawBackdrop(ctx: CanvasRenderingContext2D, P: Projector, look: Look): void {
  const S = sceneryFor(look.seed);
  const theme = THEMES[look.theme];
  const weather = WEATHER[look.weather];
  const { w, h } = P.view;
  const horizon = P.view.cy - P.view.focal * Math.tan(P.cam.pitch);
  drawSky(ctx, P, weather, S, horizon, look.ahead);
  if (theme.horizon === "clouds") {
    // Islands in the sky: a sea of cloud below, to the horizon.
    drawCloudSea(ctx, P, weather, S, horizon);
    return;
  }
  const land = landToward(P, look.sea);
  if (theme.horizon === "skyline") drawSkyline(ctx, P, theme, S, horizon);
  else drawHills(ctx, P, theme, S, horizon, land);
  // Ground below the horizon, hazier towards it.
  const g = ctx.createLinearGradient(0, horizon, 0, h);
  g.addColorStop(0, mix(theme.groundFar, weather.skyBottom, 0.35));
  g.addColorStop(0.25, theme.groundFar);
  g.addColorStop(1, theme.ground);
  ctx.fillStyle = g;
  ctx.fillRect(0, horizon, w, h - horizon);
  if (look.sea !== undefined) {
    // The sea out to the horizon, in strips where it lies that way.
    const sg = ctx.createLinearGradient(0, horizon, 0, h);
    sg.addColorStop(0, mix(theme.water, weather.skyBottom, 0.55));
    sg.addColorStop(0.3, mix(theme.water, weather.skyBottom, 0.2));
    sg.addColorStop(1, theme.water);
    ctx.fillStyle = sg;
    // One run of columns where the sea is: a headland's edge far off.
    let x0 = -1;
    for (let px = 0; px < w + 4; px += 4) {
      const wet = px < w && land(px) < 0.5;
      if (wet && x0 < 0) x0 = px;
      if (!wet && x0 >= 0) {
        ctx.fillRect(x0, horizon, Math.min(px, w) - x0, h - horizon);
        x0 = -1;
      }
    }
  }
}

/** For each screen column, 1 where land lies on the horizon and 0 where the sea does. */
function landToward(P: Projector, sea: number | "all" | undefined): (px: number) => number {
  if (sea === undefined) return () => 1;
  if (sea === "all") return () => 0;
  return (px) => {
    const az = P.cam.yaw + Math.atan((P.view.cx - px) / P.view.focal);
    const c = Math.cos(az - sea);
    return 1 - Math.max(0, Math.min(1, (c + 0.1) / 0.35));
  };
}

/** The weather's light over everything, and rain. */
export function drawWeatherOverlay(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  look: Look,
  now: number,
): void {
  drawWeather(ctx, P, WEATHER[look.weather], sceneryFor(look.seed), now);
}

/** Everything drawn after the ground, sorted far to near. */
export interface Item {
  depth: number;
  draw: () => void;
}

// ── sky and horizon ───────────────────────────────────────────────────────

function drawSky(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  weather: Weather,
  C: Scenery,
  horizon: number,
  holeAz = 0,
) {
  const { w } = P.view;
  const g = ctx.createLinearGradient(0, 0, 0, Math.max(1, horizon));
  g.addColorStop(0, weather.skyTop);
  g.addColorStop(1, weather.skyBottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, Math.max(0, horizon) + 1);
  const azToX = (az: number) => {
    let d = az - P.cam.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    return P.view.cx - P.view.focal * Math.tan(d);
  };
  const ahead = (az: number) => {
    const d = az - P.cam.yaw;
    return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) < 1.3;
  };
  if (weather.id === "space") {
    // Stars that stay put as you turn, and the Earth low in the sky.
    ctx.fillStyle = "#ffffff";
    for (const st of C.stars) {
      if (!ahead(st.az)) continue;
      const y = horizon - P.view.focal * Math.tan(st.el);
      if (y < 0 || y > horizon) continue;
      ctx.globalAlpha = 0.45 + 0.5 * (st.s / 1.5);
      ctx.fillRect(azToX(st.az), y, st.s, st.s);
    }
    ctx.globalAlpha = 1;
    const earthAz = holeAz + (C.seed % 2 ? 1 : -1) * (0.25 + (C.seed % 100) / 400);
    if (ahead(earthAz))
      drawEarth(ctx, azToX(earthAz), horizon - P.view.focal * 0.2, P.view.focal * 0.055);
  }
  if (weather.sun) {
    const sx = azToX(P.cam.yaw + 0.5);
    const sy = horizon - P.view.focal * (weather.id === "sunset" ? 0.08 : 0.3);
    const r = P.view.focal * 0.06;
    const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 4);
    sg.addColorStop(
      0,
      weather.id === "sunset" ? "rgba(255,220,150,0.95)" : "rgba(255,252,220,0.95)",
    );
    sg.addColorStop(
      0.25,
      weather.id === "sunset" ? "rgba(255,180,110,0.5)" : "rgba(255,250,210,0.45)",
    );
    sg.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = sg;
    ctx.fillRect(sx - r * 4, sy - r * 4, r * 8, r * 8);
    ctx.fillStyle = weather.id === "sunset" ? "#ffd59a" : "#fffbe6";
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const cloudColor =
    weather.id === "ash"
      ? "rgba(62,48,50,0.85)"
      : weather.id === "rain" || weather.id === "overcast" || weather.id === "snow"
        ? "rgba(235,240,245,0.85)"
        : "rgba(255,255,255,0.92)";
  for (const cl of C.clouds.slice(0, weather.clouds)) {
    let d = cl.az - P.cam.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    if (Math.abs(d) > 1.3) continue;
    const x = azToX(cl.az);
    const y = horizon - P.view.focal * cl.el;
    const s = P.view.focal * 0.05 * cl.s;
    ctx.fillStyle = cloudColor;
    ctx.beginPath();
    ctx.ellipse(x, y, s * 2.2, s * 0.7, 0, 0, Math.PI * 2);
    ctx.ellipse(x - s * 0.9, y - s * 0.25, s * 1.0, s * 0.75, 0, 0, Math.PI * 2);
    ctx.ellipse(x + s * 0.7, y - s * 0.45, s * 1.1, s * 0.9, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** The Earth from the Moon: blue sea, green land, white cloud, half in shadow. */
function drawEarth(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.save();
  const glow = ctx.createRadialGradient(x, y, r * 0.9, x, y, r * 1.6);
  glow.addColorStop(0, "rgba(120,170,255,0.35)");
  glow.addColorStop(1, "rgba(120,170,255,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(x - r * 1.6, y - r * 1.6, r * 3.2, r * 3.2);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = "#2f6fd6";
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.fillStyle = "#4fae5a";
  for (const [ox, oy, rx, ry] of [
    [-0.35, -0.2, 0.35, 0.25],
    [0.25, 0.3, 0.3, 0.22],
    [0.1, -0.45, 0.18, 0.12],
  ]) {
    ctx.beginPath();
    ctx.ellipse(x + ox * r, y + oy * r, rx * r, ry * r, 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "rgba(255,255,255,0.8)";
  for (const [ox, oy, rx, ry] of [
    [0, 0.05, 0.6, 0.07],
    [-0.2, 0.55, 0.45, 0.08],
    [0.3, -0.62, 0.4, 0.07],
  ]) {
    ctx.beginPath();
    ctx.ellipse(x + ox * r, y + oy * r, rx * r, ry * r, -0.2, 0, Math.PI * 2);
    ctx.fill();
  }
  // Night on one side.
  ctx.fillStyle = "rgba(2,3,10,0.65)";
  ctx.beginPath();
  ctx.arc(x + r * 0.9, y, r * 1.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Under islands in the sky: cloud tops right out to the horizon. */
function drawCloudSea(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  weather: Weather,
  C: Scenery,
  horizon: number,
) {
  const { w, h } = P.view;
  const g = ctx.createLinearGradient(0, horizon, 0, h);
  g.addColorStop(0, mix(weather.skyBottom, "#ffffff", 0.55));
  g.addColorStop(0.35, mix(weather.skyBottom, "#ffffff", 0.75));
  g.addColorStop(1, mix(weather.skyTop, "#ffffff", 0.55));
  ctx.fillStyle = g;
  ctx.fillRect(0, horizon, w, h - horizon);
  // Rolls of cloud, flatter and smaller towards the horizon.
  ctx.fillStyle = weather.id === "sunset" ? "rgba(255,226,206,0.8)" : "rgba(255,255,255,0.85)";
  for (const [i, cl] of [...C.clouds, ...C.stars.slice(0, 30)].entries()) {
    let d = cl.az - P.cam.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    if (Math.abs(d) > 1.3) continue;
    const dip = 0.02 + (i % 7) * 0.035;
    const y = horizon + P.view.focal * dip;
    if (y > h + 40) continue;
    const x = P.view.cx - P.view.focal * Math.tan(d);
    const s = P.view.focal * (0.03 + dip * 0.5) * (0.7 + cl.s * 0.4);
    ctx.beginPath();
    ctx.ellipse(x, y, s * 3, s * 0.45, 0, 0, Math.PI * 2);
    ctx.ellipse(x - s, y - s * 0.2, s * 1.2, s * 0.5, 0, 0, Math.PI * 2);
    ctx.ellipse(x + s * 1.1, y - s * 0.15, s * 1.3, s * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** A city's towers on the horizon, two layers deep. */
function drawSkyline(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  theme: Theme,
  C: Scenery,
  horizon: number,
) {
  const { w } = P.view;
  C.hills.forEach((heights, layer) => {
    ctx.fillStyle = layer === 0 ? theme.hillsFar : theme.hills;
    ctx.beginPath();
    ctx.moveTo(0, horizon + 1);
    const n = 160;
    // Square steps: straight up or down where one tower meets the next.
    let prev = horizon;
    for (let px = 0; px <= w + 3; px += 3) {
      const az = P.cam.yaw + Math.atan((P.view.cx - px) / P.view.focal);
      const k = Math.floor(((((az / (Math.PI * 2)) % 1) + 1) % 1) * n);
      const a = heights[k % heights.length];
      const b = heights[(k * 7 + 3 + layer * 11) % heights.length];
      const hh = (a * b * 1.6 + 0.08) * (layer === 0 ? 0.11 : 0.06);
      const y = horizon - P.view.focal * hh;
      ctx.lineTo(px, prev);
      ctx.lineTo(px, y);
      prev = y;
    }
    ctx.lineTo(w, horizon + 1);
    ctx.closePath();
    ctx.fill();
  });
}

function drawHills(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  theme: Theme,
  C: Scenery,
  horizon: number,
  land: (px: number) => number,
) {
  const { w } = P.view;
  C.hills.forEach((heights, layer) => {
    ctx.fillStyle = layer === 0 ? theme.hillsFar : theme.hills;
    ctx.beginPath();
    ctx.moveTo(0, horizon + 1);
    const n = heights.length;
    for (let px = 0; px <= w; px += 6) {
      // Azimuth of this screen column, then the hill height there.
      const az = P.cam.yaw + Math.atan((P.view.cx - px) / P.view.focal);
      const u = ((((az / (Math.PI * 2)) % 1) + 1) % 1) * n;
      const k = Math.floor(u);
      const t = u - k;
      const s = (1 - Math.cos(t * Math.PI)) / 2;
      const hh = heights[k % n] * (1 - s) + heights[(k + 1) % n] * s;
      ctx.lineTo(px, horizon - P.view.focal * (layer === 0 ? 0.07 : 0.035) * hh * land(px));
    }
    ctx.lineTo(w, horizon + 1);
    ctx.closePath();
    ctx.fill();
  });
}

// ── ground ────────────────────────────────────────────────────────────────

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

// ── objects ───────────────────────────────────────────────────────────────

export const depthOf = (P: Projector, x: number, y: number, z = 0) => P.toCam([x, y, z])[2];

export function decorItem(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  d: Decor,
  theme: Theme,
  now: number,
): Item | null {
  const base = P.project([d.x, d.y, d.z ?? 0]);
  if (!base) return null;
  const [bx, by, depth] = base;
  const { w, h } = P.view;
  const px = P.view.focal / depth;
  if (bx < -px * 3 || bx > w + px * 3 || by < -10 || by > h + px * 4) return null;
  const leaf = theme.leaves[d.v % theme.leaves.length];
  return {
    depth,
    draw: () => {
      const s = d.s;
      // Shadow on the ground.
      ctx.fillStyle = "rgba(20,30,20,0.18)";
      ctx.beginPath();
      const sh = d.kind === "flowers" ? 0 : d.kind === "rock" || d.kind === "bush" ? 0.35 : 0.5;
      if (sh) {
        ctx.ellipse(bx + px * 0.12 * s, by, px * sh * s, px * sh * s * 0.28, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      switch (d.kind) {
        case "tree": {
          ctx.fillStyle = "#8a5a35";
          ctx.fillRect(bx - px * 0.07 * s, by - px * 0.9 * s, px * 0.14 * s, px * 0.9 * s);
          const blobs: [number, number, number][] = [
            [0, -1.35, 0.6],
            [-0.38, -1.05, 0.42],
            [0.4, -1.1, 0.45],
            [0.05, -1.75, 0.42],
          ];
          for (const [ox, oy, r] of blobs) {
            ctx.fillStyle = leaf;
            ctx.beginPath();
            ctx.arc(bx + px * ox * s, by + px * oy * s, px * r * s, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = "rgba(255,255,255,0.18)";
          ctx.beginPath();
          ctx.arc(bx - px * 0.18 * s, by - px * 1.55 * s, px * 0.28 * s, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case "pine": {
          ctx.fillStyle = "#6b4a2f";
          ctx.fillRect(bx - px * 0.06 * s, by - px * 0.35 * s, px * 0.12 * s, px * 0.35 * s);
          for (let k = 0; k < 3; k++) {
            const y0 = by - px * (0.25 + k * 0.55) * s;
            const half = px * (0.6 - k * 0.15) * s;
            ctx.fillStyle = shade(leaf, -0.05 * k);
            ctx.beginPath();
            ctx.moveTo(bx - half, y0);
            ctx.lineTo(bx + half, y0);
            ctx.lineTo(bx, y0 - px * 0.85 * s);
            ctx.closePath();
            ctx.fill();
            if (theme.id === "alpine") {
              ctx.fillStyle = "rgba(255,255,255,0.9)";
              ctx.beginPath();
              ctx.moveTo(bx - half * 0.35, y0 - px * 0.55 * s);
              ctx.lineTo(bx + half * 0.35, y0 - px * 0.55 * s);
              ctx.lineTo(bx, y0 - px * 0.85 * s);
              ctx.closePath();
              ctx.fill();
            }
          }
          break;
        }
        case "palm": {
          ctx.strokeStyle = "#9b7148";
          ctx.lineWidth = Math.max(1, px * 0.12 * s);
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.quadraticCurveTo(
            bx + px * 0.35 * s,
            by - px * 1.0 * s,
            bx + px * 0.15 * s,
            by - px * 1.9 * s,
          );
          ctx.stroke();
          const tx = bx + px * 0.15 * s;
          const ty = by - px * 1.9 * s;
          const sway = Math.sin(now * 1.3 + d.v) * 0.06;
          ctx.strokeStyle = leaf;
          ctx.lineWidth = Math.max(1, px * 0.14 * s);
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * Math.PI * 2 + sway;
            ctx.beginPath();
            ctx.moveTo(tx, ty);
            ctx.quadraticCurveTo(
              tx + Math.cos(a) * px * 0.45 * s,
              ty - px * 0.25 * s,
              tx + Math.cos(a) * px * 0.8 * s,
              ty + Math.abs(Math.sin(a)) * px * 0.35 * s,
            );
            ctx.stroke();
          }
          break;
        }
        case "cactus": {
          ctx.fillStyle = "#4f8a3a";
          const cw = px * 0.18 * s;
          ctx.beginPath();
          ctx.roundRect(bx - cw / 2, by - px * 1.2 * s, cw, px * 1.2 * s, cw / 2);
          ctx.roundRect(bx - cw * 2, by - px * 0.85 * s, cw * 0.8, px * 0.45 * s, cw / 2);
          ctx.roundRect(bx - cw * 2, by - px * 0.5 * s, cw * 1.7, cw * 0.7, cw / 3);
          ctx.roundRect(bx + cw * 1.2, by - px * 1.0 * s, cw * 0.8, px * 0.5 * s, cw / 2);
          ctx.roundRect(bx + cw * 0.3, by - px * 0.6 * s, cw * 1.6, cw * 0.7, cw / 3);
          ctx.fill();
          break;
        }
        case "rock": {
          ctx.fillStyle = theme.rock;
          ctx.beginPath();
          ctx.ellipse(bx, by - px * 0.12 * s, px * 0.32 * s, px * 0.2 * s, 0, Math.PI, 0);
          ctx.lineTo(bx + px * 0.32 * s, by);
          ctx.lineTo(bx - px * 0.32 * s, by);
          ctx.fill();
          ctx.fillStyle = "rgba(255,255,255,0.25)";
          ctx.beginPath();
          ctx.ellipse(
            bx - px * 0.1 * s,
            by - px * 0.2 * s,
            px * 0.12 * s,
            px * 0.06 * s,
            0,
            0,
            Math.PI * 2,
          );
          ctx.fill();
          break;
        }
        case "bush": {
          ctx.fillStyle = shade(leaf, -0.08);
          for (const [ox, r] of [
            [-0.2, 0.22],
            [0.2, 0.24],
            [0, 0.3],
          ] as [number, number][]) {
            ctx.beginPath();
            ctx.arc(bx + px * ox * s, by - px * r * 0.8 * s, px * r * s, 0, Math.PI * 2);
            ctx.fill();
          }
          break;
        }
        case "flowers": {
          const colors = ["#f472b6", "#facc15", "#ffffff", "#a78bfa"];
          for (let k = 0; k < 5; k++) {
            ctx.fillStyle = colors[(d.v + k) % colors.length];
            ctx.beginPath();
            ctx.arc(
              bx + px * (k - 2) * 0.12 * s,
              by - px * ((k % 2) * 0.06 + 0.05) * s,
              Math.max(1, px * 0.045 * s),
              0,
              Math.PI * 2,
            );
            ctx.fill();
          }
          break;
        }
      }
    },
  };
}

function drawWeather(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  weather: Weather,
  C: Scenery,
  now: number,
) {
  const { w, h } = P.view;
  if (weather.tintAlpha > 0) {
    ctx.save();
    ctx.globalAlpha = weather.tintAlpha;
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = weather.tint;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
  if (weather.id === "rain") {
    ctx.save();
    ctx.strokeStyle = "rgba(220,235,250,0.55)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const d of C.drops) {
      const y = ((d.y + now * 1.6 * d.s) % 1) * h;
      const x = ((d.x + now * 0.12) % 1) * w;
      ctx.moveTo(x, y);
      ctx.lineTo(x - 3, y + 14 * d.l);
    }
    ctx.stroke();
    ctx.restore();
  }
  if (weather.id === "ash") {
    // Embers drifting up and flakes of ash drifting down.
    ctx.save();
    for (const [i, d] of C.drops.entries()) {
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
  if (weather.id === "snow") {
    // Flakes drifting down, nearer ones bigger and faster, swaying as they fall.
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    for (const d of C.drops) {
      const y = ((d.y + now * 0.07 * d.s * d.l) % 1) * h;
      const x = (((d.x + Math.sin(now * 0.8 + d.y * 20) * 0.012 + now * 0.01) % 1) + 1) % 1;
      ctx.beginPath();
      ctx.arc(x * w, y, 1 + d.l * 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
