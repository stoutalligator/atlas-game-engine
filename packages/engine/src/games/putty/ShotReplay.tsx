// The round played back on the hole's map for the end card: each shot's
// path drawn out from where it was played, with the item's own picture
// riding along it (bigger as it flies higher), one shot after another.
// There's no golfer to draw, so the map shows where each shot came from.

import { useEffect, useRef, useState } from "react";
import type { ShotLog } from "./PuttyPlay.js";
import { reducedMotion } from "./PuttyPlay.js";
import type { GolfHole } from "./hole.js";
import { type PlanMap, drawPlan } from "./holeRender.js";
import { drawItemIcon } from "./sprites.js";

/** Seconds each shot takes to play back, and the pause between them. */
const SHOT_TIME = 1.3;
const GAP = 0.25;

/** A shot's points: its saved path, or a gentle arc from where it was played to where it stopped. */
function pointsOf(l: ShotLog): [number, number, number][] {
  if (l.path && l.path.length > 1) return l.path;
  const d = Math.hypot(l.to.x - l.from.x, l.to.y - l.from.y);
  return Array.from({ length: 12 }, (_, k) => {
    const t = k / 11;
    return [
      l.from.x + (l.to.x - l.from.x) * t,
      l.from.y + (l.to.y - l.from.y) * t,
      Math.sin(Math.PI * t) * d * 0.12,
    ];
  });
}

const COLORS = ["#fde047", "#fb923c", "#f472b6", "#a78bfa", "#38bdf8", "#4ade80", "#f87171"];

export function ShotReplay({ hole, log }: { hole: GolfHole; log: ShotLog[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [run, setRun] = useState(0);
  const still = reducedMotion();

  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx || !log.length) return;
    void run;
    const shots = log.map(pointsOf);
    const total = shots.length * (SHOT_TIME + GAP);
    const start = performance.now();
    let raf = 0;
    // The map underneath, drawn once.
    const base = document.createElement("canvas");
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = cv.clientWidth;
    const h = cv.clientHeight;
    cv.width = base.width = Math.round(w * dpr);
    cv.height = base.height = Math.round(h * dpr);
    const bctx = base.getContext("2d");
    if (!bctx) return;
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const map: PlanMap = drawPlan(bctx, hole, w, h, { ball: null, trail: [], aim: null });

    const frame = () => {
      const el = still ? total : (performance.now() - start) / 1000;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(base, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      shots.forEach((pts, i) => {
        const t0 = i * (SHOT_TIME + GAP);
        if (el < t0) return;
        const f = Math.min(1, (el - t0) / SHOT_TIME);
        const upto = f * (pts.length - 1);
        const color = COLORS[i % COLORS.length];
        // The path so far: dark under, colour on top.
        const line = () => {
          ctx.beginPath();
          for (let k = 0; k <= Math.floor(upto); k++) {
            const [x, y] = map({ x: pts[k][0], y: pts[k][1] });
            if (k) ctx.lineTo(x, y);
            else ctx.moveTo(x, y);
          }
          const k0 = Math.floor(upto);
          if (k0 < pts.length - 1) {
            const u = upto - k0;
            const [x, y] = map({
              x: pts[k0][0] + (pts[k0 + 1][0] - pts[k0][0]) * u,
              y: pts[k0][1] + (pts[k0 + 1][1] - pts[k0][1]) * u,
            });
            ctx.lineTo(x, y);
          }
        };
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.strokeStyle = "rgba(0,0,0,0.35)";
        ctx.lineWidth = 3.5;
        line();
        ctx.stroke();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        line();
        ctx.stroke();
        // Where it was played from: a numbered dot.
        const [sx, sy] = map({ x: pts[0][0], y: pts[0][1] });
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(sx, sy, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#111827";
        ctx.font = "bold 8px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(i + 1), sx, sy + 0.5);
        // The item at the head of its path, lifted and grown with its height.
        const k0 = Math.min(pts.length - 2, Math.floor(upto));
        const u = upto - k0;
        const a = pts[k0];
        const b = pts[k0 + 1] ?? a;
        const z = a[2] + (b[2] - a[2]) * u;
        const [hx, hy] = map({ x: a[0] + (b[0] - a[0]) * u, y: a[1] + (b[1] - a[1]) * u });
        const lift = Math.min(10, z * 0.35);
        const s = 16 + Math.min(10, z * 0.4);
        ctx.fillStyle = "rgba(0,0,0,0.25)";
        ctx.beginPath();
        ctx.ellipse(hx, hy, s * 0.3, s * 0.14, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.translate(hx - s / 2, hy - s / 2 - lift);
        drawItemIcon(ctx, log[i].item, s);
        ctx.restore();
      });
      if (el < total) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [hole, log, run, still]);

  if (!log.length) return null;
  return (
    <div className="pt-replay">
      <canvas ref={ref} className="pt-replay-map" aria-label="Your shots on the hole's map" />
      {!still && (
        <button type="button" className="pt-replay-again" onClick={() => setRun((r) => r + 1)}>
          ↻ Replay
        </button>
      )}
    </div>
  );
}
