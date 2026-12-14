// Draws an open-field Putty course (cornhole or disc golf) from behind the
// thrower: mown fairway, ponds, sand, hedges and trees, then the board or
// basket, and the bag or disc in flight.

import {
  BOARD_BACK,
  BOARD_FRONT,
  BOARD_L,
  BOARD_W,
  HOLE_R,
  HOLE_U,
  boardSurface,
  boardWorld,
} from "./cornhole.js";
import { BASKET } from "./disc.js";
import { boxItem, drawTargetMarker, groundShadow } from "./draw3d.js";
import type { FieldHole, Patch } from "./field.js";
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
  tracePolyline,
} from "./render.js";
import { THEMES } from "./themes.js";

export const BAG_COLOR = "#dc2626";
export const DISC_COLORS = { driver: "#f97316", mid: "#a855f7", putter: "#facc15" } as const;

export interface FieldObject {
  x: number;
  y: number;
  z: number;
  /** Bag: turn. Disc: heading and bank. */
  spin: number;
  heading?: number;
  bank?: number;
  color: string;
  visible: boolean;
}

export interface FieldScene {
  now: number;
  obj: FieldObject;
  /** The spot the next throw is from (draws a marker when the object is away). */
  spot: { x: number; y: number };
}

const patchPts = (p: Patch, z: number, n = 28): V3[] =>
  Array.from({ length: n }, (_, k) => {
    const a = (k / n) * Math.PI * 2;
    const u = Math.cos(a) * p.rx;
    const v = Math.sin(a) * p.ry;
    return [
      p.x + u * Math.cos(p.rot) - v * Math.sin(p.rot),
      p.y + u * Math.sin(p.rot) + v * Math.cos(p.rot),
      z,
    ] as V3;
  });

