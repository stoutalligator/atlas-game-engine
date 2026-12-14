// Putty's renderer: a hand-rolled perspective camera standing behind the
// ball (like Outlier's starfield, no 3D engine). The felt, sand and water are
// flat polygons on the ground; rails, the windmill, trees and the ball are
// drawn far-to-near over them. Bright, toy-like flat colours with simple
// sun shading.

import {
  BLADE_COUNT,
  CUP_RADIUS,
  DIRS,
  type Decor,
  type MiniHole,
  RAIL_HEIGHT,
  RAIL_WIDTH,
  type Seg,
  type Vec2,
  type Windmill,
  bladeAngle,
  boundaryWalls,
  cellRect,
} from "./course.js";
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

export const rectPts = (x0: number, y0: number, x1: number, y1: number, z = 0): V3[] => [
  [x0, y0, z],
  [x1, y0, z],
  [x1, y1, z],
  [x0, y1, z],
];

/** A world-space circle on the ground as a polygon. */
export const circlePts = (x: number, y: number, r: number, z = 0, n = 20): V3[] =>
  Array.from(
    { length: n },
    (_, k) =>
      [x + Math.cos((k / n) * Math.PI * 2) * r, y + Math.sin((k / n) * Math.PI * 2) * r, z] as V3,
  );

// ── colour helpers ────────────────────────────────────────────────────────

function hexToRgb(hex: string): [number, number, number] {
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

/** Sun from the upper left of the course; lighting for a face normal. */
export const LIGHT: V3 = (() => {
  const v: V3 = [-0.45, -0.35, 0.82];
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
})();
export const lit = (n: V3) => n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2];
/** Face colour for a normal: shade around a base. */
export const faceColor = (base: string, n: V3) => shade(base, (lit(n) - 0.45) * 0.5);

// ── scene ─────────────────────────────────────────────────────────────────

export interface SceneState {
  /** Hole clock, seconds (windmills turn on it). */
  t: number;
  ball: { x: number; y: number; z: number; visible: boolean };
  /** Aim preview: direction and how far to draw it (metres), or null. */
  aim: { angle: number; length: number; power: number } | null;
  /** Wall-clock seconds for ambient animation (water shimmer, flag, rain). */
  now: number;
  /** 0–1, fades the ball into the cup. */
  sinking: number;
}

/** What every Putty scene shares: the park, the sky and the seed for its scenery. */
export interface Look {
  seed: number;
  theme: ThemeId;
  weather: WeatherId;
}

interface Scenery {
  seed: number;
  hills: number[][];
  clouds: { az: number; el: number; s: number }[];
  drops: { x: number; y: number; l: number; s: number }[];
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
  scenery = { seed, hills, clouds, drops };
  return scenery;
}

interface Cache {
  hole: MiniHole;
  rails: Seg[];
  railPieces: { a: Vec2; b: Vec2; n: Vec2; mid: Vec2 }[];
}
let cache: Cache | null = null;

function prepare(hole: MiniHole): Cache {
  if (cache && cache.hole === hole) return cache;
  const rails = boundaryWalls(hole.cells);
  const railPieces: Cache["railPieces"] = [];
  for (const s of rails) {
    const len = Math.hypot(s.bx - s.ax, s.by - s.ay);
    const n = Math.max(1, Math.ceil(len / 0.35));
    for (let k = 0; k < n; k++) {
      const a = { x: s.ax + ((s.bx - s.ax) * k) / n, y: s.ay + ((s.by - s.ay) * k) / n };
      const b = {
        x: s.ax + ((s.bx - s.ax) * (k + 1)) / n,
        y: s.ay + ((s.by - s.ay) * (k + 1)) / n,
      };
      railPieces.push({
        a,
        b,
        n: { x: s.nx, y: s.ny },
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      });
    }
  }
  cache = { hole, rails, railPieces };
  return cache;
}

