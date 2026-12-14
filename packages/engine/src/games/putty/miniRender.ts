// Mini golf's scene: the felt as a shaded mesh that follows the lie of the
// green (tilts, tiers, humps and hollows show by their light), rails that
// ride the felt's edge with capped corners, hazards, the cup, and the
// structures (windmill, castle gate, sweeper, slider, ramp), drawn far to
// near over the shared backdrop.

import {
  BLADE_COUNT,
  type Bridge,
  CUP_RADIUS,
  DIRS,
  type Gate,
  type MiniHole,
  RAIL_HEIGHT,
  RAIL_WIDTH,
  type Ramp,
  SLIDER_HEIGHT,
  SWEEPER_HALF,
  SWEEPER_POST,
  type Slider,
  type Sweeper,
  type Vec2,
  type Windmill,
  type Zone,
  bladeAngle,
  boundaryWalls,
  cellRect,
  feltAt,
  groundHeight,
  inRect,
  sliderAt,
  sliderHalf,
  sweeperEnds,
  terrainAt,
} from "./course.js";
import { drawBox, rectFoot } from "./draw3d.js";
import {
  type Item,
  LIGHT,
  type Projector,
  type V3,
  circlePts,
  decorItem,
  depthOf,
  drawBackdrop,
  drawWeatherOverlay,
  faceColor,
  fillPoly,
  lit,
  shade,
  tracePoly,
  tracePolyline,
} from "./render.js";
import { THEMES, type Theme, type ThemeId } from "./themes.js";

export interface SceneState {
  /** Hole clock, seconds (windmills, sweepers and sliders move on it). */
  t: number;
  ball: { x: number; y: number; z: number; visible: boolean };
  /** Wall-clock seconds for ambient animation (water shimmer, flag, rain). */
  now: number;
  /** 0–1, fades the ball into the cup. */
  sinking: number;
}

/** The ball is drawn a little larger than life so it reads on a phone. */
export const BALL_DRAW_RADIUS = 0.045;

/** Stone for castle walls, by park. */
const STONE: Record<ThemeId, string> = {
  meadow: "#ddd5c4",
  seaside: "#f3efe6",
  canyon: "#e3b487",
  autumn: "#cdb99b",
  alpine: "#e6edf4",
  forest: "#a99273",
};

// ── prepared geometry ─────────────────────────────────────────────────────

interface Quad {
  pts: V3[];
  color: string;
  c: V3;
}
interface RailPiece {
  a: Vec2;
  b: Vec2;
  /** Into the felt. */
  n: Vec2;
  /** Felt height at each end. */
  za: number;
  zb: number;
  /** Whether an end steps down to the next piece (off a ramp's lip) and needs its end face. */
  capA: boolean;
  capB: boolean;
}
interface Corner {
  x: number;
  y: number;
  z: number;
}
interface Cache {
  hole: MiniHole;
  slabs: { pts: V3[]; color: string; depth: V3 }[];
  quads: Quad[];
  rails: RailPiece[];
  corners: Corner[];
  specks: { x: number; y: number; z: number; light: boolean }[];
}
let cache: Cache | null = null;

/** Whether each cell of felt runs along y (0) or x (1); widened cells take their neighbour's. */
function cellDirs(hole: MiniHole): Map<string, number> {
  const out = new Map<string, number>();
  const { path } = hole;
  path.forEach((c, k) => {
    const [p, q] = k < path.length - 1 ? [path[k + 1], c] : [c, path[Math.max(0, k - 1)]];
    out.set(`${c.i},${c.j}`, p.i === q.i ? 0 : 1);
  });
  for (const c of hole.cells) {
    const k = `${c.i},${c.j}`;
    if (out.has(k)) continue;
    const nb = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]
      .map(([a, b]) => out.get(`${c.i + a},${c.j + b}`))
      .find((d) => d !== undefined);
    out.set(k, nb ?? 0);
  }
  return out;
}

/** Felt brightness for a slope: the sun picks out every tilt. */
function slopeShade(gx: number, gy: number): number {
  const l = Math.hypot(gx, gy, 1);
  const n: V3 = [-gx / l, -gy / l, 1 / l];
  return Math.max(-0.3, Math.min(0.3, (lit(n) - LIGHT[2]) * 4.5));
}