export function drawField(
  ctx: CanvasRenderingContext2D,
  hole: FieldHole,
  P: Projector,
  st: FieldScene,
): void {
  const theme = THEMES[hole.theme];
  drawBackdrop(ctx, P, hole);
  const fair = mix(theme.felt, theme.ground, 0.45);
  const W = hole.fairwayWidth;
  // Fairway: a band along the centre line with round joins, and mowing stripes.
  const segs = hole.fairway;
  for (let i = 0; i + 1 < segs.length; i++) {
    const a = segs[i];
    const b = segs[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const fx = (b.x - a.x) / len;
    const fy = (b.y - a.y) / len;
    const rx = fy * (W / 2);
    const ry = -fx * (W / 2);
    const stripe = hole.sport === "cornhole" ? 1.2 : 6;
    const n = Math.max(1, Math.ceil(len / stripe));
    for (let k = 0; k < n; k++) {
      const t0 = (k / n) * len;
      const t1 = ((k + 1) / n) * len;
      const p0 = { x: a.x + fx * t0, y: a.y + fy * t0 };
      const p1 = { x: a.x + fx * t1, y: a.y + fy * t1 };
      fillPoly(
        ctx,
        P,
        [
          [p0.x - rx, p0.y - ry, 0.001],
          [p0.x + rx, p0.y + ry, 0.001],
          [p1.x + rx, p1.y + ry, 0.001],
          [p1.x - rx, p1.y - ry, 0.001],
        ],
        k % 2 ? shade(fair, -0.04) : fair,
      );
    }
    if (i > 0)
      fillPoly(ctx, P, patchPts({ x: a.x, y: a.y, rx: W / 2, ry: W / 2, rot: 0 }, 0.001), fair);
  }
  for (const s of hole.sand)
    fillPoly(ctx, P, patchPts(s, 0.003), theme.sand, shade(theme.sand, -0.12), 1);
  for (const w of hole.water) {
    fillPoly(
      ctx,
      P,
      patchPts({ ...w, rx: w.rx + 0.15, ry: w.ry + 0.15 }, 0.003),
      shade(theme.sand, -0.05),
    );
    fillPoly(ctx, P, patchPts(w, 0.004), theme.water);
    ctx.save();
    ctx.strokeStyle = theme.waterHi;
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = Math.max(1, P.view.focal * 0.003);
    const rows = 5;
    for (let k = 0; k < rows; k++) {
      const v = ((k + 0.5) / rows - 0.5) * 1.4 * w.ry;
      const shift = ((st.now * 0.2 + k * 0.37) % 1) - 0.5;
      const u0 = shift * w.rx;
      const pts: V3[] = [u0, u0 + w.rx * 0.25].map((u) => [
        w.x + u * Math.cos(w.rot) - v * Math.sin(w.rot),
        w.y + u * Math.sin(w.rot) + v * Math.cos(w.rot),
        0.005,
      ]);
      tracePolyline(ctx, P, pts);
      ctx.stroke();
    }
    ctx.restore();
  }
  // Tee pad.
  {
    const a = Math.atan2(segs[1].y - hole.tee.y, segs[1].x - hole.tee.x);
    const fx = Math.cos(a);
    const fy = Math.sin(a);
    const L = hole.sport === "cornhole" ? 0.6 : 1.6;
    const Wd = hole.sport === "cornhole" ? 0.6 : 0.9;
    fillPoly(
      ctx,
      P,
      [
        [hole.tee.x - fx * L * 0.4 + fy * Wd, hole.tee.y - fy * L * 0.4 - fx * Wd, 0.004],
        [hole.tee.x + fx * L * 0.6 + fy * Wd, hole.tee.y + fy * L * 0.6 - fx * Wd, 0.004],
        [hole.tee.x + fx * L * 0.6 - fy * Wd, hole.tee.y + fy * L * 0.6 + fx * Wd, 0.004],
        [hole.tee.x - fx * L * 0.4 - fy * Wd, hole.tee.y - fy * L * 0.4 + fx * Wd, 0.004],
      ],
      hole.sport === "cornhole" ? "#9ca3af" : "#a8a29e",
    );
  }
  // The spot to throw from, when the bag or disc is elsewhere.
  if (Math.hypot(st.spot.x - st.obj.x, st.spot.y - st.obj.y) > 0.5) {
    ctx.save();
    ctx.globalAlpha = 0.7;
    fillPoly(
      ctx,
      P,
      patchPts({ x: st.spot.x, y: st.spot.y, rx: 0.12, ry: 0.12, rot: 0 }, 0.006, 12),
      "#ffffff",
    );
    ctx.restore();
  }

  const items: Item[] = [];
  for (const d of hole.decor) {
    const it = decorItem(ctx, P, d, theme, st.now);
    if (it) items.push(it);
  }
  for (const t of hole.trees) {
    const it = decorItem(ctx, P, { kind: t.kind, x: t.x, y: t.y, s: t.s, v: t.v }, theme, st.now);
    if (it) items.push(it);
  }
  for (const h of hole.hedges) {
    const len = Math.hypot(h.bx - h.ax, h.by - h.ay);
    const n = Math.max(1, Math.ceil(len / 0.5));
    const fx = (h.bx - h.ax) / len;
    const fy = (h.by - h.ay) / len;
    for (let k = 0; k < n; k++) {
      const a = { x: h.ax + (fx * (len * k)) / n, y: h.ay + (fy * (len * k)) / n };
      const b = { x: h.ax + (fx * (len * (k + 1))) / n, y: h.ay + (fy * (len * (k + 1))) / n };
      const nx = -fy * 0.2;
      const ny = fx * 0.2;
      items.push(
        boxItem(
          ctx,
          P,
          [
            [a.x - nx, a.y - ny],
            [b.x - nx, b.y - ny],
            [b.x + nx, b.y + ny],
            [a.x + nx, a.y + ny],
          ],
          0,
          h.h,
          theme.leaves[0],
          shade(theme.leaves[0], 0.15),
        ),
      );
    }
  }
  if (hole.sport === "cornhole") items.push(boardItem(ctx, P, hole, theme.flag));
  else items.push(basketItem(ctx, P, hole));
  if (st.obj.visible) items.push(objectItem(ctx, P, hole, st.obj));
  items.sort((a, b) => b.depth - a.depth);
  for (const it of items) it.draw();
  const dist = Math.hypot(hole.target.x - P.cam.x, hole.target.y - P.cam.y);
  drawTargetMarker(
    ctx,
    P,
    hole.target.x,
    hole.target.y,
    hole.sport === "disc" ? 1.6 : 0.5,
    dist,
    theme.flag,
  );
  drawWeatherOverlay(ctx, P, hole, st.now);
}

function boardItem(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  hole: FieldHole,
  paint: string,
): Item {
  const c = hole.target;
  return {
    depth: depthOf(P, c.x, c.y, 0.2),
    draw: () => {
      const at = (u: number, w: number, z: number): V3 => {
        const p = boardWorld(hole, u, w);
        return [p.x, p.y, z];
      };
      const hl = BOARD_L / 2;
      const hw = BOARD_W / 2;
      // Shadow.
      ctx.save();
      ctx.globalAlpha = 0.2;
      fillPoly(
        ctx,
        P,
        [
          at(-hl, -hw, 0.002),
          at(-hl, hw, 0.002),
          at(hl + 0.15, hw + 0.05, 0.002),
          at(hl + 0.15, -hw + 0.05, 0.002),
        ],
        "#000",
      );
      ctx.restore();
      // Legs at the back.
      for (const w of [-hw + 0.04, hw - 0.04])
        fillPoly(
          ctx,
          P,
          [
            at(hl - 0.05, w - 0.02, 0),
            at(hl - 0.05, w + 0.02, 0),
            at(hl - 0.05, w + 0.02, BOARD_BACK),
            at(hl - 0.05, w - 0.02, BOARD_BACK),
          ],
          "#7c5a3c",
        );
      // Sides, front and back faces (whichever face the camera).
      const faces: { pts: V3[]; n: [number, number] }[] = [
        {
          pts: [
            at(-hl, -hw, 0),
            at(-hl, hw, 0),
            at(-hl, hw, BOARD_FRONT),
            at(-hl, -hw, BOARD_FRONT),
          ],
          n: [-1, 0],
        },
        {
          pts: [
            at(hl, -hw, BOARD_BACK - 0.05),
            at(hl, hw, BOARD_BACK - 0.05),
            at(hl, hw, BOARD_BACK),
            at(hl, -hw, BOARD_BACK),
          ],
          n: [1, 0],
        },
        {
          pts: [
            at(-hl, -hw, 0),
            at(hl, -hw, BOARD_BACK - 0.05),
            at(hl, -hw, BOARD_BACK),
            at(-hl, -hw, BOARD_FRONT),
          ],
          n: [0, -1],
        },
        {
          pts: [
            at(-hl, hw, 0),
            at(hl, hw, BOARD_BACK - 0.05),
            at(hl, hw, BOARD_BACK),
            at(-hl, hw, BOARD_FRONT),
          ],
          n: [0, 1],
        },
      ];
      const fx = Math.cos(hole.facing);
      const fy = Math.sin(hole.facing);
      for (const f of faces) {
        const nx = fx * f.n[0] + fy * f.n[1];
        const ny = fy * f.n[0] - fx * f.n[1];
        const m = f.pts[0];
        if ((P.cam.x - m[0]) * nx + (P.cam.y - m[1]) * ny <= 0) continue;
        fillPoly(ctx, P, f.pts, "#a0764e");
      }
      // Top, painted, with a stripe and the hole.
      const z = (u: number) => boardSurface(u) + 0.002;
      fillPoly(
        ctx,
        P,
        [at(-hl, -hw, z(-hl)), at(-hl, hw, z(-hl)), at(hl, hw, z(hl)), at(hl, -hw, z(hl))],
        "#f5ecd7",
        "#b08a5a",
        1,
      );
      fillPoly(
        ctx,
        P,
        [
          at(-0.15, -hw, z(-0.15) + 0.001),
          at(-0.15, hw, z(-0.15) + 0.001),
          at(0.05, hw, z(0.05) + 0.001),
          at(0.05, -hw, z(0.05) + 0.001),
        ],
        paint,
      );
      const ring: V3[] = Array.from({ length: 20 }, (_, k) => {
        const a = (k / 20) * Math.PI * 2;
        const u = HOLE_U + Math.cos(a) * HOLE_R;
        return at(u, Math.sin(a) * HOLE_R, z(u) + 0.002);
      });
      fillPoly(ctx, P, ring, "#1a1410");
    },
  };
}

function basketItem(ctx: CanvasRenderingContext2D, P: Projector, hole: FieldHole): Item {
  const { x, y } = hole.target;
  return {
    depth: depthOf(P, x, y, 0.8),
    draw: () => {
      const b = P.project([x, y, 0]);
      if (!b) return;
      const px = P.view.focal / b[2];
      ctx.fillStyle = "rgba(0,0,0,0.2)";
      ctx.beginPath();
      ctx.ellipse(b[0] + px * 0.1, b[1], px * 0.35, px * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
      const ring = (r: number, z: number): [number, number][] =>
        Array.from({ length: 16 }, (_, k) => {
          const a = (k / 16) * Math.PI * 2;
          const p = P.project([x + Math.cos(a) * r, y + Math.sin(a) * r, z]);
          return p ? [p[0], p[1]] : [b[0], b[1]];
        });
      const lw = Math.max(1, px * 0.02);
      // Pole.
      const top = P.project([x, y, BASKET.top]);
      if (!top) return;
      ctx.strokeStyle = "#9ca3af";
      ctx.lineWidth = Math.max(1.5, px * 0.04);
      ctx.beginPath();
      ctx.moveTo(b[0], b[1]);
      ctx.lineTo(top[0], top[1]);
      ctx.stroke();
      // Tray.
      const tray = ring(0.33, BASKET.low);
      const tray2 = ring(0.3, BASKET.low - 0.12);
      ctx.fillStyle = "#6b7280";
      ctx.beginPath();
      tray2.forEach(([sx, sy], i) => (i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy)));
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#9ca3af";
      ctx.beginPath();
      tray.forEach(([sx, sy], i) => (i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy)));
      ctx.closePath();
      ctx.fill();
      // Chains.
      const hi = ring(0.28, BASKET.high);
      const lo = ring(0.08, BASKET.low + 0.08);
      ctx.strokeStyle = "rgba(210,214,220,0.95)";
      ctx.lineWidth = lw;
      for (let k = 0; k < 16; k++) {
        ctx.beginPath();
        ctx.moveTo(hi[k][0], hi[k][1]);
        ctx.quadraticCurveTo(
          (hi[k][0] + lo[k][0]) / 2 + (lo[k][0] - b[0]) * 0.3,
          (hi[k][1] + lo[k][1]) / 2,
          lo[k][0],
          lo[k][1],
        );
        ctx.stroke();
      }
      // Top band, bright so it shows from far away.
      const band = ring(0.3, BASKET.top);
      ctx.strokeStyle = "#facc15";
      ctx.lineWidth = Math.max(2, px * 0.05);
      ctx.beginPath();
      band.forEach(([sx, sy], i) => (i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy)));
      ctx.closePath();
      ctx.stroke();
    },
  };
}