/** Sky, sun, clouds, hills and the ground to the horizon. */
export function drawBackdrop(ctx: CanvasRenderingContext2D, P: Projector, look: Look): void {
  const S = sceneryFor(look.seed);
  const theme = THEMES[look.theme];
  const weather = WEATHER[look.weather];
  const { w, h } = P.view;
  const horizon = P.view.cy - P.view.focal * Math.tan(P.cam.pitch);
  drawSky(ctx, P, weather, S, horizon);
  drawHills(ctx, P, theme, S, horizon);
  // Ground below the horizon, hazier towards it.
  const g = ctx.createLinearGradient(0, horizon, 0, h);
  g.addColorStop(0, mix(theme.groundFar, weather.skyBottom, 0.35));
  g.addColorStop(0.25, theme.groundFar);
  g.addColorStop(1, theme.ground);
  ctx.fillStyle = g;
  ctx.fillRect(0, horizon, w, h - horizon);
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

export function drawScene(
  ctx: CanvasRenderingContext2D,
  hole: MiniHole,
  P: Projector,
  st: SceneState,
): void {
  const C = prepare(hole);
  const theme = THEMES[hole.theme];
  drawBackdrop(ctx, P, hole);
  drawGroundShadows(ctx, P, hole);
  drawFelt(ctx, P, hole, theme, st);

  const items: Item[] = [];
  for (const p of C.railPieces) items.push(railItem(ctx, P, p, theme));
  for (const post of hole.posts) items.push(postItem(ctx, P, post, theme));
  for (const m of hole.windmills) items.push(...windmillItems(ctx, P, m, st.t));
  for (const r of hole.ramps) items.push(rampItem(ctx, P, r, theme));
  for (const d of hole.decor) {
    const it = decorItem(ctx, P, d, theme, st.now);
    if (it) items.push(it);
  }
  items.push(flagItem(ctx, P, hole, theme, st));
  if (st.ball.visible) items.push(ballItem(ctx, P, st));
  items.sort((a, b) => b.depth - a.depth);
  for (const it of items) it.draw();

  if (st.aim) drawAim(ctx, P, st);
  drawWeatherOverlay(ctx, P, hole, st.now);
}

// ── sky and horizon ───────────────────────────────────────────────────────

function drawSky(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  weather: Weather,
  C: Scenery,
  horizon: number,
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
    weather.id === "rain" || weather.id === "overcast"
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

function drawHills(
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
    const n = heights.length;
    for (let px = 0; px <= w; px += 6) {
      // Azimuth of this screen column, then the hill height there.
      const az = P.cam.yaw + Math.atan((P.view.cx - px) / P.view.focal);
      const u = ((((az / (Math.PI * 2)) % 1) + 1) % 1) * n;
      const k = Math.floor(u);
      const t = u - k;
      const s = (1 - Math.cos(t * Math.PI)) / 2;
      const hh = heights[k % n] * (1 - s) + heights[(k + 1) % n] * s;
      ctx.lineTo(px, horizon - P.view.focal * (layer === 0 ? 0.07 : 0.035) * hh);
    }
    ctx.lineTo(w, horizon + 1);
    ctx.closePath();
    ctx.fill();
  });
}

// ── ground ────────────────────────────────────────────────────────────────

function drawGroundShadows(ctx: CanvasRenderingContext2D, P: Projector, hole: MiniHole) {
  // A soft border of shadow around the felt, so the course sits on the ground.
  ctx.save();
  ctx.globalAlpha = 0.16;
  for (const c of hole.cells) {
    const r = cellRect(c);
    fillPoly(ctx, P, rectPts(r.x0 - 0.12, r.y0 - 0.16, r.x1 + 0.12, r.y1 + 0.08), "#1b2a1a");
  }
  ctx.restore();
}

