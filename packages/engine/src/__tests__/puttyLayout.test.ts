import { describe, expect, it } from "vitest";
import { addDays } from "../core/daily.js";
import { COURSE_EPOCH, featureFor, holeFor, signatureFor } from "../games/putty/day.js";
import {
  FEATURES,
  FRINGE,
  type GolfHole,
  type HoleFeature,
  NEW_KINDS_EPOCH,
  alongLine,
  generateHole,
  inPatch,
  lieAt,
  onFairway,
  patchEdge,
  patchRadius,
  pointAlong,
} from "../games/putty/hole.js";

const KINDS = (Object.keys(FEATURES) as HoleFeature[]).filter((f) => !FEATURES[f].signature);
const make = (feature: HoleFeature, k: number) =>
  generateHole(4000 + k * 31, {
    level: k % 7,
    par: FEATURES[feature].pars[k % FEATURES[feature].pars.length],
    feature,
    layout: 2,
  });
/** The sharpest the line turns between two points 120 m apart. */
const turn = (h: GolfHole) => {
  let most = 0;
  for (let s = 0; s + 120 < h.length; s += 10) {
    const d = pointAlong(h, s + 120).a - pointAlong(h, s).a;
    most = Math.max(most, Math.abs(Math.atan2(Math.sin(d), Math.cos(d))));
  }
  return most;
};

describe("Putty's newer layouts", () => {
  it("make sound holes of every kind", () => {
    for (const f of KINDS)
      for (let k = 0; k < 8; k++) {
        const h = make(f, k);
        const at = `${f} #${k}`;
        expect(h.feature, at).toBe(f);
        expect(lieAt(h, h.pin.x, h.pin.y), at).toBe("green");
        expect(patchRadius(h.green, h.pin.x, h.pin.y), at).toBeLessThan(0.85);
        expect(["tee", "fairway"], at).toContain(lieAt(h, 0, 0));
        // The whole green is there: no water or sand over it.
        for (let t = 0; t < 24; t++) {
          const c = patchEdge(h.green, (t / 24) * Math.PI * 2, 0, 0.93);
          expect(lieAt(h, c.x, c.y), `${at} green ${t}`).toBe("green");
        }
        // Trees stand off the fairway, but for a lone one now and then.
        const on = h.trees.filter((t) => {
          const { s, d } = alongLine(h, t.x, t.y);
          return !h.decks && !h.oases && onFairway(h, s, d);
        });
        expect(on.length, at).toBeLessThanOrEqual(1);
        expect(h.water.length, at).toBeLessThanOrEqual(4);
        expect(h.sand.length, at).toBeLessThanOrEqual(16);
        // It never doubles back so far that the pin is a short cut away.
        const straight = Math.hypot(h.pin.x, h.pin.y);
        expect(straight / h.length, at).toBeGreaterThan(0.6);
      }
  }, 90_000);

  it("measure their outlines the way they draw them", () => {
    for (let k = 0; k < 16; k++) {
      const h = make("classic", k);
      for (const p of [h.green, ...h.sand, ...h.water])
        for (let t = 0; t < 12; t++) {
          const c = patchEdge(p, (t / 12) * Math.PI * 2);
          expect(patchRadius(p, c.x, c.y)).toBeCloseTo(1, 5);
          const out = patchEdge(p, (t / 12) * Math.PI * 2, FRINGE);
          expect(inPatch(p, out.x, out.y)).toBe(false);
        }
    }
  });

  it("bend sharply, split and break off where they should", () => {
    for (let k = 0; k < 6; k++) {
      expect(turn(make("elbow", k))).toBeGreaterThan(1.1);
      expect(turn(make("switchback", k))).toBeGreaterThan(0.65);
      const lake = make("cape", k);
      // Straight at the pin from the tee is over the water.
      const wet = Array.from({ length: 40 }, (_, i) =>
        lieAt(lake, (lake.pin.x * i) / 40, (lake.pin.y * i) / 40),
      ).filter((l) => l === "water").length;
      expect(wet).toBeGreaterThan(6);
      const split = make("splitFairway", k);
      const c = split.fairway?.split;
      expect(c).toBeDefined();
      if (c) expect(onFairway(split, (c.from + c.to) / 2, 0)).toBe(false);
      expect(make("steppingStones", k).fairway?.gaps?.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("start with the course epoch, the new kinds from their first Monday", () => {
    expect(holeFor(addDays(COURSE_EPOCH, -1)).green.shape).toBeUndefined();
    expect(holeFor(COURSE_EPOCH).green.shape).toBeDefined();
    const seen = new Set<string>();
    for (let k = -30; k < 120; k++) {
      const date = addDays(NEW_KINDS_EPOCH, k);
      const f = featureFor(date);
      if (FEATURES[f].since === NEW_KINDS_EPOCH) {
        expect(k).toBeGreaterThanOrEqual(0);
        seen.add(f);
      }
      if (signatureFor(date)) expect(FEATURES[f].signature).toBe(true);
    }
    expect(seen.size).toBe(8);
  });
});