function objectItem(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  hole: FieldHole,
  o: FieldObject,
): Item {
  return {
    depth: depthOf(P, o.x, o.y, o.z) - 0.05,
    draw: () => {
      if (o.z < -0.02) return;
      const ground = hole.sport === "cornhole" ? 0 : 0;
      if (o.z > 0.06)
        groundShadow(ctx, P, o.x, o.y, hole.sport === "cornhole" ? 0.08 : 0.12, o.z, ground);
      if (hole.sport === "cornhole") {
        // A bag: a soft square, turning as it flies.
        const r = 0.085;
        const pts: V3[] = [0, 1, 2, 3].map((k) => {
          const a = o.spin + (k * Math.PI) / 2 + Math.PI / 4;
          return [o.x + Math.cos(a) * r * 1.2, o.y + Math.sin(a) * r * 1.2, o.z + 0.01];
        });
        const low: V3[] = pts.map((p) => [p[0], p[1], p[2] - 0.035]);
        fillPoly(ctx, P, low, shade(o.color, -0.35));
        fillPoly(ctx, P, pts, o.color, shade(o.color, -0.3), 1);
        return;
      }
      // A disc: a flat circle, banked across its heading.
      const h = o.heading ?? 0;
      const bank = o.bank ?? 0;
      const fx = Math.cos(h);
      const fy = Math.sin(h);
      const r = 0.12;
      const pts: V3[] = Array.from({ length: 16 }, (_, k) => {
        const a = (k / 16) * Math.PI * 2;
        const u = Math.cos(a) * r;
        const v = Math.sin(a) * r;
        return [
          o.x + fx * u + fy * v * Math.cos(bank),
          o.y + fy * u - fx * v * Math.cos(bank),
          o.z + 0.02 - v * Math.sin(bank),
        ];
      });
      fillPoly(ctx, P, pts, o.color, shade(o.color, -0.35), 1.5);
      const c = P.project([o.x, o.y, o.z + 0.025]);
      if (c) {
        ctx.fillStyle = "rgba(255,255,255,0.45)";
        ctx.beginPath();
        ctx.arc(c[0], c[1], Math.max(1, (P.view.focal * 0.03) / c[2]), 0, Math.PI * 2);
        ctx.fill();
      }
    },
  };
}

