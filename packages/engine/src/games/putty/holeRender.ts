// Draws the daily hole from behind the player: the corridor of rough, the
// mown fairway, sand, water, the pitched green with its 1 m ring, trees, the
// boundary stakes and the flag, then whatever is in the air. Also the map.

import { drawTargetMarker, groundShadow } from "./draw3d.js";
import {
  BLUFF,
  FRINGE,
  type GolfHole,
  HOLE_RADIUS,
  OASIS_MOWN,
  type Patch,
  type Vec2,
  deckHalf,
  fairwayHalfAt,
  groundAt,
  groundZ,
  inPatch,
  islesOf,
  pointAlong,
  seaOn,
  shoreAt,
} from "./hole.js";
import { type Holiday, drawHolidayMarker, drawHolidayOverlay } from "./holiday.js";
import { type ItemId, type ShotResult, frameAt, sticks } from "./items.js";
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
import { type Mat3, apply } from "./spin3d.js";
import {
  drawArrow,
  drawBag,
  drawBaseball,
  drawBoomerang,
  drawCroquetBall,
  drawDisc,
  drawFootball3d,
  drawGolfBall,
  drawJavelin,
  drawLacrosseBall,
  drawPlane,
  drawPuck,
  drawSoccerBall,
  drawSoftball,
  drawTennisBall,
} from "./sprites.js";
import { SUN, groundColors, terrainItems } from "./terrainRender.js";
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
  /** A ball's 3D turn (the softball), so its seams roll over the turf the way it moves. */
  orient?: Mat3;
  /** An arrow stuck in the ground. */
  stuck: boolean;
  /** Picked and waiting at our feet: drawn close up, at `HELD_SCALE`. */
  held?: boolean;
  /** Recent path through the air, oldest first: drawn as a fading streak. */
  tracer?: V3[];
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
  /** Where the next shot is from. */
  spot: Vec2;
  /** Where the shot is aimed: a ring on the ground. */
  aim: { to: Vec2; r: number; strong: boolean } | null;
  /** A straight guide along the ground (croquet). */
  guide: { from: Vec2; angle: number; length: number } | null;
  /** Spots played from so far. */
  trail: Vec2[];
  /** The day's holiday dressing, if any. */
  holiday?: Holiday | null;
}

/**
 * How each item looks in the world: its colour (for its dot on the map and
 * its tracer), its true size (radius, or half its length, in metres), how
 * far the middle of its sprite sits above the ground at rest and how wide
 * its contact shadow is (both in sprite radii).
 */
const LOOK: Record<ItemId, { color: string; size: number; lift: number; shadow: number }> = {
  driver: { color: "#ffffff", size: 0.021, lift: 0.9, shadow: 0.8 },
  softball: { color: "#e6f24a", size: 0.048, lift: 0.9, shadow: 0.8 },
  baseball: { color: "#f8f6ef", size: 0.037, lift: 0.9, shadow: 0.8 },
  tennis: { color: "#dcf03a", size: 0.034, lift: 0.9, shadow: 0.8 },
  frisbee: { color: "#f97316", size: 0.137, lift: 0.22, shadow: 1.05 },
  football: { color: "#8b4a26", size: 0.14, lift: 0.6, shadow: 0.95 },
  soccer: { color: "#ffffff", size: 0.11, lift: 0.9, shadow: 0.8 },
  bow: { color: "#d4a24c", size: 0.4, lift: 0, shadow: 0 },
  javelin: { color: "#cbd5e1", size: 1.3, lift: 0, shadow: 0 },
  cornhole: { color: "#dc2626", size: 0.076, lift: 0.4, shadow: 1 },
  croquet: { color: "#2563eb", size: 0.046, lift: 0.9, shadow: 0.8 },
  lacrosse: { color: "#f97316", size: 0.032, lift: 0.9, shadow: 0.8 },
  boomerang: { color: "#d39a5c", size: 0.2, lift: 0.15, shadow: 1.05 },
  puck: { color: "#111111", size: 0.038, lift: 0.2, shadow: 1.05 },
  plane: { color: "#ffffff", size: 0.12, lift: 0.3, shadow: 0.9 },
};

/**
 * Pixels per metre for an item seen close up as it's played (the ball in
 * your hand, the one at your feet): one scale for all, so each looks its
 * true size against the others. Real sizes (radius, or half the length):
 * golf ball 2.1 cm, tennis 3.35, baseball 3.7, softball 4.85 (a 12″
 * fastpitch ball), soccer ball 11, puck 3.8 (3″ across),
 * frisbee 13.7 (a 27 cm disc), football 14 (28 cm long), cornhole bag 7.6
 * (6″ square), croquet ball 4.6.
 */
export const HELD_SCALE = 280;

/** An item's radius close up, in pixels. */
export const heldRadius = (item: ItemId) => HELD_SCALE * LOOK[item].size;

/**
 * Everything but the golf ball (kept just big enough to follow) and the
 * arrow and javelin (drawn as shafts): their smallest drawn size follows
 * their true size, so they stay in proportion however far away they are.
 */