function prepare(hole: MiniHole): Cache {
  if (cache && cache.hole === hole) return cache;
  const theme = THEMES[hole.theme];
  const dirs = cellDirs(hole);
  const S = hole.cell;
  const slabs: Cache["slabs"] = [];
  const quads: Quad[] = [];
  const onRamp = (x: number, y: number) => hole.ramps.some((r) => inRect(r.rect, x, y));
  for (const c of hole.cells) {
    const r = cellRect(c, S);
    const ramp = onRamp((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2);
    const z = (x: number, y: number) => feltAt(hole, x, y)[0];
    const corners: V3[] = [
      [r.x0, r.y0, z(r.x0, r.y0)],
      [r.x1, r.y0, z(r.x1, r.y0)],
      [r.x1, r.y1, z(r.x1, r.y1)],
      [r.x0, r.y1, z(r.x0, r.y1)],
    ];
    slabs.push({
      pts: corners,
      color: theme.felt,
      depth: [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, corners[0][2]],
    });
    if (ramp) continue;
    const bumpy = hole.mounds.some(
      (m) => m.x + m.r > r.x0 && m.x - m.r < r.x1 && m.y + m.r > r.y0 && m.y - m.r < r.y1,
    );
    const sub = bumpy ? 8 : 4;
    const alongY = (dirs.get(`${c.i},${c.j}`) ?? 0) === 0;
    for (let v = 0; v < sub; v++)
      for (let u = 0; u < sub; u++) {
        const x0 = r.x0 + ((r.x1 - r.x0) * u) / sub;
        const x1 = r.x0 + ((r.x1 - r.x0) * (u + 1)) / sub;
        const y0 = r.y0 + ((r.y1 - r.y0) * v) / sub;
        const y1 = r.y0 + ((r.y1 - r.y0) * (v + 1)) / sub;
        const cx = (x0 + x1) / 2;
        const cy = (y0 + y1) / 2;
        const lie = feltAt(hole, cx, cy);
        // Humps and hollows are lit smoothly on top (drawMounds); here only the lie of the lane.
        const tilt = terrainAt(hole.terrain, cx, cy, S);
        // Mowing stripes across the lane, four to a cell.
        const along = alongY ? v : u;
        const stripe = Math.floor((along * 4) / sub) % 2 === 1;
        const base = stripe ? theme.feltStripe : theme.felt;
        quads.push({
          pts: [
            [x0, y0, z(x0, y0)],
            [x1, y0, z(x1, y0)],
            [x1, y1, z(x1, y1)],
            [x0, y1, z(x0, y1)],
          ],
          color: shade(base, slopeShade(tilt[1], tilt[2])),
          c: [cx, cy, lie[0]],
        });
      }
  }

  // Rails in short pieces, each riding the felt (or a ramp) along its edge.
  const rails: RailPiece[] = [];
  const segs = boundaryWalls(hole.cells, S);
  for (const s of segs) {
    const len = Math.hypot(s.bx - s.ax, s.by - s.ay);
    const n = Math.max(1, Math.round(len / 0.35));
    for (let k = 0; k < n; k++) {
      const a = { x: s.ax + ((s.bx - s.ax) * k) / n, y: s.ay + ((s.by - s.ay) * k) / n };
      const b = {
        x: s.ax + ((s.bx - s.ax) * (k + 1)) / n,
        y: s.ay + ((s.by - s.ay) * (k + 1)) / n,
      };
      // Sample just inside the felt and the piece, so a cell edge never reads the next cell.
      const ux = (b.x - a.x) * 0.02;
      const uy = (b.y - a.y) * 0.02;
      const ga = groundHeight(hole, a.x + s.nx * 0.01 + ux, a.y + s.ny * 0.01 + uy);
      const gb = groundHeight(hole, b.x + s.nx * 0.01 - ux, b.y + s.ny * 0.01 - uy);
      rails.push({ a, b, n: { x: s.nx, y: s.ny }, za: ga, zb: gb, capA: false, capB: false });
    }
    const run = rails.slice(rails.length - n);
    run.forEach((p, k) => {
      if (k > 0) p.capA = Math.abs(run[k - 1].zb - p.za) > 0.02 && p.za > run[k - 1].zb;
      if (k < n - 1) p.capB = Math.abs(run[k + 1].za - p.zb) > 0.02 && p.zb > run[k + 1].za;
    });
  }
  // A capped post at every corner of the rails.
  const ends = new Map<string, { x: number; y: number; ns: Vec2[] }>();
  const addEnd = (x: number, y: number, n: Vec2) => {
    const k = `${x.toFixed(3)},${y.toFixed(3)}`;
    const e = ends.get(k) ?? { x, y, ns: [] };
    e.ns.push(n);
    ends.set(k, e);
  };
  for (const s of segs) {
    addEnd(s.ax, s.ay, { x: s.nx, y: s.ny });
    addEnd(s.bx, s.by, { x: s.nx, y: s.ny });
  }
  const corners: Corner[] = [];
  for (const e of ends.values()) {
    if (e.ns.length < 2) continue;
    const [p, q] = e.ns;
    if (Math.abs(p.x - q.x) < 1e-6 && Math.abs(p.y - q.y) < 1e-6) continue;
    const x = e.x - ((p.x + q.x) * RAIL_WIDTH) / 2;
    const y = e.y - ((p.y + q.y) * RAIL_WIDTH) / 2;
    const z = groundHeight(hole, e.x + (p.x + q.x) * 0.02, e.y + (p.y + q.y) * 0.02);
    corners.push({ x, y, z });
  }

  // Grains of sand, the same every time.
  const specks: Cache["specks"] = [];
  let seed = hole.seed >>> 0;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (const z of hole.sand) {
    const count = Math.round(((z.x1 - z.x0) * (z.y1 - z.y0)) / 0.012);
    for (let k = 0; k < count; k++) {
      const x = z.x0 + z.r * 0.4 + rnd() * (z.x1 - z.x0 - z.r * 0.8);
      const y = z.y0 + z.r * 0.4 + rnd() * (z.y1 - z.y0 - z.r * 0.8);
      specks.push({ x, y, z: groundHeight(hole, x, y) + 0.004, light: rnd() < 0.5 });
    }
  }
  cache = { hole, slabs, quads, rails, corners, specks };
  return cache;
}

// ── scene ─────────────────────────────────────────────────────────────────

export function drawScene(
  ctx: CanvasRenderingContext2D,
  hole: MiniHole,
  P: Projector,
  st: SceneState,
): void {
  const C = prepare(hole);
  const theme = THEMES[hole.theme];
  drawBackdrop(ctx, P, hole);
  drawCourseShadow(ctx, P, hole);
  drawFelt(ctx, P, C);
  drawMounds(ctx, P, hole);
  drawHazards(ctx, P, hole, theme, C, st.now);
  drawTee(ctx, P, hole);
  drawCup(ctx, P, hole);

  const items: Item[] = [];
  for (const p of C.rails) items.push(railItem(ctx, P, p, theme));
  for (const c of C.corners) items.push(cornerItem(ctx, P, c, theme));
  for (const post of hole.posts) items.push(postItem(ctx, P, hole, post, theme));
  const big = (list: Item[]) => list.map((it) => Object.assign(it, { big: true }));
  for (const m of hole.windmills)
    items.push(...big(windmillItems(ctx, P, m, st.t, groundHeight(hole, m.x, m.y))));
  for (const g of hole.gates) items.push(...big(gateItems(ctx, P, hole, g, theme)));
  for (const s of hole.sweepers) items.push(...sweeperItems(ctx, P, hole, s, st.t, theme));
  for (const s of hole.sliders) items.push(sliderItem(ctx, P, hole, s, st.t));
  for (const r of hole.ramps) items.push(rampItem(ctx, P, r, theme));
  for (const d of hole.decor) {
    const it = decorItem(ctx, P, d, theme, st.now);
    if (it) items.push(it);
  }
  items.push(flagItem(ctx, P, hole, theme, st));
  if (st.ball.visible) items.push(ballItem(ctx, P, hole, st));
  items.sort((a, b) => b.depth - a.depth);
  for (const it of items) {
    // Something right under the camera would fill the view: ghost it.
    const ghost = it.depth < 0.9 && (it as Item & { big?: boolean }).big;
    if (ghost) {
      ctx.save();
      ctx.globalAlpha = Math.max(0.15, (it.depth - 0.3) / 0.6) * 0.6;
    }
    it.draw();
    if (ghost) ctx.restore();
  }

  drawWeatherOverlay(ctx, P, hole, st.now);
}

// ── ground ────────────────────────────────────────────────────────────────

/** A soft shadow around the course, so it sits on the ground. */
function drawCourseShadow(ctx: CanvasRenderingContext2D, P: Projector, hole: MiniHole) {
  ctx.save();
  ctx.globalAlpha = 0.16;
  const m = RAIL_WIDTH;
  for (const c of hole.cells) {
    const r = cellRect(c, hole.cell);
    fillPoly(
      ctx,
      P,
      [
        [r.x0 - m - 0.06, r.y0 - m - 0.1, 0],
        [r.x1 + m + 0.14, r.y0 - m - 0.1, 0],
        [r.x1 + m + 0.14, r.y1 + m, 0],
        [r.x0 - m - 0.06, r.y1 + m, 0],
      ],
      "#1b2a1a",
    );
  }
  ctx.restore();
}

function drawFelt(ctx: CanvasRenderingContext2D, P: Projector, C: Cache) {
  const order = (list: { d: number }[]) => list.sort((a, b) => b.d - a.d);
  // A base under each cell hides the hairline seams between the shaded pieces.
  const slabs = order(C.slabs.map((s) => ({ s, d: P.toCam(s.depth)[2] })));
  for (const { s } of slabs as { s: Cache["slabs"][number]; d: number }[])
    fillPoly(ctx, P, s.pts, s.color);
  const quads = order(C.quads.map((q) => ({ q, d: P.toCam(q.c)[2] }))) as { q: Quad; d: number }[];
  for (const { q } of quads) fillPoly(ctx, P, q.pts, q.color);
  // The rails shade the felt just inside them.
  ctx.save();
  ctx.fillStyle = "rgba(0,20,10,0.16)";
  for (const p of C.rails) {
    const w = 0.06;
    if (
      tracePoly(ctx, P, [
        [p.a.x, p.a.y, p.za + 0.002],
        [p.b.x, p.b.y, p.zb + 0.002],
        [p.b.x + p.n.x * w, p.b.y + p.n.y * w, p.zb + 0.002],
        [p.a.x + p.n.x * w, p.a.y + p.n.y * w, p.za + 0.002],
      ])
    )
      ctx.fill();
  }
  ctx.restore();
}

/** Humps and hollows: soft light on the side facing the sun, shade on the other. */
function drawMounds(ctx: CanvasRenderingContext2D, P: Projector, hole: MiniHole) {
  for (const m of hole.mounds) {
    const ring: V3[] = [];
    for (let k = 0; k < 28; k++) {
      const a = (k / 28) * Math.PI * 2;
      const x = m.x + Math.cos(a) * m.r;
      const y = m.y + Math.sin(a) * m.r;
      ring.push([x, y, groundHeight(hole, x, y) + 0.001]);
    }
    const centre = P.project([m.x, m.y, groundHeight(hole, m.x, m.y)]);
    if (!centre) continue;
    const px = (P.view.focal * m.r) / centre[2];
    const strength = Math.min(0.42, Math.abs(m.h) * 4.5);
    // Sun side and shade side of a hump (swapped for a hollow).
    const lx = -LIGHT[0];
    const ly = -LIGHT[1];
    const sign = m.h > 0 ? 1 : -1;
    const spot = (dx: number, dy: number) =>
      P.project([m.x + dx * m.r * 0.45, m.y + dy * m.r * 0.45, groundHeight(hole, m.x, m.y)]);
    const lightAt = spot(-lx * sign, -ly * sign);
    const darkAt = spot(lx * sign, ly * sign);
    ctx.save();
    if (!tracePoly(ctx, P, ring)) {
      ctx.restore();
      continue;
    }
    ctx.clip();
    for (const [p, col] of [
      [lightAt, "255,255,240"],
      [darkAt, "0,30,15"],
    ] as [[number, number, number] | null, string][]) {
      if (!p) continue;
      const g = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], px * 0.85);
      g.addColorStop(0, `rgba(${col},${strength})`);
      g.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(p[0] - px, p[1] - px, px * 2, px * 2);
    }
    ctx.restore();
  }
}

