// Draws a Putty bowling lane from behind the ball: a maple lane on a raised
// platform in the park, gutters, the moving blockers, ramps and pits, and
// toy pins at the far end under a striped hood.

import {
  BALL_R,
  type BowlFrame,
  type BowlingLane,
  GUTTER,
  LANE_WIDTH,
  PIN_H,
  type PinFrame,
  sliderX,
  sweeperBar,
} from "./bowling.js";
import { boxItem, drawBox, groundShadow } from "./draw3d.js";
import {
  type Item,
  type Projector,
  type V3,
  decorItem,
  depthOf,
  drawBackdrop,
  drawWeatherOverlay,
  fillPoly,
  rectPts,
  shade,
  tracePolyline,
} from "./render.js";
import { THEMES } from "./themes.js";

const HALF = LANE_WIDTH / 2;
const WOOD = "#e8c48c";
const WOOD_DRY = "#efcf9c";
const PLATFORM = "#7c5a3c";
export const BALL_COLOR = "#2f5fe0";

export interface BowlScene {
  t: number;
  now: number;
  frame: BowlFrame;
}

export function drawBowling(
  ctx: CanvasRenderingContext2D,
  lane: BowlingLane,
  P: Projector,
  st: BowlScene,
): void {
  const theme = THEMES[lane.theme];
  drawBackdrop(ctx, P, lane);
  const end = lane.deckEnd + 0.9;
  const outer = HALF + GUTTER;
  // Platform shadow and the platform the lane sits on.
  ctx.save();
  ctx.globalAlpha = 0.18;
  fillPoly(ctx, P, rectPts(-outer - 0.35, -3.2, outer + 0.4, end + 0.4), "#1b2a1a");
  ctx.restore();
  fillPoly(ctx, P, rectPts(-outer - 0.2, -3, outer + 0.2, end, 0), PLATFORM);
  // Approach.
  fillPoly(ctx, P, rectPts(-outer, -3, outer, 0, 0.001), "#f3dcb2");
  // Gutters.
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -outer : HALF;
    const x1 = s < 0 ? -HALF : outer;
    fillPoly(ctx, P, rectPts(x0, 0, x1, lane.deckEnd, 0.001), "#59606b");
    fillPoly(ctx, P, rectPts(x0 + 0.03, 0, x1 - 0.03, lane.deckEnd, 0.002), "#474d57");
  }
  // The lane: oiled wood, then dry wood where the ball hooks.
  fillPoly(ctx, P, rectPts(-HALF, 0, HALF, lane.oil, 0.003), WOOD);
  fillPoly(ctx, P, rectPts(-HALF, lane.oil, HALF, lane.length - 0.4, 0.003), WOOD_DRY);
  fillPoly(ctx, P, rectPts(-HALF, lane.length - 0.4, HALF, lane.deckEnd, 0.003), "#f2d6a8");
  // Boards.
  ctx.save();
  ctx.strokeStyle = "rgba(150,100,50,0.22)";
  ctx.lineWidth = 1;
  for (let k = 1; k < 10; k++) {
    const x = -HALF + (k / 10) * LANE_WIDTH;
    tracePolyline(ctx, P, [
      [x, 0, 0.004],
      [x, lane.deckEnd, 0.004],
    ]);
    ctx.stroke();
  }
  ctx.restore();
  // Foul line, dots and arrows.
  fillPoly(ctx, P, rectPts(-outer, -0.02, outer, 0.02, 0.005), "#b91c1c");
  for (let k = -3; k <= 3; k++) {
    const x = k * 0.13;
    const y = 4.6 + Math.abs(k) * 0.3;
    fillPoly(
      ctx,
      P,
      [
        [x - 0.025, y, 0.005],
        [x + 0.025, y, 0.005],
        [x, y + 0.14, 0.005],
      ],
      "#7a4a22",
    );
    fillPoly(ctx, P, rectPts(x - 0.012, 2.1, x + 0.012, 2.13, 0.005), "#7a4a22");
  }
  // Pits.
  for (const p of lane.pits) {
    fillPoly(ctx, P, rectPts(p.x0, p.y0, p.x1, p.y1, 0.006), "#22262e");
    fillPoly(ctx, P, rectPts(p.x0 + 0.03, p.y0 + 0.08, p.x1 - 0.03, p.y1, 0.007), "#0f1217");
  }
  for (const r of lane.ramps) {
    fillPoly(ctx, P, rectPts(-outer - 0.2, r.y1, outer + 0.2, r.y1 + r.gap, 0.006), "#0f1217");
  }
  // Pin deck spots.
  for (const pin of lane.pins) {
    ctx.save();
    ctx.globalAlpha = 0.35;
    fillPoly(
      ctx,
      P,
      rectPts(pin.x - 0.03, pin.y - 0.03, pin.x + 0.03, pin.y + 0.03, 0.004),
      "#b45309",
    );
    ctx.restore();
  }
  // Pit behind the deck.
  fillPoly(ctx, P, rectPts(-outer, lane.deckEnd, outer, end, 0.004), "#1c1f26");

  const items: Item[] = [];
  // Side boards by the pins, and the hood over the pit.
  for (const s of [-1, 1]) {
    const x = s * (outer + 0.04);
    items.push(
      boxItem(
        ctx,
        P,
        [
          [x - 0.04, lane.length - 1.2],
          [x + 0.04, lane.length - 1.2],
          [x + 0.04, end],
          [x - 0.04, end],
        ],
        0,
        0.55,
        theme.flag,
      ),
    );
  }
  items.push({
    depth: depthOf(P, 0, end, 0.8),
    draw: () => {
      drawBox(
        ctx,
        P,
        [
          [-outer - 0.1, end],
          [outer + 0.1, end],
          [outer + 0.1, end + 0.3],
          [-outer - 0.1, end + 0.3],
        ],
        0,
        1.3,
        "#334155",
      );
      // Stripes on the hood face.
      for (let k = 0; k < 4; k++) {
        const x0 = -outer + (k / 4) * outer * 2;
        fillPoly(
          ctx,
          P,
          [
            [x0 + 0.05, end - 0.001, 0.75],
            [x0 + outer / 2 - 0.05, end - 0.001, 0.75],
            [x0 + outer / 2 - 0.05, end - 0.001, 1.15],
            [x0 + 0.05, end - 0.001, 1.15],
          ],
          k % 2 ? "#ffffff" : theme.flag,
        );
      }
    },
  });
  // Ramps.
  for (const r of lane.ramps) {
    items.push({
      depth: depthOf(P, 0, (r.y0 + r.y1) / 2, r.height / 2),
      draw: () => {
        const top: V3[] = [
          [-HALF, r.y0, 0.003],
          [HALF, r.y0, 0.003],
          [HALF, r.y1, r.height],
          [-HALF, r.y1, r.height],
        ];
        fillPoly(ctx, P, top, shade(WOOD, 0.08), shade(WOOD, -0.2), 1);
        for (const s of [-1, 1])
          fillPoly(
            ctx,
            P,
            [
              [s * HALF, r.y0, 0],
              [s * HALF, r.y1, 0],
              [s * HALF, r.y1, r.height],
            ],
            shade(PLATFORM, 0.1),
          );
        // Chevrons up the ramp.
        ctx.save();
        ctx.strokeStyle = theme.flag;
        ctx.lineWidth = Math.max(1.5, P.view.focal * 0.004);
        for (let k = 1; k <= 2; k++) {
          const f = k / 3;
          const y = r.y0 + (r.y1 - r.y0) * f;
          const z = r.height * f + 0.004;
          tracePolyline(ctx, P, [
            [-0.25, y - 0.1, z - 0.01],
            [0, y + 0.05, z + 0.005],
            [0.25, y - 0.1, z - 0.01],
          ]);
          ctx.stroke();
        }
        ctx.restore();
      },
    });
  }
  // Blockers.
  for (const b of lane.blockers) {
    if (b.kind === "slider") {
      const x = sliderX(b, st.t);
      items.push(
        boxItem(
          ctx,
          P,
          [
            [x - b.w / 2, b.y - b.d / 2],
            [x + b.w / 2, b.y - b.d / 2],
            [x + b.w / 2, b.y + b.d / 2],
            [x - b.w / 2, b.y + b.d / 2],
          ],
          0,
          b.h,
          "#ef4444",
          "#fca5a5",
        ),
      );
      // Its rail across the lane.
      fillPoly(
        ctx,
        P,
        rectPts(-outer, b.y - 0.02, outer, b.y + 0.02, 0.006),
        "rgba(60,60,70,0.55)",
      );
    } else {
      const [p, q] = sweeperBar(b, st.t);
      const a = Math.atan2(q.y - p.y, q.x - p.x);
      const len = Math.hypot(q.x - p.x, q.y - p.y);
      const nx = -Math.sin(a) * (b.d / 2);
      const ny = Math.cos(a) * (b.d / 2);
      items.push(
        boxItem(
          ctx,
          P,
          [
            [p.x + nx, p.y + ny],
            [p.x - nx, p.y - ny],
            [q.x - nx, q.y - ny],
            [q.x + nx, q.y + ny],
          ] as [number, number][],
          0.04,
          b.h,
          "#f59e0b",
          "#fde68a",
          -len * 0.2,
        ),
      );
      items.push(
        boxItem(
          ctx,
          P,
          [
            [b.cx - 0.06, b.y - 0.06],
            [b.cx + 0.06, b.y - 0.06],
            [b.cx + 0.06, b.y + 0.06],
            [b.cx - 0.06, b.y + 0.06],
          ],
          0,
          b.h + 0.06,
          "#64748b",
        ),
      );
    }
  }
  for (const d of lane.decor) {
    const it = decorItem(ctx, P, d, theme, st.now);
    if (it) items.push(it);
  }
  for (const pin of st.frame.pins) if (!pin.out || pin.z > -0.2) items.push(pinItem(ctx, P, pin));
  items.push(ballItem(ctx, P, st.frame));
  items.sort((a, b) => b.depth - a.depth);
  for (const it of items) it.draw();
  drawWeatherOverlay(ctx, P, lane, st.now);
}

