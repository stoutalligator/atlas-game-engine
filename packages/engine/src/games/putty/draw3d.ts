// Small 3D drawing helpers shared by the sports' renderers: boxes with
// sun-shaded faces, ground shadows, preview dots and a far-target marker.

import { type Item, type Projector, type V3, depthOf, faceColor, fillPoly } from "./render.js";

/** A box standing on a quadrilateral footprint (counter-clockwise from above), from z0 to z1. */
export function boxItem(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  foot: [number, number][],
  z0: number,
  z1: number,
  color: string,
  top?: string,
  depthBias = 0,
): Item {
  const cx = foot.reduce((s, p) => s + p[0], 0) / foot.length;
  const cy = foot.reduce((s, p) => s + p[1], 0) / foot.length;
  return {
    depth: depthOf(P, cx, cy, (z0 + z1) / 2) + depthBias,
    draw: () => drawBox(ctx, P, foot, z0, z1, color, top),
  };
}

export function drawBox(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  foot: [number, number][],
  z0: number,
  z1: number,
  color: string,
  top?: string,
): void {
  const cam = P.cam;
  const n = foot.length;
  for (let i = 0; i < n; i++) {
    const a = foot[i];
    const b = foot[(i + 1) % n];
    // Outward normal for a counter-clockwise footprint.
    let nx = b[1] - a[1];
    let ny = -(b[0] - a[0]);
    const l = Math.hypot(nx, ny) || 1;
    nx /= l;
    ny /= l;
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    if ((cam.x - mx) * nx + (cam.y - my) * ny <= 0) continue;
    fillPoly(
      ctx,
      P,
      [
        [a[0], a[1], z0],
        [b[0], b[1], z0],
        [b[0], b[1], z1],
        [a[0], a[1], z1],
      ],
      faceColor(color, [nx, ny, 0]),
    );
  }
  if (cam.z > z1)
    fillPoly(
      ctx,
      P,
      foot.map(([x, y]) => [x, y, z1] as V3),
      top ?? faceColor(color, [0, 0, 1]),
    );
}

/** An oriented rectangle footprint: centre, half sizes along and across a heading. */
export function rectFoot(
  cx: number,
  cy: number,
  heading: number,
  halfAlong: number,
  halfAcross: number,
): [number, number][] {
  const fx = Math.cos(heading);
  const fy = Math.sin(heading);
  const rx = fy;
  const ry = -fx;
  return [
    [cx - fx * halfAlong - rx * halfAcross, cy - fy * halfAlong - ry * halfAcross],
    [cx - fx * halfAlong + rx * halfAcross, cy - fy * halfAlong + ry * halfAcross],
    [cx + fx * halfAlong + rx * halfAcross, cy + fy * halfAlong + ry * halfAcross],
    [cx + fx * halfAlong - rx * halfAcross, cy + fy * halfAlong - ry * halfAcross],
  ];
}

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

/** The shot preview: dots fading along a path. */
export function drawPreview(
  ctx: CanvasRenderingContext2D,
  P: Projector,
  pts: V3[],
  strong: boolean,
): void {
  ctx.save();
  pts.forEach((p, k) => {
    const s = P.project(p);
    if (!s) return;
    const r = Math.max(1.6, (P.view.focal * 0.02) / s[2]);
    ctx.globalAlpha = 0.95 * (1 - (k / pts.length) * 0.6);
    ctx.fillStyle = strong ? "#fde047" : "#ffffff";
    ctx.beginPath();
    ctx.arc(s[0], s[1], Math.min(r, 7), 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.restore();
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
): void {
  if (dist < 12) return;
  const s = P.project([x, y, z]);
  if (!s) return;
  const sx = Math.max(24, Math.min(P.view.w - 24, s[0]));
  const sy = Math.max(30, s[1] - 18);
  ctx.save();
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