/** Points around a rounded zone, lying on the felt. */
function zonePts(hole: MiniHole, z: Zone, lift: number, grow = 0): V3[] {
  const x0 = z.x0 - grow;
  const y0 = z.y0 - grow;
  const x1 = z.x1 + grow;
  const y1 = z.y1 + grow;
  const r = Math.min(z.r + grow, (x1 - x0) / 2, (y1 - y0) / 2);
  const pts: V3[] = [];
  const corner = (cx: number, cy: number, a0: number) => {
    const steps = r > 0.001 ? 5 : 0;
    for (let k = 0; k <= steps; k++) {
      const a = a0 + (k / Math.max(1, steps)) * (Math.PI / 2);
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      pts.push([x, y, groundHeight(hole, x, y) + lift]);
    }
  };
  corner(x1 - r, y1 - r, 0);
  corner(x0 + r, y1 - r, Math.PI / 2);
  corner(x0 + r, y0 + r, Math.PI);
  corner(x1 - r, y0 + r, (Math.PI * 3) / 2);
  // Long straight sides follow the felt too.
  const out: V3[] = [];
  for (let k = 0; k < pts.length; k++) {
    const a = pts[k];
    const b = pts[(k + 1) % pts.length];
    out.push(a);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.floor(len / 0.25);
    for (let q = 1; q < n; q++) {
      const x = a[0] + ((b[0] - a[0]) * q) / n;
      const y = a[1] + ((b[1] - a[1]) * q) / n;
      out.push([x, y, groundHeight(hole, x, y) + lift]);
    }
  }
  return out;
}

