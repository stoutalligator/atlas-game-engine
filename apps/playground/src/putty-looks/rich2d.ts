// Prototype of a richer 2D look: the same canvas and painter's order as
// today's game, with layered skies and hills, gradient light, textured turf,
// drawn shadows, gradient trees and water with painted reflections.
import { mulberry32 } from "../../../../packages/engine/src/core/rng";
import { drawTargetMarker } from "../../../../packages/engine/src/games/putty/draw3d";
import {
  type Decor,
  FRINGE,
  type GolfHole,
  type Patch,
  groundZ,
  inWater,
  lieAt,
} from "../../../../packages/engine/src/games/putty/hole";
import {
  type Projector,
  type V3,
  fillPoly,
  mix,
  shade,
  tracePoly,
} from "../../../../packages/engine/src/games/putty/render";
import { drawSoccerBall } from "../../../../packages/engine/src/games/putty/sprites";
import { terrainItems } from "../../../../packages/engine/src/games/putty/terrainRender";
import { THEMES } from "../../../../packages/engine/src/games/putty/themes";

type Ctx = CanvasRenderingContext2D;
const ring = (h: GolfHole, p: Patch, grow = 0, z?: number, n = 48): V3[] =>
  Array.from({ length: n }, (_, k) => {
    const a = (k / n) * Math.PI * 2;
    const u = Math.cos(a) * (p.rx + grow);
    const v = Math.sin(a) * (p.ry + grow);
    const x = p.x + u * Math.cos(p.rot) - v * Math.sin(p.rot);
    const y = p.y + u * Math.sin(p.rot) + v * Math.cos(p.rot);
    return [x, y, z ?? groundZ(h, x, y) + 0.03];
  });
/** Screen gradient between a patch's far and near edges. */
const grad = (ctx: Ctx, P: Projector, pts: V3[], a: string, b: string) => {
  const ys = pts.map((p) => P.project(p)?.[1]).filter((y): y is number => y !== undefined);
  const g = ctx.createLinearGradient(0, Math.min(...ys, P.view.h), 0, Math.max(...ys, 0));
  g.addColorStop(0, a);
  g.addColorStop(1, b);
  return g;
};

function sky(ctx: Ctx, P: Projector, seaside: boolean, hz: number) {
  const { w, h } = P.view;
  const g = ctx.createLinearGradient(0, 0, 0, hz);
  g.addColorStop(0, "#2b86e4");
  g.addColorStop(0.6, "#7cc4fa");
  g.addColorStop(1, "#e4f6ff");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const s = ctx.createRadialGradient(w * 0.08, hz * 0.2, 0, w * 0.08, hz * 0.2, w * 0.9);
  s.addColorStop(0, "rgba(255,246,205,.85)");
  s.addColorStop(0.2, "rgba(255,240,190,.3)");
  s.addColorStop(1, "rgba(255,240,190,0)");
  ctx.fillStyle = s;
  ctx.fillRect(0, 0, w, hz);
  const rng = mulberry32(12);
  for (const [cx, cy, k] of [
    [0.7, 0.3, 1],
    [0.2, 0.58, 0.62],
    [0.93, 0.68, 0.5],
    [0.5, 0.78, 0.36],
  ]) {
    const pf = Array.from({ length: 15 }, () => {
      const u = rng() * 2 - 1;
      return [
        cx * w + u * 88 * k,
        cy * hz - (1 - u * u) * rng() * 36 * k,
        (13 + (1 - u * u) * 19) * k,
      ];
    });
    for (const [dx, dy, c, m] of [
      [3, 7, "rgba(150,182,214,.9)", 1],
      [0, 0, "#f2f8fd", 0.98],
      [-4, -5, "#ffffff", 0.72],
    ] as [number, number, string, number][]) {
      ctx.fillStyle = c;
      ctx.beginPath();
      for (const [x, y, r] of pf) {
        ctx.moveTo(x + dx * k + r * m, y + dy * k);
        ctx.arc(x + dx * k, y + dy * k, r * m, 0, 7);
      }
      ctx.fill();
    }
  }
  const layers: [string, number, number, number][] = seaside
    ? [
        ["#a9d9ee", 0.045, 90, 1],
        ["#7cc3df", 0.02, 60, 4],
      ]
    : [
        ["#b4d9e6", 0.11, 120, 1],
        ["#93c9b4", 0.075, 80, 3],
        ["#6db47c", 0.045, 52, 6],
        ["#4f9d57", 0.022, 26, 9],
      ];
  for (const [c, amp, wl, ph] of layers) {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.moveTo(0, hz + 2);
    for (let x = 0; x <= w; x += 2)
      ctx.lineTo(
        x,
        hz -
          amp * h * (0.6 + 0.3 * Math.sin(x / wl + ph) + 0.17 * Math.sin((x / wl) * 2.3 + ph * 2)) -
          (wl < 60 ? Math.abs(Math.sin(x * 0.7)) * 1.6 : 0),
      );
    ctx.lineTo(w, hz + 2);
    ctx.fill();
  }
  const gr = ctx.createLinearGradient(0, hz, 0, h);
  if (seaside) {
    gr.addColorStop(0, "#8fd6ea");
    gr.addColorStop(0.05, "#3fb4d8");
    gr.addColorStop(0.09, "#f6e6ba");
    gr.addColorStop(1, "#ecd49a");
  } else {
    gr.addColorStop(0, "#a8dba0");
    gr.addColorStop(0.2, "#79c163");
    gr.addColorStop(1, "#5aa848");
  }
  ctx.fillStyle = gr;
  ctx.fillRect(0, hz, w, h);
}

