// Hand-drawn sprites for the items, shared by the 3D view and the control
// overlays: a panelled soccer ball, a laced pigskin, a stitched softball, a
// dimpled golf ball, a disc, a bean bag, a croquet ball, a fletched arrow,
// a lacrosse ball, a boomerang, a puck and a paper airplane.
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
 * A football's outline, side-on, round (0, 0): full through the middle and
 * easing to blunt, rounded tips, as a real one (17 cm across, 28 long).
 */
function footballPath(ctx: Ctx, half: number, fat: number) {
  ctx.beginPath();
  ctx.moveTo(-half, 0);
  ctx.bezierCurveTo(-half * 0.93, -fat * 0.62, -half * 0.52, -fat, 0, -fat);
  ctx.bezierCurveTo(half * 0.52, -fat, half * 0.93, -fat * 0.62, half, 0);
  ctx.bezierCurveTo(half * 0.93, fat * 0.62, half * 0.52, fat, 0, fat);
  ctx.bezierCurveTo(-half * 0.52, fat, -half * 0.93, fat * 0.62, -half, 0);
  ctx.closePath();
}

/**
 * A football in 3D: `axis` is its long axis and `up` the world's up, both in
 * camera space (right, up, forward). Seen from behind a throw it points away,
 * nose-on, and the laces circle round the nose as it spirals (`roll`); side-on
 * it's the familiar lemon with the laces rolling over the top.
 */
