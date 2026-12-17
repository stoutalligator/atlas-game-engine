import { describe, expect, it } from "vitest";
import { holeFor } from "../games/putty/day.js";
import { groundZ } from "../games/putty/hole.js";
import {
  IDENTITY,
  type V3,
  apply,
  groundNormal,
  rollOn,
  spinInAir,
} from "../games/putty/spin3d.js";

const hole = holeFor("2026-12-19", 0);
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The flattest and the steepest spot on the hole, by the turf's normal. */
function spots() {
  let flat = { x: 0, y: 0, tilt: 1 };
  let steep = { x: 0, y: 0, tilt: 0 };
  for (let x = -40; x <= 40; x += 4)
    for (let y = 0; y <= 300; y += 6) {
      const tilt = 1 - groundNormal(hole, x, y)[2];
      if (tilt < flat.tilt) flat = { x, y, tilt };
      if (tilt > steep.tilt) steep = { x, y, tilt };
    }
  return { flat, steep };
}

describe("the softball's roll", () => {
  it("rolls forward: its top comes over the front, about a level axis across the travel", () => {
    // Rolling along +y, a small step: the top (0,0,1) tips forward (+y) and down.
    const { flat } = spots();
    const m = rollOn(IDENTITY, hole, flat.x, flat.y, flat.x, flat.y + 0.05, 8);
    const top = apply(m, [0, 0, 1]);
    expect(top[1]).toBeGreaterThan(0.3);
    expect(top[2]).toBeLessThan(1);
    // Nothing turns about the vertical: a point on the side stays on the side.
    const side = apply(m, [1, 0, 0]);
    expect(side[0]).toBeCloseTo(1, 2);
  });

  it("rolls about an axis lying in the slope, across the travel", () => {
    const { steep } = spots();
    expect(steep.tilt).toBeGreaterThan(0.01);
    // Rolling straight along the hole over a side slope: the axis is normal × travel, so the
    // normal turns only within the plane of normal and travel, never sideways off it.
    const x1 = steep.x;
    const y1 = steep.y + 0.05;
    const n = groundNormal(hole, x1, y1);
    const v: V3 = [0, 0.05, groundZ(hole, x1, y1) - groundZ(hole, steep.x, steep.y)];
    const axis = cross(n, v);
    const m = rollOn(IDENTITY, hole, steep.x, steep.y, x1, y1, 8);
    expect(Math.abs(dot(apply(m, n), axis))).toBeLessThan(1e-9);
    // …and the axis isn't level: it tilts with the turf.
    expect(Math.abs(axis[2]) / Math.hypot(...axis)).toBeGreaterThan(1e-3);
  });

  it("backspins in the air: the top goes back against the flight", () => {
    const m = spinInAir(IDENTITY, 0, 1, 0.3);
    expect(apply(m, [0, 0, 1])[1]).toBeLessThan(0);
  });

  it("never turns more than a step a frame", () => {
    const { flat } = spots();
    const m = rollOn(IDENTITY, hole, flat.x, flat.y, flat.x, flat.y + 5, 8);
    expect(apply(m, [0, 0, 1])[2]).toBeCloseTo(Math.cos(0.7), 2);
  });
});
