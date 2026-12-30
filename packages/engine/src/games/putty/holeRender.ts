// What's drawn flat over the 3D course (scene/): the tracer, the aim, the
// distance marker and the weather. Also the hole's map.

import { drawTargetMarker } from "./draw3d.js";
import {
  BLUFF,
  FRINGE,
  type GolfHole,
  OASIS_MOWN,
  type Patch,
  type Vec2,
  archAt,
  deckHalf,
  fairwayHalfAt,
  fairwayMidAt,
  groundZ,
  islesOf,
  patchEdge,
  pointAlong,
  seaOn,
  shoreAt,
  splitAt,
} from "./hole.js";
import { type Holiday, drawHolidayOverlay } from "./holiday.js";
import { type ItemId, type ShotResult, frameAt } from "./items.js";
import {
  type Projector,
  type V3,
  drawWeather,
  hexToRgb,
  shade,
  tracePoly,
  tracePolyline,
} from "./render.js";
import { rockEdge } from "./rocks.js";
import { PARKS } from "./scene/looks.js";
import type { Mat3 } from "./spin3d.js";
import { THEMES } from "./themes.js";

/** Something in play, where it is and which way it's going. */
export interface ItemPose {
  item: ItemId;
  x: number;
  y: number;
  z: number;
  /** Heading and climb (radians) of travel. */
  h: number;
  pitch: number;
  /** A loose spiral: how far its nose swings round its line, and where in the swing it is (radians). */
  wobble?: [number, number];
  /** Turn so far (a ball's roll, a disc's spin). */
  spin: number;
  /** A ball's 3D turn (the softball), so its seams roll over the turf the way it moves. */
  orient?: Mat3;
  /** A flat thing's upward side, as the shot has it (real physics). */
  n?: V3;
  /** An arrow stuck in the ground. */
  stuck: boolean;
  /** Picked and waiting at our feet: drawn close up, at `heldRadius`. */
  held?: boolean;
  /** Recent path through the air, oldest first: drawn as a fading streak. */
  tracer?: V3[];
  /** How much larger than life it's drawn, 0 … 1 (left out: by how high it is, so it pulses as it bounces). */
  grow?: number;
  /** Dyed one colour (red, green, blue, 0 … 1), streak and all: whose it is, in a promo video. */
  tint?: V3;
}

/** The last stretch of a shot's flight up to time t, for its tracer. */
export function tracerOf(h: GolfHole, r: ShotResult, t: number, span = 0.9): V3[] {
  // Only the stretch through the air: it ends where the item came down and
  // fades away behind it.
  const out: V3[] = [];
  for (let u = Math.max(0, t - span); u <= t; u += 1 / 30) {
    const f = frameAt(r, u);
    if (f.z - groundZ(h, f.x, f.y) < 0.1) {
      if (out.length) break;
      continue;
    }
    out.push([f.x, f.y, f.z]);
  }
  return out;
}

export interface HoleScene {
  now: number;
  /** The item being played, or resting at the spot. */
  obj: ItemPose | null;
  /** Another player's item, seen through, with their name over it. */
  ghost?: { pose: ItemPose; name: string } | null;
  /** Where the next shot is from. */
  spot: Vec2;
  /** Where the shot is aimed: a ring on the ground. */
  aim: { to: Vec2; r: number; strong: boolean } | null;
  /** A guide along the ground (croquet): straight, or along the `path` a putt will take. */
  guide: { from: Vec2; angle: number; length: number; path?: Vec2[] } | null;
  /** The day's holiday dressing, if any. */
  holiday?: Holiday | null;
}

const mixRgb = (a: number[], b: number[], t: number): [number, number, number] => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/**
 * How a colour of the course's palette comes out on the course by day, as
 * measured there: the light lifts the darks a little and softens the brights.
 */
