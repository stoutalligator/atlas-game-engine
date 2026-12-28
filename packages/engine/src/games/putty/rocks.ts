/**
 * Standing rocks: boulders, spires, slabs on edge and boulders balanced on a neck of stone. Their
 * shape is worked out here once, for the shots that bounce off them, the mesh and the map alike.
 */
export type RockKind = "boulder" | "spire" | "slab" | "perched";

export interface Rock {
  kind: RockKind;
  x: number;
  y: number;
  /** Which way it faces: a slab is thin this way. */
  rot: number;
  /** Half its size the way it faces, and across that. */
  a: number;
  b: number;
  high: number;
  /** The ground it stands on. */
  z: number;
  /** Where its lumps come. */
  worn: number;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (t: number) => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};
/** Rounding off over the top, from 1 at `from` of the way up to 0 at the top. */
const cap = (w: number, from: number, square = 2) =>
  w <= from ? 1 : Math.sqrt(Math.max(0, 1 - ((w - from) / (1 - from)) ** square));

/** How wide each kind is on the way up (`w`, 0 the ground to 1 the top), as a share of its widest. */
const WAIST: Record<RockKind, (w: number, worn: number) => number> = {
  boulder: (w) => (0.9 + 0.1 * smooth(w / 0.25)) * cap(w, 0.25, 2.4),
  spire: (w, worn) => (1 - 0.58 * w ** 0.7 + 0.06 * Math.sin(w * 13 + worn)) * cap(w, 0.86),
  slab: (w) => (1 - 0.2 * w) * cap(w, 0.86, 2.6),
  perched: (w) =>
    w < 0.56
      ? 0.62 - 0.27 * smooth(w / 0.42)
      : w < 0.77
        ? 0.35 + 0.65 * Math.sqrt(Math.max(0, 1 - ((0.77 - w) / 0.21) ** 2))
        : cap(w, 0.77, 2.4),
};

/** How far out a rock's side is at an angle from the way it faces, `up` metres off the ground. */
export function rockEdge(o: Rock, angle: number, up: number): number {
  const w = clamp(up / o.high, 0, 1);
  const square = o.kind === "slab" ? 3.6 : 2.3;
  const round =
    1 /
    ((Math.abs(Math.cos(angle)) / o.a) ** square + (Math.abs(Math.sin(angle)) / o.b) ** square) **
      (1 / square);
  const lumps =
    1 +
    0.07 * Math.sin(3 * angle + o.worn * 2 + w * 1.5) +
    0.045 * Math.sin(5 * angle + o.worn * 5 - w * 3) +
    0.025 * Math.sin(9 * angle + o.worn + w * 7);
  return round * lumps * WAIST[o.kind](w, o.worn);
}

/** How far a point is outside a rock's side, on the level (negative inside it). */
function outside(o: Rock, x: number, y: number, up: number): number {
  return (
    Math.hypot(x - o.x, y - o.y) -
    rockEdge(o, Math.atan2(y - o.y, x - o.x) - o.rot, Math.max(0, up))
  );
}

/** Whether a point is in a rock, or within `r` of it (about). */
export function inRock(o: Rock, x: number, y: number, z: number, r = 0): boolean {
  const up = z - o.z;
  if (up > o.high + r || Math.hypot(x - o.x, y - o.y) > Math.max(o.a, o.b) * 1.25 + r) return false;
  return outside(o, x, y, up) < r;
}

/** Which way a point just outside a rock was pushed off it. */
export function rockNormal(o: Rock, x: number, y: number, z: number): [number, number, number] {
  const e = 0.05;
  const up = Math.min(z - o.z, o.high - e * 1.01);
  const nx = outside(o, x + e, y, up) - outside(o, x - e, y, up);
  const ny = outside(o, x, y + e, up) - outside(o, x, y - e, up);
  const nz = up < e ? 0 : outside(o, x, y, up + e) - outside(o, x, y, up - e);
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}