function drawHazards(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  hole: MiniHole,
  theme: Theme,
  C: Cache,
  now: number,
) {
  // Sand: a raked bunker with a soft lip.
  for (const s of hole.sand) {
    fillPoly(ctx, P, zonePts(hole, s, 0.002, 0.025), shade(theme.sand, -0.18));
    fillPoly(ctx, P, zonePts(hole, s, 0.003), theme.sand);
  }
  ctx.save();
  for (const g of C.specks) {
    const p = P.project([g.x, g.y, g.z]);
    if (!p) continue;
    const r = Math.max(0.6, (P.view.focal * 0.006) / p[2]);
    ctx.fillStyle = g.light ? shade(theme.sand, 0.35) : shade(theme.sand, -0.2);
    ctx.fillRect(p[0] - r / 2, p[1] - r / 4, r, r / 2);
  }
  ctx.restore();
  // Water: a stone kerb, the pool, a darker edge and moving light on it.
  for (const w of hole.water) {
    const kerb = shade(theme.railFace, 0.25);
    fillPoly(ctx, P, zonePts(hole, w, 0.002, 0.04), kerb, shade(kerb, -0.25), 1);
    const pool = zonePts(hole, w, 0.003);
    fillPoly(ctx, P, pool, shade(theme.water, -0.12));
    fillPoly(ctx, P, zonePts(hole, w, 0.004, -0.035), theme.water);
    ctx.save();
    if (tracePoly(ctx, P, pool)) {
      ctx.clip();
      ctx.strokeStyle = theme.waterHi;
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = Math.max(1, P.view.focal * 0.003);
      ctx.lineCap = "round";
      const zw = groundHeight(hole, (w.x0 + w.x1) / 2, (w.y0 + w.y1) / 2) + 0.005;
      const rows = Math.max(2, Math.round((w.y1 - w.y0) / 0.14));
      for (let k = 0; k < rows; k++) {
        const y = w.y0 + ((k + 0.5) / rows) * (w.y1 - w.y0);
        const span = w.x1 - w.x0;
        const x = w.x0 + (((now * 0.22 + k * 0.37) % 1) * (span + 0.3) - 0.15);
        tracePolyline(ctx, P, [
          [x, y, zw],
          [x + 0.14, y, zw],
        ]);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
  for (const b of hole.bridges) drawBridge(ctx, P, hole, b);
}

/** Wooden planks across water, with a beam along each side. */
function drawBridge(ctx: CanvasRenderingContext2D, P: Projector, hole: MiniHole, b: Bridge) {
  const r = b.rect;
  const z = groundHeight(hole, (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2) + 0.018;
  const wood = "#b8875a";
  // Its shadow on the water, then the deck.
  ctx.save();
  ctx.globalAlpha = 0.25;
  fillPoly(
    ctx,
    P,
    [
      [r.x0 + 0.03, r.y0 - 0.02, z - 0.014],
      [r.x1 + 0.03, r.y0 - 0.02, z - 0.014],
      [r.x1 + 0.03, r.y1 - 0.02, z - 0.014],
      [r.x0 + 0.03, r.y1 - 0.02, z - 0.014],
    ],
    "#0b2a3a",
  );
  ctx.restore();
  fillPoly(
    ctx,
    P,
    [
      [r.x0, r.y0, z],
      [r.x1, r.y0, z],
      [r.x1, r.y1, z],
      [r.x0, r.y1, z],
    ],
    wood,
  );
  const alongY = b.dir % 2 === 0;
  const len = alongY ? r.y1 - r.y0 : r.x1 - r.x0;
  const planks = Math.max(3, Math.round(len / 0.085));
  ctx.save();
  ctx.strokeStyle = shade(wood, -0.35);
  ctx.lineWidth = Math.max(1, P.view.focal * 0.002);
  for (let k = 1; k < planks; k++) {
    const t = k / planks;
    const line: V3[] = alongY
      ? [
          [r.x0, r.y0 + (r.y1 - r.y0) * t, z + 0.001],
          [r.x1, r.y0 + (r.y1 - r.y0) * t, z + 0.001],
        ]
      : [
          [r.x0 + (r.x1 - r.x0) * t, r.y0, z + 0.001],
          [r.x0 + (r.x1 - r.x0) * t, r.y1, z + 0.001],
        ];
    tracePolyline(ctx, P, line);
    ctx.stroke();
  }
  ctx.restore();
  const beam = shade(wood, -0.25);
  const bw = 0.03;
  const sides: V3[][] = alongY
    ? [
        [
          [r.x0, r.y0, z + 0.004],
          [r.x0 + bw, r.y0, z + 0.004],
          [r.x0 + bw, r.y1, z + 0.004],
          [r.x0, r.y1, z + 0.004],
        ],
        [
          [r.x1 - bw, r.y0, z + 0.004],
          [r.x1, r.y0, z + 0.004],
          [r.x1, r.y1, z + 0.004],
          [r.x1 - bw, r.y1, z + 0.004],
        ],
      ]
    : [
        [
          [r.x0, r.y0, z + 0.004],
          [r.x1, r.y0, z + 0.004],
          [r.x1, r.y0 + bw, z + 0.004],
          [r.x0, r.y0 + bw, z + 0.004],
        ],
        [
          [r.x0, r.y1 - bw, z + 0.004],
          [r.x1, r.y1 - bw, z + 0.004],
          [r.x1, r.y1, z + 0.004],
          [r.x0, r.y1, z + 0.004],
        ],
      ];
  for (const s of sides) fillPoly(ctx, P, s, beam);
}

/** The tee: a rubber mat with two white markers. */
function drawTee(ctx: CanvasRenderingContext2D, P: Projector, hole: MiniHole) {
  const { x, y } = hole.tee;
  const z = groundHeight(hole, x, y) + 0.003;
  const mat = (hw: number, hh: number, r: number, lift: number): V3[] => {
    const pts: V3[] = [];
    const cs: [number, number, number][] = [
      [x + hw - r, y + hh - r, 0],
      [x - hw + r, y + hh - r, Math.PI / 2],
      [x - hw + r, y - hh + r, Math.PI],
      [x + hw - r, y - hh + r, (Math.PI * 3) / 2],
    ];
    for (const [cx, cy, a0] of cs)
      for (let k = 0; k <= 4; k++) {
        const a = a0 + (k / 4) * (Math.PI / 2);
        pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, z + lift]);
      }
    return pts;
  };
  fillPoly(ctx, P, mat(0.27, 0.17, 0.05, 0), "#2b343b");
  fillPoly(ctx, P, mat(0.24, 0.14, 0.035, 0.001), "#3d4952");
  for (const sx of [-0.19, 0.19]) {
    fillPoly(ctx, P, circlePts(x + sx, y, 0.022, z + 0.012, 10), "#f8fafc");
    fillPoly(ctx, P, circlePts(x + sx, y, 0.012, z + 0.016, 8), "#ffffff");
  }
}

/** The cup: a white liner, and a hole you can see down into. */
function drawCup(ctx: CanvasRenderingContext2D, P: Projector, hole: MiniHole) {
  const { x, y } = hole.cup;
  const z = groundHeight(hole, x, y);
  fillPoly(ctx, P, circlePts(x, y, CUP_RADIUS + 0.014, z + 0.002, 28), "#f4f7f2");
  const top = circlePts(x, y, CUP_RADIUS, z + 0.003, 28);
  // The far wall shows; the bottom is offset towards the camera.
  fillPoly(ctx, P, top, "#4a5a50");
  ctx.save();
  if (tracePoly(ctx, P, top)) {
    ctx.clip();
    fillPoly(ctx, P, circlePts(x, y, CUP_RADIUS, z - 0.09, 28), "#0d1611");
  }
  ctx.restore();
}

// ── rails ─────────────────────────────────────────────────────────────────

function railItem(ctx: CanvasRenderingContext2D, P: Projector, p: RailPiece, theme: Theme): Item {
  // The rail sits just outside the felt edge, standing on the ground outside.
  const ox = -p.n.x * RAIL_WIDTH;
  const oy = -p.n.y * RAIL_WIDTH;
  const H = RAIL_HEIGHT;
  const { a, b } = p;
  const ta = p.za + H;
  const tb = p.zb + H;
  const mx = (a.x + b.x) / 2 + ox / 2;
  const my = (a.y + b.y) / 2 + oy / 2;
  return {
    depth: depthOf(P, mx, my, (ta + tb) / 2),
    draw: () => {
      const camSide = (P.cam.x - (a.x + b.x) / 2) * p.n.x + (P.cam.y - (a.y + b.y) / 2) * p.n.y;
      if (camSide > 0) {
        // Inner face, above the felt.
        fillPoly(
          ctx,
          P,
          [
            [a.x, a.y, p.za],
            [b.x, b.y, p.zb],
            [b.x, b.y, tb],
            [a.x, a.y, ta],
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
            [b.x + ox, b.y + oy, tb],
            [a.x + ox, a.y + oy, ta],
          ],
          faceColor(theme.railFace, [-p.n.x, -p.n.y, 0]),
        );
      }
      // An end face where the rail steps (off a ramp's lip).
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l = Math.hypot(dx, dy) || 1;
      for (const [e, z, sgn, cap] of [
        [a, ta, -1, p.capA],
        [b, tb, 1, p.capB],
      ] as [Vec2, number, number, boolean][]) {
        if (!cap) continue;
        const nx = (dx / l) * sgn;
        const ny = (dy / l) * sgn;
        if ((P.cam.x - e.x) * nx + (P.cam.y - e.y) * ny <= 0) continue;
        fillPoly(
          ctx,
          P,
          [
            [e.x, e.y, 0],
            [e.x + ox, e.y + oy, 0],
            [e.x + ox, e.y + oy, z],
            [e.x, e.y, z],
          ],
          faceColor(theme.railFace, [nx, ny, 0]),
        );
      }
      fillPoly(
        ctx,
        P,
        [
          [a.x, a.y, ta],
          [b.x, b.y, tb],
          [b.x + ox, b.y + oy, tb],
          [a.x + ox, a.y + oy, ta],
        ],
        theme.railTop,
      );
      // A light edge along the inside of the top.
      tracePolyline(ctx, P, [
        [a.x, a.y, ta],
        [b.x, b.y, tb],
      ]);
      ctx.strokeStyle = "rgba(255,255,255,0.55)";
      ctx.lineWidth = Math.max(0.75, P.view.focal * 0.0018);
      ctx.stroke();
    },
  };
}

/** A square post capping a corner of the rails. */
function cornerItem(ctx: CanvasRenderingContext2D, P: Projector, c: Corner, theme: Theme): Item {
  const h = RAIL_WIDTH * 0.62;
  const top = c.z + RAIL_HEIGHT + 0.02;
  return {
    depth: depthOf(P, c.x, c.y, top / 2) - 0.01,
    draw: () => {
      const foot: [number, number][] = [
        [c.x - h, c.y - h],
        [c.x + h, c.y - h],
        [c.x + h, c.y + h],
        [c.x - h, c.y + h],
      ];
      drawBox(ctx, P, foot, 0, top, theme.railFace, shade(theme.railTop, -0.04));
      fillPoly(ctx, P, circlePts(c.x, c.y, h * 0.55, top + 0.001, 10), shade(theme.railTop, 0.4));
    },
  };
}

// ── things on the felt ────────────────────────────────────────────────────

/** A round post: shadow, a shaded side and a capped top. */
function drawCylinder(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  x: number,
  y: number,
  r: number,
  z0: number,
  z1: number,
  color: string,
  cap: string,
) {
  ctx.fillStyle = "rgba(0,0,0,0.2)";
  if (tracePoly(ctx, P, circlePts(x + 0.05, y - 0.03, r * 1.1, z0 + 0.001, 18))) ctx.fill();
  const T = circlePts(x, y, r, z1, 24).map((p) => P.project(p));
  const B = circlePts(x, y, r, z0, 24).map((p) => P.project(p));
  if (T.some((q) => !q) || B.some((q) => !q)) return;
  const t = T as [number, number, number][];
  const b = B as [number, number, number][];
  // The side: every quad facing the camera, left to right shading.
  const n = t.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = ((i + 0.5) / n) * Math.PI * 2;
    const nx = Math.cos(a);
    const ny = Math.sin(a);
    if ((P.cam.x - x) * nx + (P.cam.y - y) * ny <= 0) continue;
    ctx.fillStyle = faceColor(color, [nx, ny, 0]);
    ctx.beginPath();
    ctx.moveTo(b[i][0], b[i][1]);
    ctx.lineTo(b[j][0], b[j][1]);
    ctx.lineTo(t[j][0], t[j][1]);
    ctx.lineTo(t[i][0], t[i][1]);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }
  fillPoly(ctx, P, circlePts(x, y, r, z1, 24), cap);
}

function postItem(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  hole: MiniHole,
  post: MiniHole["posts"][number],
  theme: Theme,
): Item {
  const z0 = groundHeight(hole, post.x, post.y);
  const H = 0.16;
  return {
    depth: depthOf(P, post.x, post.y, z0),
    draw: () => {
      drawCylinder(ctx, P, post.x, post.y, post.r, z0, z0 + H, theme.flag, shade(theme.flag, 0.3));
      fillPoly(ctx, P, circlePts(post.x, post.y, post.r * 0.5, z0 + H + 0.001, 14), "#ffffff");
    },
  };
}

function rampItem(ctx: CanvasRenderingContext2D, P: Projector, ramp: Ramp, theme: Theme): Item {
  const r = ramp.rect;
  const d = DIRS[ramp.dir];
  const B = ramp.base;
  const H = B + ramp.height;
  // Corners: low edge (at the foot) and high edge (the lip).
  const low: V3[] = [];
  const high: V3[] = [];
  if (ramp.dir === 0) {
    low.push([r.x0, r.y0, B], [r.x1, r.y0, B]);
    high.push([r.x1, r.y1, H], [r.x0, r.y1, H]);
  } else if (ramp.dir === 2) {
    low.push([r.x1, r.y1, B], [r.x0, r.y1, B]);
    high.push([r.x0, r.y0, H], [r.x1, r.y0, H]);
  } else if (ramp.dir === 1) {
    low.push([r.x0, r.y1, B], [r.x0, r.y0, B]);
    high.push([r.x1, r.y0, H], [r.x1, r.y1, H]);
  } else {
    low.push([r.x1, r.y0, B], [r.x1, r.y1, B]);
    high.push([r.x0, r.y1, H], [r.x0, r.y0, H]);
  }
  const cx = (r.x0 + r.x1) / 2;
  const cy = (r.y0 + r.y1) / 2;
  // Drawn before anything on it: as far as its farthest corner.
  const depth = Math.max(...[...low, ...high].map((p) => P.toCam(p)[2])) + 0.01;
  return {
    depth,
    draw: () => {
      // Lip face (the drop at the high end), if we can see it.
      const camAhead = (P.cam.x - (cx + d.x * 0.7)) * d.x + (P.cam.y - (cy + d.y * 0.7)) * d.y > 0;
      if (camAhead)
        fillPoly(
          ctx,
          P,
          [[high[0][0], high[0][1], B], [high[1][0], high[1][1], B], high[1], high[0]],
          shade(theme.railFace, -0.3),
        );
      // Top: felt with white grip stripes.
      const top = shade(
        theme.felt,
        slopeShade((-d.x * ramp.height) / 1.4, (-d.y * ramp.height) / 1.4) + 0.06,
      );
      fillPoly(ctx, P, [low[0], low[1], high[0], high[1]], top, shade(theme.felt, -0.25), 1);
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255,0.6)";
      ctx.lineWidth = Math.max(1, P.view.focal * 0.003);
      for (let k = 1; k < 7; k++) {
        const t = k / 7;
        const a: V3 = [
          low[0][0] + (high[1][0] - low[0][0]) * t,
          low[0][1] + (high[1][1] - low[0][1]) * t,
          B + (H - B) * t + 0.002,
        ];
        const b: V3 = [
          low[1][0] + (high[0][0] - low[1][0]) * t,
          low[1][1] + (high[0][1] - low[1][1]) * t,
          B + (H - B) * t + 0.002,
        ];
        tracePolyline(ctx, P, [a, b]);
        ctx.stroke();
      }
      ctx.restore();
      // A painted edge at the lip.
      tracePolyline(ctx, P, [high[0], high[1]]);
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = Math.max(1.5, P.view.focal * 0.005);
      ctx.stroke();
    },
  };
}