const TRUE_SIZE: ReadonlySet<ItemId> = new Set(
  (Object.keys(LOOK) as ItemId[]).filter((i) => i !== "driver" && i !== "bow" && i !== "javelin"),
);

/**
 * An item's smallest drawn size against a 3 cm ball's (a little under a
 * tennis ball, a little over a golf ball): a soccer ball about 2.8×, a
 * frisbee about 3×, a boomerang about 4.5×.
 */
const trueScale = (size: number) => Math.min(5, Math.max(0.8, (size / 0.03) ** 0.8));

const css = (c: number[]) => `rgb(${c.map(Math.round).join(",")})`;
const fairColor = (t: Theme) => css(groundColors(t).fairway);
const roughColor = (t: Theme) => css(groundColors(t).rough);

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

const BOWL_N = 28;
/** A bunker's rings, rim to floor, and how steep its wall is between each. */
const BOWL: [number, number][] = [
  [1, 1.3],
  [0.84, 0.8],
  [0.64, 0.4],
  [0.42, 0],
];
/**
 * A bunker as a hollow: rings stepping in from the rim, each piece of wall
 * lit by the ground's sun, so the wall facing it is bright and the wall the
 * rim shades is dark, round a flat floor. Pieces as [outline, fill].
 */
function bowlOf(sp: Patch, z: (x: number, y: number) => number, sand: string): [V3[], string][] {
  const rings = BOWL.map(([t]) => patchPts({ ...sp, rx: sp.rx * t, ry: sp.ry * t }, z, BOWL_N));
  const out: [V3[], string][] = [[rings[0], sand]];
  for (let r = 0; r + 1 < rings.length; r++) {
    const k = BOWL[r][1];
    for (let j = 0; j < BOWL_N; j++) {
      const a = rings[r][j];
      const b = rings[r][(j + 1) % BOWL_N];
      // The wall's inward normal: down the slope towards the middle, and up.
      const mx = (a[0] + b[0]) / 2 - sp.x;
      const my = (a[1] + b[1]) / 2 - sp.y;
      const m = Math.hypot(mx, my) || 1;
      const n = Math.hypot(k, 1);
      const lit = (((-k * mx) / m) * SUN[0] + ((-k * my) / m) * SUN[1] + SUN[2]) / n;
      const amt = Math.max(-0.32, Math.min(0.2, (lit - SUN[2]) * 1.4));
      out.push([
        [a, b, rings[r + 1][(j + 1) % BOWL_N], rings[r + 1][j]],
        shade(sand, amt - 0.04 * r),
      ]);
    }
  }
  out.push([rings[rings.length - 1], shade(sand, -0.1)]);
  return out;
}

/**
 * Shapes on the ground that never change for a hole (the green and its
 * shading, bunkers, ponds, the tee), worked out once rather than every frame.
 */
const shapes = new WeakMap<GolfHole, Map<string, unknown>>();
function once<T>(h: GolfHole, key: string, make: () => T): T {
  let m = shapes.get(h);
  if (!m) {
    m = new Map();
    shapes.set(h, m);
  }
  if (!m.has(key)) m.set(key, make());
  return m.get(key) as T;
}

const offsetAt = (h: GolfHole, s: number, d: number): Vec2 => {
  const { p, a } = pointAlong(h, s);
  return { x: p.x - Math.sin(a) * d, y: p.y + Math.cos(a) * d };
};

