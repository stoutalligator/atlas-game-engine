// Hand-drawn sprites for the items, shared by the 3D view and the control
// overlays: a panelled soccer ball, a laced pigskin, a stitched softball, a
// dimpled golf ball, a disc, a bean bag, a croquet ball, a fletched arrow, a
// bowling ball, a lacrosse ball, a boomerang, a puck and a paper airplane.
// Each is drawn centred on (x, y) with radius r in screen pixels.

import { mix } from "./render.js";

type Ctx = CanvasRenderingContext2D;

const TAU = Math.PI * 2;

/** A sphere's shading: lit from the upper left, darker toward the rim. */
function sphere(ctx: Ctx, x: number, y: number, r: number, light: string, dark: string) {
  const g = ctx.createRadialGradient(x - r * 0.38, y - r * 0.42, r * 0.08, x, y, r * 1.02);
  g.addColorStop(0, light);
  g.addColorStop(1, dark);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

/** A soft white glint on a sphere. */
function glint(ctx: Ctx, x: number, y: number, r: number, a = 0.55) {
  const g = ctx.createRadialGradient(
    x - r * 0.4,
    y - r * 0.45,
    0,
    x - r * 0.4,
    y - r * 0.45,
    r * 0.45,
  );
  g.addColorStop(0, `rgba(255,255,255,${a})`);
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

function pentagon(ctx: Ctx, x: number, y: number, s: number, rot: number) {
  ctx.beginPath();
  for (let k = 0; k < 5; k++) {
    const a = rot + (k / 5) * TAU - Math.PI / 2;
    const px = x + Math.cos(a) * s;
    const py = y + Math.sin(a) * s;
    if (k) ctx.lineTo(px, py);
    else ctx.moveTo(px, py);
  }
  ctx.closePath();
}

/**
 * A classic panelled soccer ball: a black pentagon facing us, five more round
 * the rim foreshortened over the edge, seams between, all turning with `spin`.
 */
export function drawSoccerBall(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  spin = 0,
  /** With a turn in 3D, the panels roll the way the ball moves. */
  view?: View3,
) {
  ctx.save();
  sphere(ctx, x, y, r, "#ffffff", "#aeb6c2");
  if (r < 3.5) {
    ctx.restore();
    return;
  }
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.clip();
  if (view) panels3d(ctx, x, y, r, view);
  else flatPanels(ctx, x, y, r, spin);
  ctx.restore();
  soccerShade(ctx, x, y, r);
}

/** The panels as drawn face-on (in the bag, or with no 3D turn). */
function flatPanels(ctx: Ctx, x: number, y: number, r: number, spin: number) {
  // The pattern drifts across the face as it rolls.
  const drift = Math.sin(spin) * r * 0.22;
  const cx = x + drift;
  const cy = y - Math.cos(spin * 0.7) * r * 0.08;
  const rot = spin * 0.35;
  const core = r * 0.3;
  ctx.fillStyle = "#1f2430";
  pentagon(ctx, cx, cy, core, rot);
  ctx.fill();
  if (r >= 6) {
    ctx.strokeStyle = "rgba(60,66,80,0.55)";
    ctx.lineWidth = Math.max(0.6, r * 0.035);
  }
  for (let k = 0; k < 5; k++) {
    const a = rot + (k / 5) * TAU - Math.PI / 2 + Math.PI / 5;
    const d = r * 0.86;
    const ox = cx + Math.cos(a) * d;
    const oy = cy + Math.sin(a) * d;
    // Panels near the rim are squashed toward the centre.
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(a);
    ctx.scale(0.6, 1);
    ctx.fillStyle = "#1f2430";
    pentagon(ctx, 0, 0, core * 0.95, Math.PI / 2);
    ctx.fill();
    ctx.restore();
    if (r >= 6) {
      // Seams: from each corner of the middle panel out to the next ring.
      const ca = rot + (k / 5) * TAU - Math.PI / 2;
      const sx = cx + Math.cos(ca) * core;
      const sy = cy + Math.sin(ca) * core;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(cx + Math.cos(ca) * r * 0.62, cy + Math.sin(ca) * r * 0.62);
      ctx.stroke();
    }
  }
}

/** Shade over the soccer ball's pattern so it reads as round, and its glint. */
function soccerShade(ctx: Ctx, x: number, y: number, r: number) {
  ctx.save();
  // Shade over the pattern so it reads as round.
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.2, x, y, r);
  g.addColorStop(0, "rgba(255,255,255,0)");
  g.addColorStop(0.7, "rgba(30,40,60,0.08)");
  g.addColorStop(1, "rgba(30,40,60,0.38)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
  glint(ctx, x, y, r, 0.7);
  if (r >= 6) {
    ctx.strokeStyle = "rgba(30,40,60,0.35)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x, y, r - 0.5, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * An American football: a pointed pigskin with a white lace and stitches.
 * `along` is how side-on it is (0 nose toward us, 1 broadside); `tilt` turns
 * its long axis on screen; `roll` turns it about that axis (the spiral).
 */
export function drawFootball(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  along = 1,
  tilt = 0,
  roll = 0,
) {
  const half = r * (0.72 + 0.62 * along);
  const fat = r * 0.66;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  // The lemon: two arcs meeting in points at the tips.
  ctx.beginPath();
  ctx.moveTo(-half, 0);
  ctx.bezierCurveTo(-half * 0.55, -fat * 1.32, half * 0.55, -fat * 1.32, half, 0);
  ctx.bezierCurveTo(half * 0.55, fat * 1.32, -half * 0.55, fat * 1.32, -half, 0);
  ctx.closePath();
  const g = ctx.createRadialGradient(-half * 0.2, -fat * 0.45, fat * 0.1, 0, 0, half);
  g.addColorStop(0, "#b8693a");
  g.addColorStop(0.5, "#874220");
  g.addColorStop(1, "#4a2210");
  ctx.fillStyle = g;
  ctx.fill();
  if (r < 3.5) {
    ctx.restore();
    return;
  }
  ctx.save();
  ctx.clip();
  // Grain: faint pebbling is too fine to draw, so a soft sheen along the top.
  const sheen = ctx.createLinearGradient(0, -fat, 0, fat * 0.2);
  sheen.addColorStop(0, "rgba(255,220,190,0.28)");
  sheen.addColorStop(1, "rgba(255,220,190,0)");
  ctx.fillStyle = sheen;
  ctx.fillRect(-half, -fat, half * 2, fat * 1.2);
  // White stripes near each tip, wrapping round with the spiral.
  if (along > 0.35 && r >= 6) {
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = Math.max(1, r * 0.09);
    for (const sx of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(sx * half * 0.6, 0, r * 0.1, fat * 0.95, 0, 0, TAU);
      ctx.stroke();
    }
  }
  ctx.restore();
  // The lace rides round the ball as it spirals; hidden on the far side.
  const c = Math.cos(roll);
  if (c > -0.15) {
    const ly = -fat * 0.62 * c;
    const span = half * (0.3 + 0.12 * along);
    ctx.globalAlpha = Math.min(1, (c + 0.15) * 2.5);
    ctx.strokeStyle = "#f8f4ec";
    ctx.lineCap = "round";
    ctx.lineWidth = Math.max(1, r * 0.1);
    ctx.beginPath();
    ctx.moveTo(-span, ly);
    ctx.lineTo(span, ly);
    ctx.stroke();
    if (r >= 5) {
      ctx.lineWidth = Math.max(0.8, r * 0.075);
      const n = 6;
      for (let k = 0; k < n; k++) {
        const sx = -span + ((k + 0.5) / n) * span * 2;
        ctx.beginPath();
        ctx.moveTo(sx, ly - fat * 0.17);
        ctx.lineTo(sx, ly + fat * 0.17);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }
  // Seam running tip to tip.
  if (r >= 6) {
    ctx.strokeStyle = "rgba(40,16,6,0.55)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-half * 0.96, 0);
    ctx.quadraticCurveTo(0, -fat * 1.25 * Math.cos(roll + 0.8), half * 0.96, 0);
    ctx.stroke();
  }
  ctx.restore();
}

/** A yellow softball with its red figure-eight stitching. */
export function drawSoftball(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  spin = 0,
  /** Body → camera space (right, up, forward), for seams that turn with the ball in 3D. */
  view?: (q: [number, number, number]) => [number, number, number],
) {
  ctx.save();
  sphere(ctx, x, y, r, "#f4fb8a", "#a9b21c");
  if (r >= 4) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.clip();
    if (view) seams3d(ctx, x, y, r, view);
    else seamsFlat(ctx, x, y, r, spin);
  }
  ctx.restore();
  ctx.save();
  glint(ctx, x, y, r, 0.5);
  ctx.restore();
}

/** The seam as drawn face-on (sprites in the bag, or with no 3D turn): turning in the picture plane. */
function seamsFlat(ctx: Ctx, x: number, y: number, r: number, spin: number) {
  ctx.translate(x, y);
  ctx.rotate(spin);
  ctx.strokeStyle = "#d62828";
  ctx.lineWidth = Math.max(1, r * 0.07);
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(
      s * r * 1.05,
      0,
      r * 0.72,
      s < 0 ? -0.95 : Math.PI - 0.95,
      s < 0 ? 0.95 : Math.PI + 0.95,
    );
    ctx.stroke();
  }
}

/** The seam's figure-eight (a "tennis ball" curve on the unit sphere). */
const SEAM_A = 0.28;
const SEAM_B = 2 * Math.sqrt(SEAM_A * (1 - SEAM_A));
const SEAM_N = 96;
const seamAt = (t: number): [number, number, number] => [
  (1 - SEAM_A) * Math.cos(t) + SEAM_A * Math.cos(3 * t),
  (1 - SEAM_A) * Math.sin(t) - SEAM_A * Math.sin(3 * t),
  SEAM_B * Math.sin(2 * t),
];

/**
 * The seam in 3D: the curve on the ball turned by `view`, drawn where it faces the camera (the
 * view looks along +forward, so the near side has forward < 0), with stitches across it up close.
 */
function seams3d(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  view: (q: [number, number, number]) => [number, number, number],
) {
  const pts = Array.from({ length: SEAM_N + 1 }, (_, k) => view(seamAt((k / SEAM_N) * TAU)));
  const sx = (c: [number, number, number]) => x + c[0] * r;
  const sy = (c: [number, number, number]) => y - c[1] * r;
  ctx.strokeStyle = "#d62828";
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(1, r * 0.07);
  ctx.beginPath();
  let pen = false;
  for (const c of pts) {
    if (c[2] < 0.02) {
      if (pen) ctx.lineTo(sx(c), sy(c));
      else ctx.moveTo(sx(c), sy(c));
      pen = true;
    } else pen = false;
  }
  ctx.stroke();
  if (r < 10) return;
  // Stitches: short dashes across the seam, every few points on the near side.
  ctx.lineWidth = Math.max(0.8, r * 0.04);
  ctx.beginPath();
  for (let k = 0; k < SEAM_N; k += 4) {
    const c = pts[k];
    if (c[2] > -0.15) continue;
    const n = pts[k + 1];
    // Across the seam: the point × the seam's direction, both in camera space.
    const d: [number, number, number] = [n[0] - c[0], n[1] - c[1], n[2] - c[2]];
    const ax = c[1] * d[2] - c[2] * d[1];
    const ay = c[2] * d[0] - c[0] * d[2];
    const l = Math.hypot(ax, ay) || 1;
    const u = (r * 0.09 * ax) / l;
    const v = (r * 0.09 * ay) / l;
    ctx.moveTo(sx(c) - u, sy(c) + v);
    ctx.lineTo(sx(c) + u, sy(c) - v);
  }
  ctx.stroke();
}

/** Body → camera space (right, up, forward) for a ball turned in 3D. */
export type View3 = (q: [number, number, number]) => [number, number, number];
type P3 = [number, number, number];

const norm3 = (v: P3): P3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross3 = (a: P3, b: P3): P3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** The twelve pentagons of a soccer ball: centres, and the five corners of each on the sphere. */
export const PENTAGONS: { c: P3; corners: P3[]; seams: [P3, P3][] }[] = (() => {
  const g = (1 + Math.sqrt(5)) / 2;
  const raw: P3[] = [];
  for (const a of [-1, 1])
    for (const b of [-g, g]) {
      raw.push([0, a, b], [a, b, 0], [b, 0, a]);
    }
  const cs = raw.map(norm3);
  // Angular radius of a panel, and how far its seams run out to the hexagons.
  const R = 0.36;
  const SEAM = 0.62;
  return cs.map((c) => {
    // A neighbour fixes each panel's turn, so the pattern is a whole ball.
    let best = cs[0] === c ? cs[1] : cs[0];
    let bd = -2;
    for (const o of cs) {
      if (o === c) continue;
      const d = o[0] * c[0] + o[1] * c[1] + o[2] * c[2];
      if (d > bd && d < 0.999) {
        bd = d;
        best = o;
      }
    }
    const u1 = norm3(cross3(c, best));
    const u2 = cross3(c, u1);
    const at = (phi: number, th: number): P3 =>
      norm3([
        c[0] * Math.cos(th) + (u1[0] * Math.cos(phi) + u2[0] * Math.sin(phi)) * Math.sin(th),
        c[1] * Math.cos(th) + (u1[1] * Math.cos(phi) + u2[1] * Math.sin(phi)) * Math.sin(th),
        c[2] * Math.cos(th) + (u1[2] * Math.cos(phi) + u2[2] * Math.sin(phi)) * Math.sin(th),
      ]);
    const corners: P3[] = [];
    const seams: [P3, P3][] = [];
    for (let k = 0; k < 5; k++) {
      const phi = (k / 5) * TAU;
      corners.push(at(phi, R));
      seams.push([at(phi, R), at(phi, SEAM)]);
    }
    return { c, corners, seams };
  });
})();

/** Points spread evenly over a sphere (a Fibonacci lattice), for dimples. */
const DIMPLES: P3[] = Array.from({ length: 70 }, (_, k) => {
  const y = 1 - (2 * (k + 0.5)) / 70;
  const rr = Math.sqrt(1 - y * y);
  const a = k * 2.39996;
  return [Math.cos(a) * rr, y, Math.sin(a) * rr];
});

/** The soccer ball's panels and seams in 3D, turned by `view`, on its near side. */
function panels3d(ctx: Ctx, x: number, y: number, r: number, view: View3) {
  const sx = (c: P3) => x + c[0] * r;
  const sy = (c: P3) => y - c[1] * r;
  ctx.fillStyle = "#1f2430";
  ctx.beginPath();
  for (const p of PENTAGONS) {
    if (view(p.c)[2] > 0.35) continue;
    p.corners.forEach((q, k) => {
      const c = view(q);
      if (k) ctx.lineTo(sx(c), sy(c));
      else ctx.moveTo(sx(c), sy(c));
    });
    ctx.closePath();
  }
  ctx.fill();
  if (r < 6) return;
  ctx.strokeStyle = "rgba(60,66,80,0.5)";
  ctx.lineWidth = Math.max(0.6, r * 0.035);
  ctx.beginPath();
  for (const p of PENTAGONS)
    for (const [a, b] of p.seams) {
      const ca = view(a);
      const cb = view(b);
      if (ca[2] > 0 || cb[2] > 0) continue;
      ctx.moveTo(sx(ca), sy(ca));
      ctx.lineTo(sx(cb), sy(cb));
    }
  ctx.stroke();
}

/** A band right round the ball (its equator in the body), drawn on the near side. */
function band3d(ctx: Ctx, x: number, y: number, r: number, view: View3, color: string, w: number) {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = "round";
  ctx.beginPath();
  let pen = false;
  for (let k = 0; k <= 64; k++) {
    const a = (k / 64) * TAU;
    const c = view([Math.cos(a), 0, Math.sin(a)]);
    if (c[2] < 0.05) {
      if (pen) ctx.lineTo(x + c[0] * r, y - c[1] * r);
      else ctx.moveTo(x + c[0] * r, y - c[1] * r);
      pen = true;
    } else pen = false;
  }
  ctx.stroke();
}

/** A golf ball: white, softly dimpled. */
export function drawGolfBall(ctx: Ctx, x: number, y: number, r: number, view?: View3) {
  ctx.save();
  sphere(ctx, x, y, r, "#ffffff", "#b9c0cb");
  if (view && r >= 5) {
    // Dimples fixed to the ball, so they roll with it.
    ctx.fillStyle = "rgba(120,130,145,0.28)";
    ctx.beginPath();
    for (const q of DIMPLES) {
      const c = view(q);
      if (c[2] > -0.1) continue;
      const dr = r * 0.075 * Math.sqrt(-c[2]);
      ctx.moveTo(x + c[0] * r + dr, y - c[1] * r);
      ctx.arc(x + c[0] * r, y - c[1] * r, dr, 0, TAU);
    }
    ctx.fill();
  } else if (r >= 7) {
    ctx.fillStyle = "rgba(120,130,145,0.22)";
    for (let k = 0; k < 14; k++) {
      const a = k * 2.4;
      const d = Math.sqrt((k + 0.5) / 14) * r * 0.82;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, r * 0.09, 0, TAU);
      ctx.fill();
    }
  }
  glint(ctx, x, y, r, 0.8);
  ctx.restore();
}

/** A croquet ball: a glossy solid colour. */
export function drawCroquetBall(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  color = "#1d4ed8",
  /** With a turn in 3D, a white band round it shows the ball rolling. */
  view?: View3,
) {
  ctx.save();
  sphere(ctx, x, y, r, mix(color, "#ffffff", 0.4), mix(color, "#000000", 0.5));
  if (view && r >= 4) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.clip();
    band3d(ctx, x, y, r, view, "rgba(255,255,255,0.85)", Math.max(1, r * 0.22));
    ctx.restore();
  }
  glint(ctx, x, y, r, 0.75);
  ctx.restore();
}

/**
 * A flying disc seen from behind and a little above: top face, rim and an
 * inner ring. `tilt` banks it; `flat` squashes it (1 face-on, small edge-on).
 */
export function drawDisc(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  tilt = 0,
  flat = 0.38,
  /** How far it has turned: the print on top goes round with it. */
  spin = 0,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  // Underside rim.
  ctx.fillStyle = "#b4480b";
  ctx.beginPath();
  ctx.ellipse(0, r * 0.08, r, r * flat, 0, 0, TAU);
  ctx.fill();
  const g = ctx.createLinearGradient(0, -r * flat, 0, r * flat);
  g.addColorStop(0, "#fdba74");
  g.addColorStop(1, "#f97316");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(0, 0, r, r * flat, 0, 0, TAU);
  ctx.fill();
  if (r >= 6) {
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = Math.max(1, r * 0.06);
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.62, r * flat * 0.62, 0, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = "rgba(154,52,18,0.7)";
    ctx.lineWidth = Math.max(1, r * 0.07);
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.96, r * flat * 0.92, 0, 0, TAU);
    ctx.stroke();
    // A printed swoosh on top, going round as it spins.
    ctx.save();
    ctx.scale(1, flat);
    ctx.rotate(spin);
    ctx.strokeStyle = "rgba(255,255,255,0.8)";
    ctx.lineWidth = Math.max(1, r * 0.1);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.36, -0.4, 1.6);
    ctx.stroke();
    ctx.fillStyle = "rgba(154,52,18,0.75)";
    ctx.beginPath();
    ctx.arc(r * 0.36 * Math.cos(-2.2), r * 0.36 * Math.sin(-2.2), r * 0.1, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

/** A corn-filled bean bag: a puffy square with stitched edges. */
export function drawBag(ctx: Ctx, x: number, y: number, r: number, rot = 0, flat = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(1, flat);
  const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r * 1.4);
  g.addColorStop(0, "#f05252");
  g.addColorStop(1, "#8f1414");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(-r, -r, r * 2, r * 2, r * 0.35);
  ctx.fill();
  if (r >= 5) {
    ctx.strokeStyle = "rgba(255,230,230,0.6)";
    ctx.setLineDash([Math.max(1.5, r * 0.18), Math.max(1.5, r * 0.14)]);
    ctx.lineWidth = Math.max(0.8, r * 0.06);
    ctx.beginPath();
    ctx.roundRect(-r * 0.78, -r * 0.78, r * 1.56, r * 1.56, r * 0.25);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

/**
 * An arrow from its tail (tx, ty) to its head (hx, hy): wooden shaft, steel
 * point and red fletching.
 */
export function drawArrow(ctx: Ctx, tx: number, ty: number, hx: number, hy: number, w: number) {
  const L = Math.hypot(hx - tx, hy - ty) || 1;
  const ux = (hx - tx) / L;
  const uy = (hy - ty) / L;
  const nx = -uy;
  const ny = ux;
  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = "#8a5a2b";
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(hx, hy);
  ctx.stroke();
  // Point.
  const p = Math.max(3, w * 2.6);
  ctx.fillStyle = "#9ca3af";
  ctx.beginPath();
  ctx.moveTo(hx + ux * p, hy + uy * p);
  ctx.lineTo(hx + nx * p * 0.45, hy + ny * p * 0.45);
  ctx.lineTo(hx - nx * p * 0.45, hy - ny * p * 0.45);
  ctx.closePath();
  ctx.fill();
  // Fletching: two vanes at the tail.
  const f = Math.max(4, L * 0.22);
  const fw = Math.max(2.5, w * 2.2);
  ctx.fillStyle = "#e11d48";
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(tx + ux * f, ty + uy * f);
    ctx.lineTo(tx + ux * f * 0.25 + nx * fw * s, ty + uy * f * 0.25 + ny * fw * s);
    ctx.lineTo(tx - ux * f * 0.05 + nx * fw * s, ty - uy * f * 0.05 + ny * fw * s);
    ctx.lineTo(tx, ty);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/**
 * A javelin from its tail (tx, ty) to its point (hx, hy): a long metal shaft,
 * a corded grip near the middle and a steel tip.
 */
export function drawJavelin(ctx: Ctx, tx: number, ty: number, hx: number, hy: number, w: number) {
  const L = Math.hypot(hx - tx, hy - ty) || 1;
  const ux = (hx - tx) / L;
  const uy = (hy - ty) / L;
  ctx.save();
  ctx.lineCap = "round";
  // Shaft: light alloy with a darker underside.
  ctx.strokeStyle = "#64748b";
  ctx.lineWidth = w + 0.8;
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(hx, hy);
  ctx.stroke();
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = Math.max(0.8, w * 0.55);
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(hx, hy);
  ctx.stroke();
  // Grip: a band of cord a little behind the middle.
  const g0 = 0.4;
  const g1 = 0.55;
  ctx.strokeStyle = "#b45309";
  ctx.lineWidth = w + 1.6;
  ctx.lineCap = "butt";
  ctx.beginPath();
  ctx.moveTo(tx + ux * L * g0, ty + uy * L * g0);
  ctx.lineTo(tx + ux * L * g1, ty + uy * L * g1);
  ctx.stroke();
  // Tip.
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = w + 0.6;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(hx - ux * Math.min(8, L * 0.12), hy - uy * Math.min(8, L * 0.12));
  ctx.lineTo(hx, hy);
  ctx.stroke();
  ctx.restore();
}

// ── bag icons ─────────────────────────────────────────────────────────────

/** A driver: a dark, rounded club head on a steel shaft. */
function drawDriverIcon(ctx: Ctx, s: number) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = s * 0.07;
  ctx.beginPath();
  ctx.moveTo(s * 0.78, s * 0.1);
  ctx.lineTo(s * 0.42, s * 0.7);
  ctx.stroke();
  ctx.strokeStyle = "#111827";
  ctx.lineWidth = s * 0.09;
  ctx.beginPath();
  ctx.moveTo(s * 0.78, s * 0.1);
  ctx.lineTo(s * 0.7, s * 0.24);
  ctx.stroke();
  const g = ctx.createLinearGradient(0, s * 0.62, 0, s * 0.9);
  g.addColorStop(0, "#f1f5f9");
  g.addColorStop(0.55, "#94a3b8");
  g.addColorStop(1, "#334155");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(s * 0.33, s * 0.76, s * 0.22, s * 0.12, -0.25, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = "#facc15";
  ctx.lineWidth = s * 0.035;
  ctx.beginPath();
  ctx.ellipse(s * 0.33, s * 0.76, s * 0.22, s * 0.12, -0.25, 0.3, 1.5);
  ctx.stroke();
  ctx.restore();
  drawGolfBall(ctx, s * 0.72, s * 0.8, s * 0.1);
}

/** A recurve bow with its string and a nocked arrow. */
function drawBowIcon(ctx: Ctx, s: number) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = "#d97706";
  ctx.lineWidth = s * 0.11;
  ctx.beginPath();
  ctx.moveTo(s * 0.3, s * 0.1);
  ctx.quadraticCurveTo(s * 0.95, s * 0.5, s * 0.3, s * 0.9);
  ctx.stroke();
  ctx.strokeStyle = "#f8fafc";
  ctx.lineWidth = s * 0.035;
  ctx.beginPath();
  ctx.moveTo(s * 0.3, s * 0.1);
  ctx.lineTo(s * 0.3, s * 0.9);
  ctx.stroke();
  ctx.restore();
  drawArrow(ctx, s * 0.2, s * 0.5, s * 0.82, s * 0.5, s * 0.06);
}

/** A croquet mallet, head down, and its ball. */
function drawMalletIcon(ctx: Ctx, s: number) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = "#d6a36d";
  ctx.lineWidth = s * 0.09;
  ctx.beginPath();
  ctx.moveTo(s * 0.62, s * 0.08);
  ctx.lineTo(s * 0.42, s * 0.62);
  ctx.stroke();
  ctx.translate(s * 0.4, s * 0.68);
  ctx.rotate(0.36);
  const g = ctx.createLinearGradient(0, -s * 0.1, 0, s * 0.1);
  g.addColorStop(0, "#d4a06a");
  g.addColorStop(1, "#6b3f17");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(-s * 0.26, -s * 0.1, s * 0.52, s * 0.2, s * 0.05);
  ctx.fill();
  ctx.fillStyle = "#d9b44a";
  ctx.fillRect(-s * 0.22, -s * 0.1, s * 0.04, s * 0.2);
  ctx.fillRect(s * 0.18, -s * 0.1, s * 0.04, s * 0.2);
  ctx.restore();
  drawCroquetBall(ctx, s * 0.8, s * 0.82, s * 0.11, "#2563eb");
}

/**
 * A bowling ball: deep glossy blue-black with its three finger holes, which
 * go round with it as it rolls (`spin`, radians turned).
 */
export function drawBowlingBall(ctx: Ctx, x: number, y: number, r: number, spin = 0) {
  ctx.save();
  sphere(ctx, x, y, r, "#3b4a8c", "#0b1024");
  if (r >= 4) {
    // The holes ride round on a circle across the face, foreshortened near the rim.
    const a = spin % TAU;
    const along = Math.cos(a);
    if (along > -0.2) {
      const cx = x + Math.sin(a) * r * 0.45;
      const cy = y - r * 0.15;
      const k = Math.max(0.25, along);
      ctx.fillStyle = "#05060d";
      for (const [dx, dy, hr] of [
        [-0.2, -0.18, 0.12],
        [0.2, -0.18, 0.12],
        [0, 0.2, 0.14],
      ] as const) {
        ctx.beginPath();
        ctx.ellipse(cx + dx * r * k, cy + dy * r, hr * r * k, hr * r, 0, 0, TAU);
        ctx.fill();
      }
    }
  }
  glint(ctx, x, y, r, 0.7);
  ctx.restore();
}

/** A lacrosse ball: solid rubber, bright orange with a soft sheen. */
export function drawLacrosseBall(ctx: Ctx, x: number, y: number, r: number) {
  ctx.save();
  sphere(ctx, x, y, r, "#fdba74", "#c2410c");
  glint(ctx, x, y, r, 0.35);
  ctx.restore();
}

/** A wooden boomerang: two arms meeting at a rounded elbow, turning as it flies (`spin`). */
export function drawBoomerang(ctx: Ctx, x: number, y: number, r: number, spin = 0, flat = 0.5) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, flat);
  ctx.rotate(spin);
  // The elbow sits up and to one side; one arm is a little longer, as on a real one.
  const elbow = [-r * 0.15, -r * 0.45] as const;
  const tips = [
    [-r * 0.95, r * 0.4],
    [r, r * 0.25],
  ] as const;
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(tips[0][0], tips[0][1]);
    ctx.quadraticCurveTo(elbow[0] - r * 0.15, elbow[1] - r * 0.05, elbow[0], elbow[1]);
    ctx.quadraticCurveTo(elbow[0] + r * 0.3, elbow[1] - r * 0.05, tips[1][0], tips[1][1]);
  };
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = r * 0.3;
  ctx.strokeStyle = "#7a4a1f";
  ctx.save();
  ctx.translate(0, r * 0.07);
  path();
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = "#d39a5c";
  path();
  ctx.stroke();
  if (r >= 6) {
    ctx.lineWidth = r * 0.3;
    ctx.strokeStyle = "#dc2626";
    for (const [tx, ty] of tips) {
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx + (elbow[0] - tx) * 0.12, ty + (elbow[1] - ty) * 0.12);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** A hockey puck: a short black cylinder, seen from above at `flat`. */
export function drawPuck(ctx: Ctx, x: number, y: number, r: number, flat = 0.4) {
  ctx.save();
  const t = r * 0.45;
  ctx.fillStyle = "#050505";
  ctx.beginPath();
  ctx.ellipse(x, y + t, r, r * flat, 0, 0, Math.PI);
  ctx.lineTo(x - r, y);
  ctx.ellipse(x, y, r, r * flat, 0, Math.PI, TAU, true);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(x - r, y, r * 2, t);
  ctx.fillStyle = "#2a2a2e";
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * flat, 0, 0, TAU);
  ctx.fill();
  if (r >= 5) {
    ctx.strokeStyle = "rgba(255,255,255,0.18)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 0.7, r * flat * 0.7, 0, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * A folded paper airplane. `rel` is its heading relative to the view (0 flying
 * straight away from us): from behind it's a shallow V of wings over a keel,
 * turning into a dart side-on. `bank` rolls it.
 */
export function drawPlane(ctx: Ctx, x: number, y: number, r: number, rel = 0, bank = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(bank);
  const side = Math.sin(rel);
  const away = Math.cos(rel);
  // How side-on it is: 0 seen from behind (or ahead), 1 side-on.
  const s = Math.abs(side);
  if (s < 0.35) {
    // From behind: the wings' trailing edges make a V, tips up, the keel
    // hanging below; leaning a little as it turns.
    ctx.rotate(side * 0.6);
    const span = r * 1.05;
    for (const k of [-1, 1] as const) {
      ctx.fillStyle = k === (away >= 0 ? 1 : -1) ? "#ffffff" : "#e2e8f0";
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(k * span, -r * 0.32);
      ctx.lineTo(k * span * 0.88, -r * 0.06);
      ctx.lineTo(0, r * 0.14);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = "#94a3b8";
    ctx.beginPath();
    ctx.moveTo(-r * 0.07, r * 0.06);
    ctx.lineTo(r * 0.07, r * 0.06);
    ctx.lineTo(0, r * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(71,85,105,0.75)";
    ctx.lineWidth = Math.max(0.8, r * 0.05);
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(-span, -r * 0.32);
    ctx.lineTo(0, 0);
    ctx.lineTo(span, -r * 0.32);
    ctx.stroke();
    ctx.restore();
    return;
  }
  const dir = side >= 0 ? 1 : -1;
  const nose = dir * r * 1.2 * s;
  const span = r * (1 - 0.65 * s);
  const keel: [number, number] = [-nose * 0.5, r * 0.28];
  const tip = (k: 1 | -1): [number, number] => [k * span - nose * 0.45, -r * 0.18];
  const wing = (k: 1 | -1, color: string) => {
    const [tx, ty] = tip(k);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(nose, 0);
    ctx.lineTo(tx, ty);
    ctx.lineTo(keel[0], keel[1] * 0.25);
    ctx.closePath();
    ctx.fill();
  };
  // The far wing first (shaded), then the keel fold, then the near wing (lit).
  const far: 1 | -1 = away >= 0 ? -1 : 1;
  wing(far, "#cbd5e1");
  ctx.fillStyle = "#94a3b8";
  ctx.beginPath();
  ctx.moveTo(nose, 0);
  ctx.lineTo(keel[0], keel[1]);
  ctx.lineTo(keel[0], keel[1] * 0.25);
  ctx.closePath();
  ctx.fill();
  wing(far === 1 ? -1 : 1, "#ffffff");
  ctx.strokeStyle = "rgba(71,85,105,0.7)";
  ctx.lineWidth = Math.max(0.8, r * 0.05);
  ctx.beginPath();
  ctx.moveTo(nose, 0);
  ctx.lineTo(keel[0], keel[1] * 0.25);
  ctx.stroke();
  ctx.restore();
}

/** A lacrosse stick: a long shaft and a netted head, wide at the top, with a ball in the pocket. */
function drawLacrosseIcon(ctx: Ctx, s: number) {
  ctx.save();
  // Shaft, from the bottom left up to the head's throat.
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = s * 0.06;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(s * 0.12, s * 0.92);
  ctx.lineTo(s * 0.5, s * 0.5);
  ctx.stroke();
  // The head, drawn upright then tilted along the shaft.
  ctx.translate(s * 0.5, s * 0.5);
  ctx.rotate(Math.PI / 4);
  const head = () => {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-s * 0.1, -s * 0.12, -s * 0.2, -s * 0.3, -s * 0.15, -s * 0.44);
    ctx.quadraticCurveTo(0, -s * 0.52, s * 0.15, -s * 0.44);
    ctx.bezierCurveTo(s * 0.2, -s * 0.3, s * 0.1, -s * 0.12, 0, 0);
    ctx.closePath();
  };
  // Mesh: a criss-cross of strings inside the frame.
  ctx.save();
  head();
  ctx.clip();
  ctx.fillStyle = "rgba(255,255,255,0.12)";
  ctx.fillRect(-s * 0.3, -s * 0.6, s * 0.6, s * 0.6);
  ctx.strokeStyle = "rgba(226,232,240,0.55)";
  ctx.lineWidth = Math.max(1, s * 0.012);
  for (let k = -6; k <= 6; k++) {
    ctx.beginPath();
    ctx.moveTo(k * s * 0.05 - s * 0.3, 0);
    ctx.lineTo(k * s * 0.05 + s * 0.3, -s * 0.6);
    ctx.moveTo(k * s * 0.05 + s * 0.3, 0);
    ctx.lineTo(k * s * 0.05 - s * 0.3, -s * 0.6);
    ctx.stroke();
  }
  ctx.restore();
  // The frame, white plastic.
  ctx.strokeStyle = "#f8fafc";
  ctx.lineWidth = s * 0.045;
  ctx.lineJoin = "round";
  head();
  ctx.stroke();
  ctx.restore();
  // The ball sits low in the pocket.
  drawLacrosseBall(ctx, s * 0.68, s * 0.32, s * 0.085);
}

/** A hockey stick and its puck. */
function drawPuckIcon(ctx: Ctx, s: number) {
  ctx.save();
  ctx.strokeStyle = "#a16207";
  ctx.lineWidth = s * 0.08;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(s * 0.72, s * 0.08);
  ctx.lineTo(s * 0.38, s * 0.78);
  ctx.lineTo(s * 0.12, s * 0.8);
  ctx.stroke();
  ctx.restore();
  drawPuck(ctx, s * 0.68, s * 0.74, s * 0.18, 0.45);
}

/** The bag's picture of an item, drawn in an s × s square. */
export function drawItemIcon(ctx: Ctx, item: string, s: number) {
  switch (item) {
    case "driver":
      drawDriverIcon(ctx, s);
      break;
    case "softball":
      drawSoftball(ctx, s / 2, s / 2, s * 0.36, 0.5);
      break;
    case "frisbee":
      drawDisc(ctx, s / 2, s / 2, s * 0.42, -0.2, 0.42);
      break;
    case "football":
      drawFootball(ctx, s / 2, s / 2, s * 0.3, 1, -0.6, 0);
      break;
    case "soccer":
      drawSoccerBall(ctx, s / 2, s / 2, s * 0.38, 0.3);
      break;
    case "bow":
      drawBowIcon(ctx, s);
      break;
    case "javelin":
      drawJavelin(ctx, s * 0.1, s * 0.9, s * 0.9, s * 0.1, s * 0.08);
      break;
    case "cornhole":
      drawBag(ctx, s / 2, s / 2, s * 0.3, -0.25, 0.85);
      break;
    case "croquet":
      drawMalletIcon(ctx, s);
      break;
    case "bowling":
      drawBowlingBall(ctx, s / 2, s / 2, s * 0.38, 0.3);
      break;
    case "lacrosse":
      drawLacrosseIcon(ctx, s);
      break;
    case "boomerang":
      drawBoomerang(ctx, s / 2, s * 0.5, s * 0.42, -0.2, 0.9);
      break;
    case "puck":
      drawPuckIcon(ctx, s);
      break;
    case "plane":
      drawPlane(ctx, s / 2, s * 0.55, s * 0.36, 0.5, -0.1);
      break;
  }
}