// ── windmill ──────────────────────────────────────────────────────────────

function windmillItems(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  m: Windmill,
  t: number,
  z0: number,
): Item[] {
  const f = DIRS[m.dir];
  const s = { x: f.y, y: -f.x };
  const hd = m.depth / 2;
  const hw = m.width / 2 + RAIL_WIDTH;
  const at = (along: number, across: number, z: number): V3 => [
    m.x + f.x * along + s.x * across,
    m.y + f.y * along + s.y * across,
    z + z0,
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
    depth: depthOf(P, m.x - f.x * (hd + 0.07), m.y - f.y * (hd + 0.07), hubZ + z0) - 0.01,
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

// ── castle gate ───────────────────────────────────────────────────────────

const ARCH_LEG = 0.09;

/** An arch's outline in a face of the gate: legs, then a round top. */
function archOutline(at: number, w: number, steps = 8): [number, number][] {
  const r = w / 2;
  const pts: [number, number][] = [[at - r, 0]];
  for (let k = 0; k <= steps; k++) {
    const a = Math.PI - (k / steps) * Math.PI;
    pts.push([at + Math.cos(a) * r, ARCH_LEG + Math.sin(a) * r]);
  }
  pts.push([at + r, 0]);
  return pts;
}

function gateItems(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  hole: MiniHole,
  g: Gate,
  theme: Theme,
): Item[] {
  const f = DIRS[g.dir];
  const s = { x: f.y, y: -f.x };
  const z0 = groundHeight(hole, g.x, g.y);
  const hd = g.depth / 2;
  const hw = g.width / 2 + RAIL_WIDTH;
  const H = g.height;
  const at = (along: number, across: number, z: number): V3 => [
    g.x + f.x * along + s.x * across,
    g.y + f.y * along + s.y * across,
    z0 + z,
  ];
  const stone = STONE[hole.theme];
  const items: Item[] = [];
  const sees = (along: number, n: Vec2) =>
    (P.cam.x - (g.x + f.x * along)) * n.x + (P.cam.y - (g.y + f.y * along)) * n.y > 0;
  items.push({
    depth: depthOf(P, g.x, g.y, z0 + H / 2),
    draw: () => {
      // The faces either side, each with its arches cut out and a view through them.
      for (const side of [-1, 1]) {
        const along = side * hd;
        const n = { x: f.x * side, y: f.y * side };
        if (!sees(along, n)) continue;
        const outline: V3[] = [
          at(along, -hw, 0),
          at(along, hw, 0),
          at(along, hw, H),
          at(along, -hw, H),
        ];
        const proj = (pts: V3[]) => pts.map((p) => P.project(p));
        const o = proj(outline);
        if (o.some((q) => !q)) continue;
        ctx.beginPath();
        (o as [number, number, number][]).forEach((q, i) =>
          i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]),
        );
        ctx.closePath();
        const holes: [number, number, number][][] = [];
        for (const a of g.arches) {
          const h = proj(archOutline(a.at, a.w).map(([c, z]) => at(along, c, z)));
          if (h.some((q) => !q)) continue;
          const hh = h as [number, number, number][];
          holes.push(hh);
          hh.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
          ctx.closePath();
        }
        ctx.fillStyle = faceColor(stone, [n.x, n.y, 0]);
        ctx.fill("evenodd");
        ctx.strokeStyle = shade(stone, -0.35);
        ctx.lineWidth = 1;
        ctx.stroke();
        // Through each arch: the dark tunnel, and the light at its far end.
        g.arches.forEach((a, k) => {
          const hh = holes[k];
          if (!hh) return;
          ctx.save();
          ctx.beginPath();
          hh.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
          ctx.closePath();
          ctx.fillStyle = "#2a2019";
          ctx.fill();
          ctx.clip();
          fillPoly(
            ctx,
            P,
            archOutline(a.at, a.w).map(([c, z]) => at(-along, c, z)),
            shade(theme.felt, 0.1),
          );
          ctx.restore();
        });
        // Stone courses.
        ctx.save();
        ctx.strokeStyle = shade(stone, -0.18);
        ctx.lineWidth = Math.max(0.6, P.view.focal * 0.0015);
        for (const z of [H * 0.66, H * 0.9]) {
          tracePolyline(ctx, P, [at(along, -hw, z), at(along, hw, z)]);
          ctx.stroke();
        }
        ctx.restore();
      }
      // The ends and the top.
      for (const side of [-1, 1]) {
        const n = { x: s.x * side, y: s.y * side };
        if ((P.cam.x - (g.x + n.x * hw)) * n.x + (P.cam.y - (g.y + n.y * hw)) * n.y <= 0) continue;
        fillPoly(
          ctx,
          P,
          [
            at(-hd, side * hw, 0),
            at(hd, side * hw, 0),
            at(hd, side * hw, H),
            at(-hd, side * hw, H),
          ],
          faceColor(stone, [n.x, n.y, 0]),
        );
      }
      fillPoly(
        ctx,
        P,
        [at(-hd, -hw, H), at(-hd, hw, H), at(hd, hw, H), at(hd, -hw, H)],
        shade(stone, 0.12),
      );
      // Battlements.
      const count = 9;
      for (let k = 0; k < count; k++) {
        const c = -hw + 0.06 + ((hw * 2 - 0.12) * (k + 0.5)) / count;
        const p = at(0, c, 0);
        drawBox(
          ctx,
          P,
          rectFoot(p[0], p[1], Math.atan2(f.y, f.x), hd, 0.05),
          z0 + H,
          z0 + H + 0.07,
          stone,
          shade(stone, 0.15),
        );
      }
    },
  });
  // A round tower with a pointed roof at each end, over the rails.
  for (const side of [-1, 1]) {
    const c = at(0, side * (hw - 0.02), 0);
    const tr = 0.16;
    const th = H + 0.26;
    items.push({
      depth: depthOf(P, c[0], c[1], z0 + th / 2) - 0.02,
      draw: () => {
        drawCylinder(ctx, P, c[0], c[1], tr, 0, z0 + th, stone, shade(stone, 0.1));
        // Roof: a cone in the park's flag colour.
        const n = 12;
        const apex: V3 = [c[0], c[1], z0 + th + 0.3];
        const ring = circlePts(c[0], c[1], tr + 0.03, z0 + th, n);
        const faces = ring.map((p, i) => {
          const q = ring[(i + 1) % n];
          const a = ((i + 0.5) / n) * Math.PI * 2;
          return { pts: [p, q, apex], nx: Math.cos(a), ny: Math.sin(a) };
        });
        for (const fc of faces) {
          if ((P.cam.x - c[0]) * fc.nx + (P.cam.y - c[1]) * fc.ny < -0.2) continue;
          fillPoly(ctx, P, fc.pts, faceColor(theme.flag, [fc.nx * 0.7, fc.ny * 0.7, 0.7]));
        }
        // A pennant on top.
        const pole: V3 = [c[0], c[1], apex[2] + 0.14];
        tracePolyline(ctx, P, [apex, pole]);
        ctx.strokeStyle = "#5b4636";
        ctx.lineWidth = 1.2;
        ctx.stroke();
        const wa = hole.wind.speed > 0 ? hole.wind.angle : 0.6;
        fillPoly(
          ctx,
          P,
          [
            pole,
            [c[0] + Math.cos(wa) * 0.1, c[1] + Math.sin(wa) * 0.1, pole[2] - 0.03],
            [c[0], c[1], pole[2] - 0.06],
          ],
          "#ffffff",
        );
      },
    });
  }
  return items;
}