export function drawFootball3d(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  axis: P3,
  up: P3,
  roll = 0,
) {
  const a = norm3(axis);
  // How much of its length shows: 0 nose-on, 1 side-on.
  const k = Math.hypot(a[0], a[1]);
  // `r` is half its length: 14 cm, against 8.5 across the middle.
  const fat = r * 0.6;
  const half = fat + (r - fat) * k;
  const ang = k > 1e-3 ? Math.atan2(-a[1], a[0]) : 0;
  // Round the long axis: e1 towards the world's up (the top of a ball lying
  // on its side), e2 across; the lace sits at `roll` between them.
  const dot = up[0] * a[0] + up[1] * a[1] + up[2] * a[2];
  let e1 = norm3([up[0] - a[0] * dot, up[1] - a[1] * dot, up[2] - a[2] * dot]);
  if (!Number.isFinite(e1[0])) e1 = [1, 0, 0];
  const e2: P3 = [
    a[1] * e1[2] - a[2] * e1[1],
    a[2] * e1[0] - a[0] * e1[2],
    a[0] * e1[1] - a[1] * e1[0],
  ];
  const at = (q: P3): [number, number] => [x + q[0] * r, y - q[1] * r];
  ctx.save();
  // The body: a lemon along the axis on screen, a disc nose-on.
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  footballPath(ctx, half, fat);
  ctx.restore();
  const g = ctx.createRadialGradient(x - fat * 0.3, y - fat * 0.45, fat * 0.1, x, y, half);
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
  // The white stripes: rings round the ball near each tip, of which only the side facing us shows.
  if (r >= 6) {
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = Math.max(1, r * 0.09);
    for (const sx of [-1, 1]) {
      // How far round from the nearest point it can be seen, where the ball narrows by `slope`:
      // half way side-on, all of it on the end towards us and none on the end away.
      const slope = 0.6;
      const edge = k > 1e-3 ? (slope * sx * a[2]) / k : sx * a[2] * 1e3;
      if (edge >= 1) continue;
      const seen = Math.acos(Math.max(-1, edge));
      const near = a[2] < 0 ? Math.PI : 0;
      const along = sx * 0.6 * (half / r);
      const cx = x + Math.cos(ang) * along * r;
      const cy = y + Math.sin(ang) * along * r;
      ctx.beginPath();
      // Where the stripe runs the ball is a little narrower than its middle.
      const ring = fat * 0.84;
      ctx.ellipse(
        cx,
        cy,
        Math.max(r * 0.08, ring * Math.abs(a[2])),
        ring,
        ang,
        near - seen,
        near + seen,
      );
      ctx.stroke();
    }
  }
  ctx.restore();
  // The laces: a strip along the ball at `roll` round its axis, on the near side.
  const n: P3 = [
    e1[0] * Math.cos(roll) + e2[0] * Math.sin(roll),
    e1[1] * Math.cos(roll) + e2[1] * Math.sin(roll),
    e1[2] * Math.cos(roll) + e2[2] * Math.sin(roll),
  ];
  if (n[2] < 0.2) {
    ctx.globalAlpha = Math.min(1, (0.2 - n[2]) * 2.5);
    const R = 0.58;
    const span = 0.36;
    const c: P3 = [n[0] * R, n[1] * R, n[2] * R];
    const end = (s: number): P3 => [
      c[0] + a[0] * span * s,
      c[1] + a[1] * span * s,
      c[2] + a[2] * span * s,
    ];
    const [x0, y0] = at(end(-1));
    const [x1, y1] = at(end(1));
    ctx.strokeStyle = "#f8f4ec";
    ctx.lineCap = "round";
    ctx.lineWidth = Math.max(1, r * 0.1);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    if (r >= 5) {
      // Cross-stitches: short bars round the ball, across the lace.
      const w: P3 = [
        a[1] * n[2] - a[2] * n[1],
        a[2] * n[0] - a[0] * n[2],
        a[0] * n[1] - a[1] * n[0],
      ];
      ctx.lineWidth = Math.max(0.8, r * 0.075);
      for (let i = 0; i < 6; i++) {
        const m = end(-1 + ((i + 0.5) / 6) * 2);
        const [sx, sy] = at([m[0] - w[0] * 0.11, m[1] - w[1] * 0.11, 0]);
        const [ex, ey] = at([m[0] + w[0] * 0.11, m[1] + w[1] * 0.11, 0]);
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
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
  stitchedBall(ctx, x, y, r, spin, view, "#f4fb8a", "#a9b21c");
}

/** A fuzzy yellow-green tennis ball with its white seam. */
export function drawTennisBall(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  spin = 0,
  view?: (q: [number, number, number]) => [number, number, number],
) {
  stitchedBall(ctx, x, y, r, spin, view, "#eefc5a", "#a4bb14", "rgba(255,255,255,0.92)");
  // The felt: a soft fuzz round the rim.
  if (r >= 5) {
    ctx.save();
    ctx.strokeStyle = "rgba(240,255,150,0.35)";
    ctx.lineWidth = Math.max(1, r * 0.08);
    ctx.beginPath();
    ctx.arc(x, y, r * 0.98, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }
}

/** A white baseball with its red stitching. */
export function drawBaseball(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  spin = 0,
  view?: (q: [number, number, number]) => [number, number, number],
) {
  stitchedBall(ctx, x, y, r, spin, view, "#ffffff", "#bdb6a3");
}

function stitchedBall(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  spin: number,
  view: ((q: [number, number, number]) => [number, number, number]) | undefined,
  light: string,
  dark: string,
  seam?: string,
) {
  ctx.save();
  sphere(ctx, x, y, r, light, dark);
  if (r >= 4) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.clip();
    if (view) seams3d(ctx, x, y, r, view, seam);
    else seamsFlat(ctx, x, y, r, spin, seam);
  }
  ctx.restore();
  ctx.save();
  glint(ctx, x, y, r, 0.5);
  ctx.restore();
}

/** The seam as drawn face-on (sprites in the bag, or with no 3D turn): turning in the picture plane. */
function seamsFlat(ctx: Ctx, x: number, y: number, r: number, spin: number, seam = "#d62828") {
  ctx.translate(x, y);
  ctx.rotate(spin);
  ctx.strokeStyle = seam;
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
  seam = "#d62828",
) {
  const pts = Array.from({ length: SEAM_N + 1 }, (_, k) => view(seamAt((k / SEAM_N) * TAU)));
  const sx = (c: [number, number, number]) => x + c[0] * r;
  const sy = (c: [number, number, number]) => y - c[1] * r;
  ctx.strokeStyle = seam;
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
  /** Its lit edge, its colour and its underside. */
  [light, main, under]: readonly [string, string, string] = ["#fdba74", "#f97316", "#b4480b"],
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  // Underside rim.
  ctx.fillStyle = under;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.08, r, r * flat, 0, 0, TAU);
  ctx.fill();
  const g = ctx.createLinearGradient(0, -r * flat, 0, r * flat);
  g.addColorStop(0, light);
  g.addColorStop(1, main);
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
  drawClub(ctx, s * 0.78, s * 0.1, s * 0.33, s * 0.76, s * 0.22, s * 0.12, -0.25);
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

/** A wedge: a lofted steel blade on its shaft, and a ball. */
function drawWedgeIcon(ctx: Ctx, s: number) {
  drawWedge(ctx, s * 0.76, s * 0.08, s * 0.34, s * 0.76, s * 0.3);
  drawGolfBall(ctx, s * 0.76, s * 0.8, s * 0.1);
}

/**
 * A wedge from the hands (gx, gy) to its heel (hx, hy): a steel blade `w`
 * wide, its toe pointing away from the golfer. Its grooved face shows, or its
 * plain `back` (seen from behind the ball, the face looks at the target).
 */
export function drawWedge(
  ctx: Ctx,
  gx: number,
  gy: number,
  hx: number,
  hy: number,
  w: number,
  back = false,
) {
  const L = Math.hypot(hx - gx, hy - gy) || 1;
  const ux = (hx - gx) / L;
  const uy = (hy - gy) / L;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = Math.max(1.5, w * 0.13);
  ctx.beginPath();
  ctx.moveTo(gx, gy);
  ctx.lineTo(hx, hy);
  ctx.stroke();
  ctx.strokeStyle = "#7f1d1d";
  ctx.lineWidth = Math.max(3, w * 0.2);
  ctx.beginPath();
  ctx.moveTo(gx, gy);
  ctx.lineTo(gx + ux * L * 0.22, gy + uy * L * 0.22);
  ctx.stroke();
  ctx.translate(hx, hy);
  // (Drawn with its toe to the left; turned over when the golfer is on that side.)
  if (gx < hx) ctx.scale(-1, 1);
  const g = ctx.createLinearGradient(0, -w * 0.4, 0, w * 0.3);
  g.addColorStop(0, "#f1f5f9");
  g.addColorStop(1, "#94a3b8");
  ctx.fillStyle = g;
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = Math.max(1, w * 0.05);
  ctx.beginPath();
  ctx.moveTo(w * 0.08, -w * 0.12);
  ctx.quadraticCurveTo(-w * 0.5, -w * 0.22, -w * 0.86, -w * 0.46);
  ctx.quadraticCurveTo(-w * 1.06, -w * 0.1, -w * 0.82, w * 0.24);
  ctx.quadraticCurveTo(-w * 0.4, w * 0.36, w * 0.08, w * 0.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  if (back) {
    // The thick sole along the bottom of its back.
    ctx.fillStyle = "rgba(51,65,85,0.45)";
    ctx.beginPath();
    ctx.moveTo(w * 0.08, w * 0.06);
    ctx.quadraticCurveTo(-w * 0.45, w * 0.12, -w * 0.93, -w * 0.02);
    ctx.quadraticCurveTo(-w * 0.92, w * 0.12, -w * 0.82, w * 0.24);
    ctx.quadraticCurveTo(-w * 0.4, w * 0.36, w * 0.08, w * 0.2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    return;
  }
  ctx.strokeStyle = "rgba(71,85,105,0.8)";
  ctx.lineWidth = Math.max(0.7, w * 0.035);
  for (let k = 0; k < 4; k++) {
    const y = -w * 0.08 + k * w * 0.08;
    ctx.beginPath();
    ctx.moveTo(-w * 0.72, y);
    ctx.lineTo(-w * 0.2, y + w * 0.01);
    ctx.stroke();
  }
  ctx.restore();
}

/** A thin open flying ring. */
export function drawRing(ctx: Ctx, x: number, y: number, r: number, tilt = 0, flat = 0.42) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  const ring = (dy: number, style: string, w: number) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.ellipse(0, dy, r * 0.85, r * 0.85 * flat, 0, 0, TAU);
    ctx.stroke();
  };
  ring(r * 0.07, "#9a3412", r * 0.26);
  ring(0, "#ff7a1a", r * 0.24);
  ring(-r * 0.02, "rgba(255,255,255,0.6)", Math.max(1, r * 0.05));
  ctx.restore();
}

/** A foam Vortex-style football: a ball for a nose, a tail and three fins, pointing along `angle`. */
export function drawVortex(ctx: Ctx, x: number, y: number, r: number, angle = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.lineJoin = "round";
  ctx.fillStyle = "#1d4ed8";
  ctx.beginPath();
  ctx.moveTo(-r * 0.45, 0);
  ctx.lineTo(-r * 0.8, -r * 0.42);
  ctx.lineTo(-r * 1.05, -r * 0.42);
  ctx.lineTo(-r * 0.92, 0);
  ctx.lineTo(-r * 1.05, r * 0.42);
  ctx.lineTo(-r * 0.8, r * 0.42);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#1e3a8a";
  ctx.lineWidth = Math.max(1.5, r * 0.16);
  ctx.beginPath();
  ctx.moveTo(-r * 0.95, 0);
  ctx.lineTo(0, 0);
  ctx.stroke();
  const g = ctx.createLinearGradient(0, -r * 0.45, 0, r * 0.45);
  g.addColorStop(0, "#fdba74");
  g.addColorStop(0.5, "#f97316");
  g.addColorStop(1, "#c2410c");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.bezierCurveTo(r * 0.85, -r * 0.5, r * 0.05, -r * 0.56, -r * 0.35, 0);
  ctx.bezierCurveTo(r * 0.05, r * 0.56, r * 0.85, r * 0.5, r, 0);
  ctx.fill();
  ctx.restore();
}

/** The little stand a kicked football waits on: its top round (x, y), for a ball `r` half as long. */
export function drawKickingTee(ctx: Ctx, x: number, y: number, r: number) {
  ctx.fillStyle = "#f97316";
  ctx.beginPath();
  ctx.moveTo(x - r * 0.24, y - r * 0.1);
  ctx.lineTo(x + r * 0.24, y - r * 0.1);
  ctx.lineTo(x + r * 0.42, y + r * 0.12);
  ctx.lineTo(x - r * 0.42, y + r * 0.12);
  ctx.closePath();
  ctx.fill();
}

/** The field goal kick: yellow posts, and the ball on its way up between them. */
function drawFieldGoalIcon(ctx: Ctx, s: number) {
  const posts = (style: string, w: number) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(s * 0.14, s * 0.06);
    ctx.lineTo(s * 0.14, s * 0.66);
    ctx.lineTo(s * 0.86, s * 0.66);
    ctx.lineTo(s * 0.86, s * 0.06);
    ctx.moveTo(s * 0.5, s * 0.66);
    ctx.lineTo(s * 0.5, s * 0.95);
    ctx.stroke();
  };
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  posts("#854d0e", s * 0.11);
  posts("#facc15", s * 0.07);
  drawFootball3d(ctx, s * 0.5, s * 0.33, s * 0.26, [0.4, 0.92, 0], [0.9, -0.4, -1]);
  ctx.restore();
}

/** A volleyball: panels in bands of blue, yellow and white. */
export function drawVolleyball(ctx: Ctx, x: number, y: number, r: number, spin = 0) {
  ctx.save();
  sphere(ctx, x, y, r, "#ffffff", "#cbd5e1");
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.clip();
  ctx.translate(x, y);
  ctx.rotate(spin);
  // Three swirls of three bands each, meeting in the middle.
  for (let k = 0; k < 3; k++) {
    ctx.save();
    ctx.rotate((k / 3) * TAU);
    for (const [at, color] of [
      [0.32, "#facc15"],
      [0.7, "#2563eb"],
    ] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = r * 0.27;
      ctx.beginPath();
      ctx.arc(r * 0.98, -r * 0.1, r * (1.02 - at * 0.72), Math.PI * 0.62, Math.PI * 1.42);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(30,41,59,0.5)";
    ctx.lineWidth = Math.max(0.8, r * 0.045);
    ctx.beginPath();
    ctx.arc(r * 0.98, -r * 0.1, r * 0.99, Math.PI * 0.62, Math.PI * 1.42);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
  ctx.save();
  soccerShade(ctx, x, y, r);
  ctx.restore();
}

/** A croquet mallet, head down, and its ball. */
function drawMalletIcon(ctx: Ctx, s: number) {
  drawMallet(ctx, s * 0.62, s * 0.08, s * 0.4, s * 0.68, s * 0.52, s * 0.2, 0.36, false);
  drawCroquetBall(ctx, s * 0.8, s * 0.82, s * 0.11, "#2563eb");
}

/**
 * A driver from the hands (gx, gy) to the middle of its head (hx, hy): a
 * steel shaft, the grip, and a big rounded head `rx` by `ry` turned `tilt`,
 * a yellow line along its face.
 */
export function drawClub(
  ctx: Ctx,
  gx: number,
  gy: number,
  hx: number,
  hy: number,
  rx: number,
  ry: number,
  tilt: number,
) {
  const L = Math.hypot(hx - gx, hy - gy) || 1;
  const ux = (hx - gx) / L;
  const uy = (hy - gy) / L;
  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = Math.max(1.5, rx * 0.2);
  ctx.beginPath();
  ctx.moveTo(gx, gy);
  ctx.lineTo(hx, hy);
  ctx.stroke();
  ctx.strokeStyle = "#111827";
  ctx.lineWidth = Math.max(3, rx * 0.36);
  ctx.beginPath();
  ctx.moveTo(gx, gy);
  ctx.lineTo(gx + ux * L * 0.22, gy + uy * L * 0.22);
  ctx.stroke();
  const g = ctx.createLinearGradient(hx, hy - ry, hx, hy + ry);
  g.addColorStop(0, "#94a3b8");
  g.addColorStop(0.45, "#334155");
  g.addColorStop(1, "#0f172a");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(hx, hy, rx, ry, tilt, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = "#facc15";
  ctx.lineWidth = Math.max(1.2, rx * 0.12);
  ctx.beginPath();
  ctx.ellipse(hx, hy, rx, ry, tilt, -0.6, 0.9);
  ctx.stroke();
  ctx.restore();
}

/**
 * A croquet mallet from its grip (gx, gy) to the middle of its head
 * (hx, hy): a wooden shaft (dark-gripped at the top if `grip`) and a barrel
 * head `len` long and `thick` deep, brass-banded, turned `angle`.
 */
export function drawMallet(
  ctx: Ctx,
  gx: number,
  gy: number,
  hx: number,
  hy: number,
  len: number,
  thick: number,
  angle: number,
  grip = true,
) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = "#a16a3a";
  ctx.lineWidth = thick * 0.3;
  ctx.beginPath();
  ctx.moveTo(gx, gy);
  ctx.lineTo(hx, hy);
  ctx.stroke();
  if (grip) {
    const L = Math.hypot(hx - gx, hy - gy) || 1;
    ctx.strokeStyle = "#1f2937";
    ctx.lineWidth = thick * 0.34;
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx + ((hx - gx) / L) * 26, gy + ((hy - gy) / L) * 26);
    ctx.stroke();
  }
  ctx.translate(hx, hy);
  ctx.rotate(angle);
  const g = ctx.createLinearGradient(0, -thick / 2, 0, thick / 2);
  g.addColorStop(0, "#d4a06a");
  g.addColorStop(0.5, "#a8692f");
  g.addColorStop(1, "#6b3f17");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(-len / 2, -thick / 2, len, thick, thick * 0.23);
  ctx.fill();
  ctx.fillStyle = "#d9b44a";
  const band = len * 0.08;
  ctx.fillRect(-len / 2 + band * 0.75, -thick / 2, band, thick);
  ctx.fillRect(len / 2 - band * 1.75, -thick / 2, band, thick);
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

/**
 * A hockey stick from its butt end at (x, y), the shaft running `len` along
 * `angle` (0 straight down, positive leaning its foot to the left). The blade
 * leaves the heel at the stick's lie angle, flat and wider than the shaft,
 * curving up a little to a rounded toe, wrapped in black tape.
 */
export function drawHockeyStick(
  ctx: Ctx,
  x: number,
  y: number,
  angle: number,
  len: number,
  w: number,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // Shaft: light wood, a little wider towards the blade.
  ctx.fillStyle = "#d8a95f";
  ctx.beginPath();
  ctx.moveTo(-w * 0.45, 0);
  ctx.lineTo(w * 0.45, 0);
  ctx.lineTo(w * 0.55, len);
  ctx.lineTo(-w * 0.55, len);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(120,72,24,0.35)";
  ctx.fillRect(w * 0.1, 0, w * 0.35, len);
  // Grip tape at the top, with a knob.
  ctx.fillStyle = "#1f2937";
  ctx.beginPath();
  ctx.roundRect(-w * 0.55, -w * 0.4, w * 1.1, len * 0.18 + w * 0.4, w * 0.4);
  ctx.fill();
  // Blade: out from the heel at the stick's lie angle (about 115° to the
  // shaft), so it lies flat when the stick leans.
  ctx.save();
  ctx.translate(0, len);
  // Lying flat when the shaft leans at 0.45 rad, its toe pointing ahead.
  ctx.rotate(-0.45);
  const B = len * 0.27;
  const T = w * 2.1;
  const blade = () => {
    ctx.beginPath();
    ctx.moveTo(w * 0.5, -w * 0.6);
    ctx.lineTo(-B * 0.85, -w * 0.15);
    ctx.quadraticCurveTo(-B * 1.08, -w * 0.05, -B, T * 0.55);
    ctx.quadraticCurveTo(-B * 0.5, T * 0.95, w * 0.5, T * 0.7);
    ctx.closePath();
  };
  blade();
  ctx.fillStyle = "#d8a95f";
  ctx.fill();
  // Black tape round most of the blade, its wraps showing.
  ctx.save();
  blade();
  ctx.clip();
  ctx.fillStyle = "#111318";
  ctx.fillRect(-B * 1.2, -T, B * 1.05, T * 3);
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = Math.max(0.8, w * 0.12);
  for (let k = 1; k < 7; k++) {
    const sx = -B * 1.1 + k * B * 0.14;
    ctx.beginPath();
    ctx.moveTo(sx, -T);
    ctx.lineTo(sx + T * 0.5, T * 2);
    ctx.stroke();
  }
  ctx.restore();
  ctx.restore();
  ctx.restore();
}

/** A hockey stick and its puck. */
function drawPuckIcon(ctx: Ctx, s: number) {
  drawHockeyStick(ctx, s * 0.82, s * 0.06, 0.5, s * 0.68, s * 0.07);
  drawPuck(ctx, s * 0.62, s * 0.8, s * 0.14, 0.45);
}

/** The frisbee for playing catch. */
const SKY_DISC = ["#bae6fd", "#0ea5e9", "#075985"] as const;

/** The bag's picture of an item, drawn in an s × s square. */
export function drawItemIcon(ctx: Ctx, item: string, s: number) {
  switch (item) {
    case "driver":
      drawDriverIcon(ctx, s);
      break;
    case "softball":
      drawSoftball(ctx, s / 2, s / 2, s * 0.32, 0.5);
      break;
    case "frisbee":
      drawDisc(ctx, s / 2, s / 2, s * 0.42, -0.2, 0.42);
      break;
    case "football":
      // Side-on, nose up to the right, laces toward us.
      drawFootball3d(ctx, s / 2, s / 2, s * 0.36, [0.83, 0.56, 0], [-0.4, 0.6, -1]);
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
    case "baseball":
      drawBaseball(ctx, s / 2, s / 2, s * 0.27, 0.5);
      break;
    case "tennis":
      drawTennisBall(ctx, s / 2, s / 2, s * 0.26, 0.9);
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
    case "wedge":
      drawWedgeIcon(ctx, s);
      break;
    case "aeroring":
      drawRing(ctx, s / 2, s / 2, s * 0.44, -0.2, 0.5);
      break;
    case "flyer":
      drawDisc(ctx, s / 2, s / 2, s * 0.42, -0.2, 0.5, 0, SKY_DISC);
      break;
    case "vortex":
      drawVortex(ctx, s / 2, s / 2, s * 0.44, -0.6);
      break;
    case "fieldgoal":
      drawFieldGoalIcon(ctx, s);
      break;
    case "volleyball":
      drawVolleyball(ctx, s / 2, s / 2, s * 0.38, 0.3);
      break;
    case "plane":
      drawPlane(ctx, s / 2, s * 0.55, s * 0.36, 0.5, -0.1);
      break;
  }
}
