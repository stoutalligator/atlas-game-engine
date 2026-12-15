// Draws the daily hole from behind the player: the corridor of rough, the
// mown fairway, sand, water, the pitched green with its 1 m ring, trees, the
// boundary stakes and the flag, then whatever is in the air. Also the map.

import { drawTargetMarker, groundShadow } from "./draw3d.js";
import {
  FRINGE,
  type GolfHole,
  HOLE_RADIUS,
  type Patch,
  type Vec2,
  fairwayHalfAt,
  groundAt,
  groundZ,
  pointAlong,
} from "./hole.js";
import { type ItemId, type ShotResult, frameAt } from "./items.js";
import {
  type Item,
  type Projector,
  type V3,
  decorItem,
  depthOf,
  drawBackdrop,
  drawWeatherOverlay,
  fillPoly,
  mix,
  shade,
  tracePoly,
  tracePolyline,
} from "./render.js";
import {
  drawArrow,
  drawBag,
  drawCroquetBall,
  drawDisc,
  drawFootball,
  drawGolfBall,
  drawSoccerBall,
  drawSoftball,
} from "./sprites.js";
import { THEMES, type Theme } from "./themes.js";

/** Something in play, where it is and which way it's going. */
export interface ItemPose {
  item: ItemId;
  x: number;
  y: number;
  z: number;
  /** Heading and climb (radians) of travel. */
  h: number;
  pitch: number;
  /** Turn so far (a ball's roll, a disc's spin). */
  spin: number;
  /** An arrow stuck in the ground. */
  stuck: boolean;
  /** Recent path through the air, oldest first: drawn as a fading streak. */
  tracer?: V3[];
}

/** The last stretch of a shot's flight up to time t, for its tracer. */
export function tracerOf(r: ShotResult, t: number, span = 0.9): V3[] {
  const out: V3[] = [];
  for (let u = Math.max(0, t - span); u < t; u += 1 / 30) {
    const f = frameAt(r, u);
    out.push([f.x, f.y, f.z]);
  }
  const f = frameAt(r, t);
  out.push([f.x, f.y, f.z]);
  return out;
}

export interface HoleScene {
  now: number;
  /** The item being played, or resting at the spot. */
  obj: ItemPose | null;
  /** Where the next shot is from. */
  spot: Vec2;
  /** Where the shot is aimed: a ring on the ground. */
  aim: { to: Vec2; r: number; strong: boolean } | null;
  /** A straight guide along the ground (croquet). */
  guide: { from: Vec2; angle: number; length: number } | null;
  /** Spots played from so far. */
  trail: Vec2[];
}

const BALL_COLORS: Record<ItemId, string> = {
  driver: "#ffffff",
  softball: "#e6f24a",
  frisbee: "#f97316",
  football: "#8b4a26",
  soccer: "#ffffff",
  bow: "#d4a24c",
  cornhole: "#dc2626",
  croquet: "#2563eb",
};
const SIZES: Record<ItemId, number> = {
  driver: 0.021,
  softball: 0.048,
  frisbee: 0.13,
  football: 0.14,
  soccer: 0.11,
  bow: 0.4,
  cornhole: 0.08,
  croquet: 0.045,
};

const fairColor = (t: Theme) => shade(mix(t.felt, t.ground, 0.35), 0.12);
const roughColor = (t: Theme) => shade(mix(t.ground, t.felt, 0.1), -0.1);

function patchPts(
  p: Patch,
  z: number | ((x: number, y: number) => number),
  n = 32,
  grow = 0,
): V3[] {
  return Array.from({ length: n }, (_, k) => {
    const a = (k / n) * Math.PI * 2;
    const u = Math.cos(a) * (p.rx + grow);
    const v = Math.sin(a) * (p.ry + grow);
    const x = p.x + u * Math.cos(p.rot) - v * Math.sin(p.rot);
    const y = p.y + u * Math.sin(p.rot) + v * Math.cos(p.rot);
    return [x, y, typeof z === "number" ? z : z(x, y)] as V3;
  });
}

const offsetAt = (h: GolfHole, s: number, d: number): Vec2 => {
  const { p, a } = pointAlong(h, s);
  return { x: p.x - Math.sin(a) * d, y: p.y + Math.cos(a) * d };
};