/** The whole scene. */
export function drawHole(
  ctx: CanvasRenderingContext2D,
  h: GolfHole,
  P: Projector,
  st: HoleScene,
): void {
  const theme = THEMES[h.theme];
  drawBackdrop(ctx, P, lookOf(h));
  const items: Item[] = terrainItems(ctx, P, h);
  /**
   * Flat patches on the ground. Each sorts by its nearest point so the grass
   * under it goes first; anything resting on one must then draw after it, even
   * when the patch runs right up to (or behind) the camera.
   */
  const patches: { inside: (x: number, y: number) => boolean; depth: number }[] = [];
  const onGround = (pts: V3[], draw: () => void, inside?: (x: number, y: number) => boolean) => {
    let near = Number.POSITIVE_INFINITY;
    let far = Number.NEGATIVE_INFINITY;
    for (const p of pts) {
      const d = P.toCam(p)[2];
      near = Math.min(near, d);
      far = Math.max(far, d);
    }
    if (far < 0.08) return;
    items.push({ depth: near - 0.01, draw });
    if (inside) patches.push({ inside, depth: near - 0.01 });
  };
  /** Put something standing at (x, y) above any patch it stands on. */
  const above = (it: Item, x: number, y: number): Item => {
    for (const p of patches) if (p.inside(x, y)) it.depth = Math.min(it.depth, p.depth - 0.001);
    return it;
  };
  const drape = (lift: number) => (x: number, y: number) => groundZ(h, x, y) + lift;
  const fair = fairColor(theme);

  // Tee box: a squared-off strip of short grass.
  const tee = once(h, "tee", () =>
    [
      [h.tee.x - 4, h.tee.y - 4],
      [h.tee.x + 4, h.tee.y - 4],
      [h.tee.x + 4, h.tee.y + 6],
      [h.tee.x - 4, h.tee.y + 6],
    ].map(([x, y]) => [x, y, groundZ(h, x, y) + 0.03] as V3),
  );
  const drawTee = () => fillPoly(ctx, P, tee, shade(fair, 0.06));
  onGround(
    tee,
    drawTee,
    (x, y) => Math.abs(x - h.tee.x) <= 4.5 && y >= h.tee.y - 4.5 && y <= h.tee.y + 6.5,
  );

  h.sand.forEach((sp, i) => {
    const lip = once(h, `lip${i}`, () => patchPts(sp, drape(0.05), BOWL_N, 0.6));
    const bowl = once(h, `bowl${i}`, () => bowlOf(sp, drape(0.04), theme.sand));
    onGround(
      lip,
      () => {
        fillPoly(ctx, P, lip, shade(theme.sand, -0.2));
        for (const [pts, fill] of bowl) fillPoly(ctx, P, pts, fill, fill, 0.8);
      },
      (x, y) => inPatch(sp, x, y, 1),
    );
  });
  /** Each pond's drawing, so an oasis can draw its pool again over itself. */
  const ponds: (() => void)[] = [];
  h.water.forEach((w, i) => {
    const wz = w.z ?? 0;
    const shore = once(h, `shore${i}`, () => patchPts(w, drape(0.05), 40, 1.4));
    const surface = once(h, `water${i}`, () => patchPts(w, wz, 40));
    const draw = () => {
      const lava = h.liquid === "lava";
      if (h.liquid === "crevasse") {
        // A crack in the ice: a snowy lip, blue walls, and dark at the bottom.
        fillPoly(ctx, P, shore, "#ffffff");
        fillPoly(ctx, P, surface, theme.waterHi);
        fillPoly(
          ctx,
          P,
          once(h, `crack${i}`, () => patchPts({ ...w, rx: w.rx * 0.92, ry: w.ry * 0.55 }, wz, 40)),
          theme.water,
        );
        fillPoly(
          ctx,
          P,
          once(h, `deep${i}`, () => patchPts({ ...w, rx: w.rx * 0.8, ry: w.ry * 0.2 }, wz, 40)),
          shade(theme.water, -0.5),
        );
        return;
      }
      fillPoly(ctx, P, shore, lava ? "#241b18" : shade(theme.sand, -0.1));
      fillPoly(ctx, P, surface, theme.water);
      if (lava) {
        // A glowing rim where the crust breaks, pulsing slowly.
        ctx.save();
        ctx.strokeStyle = theme.waterHi;
        ctx.globalAlpha = 0.35 + 0.25 * Math.sin(st.now * 1.7 + i);
        ctx.lineWidth = Math.max(1, P.view.focal * 0.004);
        if (tracePoly(ctx, P, surface)) ctx.stroke();
        ctx.restore();
      }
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
          wz + 0.01,
        ]);
        tracePolyline(ctx, P, pts);
        ctx.stroke();
      }
      ctx.restore();
      const isle = w.isle;
      if (isle) {
        // The island: a sandy bank, its grass, and the green on it, all
        // drawn with the water so the water can't cover them.
        fillPoly(
          ctx,
          P,
          once(h, `isleBank${i}`, () => patchPts(isle, drape(0.03), 40, 1.2)),
          shade(theme.sand, -0.12),
        );
        fillPoly(
          ctx,
          P,
          once(h, `isle${i}`, () => patchPts(isle, drape(0.04), 40)),
          roughColor(theme),
        );
        drawGreen(ctx, P, h, theme);
      }
    };
    ponds.push(draw);
    onGround(shore, draw, (x, y) => inPatch(w, x, y, 2));
  });
  const g = h.green;
  // Oases in the dunes: a soft sandy edge, rough, and mown grass in the
  // middle, with whatever sits on them drawn again on top.
  h.oases?.forEach((o, i) => {
    const edge = once(h, `oasisEdge${i}`, () => patchPts(o, drape(0.02), 40, 1.6));
    const grass = once(h, `oasis${i}`, () => patchPts(o, drape(0.03), 40));
    const mown = once(h, `oasisMown${i}`, () =>
      patchPts({ ...o, rx: o.rx * OASIS_MOWN, ry: o.ry * OASIS_MOWN }, drape(0.035), 40),
    );
    const onIt = h.water.map((w, k) => (inPatch(o, w.x, w.y, 2) ? k : -1)).filter((k) => k >= 0);
    const holdsGreen = inPatch(o, g.x, g.y);
    const holdsTee = inPatch(o, h.tee.x, h.tee.y);
    onGround(
      edge,
      () => {
        fillPoly(ctx, P, edge, mix(theme.sand, roughColor(theme), 0.35));
        fillPoly(ctx, P, grass, roughColor(theme));
        fillPoly(ctx, P, mown, fair);
        for (const k of onIt) ponds[k]();
        if (holdsTee) drawTee();
        if (holdsGreen) drawGreen(ctx, P, h, theme);
      },
      (x, y) => inPatch(o, x, y, 1.6),
    );
  });
  if (!h.water.some((w) => w.isle))
    onGround(
      once(h, "greenEdge", () => patchPts(g, drape(0.02), 24, FRINGE)),
      () => drawGreen(ctx, P, h, theme),
      (x, y) => inPatch(g, x, y, FRINGE + 0.5),
    );

  surf(ctx, P, h, st.now, items);
  lavaSmoke(ctx, P, h, st.now, items);
  // Objects, far to near, among the ground.
  for (const d of h.decor) {
    const it = decorItem(ctx, P, d, theme, st.now, h.wind.speed);
    if (it) items.push(it);
  }
  for (const t of h.trees) {
    const it = decorItem(ctx, P, t, theme, st.now, h.wind.speed);
    if (!it) continue;
    // (Over an oasis it stands on.)
    if (h.oases) above(it, t.x, t.y);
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
  // (Decks have no boundary: off them is the drop.)
  if (!h.decks) stakes(ctx, P, h, items);
  // Tee markers: a pair of balls at the front of the tee box.
  for (const dx of [-3.4, 3.4]) {
    const x = h.tee.x + dx;
    const y = h.tee.y + 5.5;
    const z = groundZ(h, x, y);
    const marker: Item = {
      depth: depthOf(P, x, y, z),
      draw: () => {
        const c = P.project([x, y, z + 0.12]);
        if (!c) return;
        const r = Math.max(2, (P.view.focal / c[2]) * 0.12);
        groundShadow(ctx, P, x, y, 0.1, 0, z);
        const foot = st.holiday && P.project([x, y, z]);
        if (st.holiday && foot) drawHolidayMarker(ctx, st.holiday, foot[0], foot[1], r * 1.6);
        else drawCroquetBall(ctx, c[0], c[1], r, theme.flag);
      },
    };
    items.push(above(marker, x, y));
  }
  const flagTheme = st.holiday ? { ...theme, flag: st.holiday.flag } : theme;
  items.push(above(flagItem(ctx, P, h, flagTheme, st.now), h.pin.x, h.pin.y));
  if (st.obj) items.push(above(objItem(ctx, P, h, st.obj), st.obj.x, st.obj.y));
  items.sort((a, b) => b.depth - a.depth);
  for (const it of items) it.draw();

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

  const pinDist = Math.hypot(h.pin.x - P.cam.x, h.pin.y - P.cam.y);
  if (pinDist > 40)
    drawTargetMarker(
      ctx,
      P,
      h.pin.x,
      h.pin.y,
      groundZ(h, h.pin.x, h.pin.y) + 2.6,
      // From the item wherever it is, so it counts down as a shot flies in.
      Math.hypot(h.pin.x - (st.obj ?? st.spot).x, h.pin.y - (st.obj ?? st.spot).y),
      theme.flag,
      st.obj ? (P.project([st.obj.x, st.obj.y, st.obj.z])?.slice(0, 2) as [number, number]) : null,
    );
  drawWeatherOverlay(ctx, P, lookOf(h), st.now);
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

/** The hole's look for the backdrop: its park, its weather, and which way the sea lies. */
const lookOf = (h: GolfHole) =>
  once(h, "look", () => ({
    seed: h.seed,
    theme: h.theme,
    weather: h.weather,
    ahead: Math.atan2(h.pin.y - h.tee.y, h.pin.x - h.tee.x),
    sea: !h.sea
      ? undefined
      : h.sea.side === 0
        ? ("all" as const)
        : Math.atan2(h.pin.y - h.tee.y, h.pin.x - h.tee.x) + (h.sea.side * Math.PI) / 2,
  }));

/** Surf running up the shore: short stretches, each sorted on its own among the ground. */
function surf(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  h: GolfHole,
  now: number,
  items: Item[],
) {
  const sea = h.sea;
  if (!sea) return;
  for (const side of [1, -1] as const) {
    if (seaOn(sea, side)) surfSide(ctx, P, h, sea.z, side, now, items);
  }
}

function surfSide(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  h: GolfHole,
  z: number,
  side: 1 | -1,
  now: number,
  items: Item[],
) {
  const STEP = 8;
  for (let s = -40; s < h.length + 80; s += STEP) {
    const a = offsetAt(h, s, side * shoreAt(h, s, side));
    if (Math.hypot(a.x - P.cam.x, a.y - P.cam.y) > 420) continue;
    const depth = depthOf(P, a.x, a.y, z);
    if (depth < 0.5) continue;
    items.push({
      depth: depth + 0.5,
      draw: () => {
        ctx.save();
        ctx.lineCap = "round";
        for (const [k, out] of [
          [0, 0.6],
          [1, 2.2],
        ] as const) {
          const wave = 0.5 + 0.5 * Math.sin(now * 1.3 + s * 0.09 + k * 2.1);
          const pts: V3[] = [];
          for (let u = 0; u <= STEP; u += 2) {
            const p = offsetAt(
              h,
              s + u,
              side * (shoreAt(h, s + u, side) + out + wave * (k ? 1.6 : 0.4)),
            );
            pts.push([p.x, p.y, z + 0.02]);
          }
          ctx.strokeStyle = `rgba(255,255,255,${k ? 0.25 + 0.3 * wave : 0.75})`;
          ctx.lineWidth = Math.max(1, (P.view.focal * (k ? 0.35 : 0.5)) / depth);
          tracePolyline(ctx, P, pts);
          ctx.stroke();
        }
        ctx.restore();
      },
    });
  }
}

/** Smoke curling up off lava: a few puffs over each pool, rising and fading. */
function lavaSmoke(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  h: GolfHole,
  now: number,
  items: Item[],
) {
  if (h.liquid !== "lava") return;
  h.water.forEach((w, i) => {
    for (let k = 0; k < 4; k++) {
      const u = (((now / 5 + k / 4 + i * 0.37) % 1) + 1) % 1;
      const ang = k * 2.4 + i;
      const r0 = 0.45 * Math.min(w.rx, w.ry);
      const x = w.x + Math.cos(ang) * r0 * Math.cos(w.rot) - Math.sin(ang) * r0 * Math.sin(w.rot);
      const y = w.y + Math.cos(ang) * r0 * Math.sin(w.rot) + Math.sin(ang) * r0 * Math.cos(w.rot);
      const z = (w.z ?? 0) + 1 + u * 14;
      const c = P.project([x + u * 3, y, z]);
      if (!c || c[2] > 500) continue;
      items.push({
        depth: c[2],
        draw: () => {
          const rad = (P.view.focal * (1.2 + u * 4)) / c[2];
          ctx.fillStyle = `rgba(90,80,80,${0.32 * (1 - u)})`;
          ctx.beginPath();
          ctx.arc(c[0], c[1], rad, 0, Math.PI * 2);
          ctx.fill();
        },
      });
    }
  });
}

/** Width of a mowing stripe on the green, metres. */
const GREEN_STRIPE = 2.2;

/**
 * The green's shading: mowing stripes running across the line of play, light
 * and dark with crisp edges, each cut into short pieces along its length that
 * follow the slope and take its light, so the contours read without tiling.
 * Worked out once per detail level.
 */
function greenQuads(h: GolfHole, theme: Theme, step: number): { pts: V3[]; color: string }[] {
  return once(h, `greenQuads${step}`, () => {
    const g = h.green;
    const zAt = (x: number, y: number) => groundZ(h, x, y) + 0.012;
    const R = Math.max(g.rx, g.ry) + 0.5;
    // Stripes cross the way the hole comes into the green.
    const a = pointAlong(h, h.length).a;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const at = (t: number, n: number): V3 => {
      const x = g.x + t * ca - n * sa;
      const y = g.y + t * sa + n * ca;
      return [x, y, zAt(x, y)];
    };
    const inside = (t: number, n: number, pad: number) => {
      const x = t * ca - n * sa;
      const y = t * sa + n * ca;
      const u = x * Math.cos(g.rot) + y * Math.sin(g.rot);
      const v = -x * Math.sin(g.rot) + y * Math.cos(g.rot);
      return (u / (g.rx + pad)) ** 2 + (v / (g.ry + pad)) ** 2 <= 1;
    };
    const out: { pts: V3[]; color: string }[] = [];
    const t0 = -Math.ceil(R / GREEN_STRIPE) * GREEN_STRIPE;
    for (let k = 0, t = t0; t < R; k++, t += GREEN_STRIPE) {
      const stripe = k % 2 ? -0.05 : 0.06;
      for (let n = -R; n < R; n += step) {
        const tm = t + GREEN_STRIPE / 2;
        const nm = n + step / 2;
        if (!inside(tm, nm, GREEN_STRIPE + step)) continue;
        const pts = [
          at(t, n),
          at(t, n + step),
          at(t + GREEN_STRIPE, n + step),
          at(t + GREEN_STRIPE, n),
        ];
        const c = at(tm, nm);
        const [, gx, gy] = groundAt(h, c[0], c[1]);
        // Lit when facing the sun (from the upper left).
        const light = (gx * 0.45 + gy * 0.35) * 4;
        const amt = Math.max(-0.1, Math.min(0.1, light)) + stripe;
        out.push({ pts, color: shade(theme.felt, Math.round(amt * 50) / 50) });
      }
    }
    return out;
  });
}

/** The green: fringe, putting surface shaded by its slopes, the cup and the 1 m ring. */
function drawGreen(ctx: CanvasRenderingContext2D, P: Projector, h: GolfHole, theme: Theme) {
  const g = h.green;
  const zAt = (x: number, y: number) => groundZ(h, x, y) + 0.012;
  fillPoly(
    ctx,
    P,
    once(h, "fringe", () => patchPts(g, zAt, 48, FRINGE)),
    mix(theme.felt, fairColor(theme), 0.45),
  );
  if (
    !tracePoly(
      ctx,
      P,
      once(h, "green", () => patchPts(g, zAt, 56)),
    )
  )
    return;
  ctx.save();
  ctx.fillStyle = theme.felt;
  ctx.fill();
  ctx.clip();
  const far = depthOf(P, g.x, g.y);
  for (const q of greenQuads(h, theme, far > 120 ? 3 : far > 50 ? 2 : 1.25))
    fillPoly(ctx, P, q.pts, q.color);
  ctx.restore();
  // The ring that counts as holed, and the cup.
  const pz = groundZ(h, h.pin.x, h.pin.y);
  const pin = (r: number, dx = 0) => ({ x: h.pin.x + dx, y: h.pin.y + dx, rx: r, ry: r, rot: 0 });
  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.85)";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 4]);
  if (
    tracePoly(
      ctx,
      P,
      once(h, "ring", () => patchPts(pin(HOLE_RADIUS), (x, y) => zAt(x, y) + 0.004, 36)),
    )
  )
    ctx.stroke();
  ctx.restore();
  // The cup: a white liner round a dark hole.
  fillPoly(
    ctx,
    P,
    once(h, "cupRim", () => patchPts(pin(0.075), pz + 0.016, 20)),
    "#e2e8f0",
  );
  fillPoly(
    ctx,
    P,
    once(h, "cup", () => patchPts(pin(0.06, -0.008), pz + 0.017, 20)),
    "#101a12",
  );
}