// ── moving things ─────────────────────────────────────────────────────────

function sweeperItems(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  hole: MiniHole,
  sw: Sweeper,
  t: number,
  theme: Theme,
): Item[] {
  const z0 = groundHeight(hole, sw.x, sw.y);
  const [p, q] = sweeperEnds(sw, t);
  const heading = Math.atan2(q.y - p.y, q.x - p.x);
  const items: Item[] = [];
  // The bar in two halves, so the ball sorts against each.
  for (const e of [p, q]) {
    const mx = (e.x + sw.x) / 2;
    const my = (e.y + sw.y) / 2;
    items.push({
      depth: depthOf(P, mx, my, z0 + 0.06),
      draw: () => {
        ctx.save();
        ctx.globalAlpha = 0.18;
        fillPoly(
          ctx,
          P,
          rectFoot(mx + 0.04, my - 0.025, heading, sw.arm / 2, SWEEPER_HALF).map(
            ([x, y]) => [x, y, z0 + 0.002] as V3,
          ),
          "#000000",
        );
        ctx.restore();
        drawBox(
          ctx,
          P,
          rectFoot(mx, my, heading, sw.arm / 2, SWEEPER_HALF),
          z0 + 0.025,
          z0 + 0.09,
          theme.flag,
          shade(theme.flag, 0.25),
        );
        // A white band near the tip.
        const tx = e.x + (sw.x - e.x) * 0.12;
        const ty = e.y + (sw.y - e.y) * 0.12;
        drawBox(
          ctx,
          P,
          rectFoot(tx, ty, heading, 0.035, SWEEPER_HALF + 0.003),
          z0 + 0.024,
          z0 + 0.092,
          "#f8fafc",
        );
      },
    });
  }
  items.push({
    depth: depthOf(P, sw.x, sw.y, z0 + 0.1) - 0.005,
    draw: () => {
      drawCylinder(ctx, P, sw.x, sw.y, SWEEPER_POST, z0, z0 + 0.14, "#5b6670", "#8a96a0");
      fillPoly(ctx, P, circlePts(sw.x, sw.y, SWEEPER_POST * 0.45, z0 + 0.141, 10), "#fde047");
    },
  });
  return items;
}