function drawFelt(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  hole: MiniHole,
  theme: Theme,
  st: SceneState,
) {
  // Felt, with mowing stripes across each cell.
  for (const c of hole.cells) {
    const r = cellRect(c);
    fillPoly(ctx, P, rectPts(r.x0, r.y0, r.x1, r.y1), theme.felt);
    const stripes = 4;
    for (let k = 0; k < stripes; k += 2) {
      const y0 = r.y0 + ((r.y1 - r.y0) * k) / stripes;
      const y1 = r.y0 + ((r.y1 - r.y0) * (k + 1)) / stripes;
      fillPoly(ctx, P, rectPts(r.x0, y0, r.x1, y1), theme.feltStripe);
    }
  }
  // Slopes: shading by how they face the sun, and chevrons pointing downhill.
  for (const s of hole.slopes) {
    const g = Math.hypot(s.ax, s.ay);
    const nx = s.ax / g;
    const ny = s.ay / g;
    const facing = -(nx * LIGHT[0] + ny * LIGHT[1]);
    ctx.save();
    ctx.globalAlpha = Math.min(0.35, g * 0.45);
    fillPoly(
      ctx,
      P,
      rectPts(s.rect.x0, s.rect.y0, s.rect.x1, s.rect.y1),
      facing > 0 ? "#ffffff" : "#0b3d1e",
    );
    ctx.restore();
    const cx = (s.rect.x0 + s.rect.x1) / 2;
    const cy = (s.rect.y0 + s.rect.y1) / 2;
    const px = -ny;
    const py = nx;
    ctx.save();
    ctx.globalAlpha = 0.45;
    for (const off of [-0.35, 0, 0.35]) {
      const bx = cx + nx * off;
      const by = cy + ny * off;
      const tip: V3 = [bx + nx * 0.12, by + ny * 0.12, 0.001];
      tracePolyline(ctx, P, [
        [bx - px * 0.16, by - py * 0.16, 0.001],
        tip,
        [bx + px * 0.16, by + py * 0.16, 0.001],
      ]);
      ctx.strokeStyle = "#e9fff0";
      ctx.lineWidth = Math.max(1, P.view.focal * 0.0035);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke();
    }
    ctx.restore();
  }
  for (const s of hole.sand) {
    fillPoly(
      ctx,
      P,
      roundRectPts(s.x0, s.y0, s.x1, s.y1, 0.12),
      theme.sand,
      shade(theme.sand, -0.12),
      1,
    );
  }
  for (const wr of hole.water) {
    fillPoly(ctx, P, rectPts(wr.x0, wr.y0, wr.x1, wr.y1), theme.water);
    // Shimmer lines.
    ctx.save();
    ctx.strokeStyle = theme.waterHi;
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = Math.max(1, P.view.focal * 0.003);
    const rows = Math.max(2, Math.round((wr.y1 - wr.y0) / 0.18));
    for (let k = 0; k < rows; k++) {
      const y = wr.y0 + ((k + 0.5) / rows) * (wr.y1 - wr.y0);
      const shift = ((st.now * 0.25 + k * 0.37) % 1) * (wr.x1 - wr.x0);
      const x = wr.x0 + shift;
      tracePolyline(ctx, P, [
        [x, y, 0.002],
        [Math.min(wr.x1, x + 0.18), y, 0.002],
      ]);
      ctx.stroke();
    }
    ctx.restore();
  }
  // Tee mat.
  fillPoly(
    ctx,
    P,
    rectPts(hole.tee.x - 0.22, hole.tee.y - 0.14, hole.tee.x + 0.22, hole.tee.y + 0.14),
    "#3f4a52",
  );
  fillPoly(ctx, P, circlePts(hole.tee.x, hole.tee.y, 0.03, 0.001, 10), "#c7cdd2");
  // The cup.
  fillPoly(ctx, P, circlePts(hole.cup.x, hole.cup.y, CUP_RADIUS + 0.012, 0.001, 24), "#e9f2ea");
  fillPoly(ctx, P, circlePts(hole.cup.x, hole.cup.y, CUP_RADIUS, 0.002, 24), "#14211a");
}

export function roundRectPts(x0: number, y0: number, x1: number, y1: number, r: number): V3[] {
  const pts: V3[] = [];
  const rr = Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2);
  const corners: [number, number, number][] = [
    [x1 - rr, y1 - rr, 0],
    [x0 + rr, y1 - rr, Math.PI / 2],
    [x0 + rr, y0 + rr, Math.PI],
    [x1 - rr, y0 + rr, (Math.PI * 3) / 2],
  ];
  for (const [cx, cy, a0] of corners)
    for (let k = 0; k <= 4; k++) {
      const a = a0 + (k / 4) * (Math.PI / 2);
      pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 0.001]);
    }
  return pts;
}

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

function railItem(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  p: Cache["railPieces"][number],
  theme: Theme,
): Item {
  // The rail sits just outside the felt edge.
  const ox = -p.n.x * RAIL_WIDTH;
  const oy = -p.n.y * RAIL_WIDTH;
  const H = RAIL_HEIGHT;
  const { a, b } = p;
  return {
    depth: depthOf(P, p.mid.x + ox / 2, p.mid.y + oy / 2),
    draw: () => {
      const camSide = (P.cam.x - p.mid.x) * p.n.x + (P.cam.y - p.mid.y) * p.n.y;
      if (camSide > 0) {
        // Inner face (towards the felt).
        fillPoly(
          ctx,
          P,
          [
            [a.x, a.y, 0],
            [b.x, b.y, 0],
            [b.x, b.y, H],
            [a.x, a.y, H],
          ],
          faceColor(theme.railFace, [p.n.x, p.n.y, 0]),
        );
      } else {
        fillPoly(
          ctx,
          P,
          [
            [a.x + ox, a.y + oy, 0],
            [b.x + ox, b.y + oy, 0],
            [b.x + ox, b.y + oy, H],
            [a.x + ox, a.y + oy, H],
          ],
          faceColor(theme.railFace, [-p.n.x, -p.n.y, 0]),
        );
      }
      fillPoly(
        ctx,
        P,
        [
          [a.x, a.y, H],
          [b.x, b.y, H],
          [b.x + ox, b.y + oy, H],
          [a.x + ox, a.y + oy, H],
        ],
        theme.railTop,
      );
    },
  };
}