function plant(ctx: Ctx, bx: number, by: number, u: number, d: Decor, leaf: string) {
  const rng = mulberry32(Math.round(d.x * 31 + d.y * 17));
  if (d.kind === "palm") {
    const tx = bx + u * 0.18;
    const ty = by - u * 1.85;
    const tg = ctx.createLinearGradient(bx - u * 0.08, 0, bx + u * 0.12, 0);
    tg.addColorStop(0, "#c79a63");
    tg.addColorStop(1, "#6e4828");
    ctx.strokeStyle = tg;
    ctx.lineWidth = Math.max(1, u * 0.09);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(bx, by - u, tx, ty);
    ctx.stroke();
    for (let k = 0; k < 11; k++) {
      const a = (k / 11) * Math.PI * 2 + rng();
      const ex = Math.cos(a) * u * 0.78;
      const ey = -Math.abs(Math.sin(a)) * u * 0.32 + u * 0.3;
      const g = ctx.createLinearGradient(tx, ty, tx + ex, ty + ey);
      g.addColorStop(0, shade(leaf, -0.4));
      g.addColorStop(1, shade(leaf, ex < 0 ? 0.35 : 0.05));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.quadraticCurveTo(tx + ex * 0.5, ty + ey - u * 0.62, tx + ex, ty + ey);
      ctx.quadraticCurveTo(tx + ex * 0.45, ty + ey - u * 0.34, tx, ty);
      ctx.fill();
    }
    return;
  }
  if (d.kind === "tree") {
    const tg = ctx.createLinearGradient(bx - u * 0.1, 0, bx + u * 0.1, 0);
    tg.addColorStop(0, "#a5744a");
    tg.addColorStop(1, "#4d2e1a");
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.moveTo(bx - u * 0.12, by);
    ctx.lineTo(bx - u * 0.06, by - u);
    ctx.lineTo(bx + u * 0.06, by - u);
    ctx.lineTo(bx + u * 0.12, by);
    ctx.fill();
    const n = u > 26 ? 34 : 16;
    for (let k = 0; k < n; k++) {
      const a = rng() * 6.3;
      const q = Math.sqrt(rng());
      const x = Math.cos(a) * q * 0.55;
      const y = 1.42 + Math.sin(a) * q * 0.48;
      const r = (0.3 - q * 0.08) * u;
      const px = bx + x * u;
      const py = by - y * u;
      const l = -x * 0.35 + (y - 1.3) * 0.55 + (k / n - 0.6) * 0.25;
      const g = ctx.createRadialGradient(px - r * 0.4, py - r * 0.45, 0, px, py, r);
      g.addColorStop(0, shade(leaf, Math.max(-0.45, Math.min(0.42, l + 0.2))));
      g.addColorStop(1, shade(leaf, Math.max(-0.5, Math.min(0.2, l - 0.16))));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, 7);
      ctx.fill();
    }
    return;
  }
  const c = d.kind === "rock" ? "#9aa3ab" : leaf;
  if (d.kind === "flowers") {
    for (let k = 0; k < 8; k++) {
      ctx.fillStyle = ["#fff", "#facc15", "#f472b6"][k % 3];
      ctx.beginPath();
      ctx.arc(bx + (rng() - 0.5) * u * 0.5, by - rng() * u * 0.2, Math.max(0.7, u * 0.03), 0, 7);
      ctx.fill();
    }
    return;
  }
  const g = ctx.createRadialGradient(bx - u * 0.12, by - u * 0.3, 0, bx, by - u * 0.15, u * 0.4);
  g.addColorStop(0, shade(c, 0.3));
  g.addColorStop(1, shade(c, -0.35));
  ctx.fillStyle = g;
  ctx.beginPath();
  for (const [x, y, r] of [
    [-0.2, 0.13, 0.17],
    [0.2, 0.12, 0.16],
    [0, 0.2, 0.22],
  ]) {
    ctx.moveTo(bx + (x + r) * u, by - y * u);
    ctx.arc(bx + x * u, by - y * u, r * u, 0, 7);
  }
  ctx.fill();
}