function pinItem(ctx: CanvasRenderingContext2D, P: Projector, pin: PinFrame): Item {
  const base: V3 = [pin.x, pin.y, Math.max(-0.1, pin.z)];
  const s = Math.sin(pin.tilt);
  const c = Math.cos(pin.tilt);
  const topW: V3 = [
    pin.x + Math.cos(pin.dir) * s * PIN_H,
    pin.y + Math.sin(pin.dir) * s * PIN_H,
    base[2] + c * PIN_H + (pin.tilt > 0.2 ? 0.05 : 0),
  ];
  return {
    depth: depthOf(P, pin.x, pin.y, 0.15),
    draw: () => {
      const b = P.project(base);
      const t = P.project(topW);
      if (!b || !t) return;
      const px = P.view.focal / b[2];
      if (pin.tilt < 0.3) {
        ctx.fillStyle = "rgba(0,0,0,0.2)";
        ctx.beginPath();
        ctx.ellipse(b[0] + px * 0.02, b[1], px * 0.07, px * 0.025, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      const ang = Math.atan2(t[1] - b[1], t[0] - b[0]);
      const len = Math.max(Math.hypot(t[0] - b[0], t[1] - b[1]), px * 0.12);
      ctx.save();
      ctx.translate(b[0], b[1]);
      ctx.rotate(ang + Math.PI / 2);
      // Pin profile along −y: base, belly, neck, head.
      const L = len;
      const W = px * 0.06;
      ctx.fillStyle = "#fbfbf7";
      ctx.strokeStyle = "rgba(90,90,90,0.55)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-W * 0.55, 0);
      ctx.bezierCurveTo(-W * 1.15, -L * 0.18, -W * 1.05, -L * 0.42, -W * 0.45, -L * 0.62);
      ctx.bezierCurveTo(-W * 0.35, -L * 0.7, -W * 0.75, -L * 0.82, -W * 0.6, -L * 0.92);
      ctx.arc(0, -L * 0.9, W * 0.6, Math.PI, 0);
      ctx.bezierCurveTo(W * 0.75, -L * 0.82, W * 0.35, -L * 0.7, W * 0.45, -L * 0.62);
      ctx.bezierCurveTo(W * 1.05, -L * 0.42, W * 1.15, -L * 0.18, W * 0.55, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Neck stripes.
      ctx.fillStyle = "#dc2626";
      ctx.fillRect(-W * 0.48, -L * 0.71, W * 0.96, L * 0.035);
      ctx.fillRect(-W * 0.5, -L * 0.665, W * 1.0, L * 0.035);
      // Shine.
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.beginPath();
      ctx.ellipse(-W * 0.4, -L * 0.33, W * 0.18, L * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    },
  };
}

function ballItem(ctx: CanvasRenderingContext2D, P: Projector, f: BowlFrame): Item {
  return {
    depth: depthOf(P, f.x, f.y, 0.1) - 0.05,
    draw: () => {
      if (f.z < -0.35) return;
      if (f.z > 0.05) groundShadow(ctx, P, f.x, f.y, BALL_R, f.z);
      const c = P.project([f.x, f.y, f.z + BALL_R]);
      if (!c) return;
      const r = (P.view.focal * BALL_R) / c[2];
      if (f.z <= 0.05) {
        ctx.fillStyle = "rgba(0,0,0,0.25)";
        ctx.beginPath();
        ctx.ellipse(c[0] + r * 0.15, c[1] + r * 0.9, r * 1.0, r * 0.32, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      const g = ctx.createRadialGradient(c[0] - r * 0.35, c[1] - r * 0.4, r * 0.1, c[0], c[1], r);
      g.addColorStop(0, shade(BALL_COLOR, 0.55));
      g.addColorStop(0.6, BALL_COLOR);
      g.addColorStop(1, shade(BALL_COLOR, -0.45));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(c[0], c[1], Math.max(2, r), 0, Math.PI * 2);
      ctx.fill();
      // Finger holes rolling over the top.
      const ph = f.roll % (Math.PI * 2);
      if (Math.cos(ph) > 0) {
        const oy = -Math.sin(ph) * r * 0.55;
        ctx.fillStyle = "rgba(10,15,40,0.8)";
        for (const [ox, dy] of [
          [-0.22, 0],
          [0.22, 0],
          [0, 0.35],
        ]) {
          ctx.beginPath();
          ctx.arc(c[0] + ox * r, c[1] + oy + dy * r * Math.cos(ph), r * 0.09, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    },
  };
}

/** The lane from above, for the map button. */
export function drawBowlingPlan(
  ctx: CanvasRenderingContext2D,
  lane: BowlingLane,
  w: number,
  h: number,
  frame: BowlFrame,
  t: number,
): void {
  const theme = THEMES[lane.theme];
  ctx.fillStyle = theme.ground;
  ctx.fillRect(0, 0, w, h);
  const outer = HALF + GUTTER;
  const len = lane.deckEnd + 1;
  const scale = Math.min((w * 0.5) / (outer * 2), (h - 30) / (len + 1));
  const X = (x: number) => w / 2 + x * scale;
  const Y = (y: number) => h - 15 - (y + 0.5) * scale;
  ctx.fillStyle = "#59606b";
  ctx.fillRect(X(-outer), Y(lane.deckEnd), outer * 2 * scale, lane.deckEnd * scale);
  ctx.fillStyle = WOOD;
  ctx.fillRect(X(-HALF), Y(lane.deckEnd), LANE_WIDTH * scale, lane.deckEnd * scale);
  ctx.fillStyle = "#111827";
  for (const p of lane.pits)
    ctx.fillRect(X(p.x0), Y(p.y1), (p.x1 - p.x0) * scale, (p.y1 - p.y0) * scale);
  for (const r of lane.ramps) {
    ctx.fillRect(X(-outer), Y(r.y1 + r.gap), outer * 2 * scale, r.gap * scale);
    ctx.fillStyle = shade(WOOD, -0.2);
    ctx.fillRect(X(-HALF), Y(r.y1), LANE_WIDTH * scale, (r.y1 - r.y0) * scale);
    ctx.fillStyle = "#111827";
  }
  for (const b of lane.blockers) {
    if (b.kind === "slider") {
      ctx.fillStyle = "#ef4444";
      const x = sliderX(b, t);
      ctx.fillRect(X(x - b.w / 2), Y(b.y + b.d / 2), b.w * scale, b.d * scale);
    } else {
      const [p, q] = sweeperBar(b, t);
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = Math.max(3, b.d * scale);
      ctx.beginPath();
      ctx.moveTo(X(p.x), Y(p.y));
      ctx.lineTo(X(q.x), Y(q.y));
      ctx.stroke();
    }
  }
  for (const p of frame.pins) {
    if (p.out || p.tilt > 0.5) continue;
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = "#b91c1c";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(X(p.x), Y(p.y), Math.max(3, 0.06 * scale), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = BALL_COLOR;
  ctx.beginPath();
  ctx.arc(X(frame.x), Y(frame.y), Math.max(4, BALL_R * scale), 0, Math.PI * 2);
  ctx.fill();
}
