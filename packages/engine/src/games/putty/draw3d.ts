// Small drawing helpers: a ground shadow under something in the air, and a
// marker over a far target with its distance.

import type { Projector } from "./render.js";

/** A soft shadow on the ground under something in the air. */
export function groundShadow(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  x: number,
  y: number,
  r: number,
  height: number,
  ground = 0,
): void {
  const g = P.project([x + height * 0.25, y + height * 0.18, ground + 0.002]);
  if (!g) return;
  const px = (P.view.focal * r) / g[2];
  ctx.fillStyle = `rgba(0,0,0,${0.26 / (1 + height * 0.6)})`;
  ctx.beginPath();
  ctx.ellipse(g[0], g[1], px * 1.1, px * 0.45, 0, 0, Math.PI * 2);
  ctx.fill();
}

/** A marker over a far target with its distance, so it can be found on a small screen. */
export function drawTargetMarker(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  x: number,
  y: number,
  z: number,
  dist: number,
  color: string,
  /** Where the item is on screen: the marker fades when it would cover it. */
  avoid: [number, number] | null = null,
): void {
  if (dist < 12) return;
  const s = P.project([x, y, z]);
  if (!s) return;
  // Kept on screen, clear of the corner buttons.
  const sx = Math.max(28, Math.min(P.view.w - 76, s[0]));
  const sy = Math.max(66, s[1] - 22);
  ctx.save();
  if (avoid) {
    const near = Math.hypot((avoid[0] - sx) / 40, (avoid[1] - (sy - 8)) / 30);
    ctx.globalAlpha = Math.max(0.2, Math.min(1, near));
  }
  ctx.fillStyle = color;
  ctx.strokeStyle = "rgba(255,255,255,0.95)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(sx, sy + 8);
  ctx.lineTo(sx - 7, sy - 2);
  ctx.lineTo(sx + 7, sy - 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.font = "800 12px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(0,0,0,0.45)";
  const label = `${Math.round(dist)} m`;
  ctx.strokeText(label, sx, sy - 5);
  ctx.fillStyle = "#fff";
  ctx.fillText(label, sx, sy - 5);
  ctx.restore();
}