/** White stakes along the boundary every so often. */
function stakes(ctx: CanvasRenderingContext2D, P: Projector, h: GolfHole, items: Item[]) {
  for (let s = 0; s < h.length + 30; s += 30) {
    for (const side of [-1, 1] as const) {
      if (seaOn(h.sea, side)) continue;
      const p = offsetAt(h, s, side * h.corridor);
      const gz = groundZ(h, p.x, p.y);
      const base = P.project([p.x, p.y, gz]);
      if (!base || base[2] > 180) continue;
      const top = P.project([p.x, p.y, gz + 0.9]);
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
      const lw = Math.max(1, (P.view.focal * 0.025) / b[2]);
      // The stick's shadow on the green, away from the sun.
      const sh = P.project([h.pin.x + 1.25, h.pin.y + 0.95, z + 0.015]);
      if (sh) {
        ctx.strokeStyle = "rgba(0,0,0,0.16)";
        ctx.lineWidth = lw;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(b[0], b[1]);
        ctx.lineTo(sh[0], sh[1]);
        ctx.stroke();
      }
      // A round stick: a shaded edge under a bright face.
      ctx.lineCap = "butt";
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(b[0], b[1]);
      ctx.lineTo(t[0], t[1]);
      ctx.stroke();
      if (lw > 1.6) {
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = lw * 0.5;
        ctx.beginPath();
        ctx.moveTo(b[0] - lw * 0.2, b[1]);
        ctx.lineTo(t[0] - lw * 0.2, t[1]);
        ctx.stroke();
      }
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
      const low = pts.map(([x, y, zz], k) => [x, y, zz - 0.36 + (k / 6) * 0.1] as V3);
      // Each fold of the cloth lit or shaded by which way it faces.
      for (let k = 0; k < 6; k++) {
        const face = Math.cos(now * 6 - (k + 0.5) * 0.9) * (k / 6 + 0.15);
        fillPoly(
          ctx,
          P,
          [pts[k], pts[k + 1], low[k + 1], low[k]],
          shade(theme.flag, face > 0 ? face * 0.22 : face * 0.3),
        );
      }
    },
  };
}