function postItem(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  post: MiniHole["posts"][number],
  theme: Theme,
): Item {
  const H = 0.16;
  return {
    depth: depthOf(P, post.x, post.y),
    draw: () => {
      const ring = (z: number) => circlePts(post.x, post.y, post.r, z, 24).map((p) => P.project(p));
      const top = ring(H);
      const base = ring(0);
      if (top.some((q) => !q) || base.some((q) => !q)) return;
      const T = top as [number, number, number][];
      const B = base as [number, number, number][];
      // Shadow, then the side as the hull between the two rings, then the top.
      ctx.fillStyle = "rgba(0,0,0,0.2)";
      if (tracePoly(ctx, P, circlePts(post.x + 0.05, post.y - 0.03, post.r * 1.1, 0.001, 18)))
        ctx.fill();
      const iL = T.reduce((m, q, i) => (q[0] < T[m][0] ? i : m), 0);
      const iR = T.reduce((m, q, i) => (q[0] > T[m][0] ? i : m), 0);
      const g = ctx.createLinearGradient(T[iL][0], 0, T[iR][0], 0);
      g.addColorStop(0, shade(theme.flag, 0.2));
      g.addColorStop(1, shade(theme.flag, -0.3));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(T[iL][0], T[iL][1]);
      ctx.lineTo(B[iL][0], B[iL][1]);
      // Front half of the base ring, from left to right through its lowest point.
      const n = B.length;
      const lowest = B.reduce((m, q, i) => (q[1] > B[m][1] ? i : m), 0);
      const walk = (from: number, to: number, via: number) => {
        const fwd: number[] = [];
        for (let i = from; ; i = (i + 1) % n) {
          fwd.push(i);
          if (i === to) break;
        }
        return fwd.includes(via)
          ? fwd
          : (() => {
              const back: number[] = [];
              for (let i = from; ; i = (i - 1 + n) % n) {
                back.push(i);
                if (i === to) break;
              }
              return back;
            })();
      };
      for (const i of walk(iL, iR, lowest)) ctx.lineTo(B[i][0], B[i][1]);
      ctx.lineTo(T[iR][0], T[iR][1]);
      ctx.closePath();
      ctx.fill();
      fillPoly(ctx, P, circlePts(post.x, post.y, post.r, H, 24), shade(theme.flag, 0.3));
      fillPoly(ctx, P, circlePts(post.x, post.y, post.r * 0.5, H + 0.001, 14), "#ffffff");
    },
  };
}

function rampItem(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  ramp: MiniHole["ramps"][number],
  theme: Theme,
): Item {
  const r = ramp.rect;
  const d = DIRS[ramp.dir];
  const H = ramp.height;
  // Corners: low edge (z 0) and high edge (z H).
  const low: V3[] = [];
  const high: V3[] = [];
  if (ramp.dir === 0) {
    low.push([r.x0, r.y0, 0], [r.x1, r.y0, 0]);
    high.push([r.x1, r.y1, H], [r.x0, r.y1, H]);
  } else if (ramp.dir === 2) {
    low.push([r.x1, r.y1, 0], [r.x0, r.y1, 0]);
    high.push([r.x0, r.y0, H], [r.x1, r.y0, H]);
  } else if (ramp.dir === 1) {
    low.push([r.x0, r.y1, 0], [r.x0, r.y0, 0]);
    high.push([r.x1, r.y0, H], [r.x1, r.y1, H]);
  } else {
    low.push([r.x1, r.y0, 0], [r.x1, r.y1, 0]);
    high.push([r.x0, r.y1, H], [r.x0, r.y0, H]);
  }
  const cx = (r.x0 + r.x1) / 2;
  const cy = (r.y0 + r.y1) / 2;
  return {
    depth: depthOf(P, cx, cy) + 0.2,
    draw: () => {
      // Lip face (the drop at the high end), if we can see it.
      const lipBase: V3[] = [
        [high[0][0], high[0][1], 0],
        [high[1][0], high[1][1], 0],
      ];
      const camAhead = (P.cam.x - (cx + d.x * 0.7)) * d.x + (P.cam.y - (cy + d.y * 0.7)) * d.y > 0;
      if (camAhead)
        fillPoly(ctx, P, [lipBase[0], lipBase[1], high[1], high[0]], shade(theme.railFace, -0.3));
      // Side faces.
      fillPoly(
        ctx,
        P,
        [low[0], high[1], [high[1][0], high[1][1], 0]],
        shade(theme.railFace, -0.15),
      );
      fillPoly(ctx, P, [low[1], high[0], [high[0][0], high[0][1], 0]], shade(theme.railFace, -0.2));
      // Top surface with grip stripes.
      fillPoly(
        ctx,
        P,
        [low[0], low[1], high[0], high[1]],
        shade(theme.felt, 0.1),
        shade(theme.felt, -0.25),
        1,
      );
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255,0.55)";
      ctx.lineWidth = Math.max(1, P.view.focal * 0.003);
      for (let k = 1; k < 6; k++) {
        const t = k / 6;
        const a: V3 = [
          low[0][0] + (high[1][0] - low[0][0]) * t,
          low[0][1] + (high[1][1] - low[0][1]) * t,
          H * t + 0.002,
        ];
        const b: V3 = [
          low[1][0] + (high[0][0] - low[1][0]) * t,
          low[1][1] + (high[0][1] - low[1][1]) * t,
          H * t + 0.002,
        ];
        tracePolyline(ctx, P, [a, b]);
        ctx.stroke();
      }
      ctx.restore();
    },
  };
}