export function drawRich(
  ctx: Ctx,
  h: GolfHole,
  P: Projector,
  _now: number,
  ball: { x: number; y: number; up: number },
) {
  const { w, h: H, focal } = P.view;
  const theme = THEMES[h.theme];
  const hz = P.view.cy - focal * Math.tan(P.cam.pitch);
  Object.assign(theme, { felt: "#45a94c" });
  const seaside = h.theme === "seaside";
  sky(ctx, P, seaside, hz);
  const ground = terrainItems(ctx, P, h).sort((a, b) => b.depth - a.depth);
  for (const it of ground) it.draw();
  // Warm light over the turf, cooler and hazier far off.
  ctx.save();
  ctx.globalCompositeOperation = "soft-light";
  const wl = ctx.createLinearGradient(0, hz, w, H);
  wl.addColorStop(0, "rgba(255,240,150,.85)");
  wl.addColorStop(1, "rgba(40,90,60,.35)");
  ctx.fillStyle = wl;
  ctx.fillRect(0, hz, w, H);
  ctx.restore();
  // Turf: tufts denser and larger toward the camera.
  const rng = mulberry32(4);
  const cyw = Math.cos(P.cam.yaw);
  const syw = Math.sin(P.cam.yaw);
  const tufts: [number, number, number, boolean][] = [];
  for (let k = 0; k < 9000; k++) {
    const r = 2.2 + 60 * rng() ** 1.9;
    const a = (rng() - 0.5) * 0.75;
    const x = P.cam.x + r * (cyw * Math.cos(a) - syw * Math.sin(a));
    const y = P.cam.y + r * (syw * Math.cos(a) + cyw * Math.sin(a));
    const lie = lieAt(h, x, y);
    if (lie === "rough" || lie === "fairway" || lie === "tee")
      tufts.push([x, y, r, lie === "rough"]);
  }
  tufts.sort((a, b) => b[2] - a[2]);
  for (const [x, y, , tall] of tufts) {
    const s = P.project([x, y, groundZ(h, x, y)]);
    if (!s) continue;
    const u = (focal / s[2]) * (tall ? 0.17 : 0.045);
    ctx.strokeStyle = rng() < 0.5 ? "rgba(190,240,130,.34)" : "rgba(15,70,35,.3)";
    ctx.lineWidth = Math.max(0.5, u * 0.09);
    ctx.beginPath();
    for (const q of [-0.35, 0, 0.35]) {
      ctx.moveTo(s[0] + q * u * 0.4, s[1]);
      ctx.quadraticCurveTo(
        s[0] + q * u * 0.5,
        s[1] - u * 0.6,
        s[0] + q * u,
        s[1] - u * (1 - Math.abs(q) * 0.6),
      );
    }
    ctx.stroke();
  }
  const plants = [...h.trees, ...h.decor]
    .map((d) => ({ d: d as Decor, s: P.project([d.x, d.y, d.z ?? groundZ(h, d.x, d.y)]) }))
    .filter((q) => q.s && q.s[2] > 3)
    .sort((a, b) => (b.s as number[])[2] - (a.s as number[])[2]);
  const shadowOf = (d: Decor, len: number, wd: number) => {
    const z = d.z ?? 0;
    const ax = P.cam.yaw - 1.35;
    const cx = d.x + Math.cos(ax) * d.s * len * 0.6;
    const cy = d.y + Math.sin(ax) * d.s * len * 0.6;
    if (h.water.some((q) => inWater(q, d.x, d.y))) return;
    fillPoly(
      ctx,
      P,
      ring(h, { x: cx, y: cy, rx: d.s * len, ry: d.s * wd, rot: ax }, 0, z + 0.04, 22),
      "rgba(10,45,40,.24)",
    );
  };
  const paintGreen = () => {
    const f = ring(h, h.green, FRINGE);
    const g = ring(h, h.green);
    fillPoly(ctx, P, f, "#6cbf5b");
    if (tracePoly(ctx, P, g)) {
      ctx.fillStyle = grad(ctx, P, g, "#b2ec83", "#6cc956");
      ctx.fill();
    }
  };
  const water = [...h.water].sort(
    (a, b) => Math.hypot(b.x - P.cam.x, b.y - P.cam.y) - Math.hypot(a.x - P.cam.x, a.y - P.cam.y),
  );
  for (const sp of h.sand) {
    const o = ring(h, sp, 0.7);
    const i = ring(h, sp);
    fillPoly(ctx, P, o, "#3f8a3e");
    if (tracePoly(ctx, P, i)) {
      ctx.fillStyle = grad(ctx, P, i, "#c9ab70", "#fff0c6");
      ctx.fill();
      ctx.strokeStyle = "rgba(120,90,45,.45)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  for (const wa of water) {
    const z = wa.z ?? 0;
    const sh = ring(h, wa, 1.5);
    const su = ring(h, wa, 0, z);
    fillPoly(ctx, P, sh, "#d8c08a");
    if (tracePoly(ctx, P, su)) {
      ctx.save();
      ctx.clip();
      ctx.fillStyle = grad(ctx, P, su, "#a9e4f6", "#1779bb");
      ctx.fillRect(0, 0, w, H);
      // Painted reflections: the plants behind it, upside down.
      ctx.globalAlpha = 0.3;
      for (const { d, s } of plants)
        if (s && s[2] < 260 && (d.kind === "tree" || d.kind === "palm")) {
          const m = P.project([d.x, d.y, 2 * z - (d.z ?? 0)]);
          if (!m) continue;
          ctx.save();
          ctx.translate(0, m[1]);
          ctx.scale(1, -1);
          plant(ctx, m[0], 0, (focal / m[2]) * d.s, d, theme.leaves[d.v % theme.leaves.length]);
          ctx.restore();
        }
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = "#e6fbff";
      ctx.lineWidth = 1.2;
      for (let k = 0; k < 46; k++) {
        const u = (rng() * 2 - 1) * wa.rx;
        const v = (rng() * 2 - 1) * wa.ry;
        const s = P.project([
          wa.x + u * Math.cos(wa.rot) - v * Math.sin(wa.rot),
          wa.y + u * Math.sin(wa.rot) + v * Math.cos(wa.rot),
          z,
        ]);
        if (!s) continue;
        const l = (focal / s[2]) * (0.6 + rng() * 1.6);
        ctx.beginPath();
        ctx.moveTo(s[0] - l, s[1]);
        ctx.quadraticCurveTo(s[0], s[1] - l * 0.06, s[0] + l, s[1]);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (wa.isle) {
      fillPoly(ctx, P, ring(h, wa.isle, 1.3), "#ecd59c");
      fillPoly(ctx, P, ring(h, wa.isle), "#4fa551");
    }
  }
  paintGreen();
  for (const { d } of plants)
    if (d.kind !== "flowers")
      shadowOf(
        d,
        d.kind === "tree" ? 1.1 : d.kind === "palm" ? 0.95 : 0.4,
        d.kind === "tree" ? 0.62 : 0.4,
      );
  const pz = groundZ(h, h.pin.x, h.pin.y);
  ctx.strokeStyle = "rgba(255,255,255,.9)";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 4]);
  if (tracePoly(ctx, P, ring(h, { ...h.pin, rx: 1, ry: 1, rot: 0 }))) ctx.stroke();
  ctx.setLineDash([]);
  const b = P.project([h.pin.x, h.pin.y, pz]);
  const t = P.project([h.pin.x, h.pin.y, pz + 2.2]);
  const flag = () => {
    if (!b || !t) return;
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = Math.max(1.2, (focal * 0.03) / b[2]);
    ctx.beginPath();
    ctx.moveTo(b[0], b[1]);
    ctx.lineTo(t[0], t[1]);
    ctx.stroke();
    const l = b[1] - t[1];
    const g = ctx.createLinearGradient(t[0], 0, t[0] + l * 0.4, 0);
    g.addColorStop(0, theme.flag);
    g.addColorStop(0.5, shade(theme.flag, 0.3));
    g.addColorStop(1, shade(theme.flag, -0.2));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(t[0], t[1]);
    ctx.quadraticCurveTo(t[0] + l * 0.2, t[1] - l * 0.05, t[0] + l * 0.4, t[1] + l * 0.05);
    ctx.lineTo(t[0] + l * 0.38, t[1] + l * 0.2);
    ctx.quadraticCurveTo(t[0] + l * 0.2, t[1] + l * 0.12, t[0], t[1] + l * 0.2);
    ctx.fill();
  };
  let flown = false;
  for (const { d, s } of plants) {
    if (!s) continue;
    if (!flown && b && s[2] < b[2]) {
      flag();
      flown = true;
    }
    const leaf = mix(
      theme.leaves[d.v % theme.leaves.length],
      "#bfe3ee",
      Math.min(0.55, s[2] / 700),
    );
    plant(ctx, s[0], s[1], (focal / s[2]) * d.s, d, leaf);
  }
  if (!flown) flag();
  const gz = groundZ(h, ball.x, ball.y);
  fillPoly(
    ctx,
    P,
    ring(h, { x: ball.x + 0.08, y: ball.y, rx: 0.17, ry: 0.11, rot: 0 }, 0, gz + 0.01, 24),
    "rgba(5,40,25,.4)",
  );
  const c = P.project([ball.x, ball.y, gz + 0.11 + ball.up]);
  if (c) drawSoccerBall(ctx, c[0], c[1], (focal / c[2]) * 0.11, 0.3);
  const v = ctx.createRadialGradient(w / 2, H * 0.45, H * 0.35, w / 2, H * 0.5, H * 0.8);
  v.addColorStop(0, "rgba(10,30,50,0)");
  v.addColorStop(1, "rgba(10,30,50,.28)");
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, w, H);
  drawTargetMarker(
    ctx,
    P,
    h.pin.x,
    h.pin.y,
    pz + 2.6,
    Math.hypot(h.pin.x - ball.x, h.pin.y - ball.y),
    theme.flag,
  );
}