const LIT = [
  [0, 0],
  [64, 69],
  [131, 139],
  [174, 177],
  [207, 203],
  [226, 212],
  [255, 223],
] as const;
const lit = (v: number) => {
  const k = Math.max(
    1,
    LIT.findIndex(([x]) => x >= v),
  );
  const [x0, y0] = LIT[k - 1];
  const [x1, y1] = LIT[k];
  return y0 + ((y1 - y0) * (v - x0)) / (x1 - x0);
};
const css = (c: number[]) =>
  `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const onCourse = (hex: string) => css(hexToRgb(hex).map(lit));

type MapColors = ReturnType<typeof makeMapColors>;
const mapColorsOf = new Map<string, MapColors>();
/** The maps' colours: everything the shade it is on the course in daylight. */
export function mapColors(h: Pick<GolfHole, "theme" | "liquid">): MapColors {
  const key = `${h.theme} ${h.liquid}`;
  let c = mapColorsOf.get(key);
  if (!c) {
    c = makeMapColors(h);
    mapColorsOf.set(key, c);
  }
  return c;
}
function makeMapColors(h: Pick<GolfHole, "theme" | "liquid">) {
  const P = PARKS[h.theme];
  return {
    out: onCourse(P.out),
    rough: onCourse(P.rough),
    fairway: onCourse(P.fair),
    fringe: css(mixRgb(hexToRgb(P.fair), hexToRgb(P.green), 0.45).map(lit)),
    green: onCourse(P.green),
    sand: onCourse(P.sand),
    rock: onCourse(P.rock),
    // (Open water shows its depth; lava glows.)
    water: h.liquid === "lava" ? P.water : onCourse(P.deep),
    leaves: P.leaves.map((l) => shade(onCourse(l), -0.15)),
  };
}

function patchPts(
  p: Patch,
  z: number | ((x: number, y: number) => number),
  n = 32,
  grow = 0,
): V3[] {
  return Array.from({ length: n }, (_, k) => {
    const { x, y } = patchEdge(p, (k / n) * Math.PI * 2, grow);
    return [x, y, typeof z === "number" ? z : z(x, y)] as V3;
  });
}

const offsetAt = (h: GolfHole, s: number, d: number): Vec2 => {
  const { p, a } = pointAlong(h, s);
  return { x: p.x - Math.sin(a) * d, y: p.y + Math.cos(a) * d };
};

/** The aids and the weather over a frame of the course (`ctx` cleared first). */
export function drawAids(
  ctx: CanvasRenderingContext2D,
  h: GolfHole,
  P: Projector,
  st: HoleScene,
): void {
  ctx.clearRect(0, 0, P.view.w, P.view.h);
  if (st.obj?.tracer && st.obj.tracer.length > 1)
    drawTracer(ctx, P, st.obj.tracer, streakOf(st.obj.tint));
  if (st.ghost) drawGhost(ctx, P, st.ghost, st.obj);
  if (st.guide) {
    const { from, angle, length, path } = st.guide;
    const pts: V3[] = [];
    const add = (x: number, y: number) => pts.push([x, y, groundZ(h, x, y) + 0.01]);
    if (path && path.length > 1) {
      let last = from;
      for (const q of path) {
        // (Clear of the ball, then a point every 12 cm or so.)
        if (Math.hypot(q.x - last.x, q.y - last.y) < (pts.length ? 0.12 : 0.3)) continue;
        add(q.x, q.y);
        last = q;
      }
    } else
      for (let d = 0.3; d <= length; d += 0.25)
        add(from.x + Math.cos(angle) * d, from.y + Math.sin(angle) * d);
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 6]);
    tracePolyline(ctx, P, pts);
    ctx.stroke();
    ctx.restore();
  }
  if (st.aim) {
    const { to, r, strong } = st.aim;
    ctx.save();
    ctx.strokeStyle = strong ? "rgba(253,224,71,0.95)" : "rgba(255,255,255,0.95)";
    ctx.fillStyle = strong ? "rgba(253,224,71,0.22)" : "rgba(255,255,255,0.2)";
    ctx.lineWidth = 2;
    const ring = patchPts(
      { x: to.x, y: to.y, rx: r, ry: r, rot: 0 },
      (x, y) => groundZ(h, x, y) + 0.02,
      28,
    );
    if (tracePoly(ctx, P, ring)) {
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
  /** What the view follows. */
  const on = st.ghost?.pose ?? st.obj;
  if (Math.hypot(h.pin.x - P.cam.x, h.pin.y - P.cam.y) > 40)
    drawTargetMarker(
      ctx,
      P,
      h.pin.x,
      h.pin.y,
      groundZ(h, h.pin.x, h.pin.y) + 2.6,
      // From the item wherever it is, so it counts down as a shot flies in.
      Math.hypot(h.pin.x - (on ?? st.spot).x, h.pin.y - (on ?? st.spot).y),
      THEMES[h.theme].flag,
      on ? (P.project([on.x, on.y, on.z])?.slice(0, 2) as [number, number]) : null,
    );
  drawWeather(ctx, P, h.weather, h.seed, st.now);
  if (h.weather === "night") nightLights(ctx, P, h, st);
  if (st.holiday)
    drawHolidayOverlay(ctx, P, st.holiday, st.now, h.weather === "snow" || h.weather === "rain");
}

/**
 * Night golf: the pin, the cup and the ball glow, drawn over the dark so
 * they can be followed (the ball's glow brightest while it flies).
 */
function nightLights(ctx: CanvasRenderingContext2D, P: Projector, h: GolfHole, st: HoleScene) {
  const glow = (x: number, y: number, z: number, size: number, color: string, a: number) => {
    const c = P.project([x, y, z]);
    if (!c) return;
    const r = Math.max(6, (P.view.focal * size) / c[2]);
    const g = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], r);
    g.addColorStop(0, color.replace("A", String(a)));
    g.addColorStop(1, color.replace("A", "0"));
    ctx.fillStyle = g;
    ctx.fillRect(c[0] - r, c[1] - r, r * 2, r * 2);
  };
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const pz = groundZ(h, h.pin.x, h.pin.y);
  const pulse = 0.75 + 0.25 * Math.sin(st.now * 2.4);
  glow(h.pin.x, h.pin.y, pz + 2.2, 1.6, "rgba(34,211,238,A)", 0.55 * pulse);
  glow(h.pin.x, h.pin.y, pz + 0.05, 0.9, "rgba(190,255,255,A)", 0.5);
  const o = st.obj;
  if (o) glow(o.x, o.y, o.z + 0.05, 0.55, "rgba(180,255,140,A)", 0.85);
  ctx.restore();
}

/** The ghost's glow, its streak and whose it is; and "You" over the player's own while both are in view. */
function drawGhost(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  { pose, name }: { pose: ItemPose; name: string },
  own: ItemPose | null,
) {
  if (pose.tracer && pose.tracer.length > 1) drawTracer(ctx, P, pose.tracer, "165,243,252");
  const c = P.project([pose.x, pose.y, pose.z]);
  if (!c) return;
  ctx.save();
  const r = 26;
  const g = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], r);
  g.addColorStop(0, "rgba(165,243,252,0.45)");
  g.addColorStop(1, "rgba(165,243,252,0)");
  ctx.fillStyle = g;
  ctx.fillRect(c[0] - r, c[1] - r, r * 2, r * 2);
  ctx.font = "700 13px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const tag = (x: number, y: number, text: string, back: string, ink: string) => {
    const w = ctx.measureText(text).width + 16;
    const left = Math.max(6, Math.min(P.view.w - w - 6, x - w / 2));
    ctx.fillStyle = back;
    ctx.beginPath();
    ctx.roundRect(left, y - 11, w, 22, 11);
    ctx.fill();
    ctx.fillStyle = ink;
    ctx.fillText(text, left + w / 2, y + 0.5);
  };
  const o = own && P.project([own.x, own.y, own.z]);
  if (o && o[0] > 0 && o[0] < P.view.w && o[1] > 0 && o[1] < P.view.h) {
    // Under its item, so the two tags never cover each other.
    tag(o[0], o[1] + 34, "You", "rgba(255,255,255,0.92)", "#0f172a");
  }
  tag(c[0], c[1] - 36, name, "rgba(8,51,68,0.85)", "#cffafe");
  ctx.restore();
}

const streakOf = (tint?: V3) => tint?.map((v) => Math.round(255 * (0.35 + 0.65 * v))).join(",");

/** A fading white streak behind the item through the air. */
function drawTracer(ctx: CanvasRenderingContext2D, P: Projector, pts: V3[], rgb = "255,255,255") {
  const sp = pts.map((p) => P.project(p));
  ctx.save();
  ctx.lineCap = "round";
  for (let k = 1; k < sp.length; k++) {
    const a = sp[k - 1];
    const b = sp[k];
    if (!a || !b) continue;
    const u = k / (sp.length - 1);
    ctx.strokeStyle = `rgba(${rgb},${(0.75 * u * u).toFixed(3)})`;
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
  /** Where shots were played from. */
  trail?: Vec2[];
  ball: Vec2 | null;
  aim: Vec2 | null;
  /** The small side map: tighter, smaller marks and no heading. */
  compact?: boolean;
}

/** Where a point of the hole lands on a plan: screen x and y. */
export type PlanMap = (p: Vec2) => [number, number];

/** The whole hole from above, tee at the bottom. Returns where it put the hole's points. */
export function drawPlan(
  ctx: CanvasRenderingContext2D,
  h: GolfHole,
  w: number,
  hh: number,
  o: PlanOpts,
): PlanMap {
  const col = mapColors(h);
  ctx.fillStyle = col.out;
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
  const small = !!o.compact;
  const pad = small ? 5 : 14;
  const k = Math.min((w - pad * 2) / (maxX - minX), (hh - pad * 2) / (maxY - minY));
  const ox = w / 2 - ((minX + maxX) / 2) * k;
  const oy = hh / 2 - ((minY + maxY) / 2) * k;
  const X = (p: Vec2) => ox + rx(p) * k;
  // Screen y grows down; the hole runs from the tee at the bottom.
  const Y = (p: Vec2) => hh - (oy + ry(p) * k);
  const band = (
    from: number,
    to: number,
    half: (s: number) => number,
    color: string,
    mid = (_s: number) => 0,
  ) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    const left: Vec2[] = [];
    const right: Vec2[] = [];
    for (let s = from; s <= to; s += 4) {
      left.push(offsetAt(h, s, mid(s) + half(s)));
      right.push(offsetAt(h, s, mid(s) - half(s)));
    }
    [...left, ...right.reverse()].forEach((p, i) =>
      i ? ctx.lineTo(X(p), Y(p)) : ctx.moveTo(X(p), Y(p)),
    );
    ctx.closePath();
    ctx.fill();
  };
  /** The fairway: its pieces, wandering and pinching, and the island a split one goes round. */
  const fairway = () => {
    const half = (s: number) => fairwayHalfAt(h, s);
    const mid = (s: number) => fairwayMidAt(h, s);
    const cuts = [h.fairwayFrom, ...(h.fairway?.gaps ?? []).flat(), h.length];
    for (let i = 0; i < cuts.length; i += 2)
      if (cuts[i + 1] > cuts[i]) band(cuts[i], cuts[i + 1], half, col.fairway, mid);
    const split = h.fairway?.split;
    if (split) band(split.from, split.to, (s) => splitAt(h, s), col.rough, mid);
  };
  const ellipse = (p: Patch, color: string, grow = 0) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    patchPts(p, 0, p.course ? 160 : p.shape ? 48 : 28, grow).forEach(([x, y], i) =>
      i ? ctx.lineTo(X({ x, y }), Y({ x, y })) : ctx.moveTo(X({ x, y }), Y({ x, y })),
    );
    ctx.closePath();
    ctx.fill();
  };
  const sea = h.sea;
  if (h.terrain.wall) {
    // Canyon walls round the boundary.
    band(-30, h.length + 50, () => h.corridor + 14, shade(col.rock, -0.1));
    band(-26, h.length + 46, () => h.corridor + 5, col.rock);
  }
  if (h.decks) {
    // Islands or roofs over the drop: the sky's blue, or the street.
    ctx.fillStyle = h.feature === "skyIslands" ? "#bfe3fb" : col.out;
    ctx.fillRect(0, 0, w, hh);
    const decks = new Path2D();
    for (const d of h.decks) {
      if (!d.play) continue;
      const c = Math.cos(d.rot);
      const sn = Math.sin(d.rot);
      const n = 24;
      const ring: Vec2[] = [];
      for (let k = 0; k <= n; k++) {
        const u = -d.hl + (2 * d.hl * k) / n;
        const v = Math.max(0.4, deckHalf(d, u * 0.999));
        ring.push({ x: d.x + u * c - v * sn, y: d.y + u * sn + v * c });
      }
      for (let k = n; k >= 0; k--) {
        const u = -d.hl + (2 * d.hl * k) / n;
        const v = -Math.max(0.4, deckHalf(d, u * 0.999));
        ring.push({ x: d.x + u * c - v * sn, y: d.y + u * sn + v * c });
      }
      ring.forEach((p, i) => (i ? decks.lineTo(X(p), Y(p)) : decks.moveTo(X(p), Y(p))));
      decks.closePath();
    }
    ctx.fillStyle = islesOf(h) ? shade(col.rock, 0.1) : shade(col.rock, -0.2);
    ctx.save();
    ctx.translate(0, 2);
    ctx.fill(decks);
    ctx.restore();
    ctx.fillStyle = col.rough;
    ctx.fill(decks);
    ctx.save();
    ctx.clip(decks);
    fairway();
    ctx.restore();
  } else if (h.oases) {
    // Sand right across, grass only on the oases.
    band(-18, h.length + 38, () => h.corridor, col.sand);
    for (const o of h.oases) {
      ellipse(o, col.rough);
      ellipse({ ...o, rx: o.rx * OASIS_MOWN, ry: o.ry * OASIS_MOWN }, col.fairway);
    }
  } else {
    band(-18, h.length + 38, () => h.corridor, col.rough);
    const hill = h.terrain.forms.find((f) => f.spiral);
    if (hill) {
      // A spiral hill, paler the higher it is.
      for (const [r, by] of [
        [hill.r + hill.w + 9, 0.05],
        [hill.r * 0.72, 0.11],
        [(hill.spiral?.top ?? 0) + 5, 0.17],
      ])
        ellipse({ x: hill.x, y: hill.y, rx: r, ry: r, rot: 0 }, shade(col.rough, by));
    }
    fairway();
    for (const t of h.trails ?? []) {
      ctx.strokeStyle = col.fairway;
      ctx.lineCap = "round";
      ctx.lineWidth = t.half * 2 * k;
      ctx.beginPath();
      ctx.moveTo(X(t.a), Y(t.a));
      ctx.lineTo(X(t.b) + 0.01, Y(t.b));
      ctx.stroke();
    }
  }
  for (const side of [1, -1] as const) {
    if (!seaOn(sea, side)) continue;
    // From a line along the shore out to the map's edge on that side (the
    // map has the hole running up it, so the sea's side is left or right).
    const out = side > 0 ? -w : 2 * w;
    const toEdge = (back: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      let first: [number, number] | null = null;
      let last: [number, number] = [0, 0];
      for (let s = -60; s <= h.length + 80; s += 4) {
        const p = offsetAt(h, s, side * (shoreAt(h, s, side) - back));
        last = [X(p), Y(p)];
        if (!first) {
          first = last;
          ctx.moveTo(last[0], 2 * hh);
          ctx.lineTo(...last);
        } else ctx.lineTo(...last);
      }
      ctx.lineTo(last[0], -hh);
      ctx.lineTo(out, -hh);
      ctx.lineTo(out, 2 * hh);
      ctx.closePath();
      ctx.fill();
    };
    toEdge(BLUFF, shade(col.sand, -0.05));
    toEdge(0, col.water);
  }
  for (const s of h.sand) ellipse(s, col.sand);
  for (const wt of h.water) {
    ellipse(wt, col.water);
    if (wt.isle) ellipse(wt.isle, col.rough);
  }
  for (const o of h.rocks ?? []) {
    // From above: its widest, with a paler top.
    for (const [up, color, grow] of [
      [0.2, shade(col.rock, -0.3), 1],
      [0.6, shade(col.rock, 0.1), 0.72],
    ] as const) {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let k = 0; k < 24; k++) {
        const t = (k / 24) * Math.PI * 2;
        const r = Math.max(rockEdge(o, t, up * o.high), rockEdge(o, t, 0.77 * o.high)) * grow;
        const q = { x: o.x + Math.cos(t + o.rot) * r, y: o.y + Math.sin(t + o.rot) * r };
        ctx.lineTo(X(q), Y(q));
      }
      ctx.fill();
    }
  }
  for (const arch of h.arches ?? []) {
    // The arch from above: rock from end to end, its span a little paler over the way through.
    const { x, y, rot: way, thick } = arch;
    const [left, right] = [archAt(arch, 0), archAt(arch, Math.PI)];
    const slab = (from: number, to: number, deep: number, color: string) => {
      ctx.strokeStyle = color;
      ctx.lineCap = "butt";
      ctx.lineWidth = Math.max(small ? 2.5 : 4, deep * k);
      const at = (u: number) => ({ x: x - Math.sin(way) * u, y: y + Math.cos(way) * u });
      ctx.beginPath();
      ctx.moveTo(X(at(from)), Y(at(from)));
      ctx.lineTo(X(at(to)), Y(at(to)));
      ctx.stroke();
    };
    slab(-right.out, left.out, thick + 1.5, shade(col.rock, -0.3));
    slab(-right.open, left.open, thick * 0.6, shade(col.rock, 0.25));
  }
  ellipse(h.green, col.fringe, Math.max(FRINGE, 1 / k));
  ellipse(h.green, col.green);
  for (const t of h.trees) {
    ctx.fillStyle = col.leaves[t.v % col.leaves.length];
    ctx.beginPath();
    ctx.arc(X(t), Y(t), Math.max(2, t.s * 0.75 * k), 0, Math.PI * 2);
    ctx.fill();
  }
  /** A line that reads on snow and sand as well as on grass: a soft dark edge under it. */
  const stroke = (color: string, width: number) => {
    ctx.strokeStyle = "rgba(15,23,42,0.45)";
    ctx.lineWidth = width + 1.5;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  };
  // Tee and the shots so far.
  const tee = small ? 3 : 4;
  ctx.fillStyle = col.fairway;
  ctx.fillRect(X(h.tee) - tee, Y(h.tee) - tee, tee * 2, tee * 2);
  const path = [...(o.trail ?? []), ...(o.ball ? [o.ball] : [])];
  if (path.length > 1) {
    ctx.setLineDash(small ? [2, 2] : [3, 3]);
    ctx.beginPath();
    path.forEach((p, i) => (i ? ctx.lineTo(X(p), Y(p)) : ctx.moveTo(X(p), Y(p))));
    stroke("rgba(255,255,255,0.9)", small ? 1.2 : 1.5);
    ctx.setLineDash([]);
  }
  if (o.aim && o.ball) {
    ctx.beginPath();
    ctx.moveTo(X(o.ball), Y(o.ball));
    ctx.lineTo(X(o.aim), Y(o.aim));
    stroke("rgb(253,224,71)", 1.5);
    ctx.beginPath();
    ctx.arc(X(o.aim), Y(o.aim), small ? 3 : 4, 0, Math.PI * 2);
    stroke("rgb(253,224,71)", 1.5);
  }
  // The flag.
  const pole = small ? 9 : 12;
  ctx.beginPath();
  ctx.moveTo(X(h.pin), Y(h.pin));
  ctx.lineTo(X(h.pin), Y(h.pin) - pole);
  stroke("#fff", 1.5);
  ctx.fillStyle = THEMES[h.theme].flag;
  ctx.beginPath();
  ctx.moveTo(X(h.pin), Y(h.pin) - pole);
  ctx.lineTo(X(h.pin) + pole * 0.65, Y(h.pin) - pole * 0.75);
  ctx.lineTo(X(h.pin), Y(h.pin) - pole * 0.5);
  ctx.fill();
  if (o.ball) {
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = "#111";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(X(o.ball), Y(o.ball), small ? 3 : 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  const map: PlanMap = (p) => [X(p), Y(p)];
  if (small) return map;
  // Distance.
  const label = `Par ${h.par} · ${Math.round(h.length)} m`;
  ctx.font = "700 12px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.lineJoin = "round";
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(15,23,42,0.6)";
  ctx.strokeText(label, 10, 18);
  ctx.fillStyle = "#fff";
  ctx.fillText(label, 10, 18);
  return map;
}