/** The item itself: a ball, disc, football, arrow or bag, with its shadow and tracer. */
function objItem(ctx: CanvasRenderingContext2D, P: Projector, h: GolfHole, o: ItemPose): Item {
  const gz = groundZ(h, o.x, o.y);
  const size = LOOK[o.item].size;
  return {
    depth: depthOf(P, o.x, o.y, o.z) - 0.05,
    draw: () => {
      const height = Math.max(0, o.z - gz);
      const c = P.project([o.x, o.y, o.z + (sticks(o.item) ? 0 : size)]);
      if (!c) return;
      const px = P.view.focal / c[2];
      // Never smaller than a few pixels, so it can be followed in the air.
      // 0 on the ground … 1 well up in the air, so nothing snaps as it lands.
      const air = Math.min(1, Math.max(0, (height - 0.05) / 0.6));
      // In the air it's drawn a little larger than life, as on TV, so it
      // can be followed; it eases back to true size as it lands.
      // Balls keep their sizes true to each other even at that size: a
      // soccer ball well over three times a tennis ball's.
      const minR =
        o.item === "driver"
          ? 3.3 + 1.2 * air
          : (3.5 + 3 * air) * (TRUE_SIZE.has(o.item) ? trueScale(size) : 1);
      const r = Math.max(minR, px * size * (1 + 0.6 * air), o.held ? HELD_SCALE * size : 0);
      if (!sticks(o.item)) {
        // On the ground the sprite sits on the turf with a tight contact
        // shadow under it (drawn a little larger than life it would otherwise
        // hover over a shadow of its true size); in the air the shadow falls on
        // the ground below, apart from it.
        const g = P.project([o.x, o.y, gz]);
        if (g) {
          const cx = g[0] + (c[0] - g[0]) * air;
          c[1] = g[1] - r * LOOK[o.item].lift + (c[1] - (g[1] - r * LOOK[o.item].lift)) * air;
          c[0] = cx;
          if (air < 1) {
            ctx.fillStyle = `rgba(0,0,0,${(0.24 * (1 - air)).toFixed(3)})`;
            ctx.beginPath();
            ctx.ellipse(g[0], g[1], r * LOOK[o.item].shadow, r * 0.3, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        if (air > 0) {
          ctx.save();
          ctx.globalAlpha = air;
          groundShadow(ctx, P, o.x, o.y, Math.min(0.2, Math.max(size, 0.05)), height, gz);
          ctx.restore();
        }
      }
      if (o.tracer && o.tracer.length > 1) drawTracer(ctx, P, o.tracer);
      // Heading relative to the view: 0 going straight away from us.
      const rel = o.h - P.cam.yaw;
      // A ball's markings: body → camera space (right, up, forward), the
      // world turn then the view's, so they roll the way the ball moves.
      const m = o.orient;
      const view = m
        ? (q: V3) => {
            const w = apply(m, q);
            return P.toCam([P.cam.x + w[0], P.cam.y + w[1], P.cam.z + w[2]]);
          }
        : undefined;
      ctx.save();
      switch (o.item) {
        case "bow": {
          // A shaft along the direction of travel (or stuck at an angle in the ground).
          const pitch = o.stuck ? 0.9 : o.pitch;
          const dx = Math.cos(o.h) * Math.cos(pitch) * 0.8;
          const dy = Math.sin(o.h) * Math.cos(pitch) * 0.8;
          const dz = Math.sin(pitch) * 0.8;
          const tail = P.project([o.x - dx, o.y - dy, o.z - dz + (o.stuck ? 0.55 : 0)]);
          const head = P.project([o.x, o.y, o.z + (o.stuck ? 0.02 : 0)]);
          if (!tail || !head) break;
          let tx = tail[0];
          let ty = tail[1];
          // Keep it visible far away (and when it flies straight away from us).
          const L = Math.hypot(tx - head[0], ty - head[1]);
          if (L < 26) {
            if (L < 1) {
              tx = head[0] - 3;
              ty = head[1] + 24;
            } else {
              const k = 26 / L;
              tx = head[0] + (tx - head[0]) * k;
              ty = head[1] + (ty - head[1]) * k;
            }
          }
          drawArrow(ctx, tx, ty, head[0], head[1], Math.max(1.6, px * 0.012));
          break;
        }
        case "javelin": {
          // A long shaft along the flight; stuck in at a slant; on the ground lying flat.
          const len = 2.6;
          const pitch = o.stuck ? 0.75 : o.pitch;
          const dx = Math.cos(o.h) * Math.cos(pitch) * len;
          const dy = Math.sin(o.h) * Math.cos(pitch) * len;
          const dz = Math.sin(pitch) * len;
          const lift = o.stuck ? 0 : height > 0.3 ? 0 : 0.04;
          const tail = P.project([o.x - dx, o.y - dy, o.z - dz + lift + (o.stuck ? 1.7 : 0)]);
          const head = P.project([o.x, o.y, o.z + lift + (o.stuck ? 0.05 : 0)]);
          if (!tail || !head) break;
          let tx = tail[0];
          let ty = tail[1];
          const L = Math.hypot(tx - head[0], ty - head[1]);
          if (L < 22) {
            if (L < 1) {
              tx = head[0] - 3;
              ty = head[1] + 20;
            } else {
              const k = 22 / L;
              tx = head[0] + (tx - head[0]) * k;
              ty = head[1] + (ty - head[1]) * k;
            }
          }
          drawJavelin(ctx, tx, ty, head[0], head[1], Math.max(1.6, px * 0.03));
          break;
        }
        case "frisbee": {
          drawDisc(ctx, c[0], c[1], r * 1.1, Math.sin(rel) * 0.5 * air, 0.26 + 0.08 * air, o.spin);
          break;
        }
        case "football": {
          // Nose along its flight in the air (a spiral turns round that);
          // lying on its side once it's down.
          // Down on the grass it lies across the line, laces up, turning
          // nose-first as it takes off.
          const pitch = o.pitch * air;
          const yaw = o.h + (Math.PI / 2) * (1 - air);
          const d: V3 = [
            Math.cos(yaw) * Math.cos(pitch),
            Math.sin(yaw) * Math.cos(pitch),
            Math.sin(pitch),
          ];
          const cam = (w: V3) => P.toCam([P.cam.x + w[0], P.cam.y + w[1], P.cam.z + w[2]]);
          drawFootball3d(
            ctx,
            c[0],
            c[1],
            r,
            cam(d),
            cam([0, 0, 1]),
            o.spin * air - 0.35 * (1 - air),
          );
          break;
        }
        case "cornhole": {
          drawBag(ctx, c[0], c[1], r, o.spin, 0.5 + 0.35 * air);
          break;
        }
        case "soccer":
          drawSoccerBall(ctx, c[0], c[1], r, o.spin, view);
          break;
        case "softball":
          drawSoftball(ctx, c[0], c[1], r, o.spin, view);
          break;
        case "croquet":
          drawCroquetBall(ctx, c[0], c[1], r, LOOK.croquet.color, view);
          break;
        case "baseball":
          drawBaseball(ctx, c[0], c[1], r, o.spin, view);
          break;
        case "tennis":
          drawTennisBall(ctx, c[0], c[1], r, o.spin, view);
          break;
        case "lacrosse":
          drawLacrosseBall(ctx, c[0], c[1], r);
          break;
        case "boomerang":
          drawBoomerang(ctx, c[0], c[1], r * 1.1, o.spin, 0.35 + 0.2 * air);
          break;
        case "puck":
          // A slap shot tips and wobbles in the air; on the ice (grass) it lies flat.
          drawPuck(ctx, c[0], c[1], r * 1.1, 0.42 + 0.4 * air * Math.abs(Math.sin(o.spin * 2)));
          break;
        case "plane":
          drawPlane(ctx, c[0], c[1], r * 1.2, rel, Math.sin(o.spin * 0.7) * 0.4 * air);
          break;
        default:
          drawGolfBall(ctx, c[0], c[1], r, view);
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
  const small = !!o.compact;
  const pad = small ? 5 : 14;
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
  const sea = h.sea;
  if (h.terrain.wall) {
    // Canyon walls round the boundary.
    band(-30, h.length + 50, () => h.corridor + 14, shade(theme.rock, -0.1));
    band(-26, h.length + 46, () => h.corridor + 5, theme.rock);
  }
  if (h.decks) {
    // Islands or roofs over the drop: the sky's blue, or the street.
    ctx.fillStyle = h.feature === "skyIslands" ? "#bfe3fb" : shade(theme.ground, -0.15);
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
    ctx.fillStyle = islesOf(h) ? shade(theme.rock, 0.1) : shade(theme.rock, -0.2);
    ctx.save();
    ctx.translate(0, 2);
    ctx.fill(decks);
    ctx.restore();
    ctx.fillStyle = roughColor(theme);
    ctx.fill(decks);
    ctx.save();
    ctx.clip(decks);
    band(h.fairwayFrom, h.length, (s) => fairwayHalfAt(h, s), fairColor(theme));
    ctx.restore();
  } else if (h.oases) {
    // Sand right across, grass only on the oases.
    band(-18, h.length + 38, () => h.corridor, theme.sand);
    for (const o of h.oases) {
      ellipse(o, roughColor(theme));
      ellipse({ ...o, rx: o.rx * OASIS_MOWN, ry: o.ry * OASIS_MOWN }, fairColor(theme));
    }
  } else {
    band(-18, h.length + 38, () => h.corridor, roughColor(theme));
    band(h.fairwayFrom, h.length, (s) => fairwayHalfAt(h, s), fairColor(theme));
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
    toEdge(BLUFF, shade(theme.sand, -0.05));
    toEdge(0, theme.water);
  }
  for (const s of h.sand) ellipse(s, theme.sand);
  for (const wt of h.water) {
    ellipse(wt, theme.water);
    if (wt.isle) ellipse(wt.isle, roughColor(theme));
  }
  ellipse(h.green, mix(theme.felt, fairColor(theme), 0.45), FRINGE);
  ellipse(h.green, theme.felt);
  for (const t of h.trees) {
    ctx.fillStyle = shade(theme.leaves[t.v % theme.leaves.length], -0.15);
    ctx.beginPath();
    ctx.arc(X(t), Y(t), Math.max(2, t.s * 0.75 * k), 0, Math.PI * 2);
    ctx.fill();
  }
  // Tee and the shots so far.
  const tee = small ? 3 : 4;
  ctx.fillStyle = shade(fairColor(theme), 0.2);
  ctx.fillRect(X(h.tee) - tee, Y(h.tee) - tee, tee * 2, tee * 2);
  const path = [...o.trail, ...(o.ball ? [o.ball] : [])];
  if (path.length > 1) {
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = small ? 1.2 : 1.5;
    ctx.setLineDash(small ? [2, 2] : [3, 3]);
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
    ctx.arc(X(o.aim), Y(o.aim), small ? 3 : 4, 0, Math.PI * 2);
    ctx.stroke();
  }
  // The flag.
  const pole = small ? 9 : 12;
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(X(h.pin), Y(h.pin));
  ctx.lineTo(X(h.pin), Y(h.pin) - pole);
  ctx.stroke();
  ctx.fillStyle = theme.flag;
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
  ctx.fillStyle = "rgba(255,255,255,0.95)";
  ctx.font = "700 12px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(`Par ${h.par} · ${Math.round(h.length)} m`, 10, 18);
  return map;
}
