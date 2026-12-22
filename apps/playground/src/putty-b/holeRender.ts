// Stands in for the game's own hole drawing in the style B sandbox (see
// vite.puttyb.config.ts): the course is drawn in 3D on a canvas behind, and
// only the aiming aids are drawn on the game's canvas over it.
import { drawTargetMarker } from "../../../../packages/engine/src/games/putty/draw3d";
import { type GolfHole, groundZ } from "../../../../packages/engine/src/games/putty/hole";
import type { HoleScene } from "../../../../packages/engine/src/games/putty/holeRender";
import {
  type Projector,
  type V3,
  tracePoly,
  tracePolyline,
} from "../../../../packages/engine/src/games/putty/render";
import type { Course } from "./renderer";

export {
  drawPlan,
  heldRadius,
  tracerOf,
} from "../../../../packages/engine/src/games/putty/holeRender";
export type { ItemPose } from "../../../../packages/engine/src/games/putty/holeRender";

let course: Course | null = null;
export const useCourse = (c: Course | null) => {
  course = c;
};

export function drawHole(
  ctx: CanvasRenderingContext2D,
  h: GolfHole,
  P: Projector,
  st: HoleScene,
): void {
  if (!course) return;
  const cv = ctx.canvas;
  if (course.canvas.parentElement !== cv.parentElement) {
    cv.style.position = "relative";
    cv.parentElement?.insertBefore(course.canvas, cv);
  }
  course.draw(P, st.obj, st.now % 3600);
  ctx.clearRect(0, 0, P.view.w, P.view.h);

  const tr = st.obj?.tracer;
  if (tr && tr.length > 1) {
    const sp = tr.map((p) => P.project(p));
    ctx.save();
    ctx.lineCap = "round";
    for (let k = 1; k < sp.length; k++) {
      const a = sp[k - 1];
      const b = sp[k];
      if (!a || !b) continue;
      const u = k / (sp.length - 1);
      ctx.strokeStyle = `rgba(255,255,255,${(0.7 * u * u * (k === sp.length - 1 ? 0.4 : 1)).toFixed(3)})`;
      ctx.lineWidth = 0.8 + 2.6 * u;
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.stroke();
    }
    ctx.restore();
  }
  if (st.guide) {
    const { from, angle, length } = st.guide;
    const pts: V3[] = [];
    for (let d = 0.3; d <= length; d += 0.25) {
      const x = from.x + Math.cos(angle) * d;
      const y = from.y + Math.sin(angle) * d;
      pts.push([x, y, groundZ(h, x, y) + 0.01]);
    }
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
    const ring = Array.from({ length: 28 }, (_, k): V3 => {
      const a = (k / 28) * Math.PI * 2;
      const x = to.x + Math.cos(a) * r;
      const y = to.y + Math.sin(a) * r;
      return [x, y, groundZ(h, x, y) + 0.02];
    });
    if (tracePoly(ctx, P, ring)) {
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
  if (Math.hypot(h.pin.x - P.cam.x, h.pin.y - P.cam.y) > 40)
    drawTargetMarker(
      ctx,
      P,
      h.pin.x,
      h.pin.y,
      groundZ(h, h.pin.x, h.pin.y) + 2.6,
      Math.hypot(h.pin.x - (st.obj ?? st.spot).x, h.pin.y - (st.obj ?? st.spot).y),
      "#ef4444",
      st.obj ? (P.project([st.obj.x, st.obj.y, st.obj.z])?.slice(0, 2) as [number, number]) : null,
    );
}