/** The course from above, for the map button. */
export function drawFieldPlan(
  ctx: CanvasRenderingContext2D,
  hole: FieldHole,
  w: number,
  h: number,
  obj: { x: number; y: number },
): void {
  const theme = THEMES[hole.theme];
  const pts = [...hole.fairway, hole.tee, hole.target];
  const pad = hole.fairwayWidth;
  const x0 = Math.min(...pts.map((p) => p.x)) - pad;
  const x1 = Math.max(...pts.map((p) => p.x)) + pad;
  const y0 = Math.min(...pts.map((p) => p.y)) - pad * 0.3;
  const y1 = Math.max(...pts.map((p) => p.y)) + pad * 0.3;
  const scale = Math.min(w / (x1 - x0), h / (y1 - y0));
  const X = (x: number) => w / 2 + (x - (x0 + x1) / 2) * scale;
  const Y = (y: number) => h / 2 - (y - (y0 + y1) / 2) * scale;
  ctx.fillStyle = theme.ground;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = mix(theme.felt, theme.ground, 0.45);
  ctx.lineWidth = hole.fairwayWidth * scale;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  hole.fairway.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y))));
  ctx.stroke();
  const patch = (p: Patch, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(X(p.x), Y(p.y), p.rx * scale, p.ry * scale, -p.rot, 0, Math.PI * 2);
    ctx.fill();
  };
  for (const s of hole.sand) patch(s, theme.sand);
  for (const s of hole.water) patch(s, theme.water);
  ctx.strokeStyle = theme.leaves[0];
  ctx.lineWidth = Math.max(3, 0.4 * scale);
  for (const hg of hole.hedges) {
    ctx.beginPath();
    ctx.moveTo(X(hg.ax), Y(hg.ay));
    ctx.lineTo(X(hg.bx), Y(hg.by));
    ctx.stroke();
  }
  for (const t of hole.trees) {
    ctx.fillStyle = theme.leaves[t.v % theme.leaves.length];
    ctx.beginPath();
    ctx.arc(X(t.x), Y(t.y), Math.max(2, t.s * 0.7 * scale), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "#9ca3af";
  ctx.fillRect(X(hole.tee.x) - 5, Y(hole.tee.y) - 3, 10, 6);
  if (hole.sport === "cornhole") {
    ctx.save();
    ctx.translate(X(hole.target.x), Y(hole.target.y));
    ctx.rotate(-hole.facing + Math.PI / 2);
    const bw = Math.max(6, BOARD_W * scale);
    const bl = Math.max(12, BOARD_L * scale);
    ctx.fillStyle = "#f5ecd7";
    ctx.fillRect(-bw / 2, -bl / 2, bw, bl);
    ctx.fillStyle = "#111";
    ctx.beginPath();
    ctx.arc(0, -(HOLE_U / BOARD_L) * bl, Math.max(2, HOLE_R * scale), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else {
    ctx.strokeStyle = "#facc15";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(X(hole.target.x), Y(hole.target.y), 6, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = "#111";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(X(obj.x), Y(obj.y), 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}