function windmillItems(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  m: Windmill,
  t: number,
): Item[] {
  const f = DIRS[m.dir];
  const s = { x: f.y, y: -f.x };
  const hd = m.depth / 2;
  const hw = m.width / 2 + RAIL_WIDTH;
  const at = (along: number, across: number, z: number): V3 => [
    m.x + f.x * along + s.x * across,
    m.y + f.y * along + s.y * across,
    z,
  ];
  const H = m.height;
  const wall = "#f5e6c8";
  const roof = "#c0392b";
  const items: Item[] = [];
  // Building faces as separate items so they sort with the ball.
  const faces: { pts: V3[]; n: V3; color: string; tunnel?: boolean }[] = [
    {
      pts: [at(-hd, -hw, 0), at(-hd, hw, 0), at(-hd, hw, H), at(-hd, -hw, H)],
      n: [-f.x, -f.y, 0],
      color: wall,
      tunnel: true,
    },
    {
      pts: [at(hd, hw, 0), at(hd, -hw, 0), at(hd, -hw, H), at(hd, hw, H)],
      n: [f.x, f.y, 0],
      color: wall,
      tunnel: true,
    },
    {
      pts: [at(-hd, -hw, 0), at(hd, -hw, 0), at(hd, -hw, H), at(-hd, -hw, H)],
      n: [-s.x, -s.y, 0],
      color: wall,
    },
    {
      pts: [at(hd, hw, 0), at(-hd, hw, 0), at(-hd, hw, H), at(hd, hw, H)],
      n: [s.x, s.y, 0],
      color: wall,
    },
  ];
  const visibleFaces = faces.filter((fc) => {
    const c = fc.pts.reduce(
      (acc, p) => [acc[0] + p[0] / 4, acc[1] + p[1] / 4, acc[2] + p[2] / 4] as V3,
      [0, 0, 0] as V3,
    );
    return (P.cam.x - c[0]) * fc.n[0] + (P.cam.y - c[1]) * fc.n[1] + (P.cam.z - c[2]) * fc.n[2] > 0;
  });
  items.push({
    depth: depthOf(P, m.x, m.y),
    draw: () => {
      for (const fc of visibleFaces) {
        fillPoly(ctx, P, fc.pts, faceColor(fc.color, fc.n), shade(fc.color, -0.35), 1);
        if (fc.tunnel) {
          const sign = fc.n[0] * f.x + fc.n[1] * f.y < 0 ? -hd : hd;
          const g2 = m.gap / 2;
          const arch: V3[] = [at(sign, -g2, 0), at(sign, g2, 0), at(sign, g2, 0.14)];
          for (let k = 0; k <= 6; k++) {
            const a = (k / 6) * Math.PI;
            arch.push(at(sign, Math.cos(a) * g2, 0.14 + Math.sin(a) * g2 * 0.6));
          }
          arch.push(at(sign, -g2, 0.14));
          fillPoly(ctx, P, arch, "#2b1d14");
          // Window.
          fillPoly(
            ctx,
            P,
            [
              at(sign, -0.12, H * 0.42),
              at(sign, 0.12, H * 0.42),
              at(sign, 0.12, H * 0.62),
              at(sign, -0.12, H * 0.62),
            ],
            "#7cc4e8",
            "#8a6a4a",
            1.5,
          );
        }
      }
      // Pitched roof: two slopes meeting along the lane direction.
      const rh = H + 0.45;
      const ridgeA = at(-hd - 0.06, 0, rh);
      const ridgeB = at(hd + 0.06, 0, rh);
      const eaves = (side: number): V3[] => [
        at(-hd - 0.06, side * (hw + 0.06), H - 0.02),
        at(hd + 0.06, side * (hw + 0.06), H - 0.02),
      ];
      const roofFaces: { pts: V3[]; n: V3 }[] = [
        { pts: [eaves(-1)[0], eaves(-1)[1], ridgeB, ridgeA], n: [-s.x * 0.7, -s.y * 0.7, 0.7] },
        { pts: [eaves(1)[1], eaves(1)[0], ridgeA, ridgeB], n: [s.x * 0.7, s.y * 0.7, 0.7] },
      ];
      // Gable ends.
      for (const sign of [-1, 1]) {
        const gx = sign * (hd + 0.0);
        const n: V3 = [f.x * sign, f.y * sign, 0];
        const c = at(gx, 0, H + 0.2);
        if ((P.cam.x - c[0]) * n[0] + (P.cam.y - c[1]) * n[1] > 0)
          fillPoly(
            ctx,
            P,
            [at(gx, -hw, H), at(gx, hw, H), at(gx, 0, rh - 0.04)],
            faceColor(wall, n),
            shade(wall, -0.35),
            1,
          );
      }
      for (const rf of roofFaces) {
        const c = rf.pts.reduce(
          (acc, p) => [acc[0] + p[0] / 4, acc[1] + p[1] / 4, acc[2] + p[2] / 4] as V3,
          [0, 0, 0] as V3,
        );
        if (
          (P.cam.x - c[0]) * rf.n[0] + (P.cam.y - c[1]) * rf.n[1] + (P.cam.z - c[2]) * rf.n[2] >
          0
        )
          fillPoly(ctx, P, rf.pts, faceColor(roof, rf.n), shade(roof, -0.35), 1);
      }
    },
  });
  // Blades on the front (tee-facing) side, turning in the plane across the lane.
  const hubAlong = -hd - 0.07;
  const hubZ = H * 0.62;
  const len = hubZ - 0.03;
  items.push({
    depth: depthOf(P, m.x - f.x * (hd + 0.07), m.y - f.y * (hd + 0.07), hubZ) - 0.01,
    draw: () => {
      const a0 = bladeAngle(m, t);
      for (let b = 0; b < BLADE_COUNT; b++) {
        const a = a0 + (b * Math.PI * 2) / BLADE_COUNT;
        // Angle 0 points straight down.
        const dx = Math.sin(a);
        const dz = -Math.cos(a);
        const px = Math.cos(a);
        const pz = Math.sin(a);
        const w0 = 0.03;
        const w1 = 0.13;
        const pt = (r: number, wdt: number): V3 =>
          at(hubAlong, dx * r + px * wdt, hubZ + dz * r + pz * wdt);
        fillPoly(
          ctx,
          P,
          [pt(0.06, -w0), pt(len, -w1), pt(len, w1 * 0.2), pt(0.06, w0)],
          "#fff7e8",
          "#8a6a4a",
          1.5,
        );
        // Lattice line.
        tracePolyline(ctx, P, [pt(0.1, 0), pt(len - 0.03, 0)]);
        ctx.strokeStyle = "#b08a62";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      const hub = P.project(at(hubAlong - 0.01, 0, hubZ));
      if (hub) {
        ctx.fillStyle = "#6b4f36";
        ctx.beginPath();
        ctx.arc(hub[0], hub[1], Math.max(2, (P.view.focal * 0.05) / hub[2]), 0, Math.PI * 2);
        ctx.fill();
      }
    },
  });
  return items;
}

export function decorItem(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  d: Decor,
  theme: Theme,
  now: number,
): Item | null {
  const base = P.project([d.x, d.y, 0]);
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
          ctx.fillStyle = theme.id === "canyon" ? "#b5653b" : "#9aa3ab";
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

function flagItem(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  hole: MiniHole,
  theme: Theme,
  st: SceneState,
): Item {
  const { x, y } = hole.cup;
  return {
    depth: depthOf(P, x, y),
    draw: () => {
      const bot = P.project([x, y, 0]);
      const top = P.project([x, y, 0.85]);
      if (!bot || !top) return;
      // Fade the flag when the ball is right beside it, so it never hides the putt.
      const near = Math.hypot(st.ball.x - x, st.ball.y - y) < 1.2;
      ctx.save();
      if (near) ctx.globalAlpha = 0.35;
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = Math.max(1.5, (P.view.focal * 0.012) / bot[2]);
      ctx.beginPath();
      ctx.moveTo(bot[0], bot[1]);
      ctx.lineTo(top[0], top[1]);
      ctx.stroke();
      // Flag waving with the wind.
      const wind = hole.wind;
      const flutter = Math.sin(st.now * (3 + wind.speed * 0.5)) * 0.04;
      const fx = Math.cos(wind.angle + flutter) * 0.28;
      const fy = Math.sin(wind.angle + flutter) * 0.28;
      const tip = P.project([x + fx, y + fy, 0.74]);
      const low = P.project([x, y, 0.62]);
      if (tip && low) {
        ctx.fillStyle = theme.flag;
        ctx.beginPath();
        ctx.moveTo(top[0], top[1]);
        ctx.lineTo(tip[0], tip[1]);
        ctx.lineTo(low[0], low[1]);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    },
  };
}

/** The ball is drawn a little larger than life so it reads on a phone. */
export const BALL_DRAW_RADIUS = 0.045;

function ballItem(ctx: CanvasRenderingContext2D, P: Projector, st: SceneState): Item {
  const { x, y, z } = st.ball;
  return {
    depth: depthOf(P, x, y) - 0.05,
    draw: () => {
      const R = BALL_DRAW_RADIUS * (1 - st.sinking * 0.6);
      // Shadow on the ground under the ball (offset away from the sun).
      const ground = P.project([x + 0.02 + z * 0.3, y + 0.015 + z * 0.2, 0]);
      const c = P.project([x, y, Math.max(0, z) + R * (1 - st.sinking)]);
      if (!c) return;
      const r = (P.view.focal * R) / c[2];
      if (ground && st.sinking < 0.5) {
        ctx.fillStyle = `rgba(0,0,0,${0.28 * (1 - Math.min(1, z * 2))})`;
        ctx.beginPath();
        ctx.ellipse(ground[0], ground[1], r * 1.05, r * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.save();
      ctx.globalAlpha = 1 - st.sinking;
      const g = ctx.createRadialGradient(c[0] - r * 0.35, c[1] - r * 0.4, r * 0.1, c[0], c[1], r);
      g.addColorStop(0, "#ffffff");
      g.addColorStop(0.7, "#f1f3f5");
      g.addColorStop(1, "#c3c9cf");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(c[0], c[1], Math.max(2, r), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    },
  };
}

function drawAim(ctx: CanvasRenderingContext2D, P: Projector, st: SceneState) {
  if (!st.aim) return;
  const { angle, length, power } = st.aim;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const steps = Math.max(2, Math.floor(length / 0.12));
  ctx.save();
  for (let k = 1; k <= steps; k++) {
    const d = (k / steps) * length;
    const p = P.project([st.ball.x + dx * d, st.ball.y + dy * d, 0.01]);
    if (!p) continue;
    const r = Math.max(1.5, (P.view.focal * 0.018) / p[2]);
    ctx.globalAlpha = 0.95 * (1 - (k / steps) * 0.6);
    ctx.fillStyle = power > 0.85 ? "#fde047" : "#ffffff";
    ctx.beginPath();
    ctx.arc(p[0], p[1], r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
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
}

// ── overview map ──────────────────────────────────────────────────────────

/** The whole hole from above, for the map button. */
export function drawPlan(
  ctx: CanvasRenderingContext2D,
  hole: MiniHole,
  w: number,
  h: number,
  ball: Vec2,
  t: number,
): void {
  const theme = THEMES[hole.theme];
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
  const pad = 0.6;
  const scale = Math.min(w / (x1 - x0 + pad * 2), h / (y1 - y0 + pad * 2));
  const ox = (w - (x1 - x0) * scale) / 2 - x0 * scale;
  const oy = (h + (y1 - y0) * scale) / 2 + y0 * scale;
  const X = (x: number) => ox + x * scale;
  const Y = (y: number) => oy - y * scale;
  ctx.fillStyle = theme.ground;
  ctx.fillRect(0, 0, w, h);
  for (const c of hole.cells) {
    const r = cellRect(c);
    ctx.fillStyle = theme.felt;
    ctx.fillRect(X(r.x0), Y(r.y1), (r.x1 - r.x0) * scale + 0.5, (r.y1 - r.y0) * scale + 0.5);
  }
  for (const s of hole.slopes) {
    const cx = X((s.rect.x0 + s.rect.x1) / 2);
    const cy = Y((s.rect.y0 + s.rect.y1) / 2);
    const g = Math.hypot(s.ax, s.ay);
    ctx.strokeStyle = "rgba(255,255,255,0.6)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - (s.ax / g) * scale * 0.3, cy + (s.ay / g) * scale * 0.3);
    ctx.lineTo(cx + (s.ax / g) * scale * 0.3, cy - (s.ay / g) * scale * 0.3);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + (s.ax / g) * scale * 0.3, cy - (s.ay / g) * scale * 0.3, 3, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    ctx.fill();
  }
  for (const s of hole.sand) {
    ctx.fillStyle = theme.sand;
    ctx.fillRect(X(s.x0), Y(s.y1), (s.x1 - s.x0) * scale, (s.y1 - s.y0) * scale);
  }
  for (const wr of hole.water) {
    ctx.fillStyle = theme.water;
    ctx.fillRect(X(wr.x0), Y(wr.y1), (wr.x1 - wr.x0) * scale, (wr.y1 - wr.y0) * scale);
  }
  for (const r of hole.ramps) {
    ctx.fillStyle = shade(theme.felt, 0.25);
    ctx.fillRect(
      X(r.rect.x0),
      Y(r.rect.y1),
      (r.rect.x1 - r.rect.x0) * scale,
      (r.rect.y1 - r.rect.y0) * scale,
    );
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    ctx.font = `700 ${Math.max(10, scale * 0.25)}px system-ui`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("RAMP", X((r.rect.x0 + r.rect.x1) / 2), Y((r.rect.y0 + r.rect.y1) / 2));
  }
  for (const p of hole.posts) {
    ctx.fillStyle = theme.flag;
    ctx.beginPath();
    ctx.arc(X(p.x), Y(p.y), p.r * scale, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = theme.railTop;
  ctx.lineWidth = Math.max(2, RAIL_WIDTH * scale);
  ctx.lineCap = "round";
  for (const s of boundaryWalls(hole.cells)) {
    ctx.beginPath();
    ctx.moveTo(X(s.ax), Y(s.ay));
    ctx.lineTo(X(s.bx), Y(s.by));
    ctx.stroke();
  }
  for (const m of hole.windmills) {
    const f = DIRS[m.dir];
    const sx = f.y;
    const sy = -f.x;
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([a, b]) => [
      m.x + f.x * a * (m.depth / 2) + sx * b * (m.width / 2),
      m.y + f.y * a * (m.depth / 2) + sy * b * (m.width / 2),
    ]);
    ctx.fillStyle = "#c0392b";
    ctx.beginPath();
    corners.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
    ctx.closePath();
    ctx.fill();
    // Tunnel.
    ctx.strokeStyle = theme.felt;
    ctx.lineWidth = m.gap * scale;
    ctx.lineCap = "butt";
    ctx.beginPath();
    ctx.moveTo(X(m.x - f.x * m.depth), Y(m.y - f.y * m.depth));
    ctx.lineTo(X(m.x + f.x * m.depth), Y(m.y + f.y * m.depth));
    ctx.stroke();
    // Blades, turning.
    const a = bladeAngle(m, t);
    ctx.strokeStyle = "#fff7e8";
    ctx.lineWidth = 3;
    for (let b = 0; b < BLADE_COUNT; b++) {
      const ang = a + (b * Math.PI * 2) / BLADE_COUNT;
      const len = Math.sin(ang) * m.width * 0.45;
      ctx.beginPath();
      ctx.moveTo(X(m.x - f.x * (m.depth / 2 + 0.07)), Y(m.y - f.y * (m.depth / 2 + 0.07)));
      ctx.lineTo(
        X(m.x - f.x * (m.depth / 2 + 0.07) + sx * len),
        Y(m.y - f.y * (m.depth / 2 + 0.07) + sy * len),
      );
      ctx.stroke();
    }
  }
  // Tee, cup, ball.
  ctx.fillStyle = "#3f4a52";
  ctx.fillRect(X(hole.tee.x) - 6, Y(hole.tee.y) - 4, 12, 8);
  ctx.fillStyle = "#111";
  ctx.beginPath();
  ctx.arc(X(hole.cup.x), Y(hole.cup.y), Math.max(4, CUP_RADIUS * scale * 1.4), 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = theme.flag;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(X(hole.cup.x), Y(hole.cup.y));
  ctx.lineTo(X(hole.cup.x), Y(hole.cup.y) - 18);
  ctx.stroke();
  ctx.fillStyle = theme.flag;
  ctx.beginPath();
  ctx.moveTo(X(hole.cup.x), Y(hole.cup.y) - 18);
  ctx.lineTo(X(hole.cup.x) + 11, Y(hole.cup.y) - 14);
  ctx.lineTo(X(hole.cup.x), Y(hole.cup.y) - 10);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = "#111";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(X(ball.x), Y(ball.y), 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}
