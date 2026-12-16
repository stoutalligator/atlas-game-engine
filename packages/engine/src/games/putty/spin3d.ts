// A ball's turn in 3D, so its markings roll the way it really moves: forward over
// the turf (about an axis lying in the slope), backspin in the air.

import type { GolfHole } from "./hole.js";
import { groundZ } from "./hole.js";

export type V3 = [number, number, number];
/** A rotation, row-major: body → world. */
export type Mat3 = [number, number, number, number, number, number, number, number, number];

export const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);

/** The body vector `v` in the world. */
export const apply = (m: Mat3, v: V3): V3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];

/** `m` turned by `angle` about the world axis `axis` (unit). */
export function rotate(m: Mat3, axis: V3, angle: number): Mat3 {
  const [x, y, z] = axis;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  const r: Mat3 = [
    t * x * x + c,
    t * x * y - s * z,
    t * x * z + s * y,
    t * x * y + s * z,
    t * y * y + c,
    t * y * z - s * x,
    t * x * z - s * y,
    t * y * z + s * x,
    t * z * z + c,
  ];
  const out = [0, 0, 0, 0, 0, 0, 0, 0, 0] as Mat3;
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      out[i * 3 + j] = r[i * 3] * m[j] + r[i * 3 + 1] * m[3 + j] + r[i * 3 + 2] * m[6 + j];
  return out;
}

/** The turf's upward normal at (x, y). */
export function groundNormal(h: GolfHole, x: number, y: number): V3 {
  const e = 0.25;
  const n: V3 = [
    -(groundZ(h, x + e, y) - groundZ(h, x - e, y)) / (2 * e),
    -(groundZ(h, x, y + e) - groundZ(h, x, y - e)) / (2 * e),
    1,
  ];
  const l = len(n);
  return [n[0] / l, n[1] / l, n[2] / l];
}

/** Most a ball turns in one frame, so its markings never strobe backwards. */
const MAX_STEP = 0.7;

/**
 * Rolls `m` along the ground from (x0, y0) to (x1, y1): about the axis normal × travel, which
 * lies in the slope, by `perMetre` radians a metre of travel along the surface.
 */
export function rollOn(
  m: Mat3,
  h: GolfHole,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  perMetre: number,
): Mat3 {
  const v: V3 = [x1 - x0, y1 - y0, groundZ(h, x1, y1) - groundZ(h, x0, y0)];
  const d = len(v);
  if (d < 1e-6) return m;
  const axis = cross(groundNormal(h, x1, y1), v);
  const l = len(axis);
  if (l < 1e-9) return m;
  return rotate(m, [axis[0] / l, axis[1] / l, axis[2] / l], Math.min(MAX_STEP, d * perMetre));
}

/** Backspin in the air: about the level axis across the line of flight. */
export function spinInAir(m: Mat3, dx: number, dy: number, angle: number): Mat3 {
  const l = Math.hypot(dx, dy);
  if (l < 1e-6 || angle === 0) return m;
  return rotate(m, [-dy / l, dx / l, 0], -Math.min(MAX_STEP, angle));
}