/** A band along the centre line: per-segment strips with discs at the joins (matching alongLine). */
function drawBand(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  h: GolfHole,
  from: number,
  to: number,
  half: (s: number) => number,
  color: (k: number) => string,
  step: number,
  z: number,
) {
  let s0 = 0;
  for (let i = 0; i + 1 < h.line.length; i++) {
    const a = h.line[i];
    const b = h.line[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const fx = (b.x - a.x) / len;
    const fy = (b.y - a.y) / len;
    const lo = Math.max(from, i === 0 ? -1e9 : s0);
    const hi = Math.min(to, i + 2 === h.line.length ? 1e9 : s0 + len);
    const n = Math.max(1, Math.ceil((hi - lo) / step));
    for (let k = 0; k < n; k++) {
      const sa = lo + ((hi - lo) * k) / n;
      const sb = lo + ((hi - lo) * (k + 1)) / n;
      const ha = half(sa);
      const hb = half(sb);
      const pa = { x: a.x + fx * (sa - s0), y: a.y + fy * (sa - s0) };
      const pb = { x: a.x + fx * (sb - s0), y: a.y + fy * (sb - s0) };
      fillPoly(
        ctx,
        P,
        [
          [pa.x + fy * ha, pa.y - fx * ha, z],
          [pb.x + fy * hb, pb.y - fx * hb, z],
          [pb.x - fy * hb, pb.y + fx * hb, z],
          [pa.x - fy * ha, pa.y + fx * ha, z],
        ],
        color(Math.floor(sa / step)),
      );
    }
    if (i > 0 && s0 > from && s0 < to) {
      const r = half(s0);
      fillPoly(ctx, P, patchPts({ x: a.x, y: a.y, rx: r, ry: r, rot: 0 }, z, 24), color(0));
    }
    s0 += len;
  }
}

/** The whole scene. */
export function drawHole(
  ctx: CanvasRenderingContext2D,
  h: GolfHole,
  P: Projector,
  st: HoleScene,
): void {
  const theme = THEMES[h.theme];
  drawBackdrop(ctx, P, { seed: h.seed, theme: h.theme, weather: h.weather });
  const rough = roughColor(theme);
  const fair = fairColor(theme);

  // Rough out to the boundary, then the fairway with mowing stripes.
  drawBand(
    ctx,
    P,
    h,
    -18,
    h.length + 38,
    () => h.corridor,
    () => rough,
    40,
    0,
  );
  drawBand(
    ctx,
    P,
    h,
    h.fairwayFrom,
    h.length,
    (s) => fairwayHalfAt(h, s),
    (k) => (k % 2 ? shade(fair, -0.045) : fair),
    11,
    0.002,
  );
  // Tee box.
  fillPoly(
    ctx,
    P,
    [
      [h.tee.x - 4, h.tee.y - 4, 0.004],
      [h.tee.x + 4, h.tee.y - 4, 0.004],
      [h.tee.x + 4, h.tee.y + 6, 0.004],
      [h.tee.x - 4, h.tee.y + 6, 0.004],
    ],
    shade(fair, 0.06),
  );

  for (const s of h.sand) {
    fillPoly(ctx, P, patchPts(s, 0.006, 32, 0.5), shade(theme.sand, -0.18));
    fillPoly(ctx, P, patchPts(s, 0.008), theme.sand);
  }
  for (const w of h.water) {
    fillPoly(ctx, P, patchPts(w, 0.006, 40, 1.2), shade(theme.sand, -0.1));
    fillPoly(ctx, P, patchPts(w, 0.008, 40), theme.water);
    ctx.save();
    ctx.strokeStyle = theme.waterHi;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = Math.max(1, P.view.focal * 0.002);
    const rows = 7;
    for (let k = 0; k < rows; k++) {
      const v = ((k + 0.5) / rows - 0.5) * 1.4 * w.ry;
      const shift = ((st.now * 0.05 + k * 0.37) % 1) - 0.5;
      const u0 = shift * w.rx * 1.4;
      const pts: V3[] = [u0, u0 + w.rx * 0.2].map((u) => [
        w.x + u * Math.cos(w.rot) - v * Math.sin(w.rot),
        w.y + u * Math.sin(w.rot) + v * Math.cos(w.rot),
        0.01,
      ]);
      tracePolyline(ctx, P, pts);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawGreen(ctx, P, h, theme);

  // Where the shot is aimed.
  if (st.guide) {
    const { from, angle, length } = st.guide;
    const pts: V3[] = [];
    for (let d = 0.3; d <= length; d += 0.25) {
      const x = from.x + Math.cos(angle) * d;
      const y = from.y + Math.sin(angle) * d;
      pts.push([x, y, groundZ(h, x, y) + 0.01]);
    }
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.8)";
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 6]);
    tracePolyline(ctx, P, pts);
    ctx.stroke();
    ctx.restore();
  }
  if (st.aim) {
    const { to, r, strong } = st.aim;
    ctx.save();
    ctx.strokeStyle = strong ? "rgba(253,224,71,0.95)" : "rgba(255,255,255,0.9)";
    ctx.fillStyle = strong ? "rgba(253,224,71,0.18)" : "rgba(255,255,255,0.14)";
    ctx.lineWidth = 2;
    if (
      tracePoly(
        ctx,
        P,
        patchPts({ x: to.x, y: to.y, rx: r, ry: r, rot: 0 }, (x, y) => groundZ(h, x, y) + 0.02, 28),
      )
    ) {
      ctx.fill();
      ctx.stroke();
    }
    const c = P.project([to.x, to.y, groundZ(h, to.x, to.y)]);
    if (c) {
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath();
      ctx.arc(c[0], c[1], 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Objects, far to near.
  const items: Item[] = [];
  for (const d of h.decor) {
    const it = decorItem(ctx, P, d, theme, st.now);
    if (it) items.push(it);
  }
  for (const t of h.trees) {
    const it = decorItem(ctx, P, t, theme, st.now);
    if (!it) continue;
    // Trees right by the camera fade so they don't block the view.
    if (it.depth < 14) {
      const draw = it.draw;
      const a = Math.max(0.15, (it.depth - 4) / 10);
      it.draw = () => {
        ctx.save();
        ctx.globalAlpha = a;
        draw();
        ctx.restore();
      };
    }
    items.push(it);
  }
  stakes(ctx, P, h, items);
  // Tee markers: a pair of balls at the front of the tee box.
  for (const dx of [-3.4, 3.4]) {
    const x = h.tee.x + dx;
    const y = h.tee.y + 5.5;
    const z = groundZ(h, x, y);
    items.push({
      depth: depthOf(P, x, y, z),
      draw: () => {
        const c = P.project([x, y, z + 0.12]);
        if (!c) return;
        const r = Math.max(2, (P.view.focal / c[2]) * 0.12);
        groundShadow(ctx, P, x, y, 0.1, 0, z);
        drawCroquetBall(ctx, c[0], c[1], r, theme.flag);
      },
    });
  }
  items.push(flagItem(ctx, P, h, theme, st.now));
  if (st.obj) items.push(objItem(ctx, P, h, st.obj));
  items.sort((a, b) => b.depth - a.depth);
  for (const it of items) it.draw();

  const pinDist = Math.hypot(h.pin.x - P.cam.x, h.pin.y - P.cam.y);
  if (pinDist > 40)
    drawTargetMarker(
      ctx,
      P,
      h.pin.x,
      h.pin.y,
      groundZ(h, h.pin.x, h.pin.y) + 2.6,
      Math.hypot(h.pin.x - st.spot.x, h.pin.y - st.spot.y),
      theme.flag,
    );
  drawWeatherOverlay(ctx, P, { seed: h.seed, theme: h.theme, weather: h.weather }, st.now);
}

/** The green: fringe, putting surface shaded by its slopes, the cup and the 1 m ring. */
function drawGreen(ctx: CanvasRenderingContext2D, P: Projector, h: GolfHole, theme: Theme) {
  const g = h.green;
  const zAt = (x: number, y: number) => groundZ(h, x, y) + 0.012;
  fillPoly(ctx, P, patchPts(g, zAt, 48, FRINGE), mix(theme.felt, fairColor(theme), 0.45));
  if (!tracePoly(ctx, P, patchPts(g, zAt, 56))) return;
  ctx.save();
  ctx.fillStyle = theme.felt;
  ctx.fill();
  ctx.clip();
  // Slope shading: a grid of small quads, lit from the sun's side.
  const far = depthOf(P, g.x, g.y);
  const step = far > 120 ? 3 : far > 50 ? 2 : 1.25;
  const R = Math.max(g.rx, g.ry) + 0.5;
  const c = Math.cos(g.rot);
  const s = Math.sin(g.rot);
  for (let u = -R; u < R; u += step) {
    for (let v = -R; v < R; v += step) {
      const um = u + step / 2;
      const vm = v + step / 2;
      if ((um / (g.rx + step)) ** 2 + (vm / (g.ry + step)) ** 2 > 1) continue;
      const corners = [
        [u, v],
        [u + step, v],
        [u + step, v + step],
        [u, v + step],
      ].map(([a, b]) => {
        const x = g.x + a * c - b * s;
        const y = g.y + a * s + b * c;
        return [x, y, zAt(x, y)] as V3;
      });
      const mx = g.x + um * c - vm * s;
      const my = g.y + um * s + vm * c;
      const [, gx, gy] = groundAt(h, mx, my);
      // Lit when facing the sun (from the upper left).
      const light = (gx * 0.45 + gy * 0.35) * 4;
      const stripe = Math.floor((um + R) / 2.4) % 2 ? -0.02 : 0.016;
      const amt = Math.max(-0.13, Math.min(0.13, light)) + stripe;
      fillPoly(ctx, P, corners, shade(theme.felt, amt));
    }
  }
  ctx.restore();
  // The ring that counts as holed, and the cup.
  const pz = groundZ(h, h.pin.x, h.pin.y);
  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.85)";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 4]);
  if (
    tracePoly(
      ctx,
      P,
      patchPts(
        { x: h.pin.x, y: h.pin.y, rx: HOLE_RADIUS, ry: HOLE_RADIUS, rot: 0 },
        (x, y) => zAt(x, y) + 0.004,
        36,
      ),
    )
  )
    ctx.stroke();
  ctx.restore();
  fillPoly(
    ctx,
    P,
    patchPts({ x: h.pin.x, y: h.pin.y, rx: 0.07, ry: 0.07, rot: 0 }, pz + 0.016, 16),
    "#1b2a1f",
  );
}

/** White stakes along the boundary every so often. */
function stakes(ctx: CanvasRenderingContext2D, P: Projector, h: GolfHole, items: Item[]) {
  for (let s = 0; s < h.length + 30; s += 30) {
    for (const side of [-1, 1]) {
      const p = offsetAt(h, s, side * h.corridor);
      const base = P.project([p.x, p.y, 0]);
      if (!base || base[2] > 180) continue;
      const top = P.project([p.x, p.y, 0.9]);
      if (!top) continue;
      items.push({
        depth: base[2],
        draw: () => {
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = Math.max(1, (P.view.focal * 0.05) / base[2]);
          ctx.beginPath();
          ctx.moveTo(base[0], base[1]);
          ctx.lineTo(top[0], top[1]);
          ctx.stroke();
        },
      });
    }
  }
}

function flagItem(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  h: GolfHole,
  theme: Theme,
  now: number,
): Item {
  const z = groundZ(h, h.pin.x, h.pin.y);
  return {
    depth: depthOf(P, h.pin.x, h.pin.y, z + 1),
    draw: () => {
      const b = P.project([h.pin.x, h.pin.y, z]);
      const t = P.project([h.pin.x, h.pin.y, z + 2.2]);
      if (!b || !t) return;
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = Math.max(1, (P.view.focal * 0.025) / b[2]);
      ctx.beginPath();
      ctx.moveTo(b[0], b[1]);
      ctx.lineTo(t[0], t[1]);
      ctx.stroke();
      // The flag, rippling downwind.
      const wa = h.wind.angle;
      const len = 0.55;
      const pts: V3[] = [];
      for (let k = 0; k <= 6; k++) {
        const u = (k / 6) * len;
        const wave = Math.sin(now * 6 - k * 0.9) * 0.04 * (k / 6);
        pts.push([
          h.pin.x + Math.cos(wa) * u - Math.sin(wa) * wave,
          h.pin.y + Math.sin(wa) * u + Math.cos(wa) * wave,
          z + 2.2 - (k / 6) * 0.06,
        ]);
      }
      for (let k = 6; k >= 0; k--) {
        const [x, y, zz] = pts[k];
        pts.push([x, y, zz - 0.36 + (k / 6) * 0.1]);
      }
      fillPoly(ctx, P, pts, theme.flag);
    },
  };
}

/** The item itself: a ball, disc, football, arrow or bag, with its shadow and tracer. */
function objItem(ctx: CanvasRenderingContext2D, P: Projector, h: GolfHole, o: ItemPose): Item {
  const gz = groundZ(h, o.x, o.y);
  const size = SIZES[o.item];
  return {
    depth: depthOf(P, o.x, o.y, o.z) - 0.05,
    draw: () => {
      const height = Math.max(0, o.z - gz);
      if (o.item !== "bow" || !o.stuck)
        groundShadow(ctx, P, o.x, o.y, Math.max(size, 0.05), height, gz);
      if (o.tracer && o.tracer.length > 1 && height > 0.25) drawTracer(ctx, P, o.tracer);
      const c = P.project([o.x, o.y, o.z + (o.item === "bow" ? 0 : size)]);
      if (!c) return;
      const px = P.view.focal / c[2];
      // Never smaller than a few pixels, so it can be followed in the air.
      const flying = height > 0.3;
      const r = Math.max(o.item === "driver" ? (flying ? 3 : 2.4) : flying ? 5 : 3.5, px * size);
      // Heading relative to the view: 0 going straight away from us.
      const rel = o.h - P.cam.yaw;
      ctx.save();
      switch (o.item) {
        case "bow": {
          // A shaft along the direction of travel (or stuck at an angle in the ground).
          const pitch = o.stuck ? 0.9 : o.pitch;
          const dx = Math.cos(o.h) * Math.cos(pitch) * 0.7;
          const dy = Math.sin(o.h) * Math.cos(pitch) * 0.7;
          const dz = Math.sin(pitch) * 0.7;
          const tail = P.project([o.x - dx, o.y - dy, o.z - dz + (o.stuck ? 0.55 : 0)]);
          const head = P.project([o.x, o.y, o.z + (o.stuck ? 0.02 : 0)]);
          if (!tail || !head) break;
          let tx = tail[0];
          let ty = tail[1];
          // Keep it visible far away (and when it flies straight away from us).
          const L = Math.hypot(tx - head[0], ty - head[1]);
          if (L < 16) {
            if (L < 1) {
              tx = head[0] - 2;
              ty = head[1] + 14;
            } else {
              const k = 16 / L;
              tx = head[0] + (tx - head[0]) * k;
              ty = head[1] + (ty - head[1]) * k;
            }
          }
          drawArrow(ctx, tx, ty, head[0], head[1], Math.max(1.6, px * 0.012));
          break;
        }
        case "frisbee": {
          const bank = o.z - gz > 0.2 ? Math.sin(rel) * 0.5 : 0;
          drawDisc(ctx, c[0], c[1], r * 1.1, bank, o.z - gz > 0.2 ? 0.34 : 0.26);
          break;
        }
        case "football": {
          const along = Math.abs(Math.sin(rel));
          const air = o.z - gz > 0.2;
          // In the air it points along its flight; at rest it lies on its side.
          const tilt = air ? -o.pitch * 0.7 * Math.sign(Math.cos(rel) || 1) : 0.15;
          drawFootball(ctx, c[0], c[1], r, air ? along : Math.max(0.6, along), tilt, o.spin * 3);
          break;
        }
        case "cornhole": {
          const flat = o.z - gz < 0.05 ? 0.5 : 0.85;
          drawBag(ctx, c[0], c[1], r, o.z - gz < 0.05 ? 0.2 : o.spin, flat);
          break;
        }
        case "soccer":
          drawSoccerBall(ctx, c[0], c[1], r, o.spin);
          break;
        case "softball":
          drawSoftball(ctx, c[0], c[1], r, o.spin);
          break;
        case "croquet":
          drawCroquetBall(ctx, c[0], c[1], r, BALL_COLORS.croquet);
          break;
        default:
          drawGolfBall(ctx, c[0], c[1], r);
      }
      ctx.restore();
    },
  };
}

/** A fading white streak behind the item through the air. */
function drawTracer(ctx: CanvasRenderingContext2D, P: Projector, pts: V3[]) {
  const sp = pts.map((p) => P.project(p));
  ctx.save();
  ctx.lineCap = "round";
  for (let k = 1; k < sp.length; k++) {
    const a = sp[k - 1];
    const b = sp[k];
    if (!a || !b) continue;
    const u = k / (sp.length - 1);
    ctx.strokeStyle = `rgba(255,255,255,${(0.75 * u * u).toFixed(3)})`;
    ctx.lineWidth = 0.8 + 2.6 * u;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  }
  ctx.restore();
}

// ── map ───────────────────────────────────────────────────────────────────

export interface PlanOpts {
  ball: Vec2 | null;
  trail: Vec2[];
  aim: Vec2 | null;
}

/** The whole hole from above, tee at the bottom. */
export function drawPlan(
  ctx: CanvasRenderingContext2D,
  h: GolfHole,
  w: number,
  hh: number,
  o: PlanOpts,
): void {
  const theme = THEMES[h.theme];
  ctx.fillStyle = shade(theme.ground, -0.32);
  ctx.fillRect(0, 0, w, hh);
  // Rotate so the tee-to-pin line points up the screen.
  const rot = Math.PI / 2 - Math.atan2(h.pin.y - h.tee.y, h.pin.x - h.tee.x);
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  const pts: Vec2[] = [];
  for (let s = -18; s <= h.length + 38; s += 10)
    for (const d of [-h.corridor, h.corridor]) pts.push(offsetAt(h, s, d));
  const rx = (p: Vec2) => p.x * cr - p.y * sr;
  const ry = (p: Vec2) => p.x * sr + p.y * cr;
  const minX = Math.min(...pts.map(rx));
  const maxX = Math.max(...pts.map(rx));
  const minY = Math.min(...pts.map(ry));
  const maxY = Math.max(...pts.map(ry));
  const pad = 14;
  const k = Math.min((w - pad * 2) / (maxX - minX), (hh - pad * 2) / (maxY - minY));
  const ox = w / 2 - ((minX + maxX) / 2) * k;
  const oy = hh / 2 - ((minY + maxY) / 2) * k;
  const X = (p: Vec2) => ox + rx(p) * k;
  // Screen y grows down; the hole runs from the tee at the bottom.
  const Y = (p: Vec2) => hh - (oy + ry(p) * k);
  const band = (from: number, to: number, half: (s: number) => number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    const left: Vec2[] = [];
    const right: Vec2[] = [];
    for (let s = from; s <= to; s += 4) {
      left.push(offsetAt(h, s, half(s)));
      right.push(offsetAt(h, s, -half(s)));
    }
    [...left, ...right.reverse()].forEach((p, i) =>
      i ? ctx.lineTo(X(p), Y(p)) : ctx.moveTo(X(p), Y(p)),
    );
    ctx.closePath();
    ctx.fill();
  };
  const ellipse = (p: Patch, color: string, grow = 0) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    patchPts(p, 0, 28, grow).forEach(([x, y], i) =>
      i ? ctx.lineTo(X({ x, y }), Y({ x, y })) : ctx.moveTo(X({ x, y }), Y({ x, y })),
    );
    ctx.closePath();
    ctx.fill();
  };
  band(-18, h.length + 38, () => h.corridor, roughColor(theme));
  band(h.fairwayFrom, h.length, (s) => fairwayHalfAt(h, s), fairColor(theme));
  for (const s of h.sand) ellipse(s, theme.sand);
  for (const wt of h.water) ellipse(wt, theme.water);
  ellipse(h.green, mix(theme.felt, fairColor(theme), 0.45), FRINGE);
  ellipse(h.green, theme.felt);
  for (const t of h.trees) {
    ctx.fillStyle = shade(theme.leaves[t.v % theme.leaves.length], -0.15);
    ctx.beginPath();
    ctx.arc(X(t), Y(t), Math.max(2, t.s * 0.75 * k), 0, Math.PI * 2);
    ctx.fill();
  }
  // Tee and the shots so far.
  ctx.fillStyle = shade(fairColor(theme), 0.2);
  ctx.fillRect(X(h.tee) - 4, Y(h.tee) - 4, 8, 8);
  const path = [...o.trail, ...(o.ball ? [o.ball] : [])];
  if (path.length > 1) {
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    path.forEach((p, i) => (i ? ctx.lineTo(X(p), Y(p)) : ctx.moveTo(X(p), Y(p))));
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (o.aim && o.ball) {
    ctx.strokeStyle = "rgba(253,224,71,0.9)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(X(o.ball), Y(o.ball));
    ctx.lineTo(X(o.aim), Y(o.aim));
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(X(o.aim), Y(o.aim), 4, 0, Math.PI * 2);
    ctx.stroke();
  }
  // The flag.
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(X(h.pin), Y(h.pin));
  ctx.lineTo(X(h.pin), Y(h.pin) - 12);
  ctx.stroke();
  ctx.fillStyle = theme.flag;
  ctx.beginPath();
  ctx.moveTo(X(h.pin), Y(h.pin) - 12);
  ctx.lineTo(X(h.pin) + 8, Y(h.pin) - 9);
  ctx.lineTo(X(h.pin), Y(h.pin) - 6);
  ctx.fill();
  if (o.ball) {
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = "#111";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(X(o.ball), Y(o.ball), 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  // Distance.
  ctx.fillStyle = "rgba(255,255,255,0.95)";
  ctx.font = "700 12px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(`Par ${h.par} · ${Math.round(h.length)} m`, 10, 18);
}