function sliderItem(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  hole: MiniHole,
  sl: Slider,
  t: number,
): Item {
  const c = sliderAt(sl, t);
  const { hx, hy } = sliderHalf(sl);
  const z0 = groundHeight(hole, sl.x, sl.y);
  const foot = (m: number): [number, number][] => [
    [c.x - hx - m, c.y - hy - m],
    [c.x + hx + m, c.y - hy - m],
    [c.x + hx + m, c.y + hy + m],
    [c.x - hx - m, c.y + hy + m],
  ];
  return {
    depth: depthOf(P, c.x, c.y, z0 + SLIDER_HEIGHT / 2),
    draw: () => {
      ctx.save();
      ctx.globalAlpha = 0.2;
      fillPoly(
        ctx,
        P,
        foot(0.01).map(([x, y]) => [x + 0.05, y - 0.03, z0 + 0.002] as V3),
        "#000000",
      );
      ctx.restore();
      drawBox(ctx, P, foot(0.008), z0, z0 + 0.045, "#3b434a");
      drawBox(ctx, P, foot(0), z0 + 0.045, z0 + SLIDER_HEIGHT, "#f59e0b", "#fbbf24");
      drawBox(ctx, P, foot(0.002), z0 + 0.11, z0 + 0.14, "#fff7e0");
    },
  };
}

// ── the flag and the ball ─────────────────────────────────────────────────

