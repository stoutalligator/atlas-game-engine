import { drawTargetMarker } from "../../../../packages/engine/src/games/putty/draw3d";
import { groundZ } from "../../../../packages/engine/src/games/putty/hole";
import { drawHole } from "../../../../packages/engine/src/games/putty/holeRender";
import { THEMES } from "../../../../packages/engine/src/games/putty/themes";
import { createLook } from "./gl";
import { drawRich } from "./rich2d";
import { SCENES } from "./scenes";

// ?look=today|rich|stylised|real & scene=park|island
const q = new URLSearchParams(location.search);
const look = q.get("look") ?? "stylised";
const sc = SCENES[q.get("scene") ?? "park"];
const W = 390;
const H = 600;
const D = Number(q.get("dpr") ?? 2);
const mk = () => {
  const c = document.createElement("canvas");
  c.width = W * D;
  c.height = H * D;
  c.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${H}px`;
  document.body.append(c);
  return c;
};
const P = sc.project(W, H);
const { hole: h, ball } = sc;
const out: Record<string, unknown> = { look };
if (look === "today" || look === "rich") {
  const ctx = mk().getContext("2d") as CanvasRenderingContext2D;
  ctx.scale(D, D);
  const go =
    look === "today"
      ? () =>
          drawHole(ctx, h, P, {
            now: 3,
            obj: {
              item: "soccer",
              ...ball,
              z: groundZ(h, ball.x, ball.y) + ball.up,
              h: P.cam.yaw,
              pitch: 0,
              spin: 0.3,
              stuck: false,
            },
            spot: ball,
            aim: null,
            guide: null,
            trail: [],
          })
      : () => drawRich(ctx, h, P, 3, ball);
  const t = performance.now();
  go();
  out.buildMs = Math.round(performance.now() - t);
  (window as unknown as { FRAME: () => void }).FRAME = go;
} else {
  const cv = mk();
  const g = createLook(cv, h, look === "real", P, ball);
  Object.assign(out, g.stats);
  (window as unknown as { FRAME: () => void }).FRAME = () => g.render(performance.now() / 1000);
  const o = mk().getContext("2d") as CanvasRenderingContext2D;
  o.scale(D, D);
  drawTargetMarker(
    o,
    P,
    h.pin.x,
    h.pin.y,
    groundZ(h, h.pin.x, h.pin.y) + 2.6,
    Math.hypot(h.pin.x - ball.x, h.pin.y - ball.y),
    THEMES[h.theme].flag,
  );
}
(window as unknown as { DONE: unknown }).DONE = out;