function flagItem(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  hole: MiniHole,
  theme: Theme,
  st: SceneState,
): Item {
  const { x, y } = hole.cup;
  const z = groundHeight(hole, x, y);
  return {
    depth: depthOf(P, x, y, z),
    draw: () => {
      const bot = P.project([x, y, z - 0.04]);
      const top = P.project([x, y, z + 0.88]);
      if (!bot || !top) return;
      // Fade the flag when the ball is right beside it, so it never hides the putt.
      const near = Math.hypot(st.ball.x - x, st.ball.y - y) < 1.2;
      ctx.save();
      if (near) ctx.globalAlpha = 0.35;
      const lw = Math.max(1.5, (P.view.focal * 0.014) / bot[2]);
      ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(0,0,0,0.25)";
      ctx.lineWidth = lw + 1;
      ctx.beginPath();
      ctx.moveTo(bot[0], bot[1]);
      ctx.lineTo(top[0], top[1]);
      ctx.stroke();
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = lw;
      ctx.stroke();
      // The flag, rippling downwind.
      const wind = hole.wind;
      const a = wind.speed > 0 ? wind.angle : 0.6;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const L = 0.34;
      const upper: V3[] = [];
      const lower: V3[] = [];
      const speed = 3 + wind.speed * 0.6;
      for (let k = 0; k <= 6; k++) {
        const s = k / 6;
        const wave = Math.sin(st.now * speed - s * 5) * 0.035 * s;
        const px = x + dx * L * s - dy * wave;
        const py = y + dy * L * s + dx * wave;
        const droop = s * s * (wind.speed > 0 ? 0.03 : 0.12);
        upper.push([px, py, z + 0.86 - droop]);
        lower.push([px, py, z + 0.66 - droop]);
      }
      fillPoly(ctx, P, [...upper, ...lower.reverse()], theme.flag, shade(theme.flag, -0.3), 1);
      const ball = P.project([x, y, z + 0.9]);
      if (ball) {
        ctx.fillStyle = "#fcd34d";
        ctx.beginPath();
        ctx.arc(ball[0], ball[1], lw * 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    },
  };
}

function ballItem(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  hole: MiniHole,
  st: SceneState,
): Item {
  const { x, y, z } = st.ball;
  const g = groundHeight(hole, x, y);
  return {
    depth: depthOf(P, x, y, z) - 0.05,
    draw: () => {
      const R = BALL_DRAW_RADIUS * (1 - st.sinking * 0.6);
      const air = Math.max(0, z - g);
      // Shadow on the felt under the ball, offset away from the sun.
      const ground = P.project([x + 0.02 + air * 0.3, y + 0.015 + air * 0.2, g + 0.002]);
      const c = P.project([x, y, z + R * (1 - st.sinking)]);
      if (!c) return;
      const r = (P.view.focal * R) / c[2];
      if (ground && st.sinking < 0.5) {
        ctx.fillStyle = `rgba(0,0,0,${0.3 * (1 - Math.min(1, air * 2))})`;
        ctx.beginPath();
        ctx.ellipse(ground[0], ground[1], r * 1.05, r * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.save();
      ctx.globalAlpha = 1 - st.sinking;
      const gr = ctx.createRadialGradient(c[0] - r * 0.35, c[1] - r * 0.4, r * 0.1, c[0], c[1], r);
      gr.addColorStop(0, "#ffffff");
      gr.addColorStop(0.7, "#f1f3f5");
      gr.addColorStop(1, "#b9c0c7");
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(c[0], c[1], Math.max(2, r), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    },
  };
}

// ── overview map ──────────────────────────────────────────────────────────

/** The whole hole from above, for the map button. Higher felt is lighter. */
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
    const r = cellRect(c, hole.cell);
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
  // The felt, lit by its slope like the course itself, darker where it is lower.
  const step = 0.1;
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (const c of hole.cells) {
    const r = cellRect(c, hole.cell);
    for (let y = r.y0 + step / 2; y < r.y1; y += step)
      for (let x = r.x0 + step / 2; x < r.x1; x += step) {
        const z = feltAt(hole, x, y)[0];
        lo = Math.min(lo, z);
        hi = Math.max(hi, z);
      }
  }
  for (const c of hole.cells) {
    const r = cellRect(c, hole.cell);
    for (let y = r.y0; y < r.y1 - 1e-6; y += step)
      for (let x = r.x0; x < r.x1 - 1e-6; x += step) {
        const lie = feltAt(hole, x + step / 2, y + step / 2);
        const rel = hi - lo > 0.02 ? (lie[0] - lo) / (hi - lo) - 0.5 : 0;
        ctx.fillStyle = shade(theme.felt, slopeShade(lie[1], lie[2]) + rel * 0.25);
        ctx.fillRect(X(x), Y(y + step), step * scale + 0.6, step * scale + 0.6);
      }
  }
  const zonePath = (z: Zone) => {
    const r = Math.min(z.r, (z.x1 - z.x0) / 2, (z.y1 - z.y0) / 2) * scale;
    ctx.beginPath();
    ctx.roundRect(X(z.x0), Y(z.y1), (z.x1 - z.x0) * scale, (z.y1 - z.y0) * scale, r);
  };
  for (const s of hole.sand) {
    zonePath(s);
    ctx.fillStyle = theme.sand;
    ctx.fill();
  }
  for (const wr of hole.water) {
    zonePath(wr);
    ctx.fillStyle = theme.water;
    ctx.fill();
  }
  for (const b of hole.bridges) {
    ctx.fillStyle = "#b8875a";
    ctx.fillRect(
      X(b.rect.x0),
      Y(b.rect.y1),
      (b.rect.x1 - b.rect.x0) * scale,
      (b.rect.y1 - b.rect.y0) * scale,
    );
  }
  for (const r of hole.ramps) {
    const d = DIRS[r.dir];
    const cx = X((r.rect.x0 + r.rect.x1) / 2);
    const cy = Y((r.rect.y0 + r.rect.y1) / 2);
    ctx.fillStyle = shade(theme.felt, 0.25);
    ctx.fillRect(
      X(r.rect.x0),
      Y(r.rect.y1),
      (r.rect.x1 - r.rect.x0) * scale,
      (r.rect.y1 - r.rect.y0) * scale,
    );
    // Stripes across, and a chevron up the ramp.
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 2;
    const L = scale * 0.3;
    ctx.beginPath();
    ctx.moveTo(cx - d.x * L + d.y * L * 0.8, cy + d.y * L + d.x * L * 0.8);
    ctx.lineTo(cx + d.x * L, cy - d.y * L);
    ctx.lineTo(cx - d.x * L - d.y * L * 0.8, cy + d.y * L - d.x * L * 0.8);
    ctx.stroke();
  }
  for (const p of hole.posts) {
    ctx.fillStyle = theme.flag;
    ctx.beginPath();
    ctx.arc(X(p.x), Y(p.y), p.r * scale, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = theme.railTop;
  ctx.lineWidth = Math.max(2, RAIL_WIDTH * scale);
  ctx.lineCap = "square";
  for (const s of boundaryWalls(hole.cells, hole.cell)) {
    ctx.beginPath();
    ctx.moveTo(X(s.ax - s.nx * RAIL_WIDTH * 0.5), Y(s.ay - s.ny * RAIL_WIDTH * 0.5));
    ctx.lineTo(X(s.bx - s.nx * RAIL_WIDTH * 0.5), Y(s.by - s.ny * RAIL_WIDTH * 0.5));
    ctx.stroke();
  }
  ctx.lineCap = "butt";
  const box = (cx: number, cy: number, dir: number, along: number, across: number) => {
    const f = DIRS[dir];
    const pts = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([a, b]) => [
      cx + f.x * a * along + f.y * b * across,
      cy + f.y * a * along - f.x * b * across,
    ]);
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
    ctx.closePath();
  };
  for (const g of hole.gates) {
    box(g.x, g.y, g.dir, g.depth / 2, g.width / 2);
    ctx.fillStyle = STONE[hole.theme];
    ctx.fill();
    ctx.strokeStyle = shade(STONE[hole.theme], -0.4);
    ctx.lineWidth = 1;
    ctx.stroke();
    const f = DIRS[g.dir];
    for (const a of g.arches) {
      box(g.x + f.y * a.at, g.y - f.x * a.at, g.dir, g.depth / 2 + 0.01, a.w / 2);
      ctx.fillStyle = shade(theme.felt, 0.1);
      ctx.fill();
    }
  }
  for (const m of hole.windmills) {
    const f = DIRS[m.dir];
    box(m.x, m.y, m.dir, m.depth / 2, m.width / 2);
    ctx.fillStyle = "#c0392b";
    ctx.fill();
    box(m.x, m.y, m.dir, m.depth / 2 + 0.02, m.gap / 2);
    ctx.fillStyle = theme.felt;
    ctx.fill();
    // Blades, turning.
    const a = bladeAngle(m, t);
    ctx.strokeStyle = "#fff7e8";
    ctx.lineWidth = 3;
    const bx = m.x - f.x * (m.depth / 2 + 0.07);
    const by = m.y - f.y * (m.depth / 2 + 0.07);
    for (let b = 0; b < BLADE_COUNT; b++) {
      const len = Math.sin(a + (b * Math.PI * 2) / BLADE_COUNT) * m.width * 0.45;
      ctx.beginPath();
      ctx.moveTo(X(bx), Y(by));
      ctx.lineTo(X(bx + f.y * len), Y(by - f.x * len));
      ctx.stroke();
    }
  }
  for (const sw of hole.sweepers) {
    const [p, q] = sweeperEnds(sw, t);
    ctx.strokeStyle = theme.flag;
    ctx.lineWidth = Math.max(3, SWEEPER_HALF * 2 * scale);
    ctx.beginPath();
    ctx.moveTo(X(p.x), Y(p.y));
    ctx.lineTo(X(q.x), Y(q.y));
    ctx.stroke();
    ctx.fillStyle = "#5b6670";
    ctx.beginPath();
    ctx.arc(X(sw.x), Y(sw.y), SWEEPER_POST * scale, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const sl of hole.sliders) {
    const c = sliderAt(sl, t);
    const { hx, hy } = sliderHalf(sl);
    ctx.fillStyle = "#f59e0b";
    ctx.fillRect(X(c.x - hx), Y(c.y + hy), hx * 2 * scale, hy * 2 * scale);
  }
  // Tee, cup, ball.
  ctx.fillStyle = "#3d4952";
  ctx.fillRect(X(hole.tee.x - 0.24), Y(hole.tee.y + 0.14), 0.48 * scale, 0.28 * scale);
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
