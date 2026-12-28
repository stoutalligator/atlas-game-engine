import { describe, expect, it } from "vitest";
import { addDays } from "../core/daily.js";
import { COURSE_EPOCH, featureFor, holeFor, signatureFor } from "../games/putty/day.js";
import {
  FEATURES,
  FRINGE,
  type GolfHole,
  type HoleFeature,
  MORE_KINDS_EPOCH,
  NEW_KINDS_EPOCH,
  type Vec2,
  alongLine,
  archAt,
  generateHole,
  groundZ,
  inArch,
  inBounds,
  inPatch,
  lieAt,
  onFairway,
  onTrail,
  patchEdge,
  patchRadius,
  pointAlong,
  treeAt,
  treeTurns,
} from "../games/putty/hole.js";
import { simulate, swing } from "../games/putty/items.js";
import { inRock } from "../games/putty/rocks.js";
import { palm, pine, tree } from "../games/putty/scene/meshes.js";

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
          return !h.decks && !h.oases && (onFairway(h, s, d) || onTrail(h, t.x, t.y));
        });
        expect(on.length, at).toBeLessThanOrEqual(1);
        // (As many as the ground's shader takes.)
        expect(h.water.length, at).toBeLessThanOrEqual(6);
        expect(h.trails?.length ?? 0, at).toBeLessThanOrEqual(2);
        expect(h.sand.length, at).toBeLessThanOrEqual(16);
        // It never doubles back so far that the pin is a short cut away (but up a spiral).
        if (h.wound) continue;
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

  /** The ball's lie every metre or so of the way straight from a to b. */
  const straightOver = (h: GolfHole, a: Vec2, b: Vec2) =>
    Array.from({ length: 200 }, (_, i) =>
      lieAt(h, a.x + ((b.x - a.x) * i) / 200, a.y + ((b.y - a.y) * i) / 200),
    );

  it("offer the choice each of the newest kinds is about", () => {
    for (let k = 0; k < 6; k++) {
      const cross = make("crossroads", k);
      const ride = cross.trails?.[0];
      if (!ride) throw new Error("no short cut");
      // The gap's mown and in bounds all the way, and a good deal shorter.
      const way = straightOver(cross, ride.a, ride.b);
      expect(way.filter((l) => l === "fairway" || l === "water").length).toBeGreaterThan(180);
      expect(Math.hypot(ride.b.x - ride.a.x, ride.b.y - ride.a.y) / cross.length).toBeLessThan(
        0.75,
      );

      const river = make("snakeRiver", k);
      expect(river.water.length).toBe(1);
      // It winds: no corner in it anywhere.
      const course = river.water[0].course ?? [];
      expect(course.length).toBeGreaterThan(30);
      for (let i = 1; i + 1 < course.length; i++) {
        const [p, q, r] = [course[i - 1], course[i], course[i + 1]];
        const bend = Math.atan2(r.y - q.y, r.x - q.x) - Math.atan2(q.y - p.y, q.x - p.x);
        expect(Math.abs(Math.atan2(Math.sin(bend), Math.cos(bend)))).toBeLessThan(0.6);
      }
      // Up the middle it's crossed three times.
      let wet = false;
      let crossings = 0;
      for (let s = 20; s < river.length; s += 0.5) {
        const { p } = pointAlong(river, s);
        const now = lieAt(river, p.x, p.y) === "water";
        if (now && !wet) crossings++;
        wet = now;
      }
      expect(crossings, `river ${k}`).toBe(3);

      const dare = make("theDare", k);
      const lake = straightOver(dare, { x: 0, y: 0 }, dare.pin).filter((l) => l === "water");
      expect(lake.length, `dare ${k}`).toBeGreaterThan(90);

      const tee = make("treetopTee", k);
      expect(groundZ(tee, 0, 0) - groundZ(tee, tee.pin.x, tee.pin.y)).toBeGreaterThan(9);
      expect(tee.trees.length).toBeGreaterThan(60);
    }
  }, 60_000);

  it("wind up a spiral hill without leaving the course", () => {
    for (let k = 0; k < 6; k++) {
      const h = make("spiralHill", k);
      const hill = h.terrain.forms.find((f) => f.spiral);
      if (!hill?.spiral) throw new Error("no hill");
      let before = Number.NEGATIVE_INFINITY;
      // It climbs all the way round, along mown ground.
      for (let s = 260; s < h.length - 25; s += 10) {
        const { p } = pointAlong(h, s);
        expect(["fairway", "fringe", "green"], `#${k} at ${s}`).toContain(lieAt(h, p.x, p.y));
        const z = groundZ(h, p.x, p.y);
        expect(z, `#${k} at ${s}`).toBeGreaterThan(before - 0.6);
        before = Math.max(before, z);
      }
      // Nowhere on the hill counts as past the green, or out.
      for (let t = 0; t < 36; t++)
        for (const r of [15, 30, 45, 60])
          expect(
            inBounds(h, hill.x + Math.cos(t / 5.73) * r, hill.y + Math.sin(t / 5.73) * r),
          ).toBe(true);
    }
  });

  it("stand a solid arch across the hole, with a way through it", () => {
    for (let k = 0; k < 6; k++) {
      const a = make("rockArch", k).arches?.[0];
      if (!a) throw new Error("no arch");
      const at = (u: number) => [a.x - Math.sin(a.rot) * u, a.y + Math.cos(a.rot) * u] as const;
      expect(inArch(a, ...at(0), a.z + 2, 0.2)).toBe(false);
      expect(inArch(a, ...at(0), a.z + a.high * 1.1 + 1)).toBe(true);
      const [left, right] = [archAt(a, 0.1), archAt(a, Math.PI - 0.1)];
      expect(inArch(a, ...at(left.open + 1.2), a.z + 1)).toBe(true);
      expect(inArch(a, ...at(-right.open - 1.2), a.z + 1)).toBe(true);
      // One leg's a good deal stouter than the other.
      const legs = [left.out - left.open, right.out - right.open].sort((p, q) => p - q);
      expect(legs[1] / legs[0]).toBeGreaterThan(1.4);
      expect(inArch(a, ...at(0), a.z + a.top * 1.2 + 1)).toBe(false);
      expect(inArch(a, ...at(a.half * 1.5 + 2), a.z + 2)).toBe(false);
    }
  });

  it("mix arches and winding rivers into other kinds, clear of water, greens and each other", () => {
    const seen = new Set<string>();
    for (const [feature, par] of [
      ["rockArch", 4],
      ["classic", 5],
      ["switchback", 5],
      ["highTee", 4],
      ["snakeRiver", 5],
    ] as const)
      for (let k = 0; k < 40; k++) {
        const opts = { level: 1 + (k % 6), par, feature, layout: 2 } as const;
        const h = generateHole(9000 + k * 17, { ...opts, mixed: true });
        const plain = generateHole(9000 + k * 17, opts);
        const arches = h.arches ?? [];
        const river = h.water.some((w) => w.course);
        if (arches.length > (feature === "rockArch" ? 1 : 0)) seen.add(`${feature} arch`);
        if (river && feature !== "snakeRiver") seen.add(`${feature} river`);
        // Without the option it's as it always was: none, or a Rock Arch's one.
        expect(plain.arches?.length ?? 0).toBe(feature === "rockArch" ? 1 : 0);
        for (const [i, a] of arches.entries()) {
          expect(h.water.some((w) => patchRadius(w, a.x, a.y, a.half) < 1)).toBe(false);
          expect(Math.hypot(a.x - h.green.x, a.y - h.green.y)).toBeGreaterThan(a.half + 15);
          for (const b of arches.slice(i + 1))
            expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(70);
        }
      }
    for (const it of [
      "rockArch arch",
      "classic arch",
      "switchback arch",
      "snakeRiver arch",
      "classic river",
      "rockArch river",
    ])
      expect(seen, it).toContain(it);
  });

  it("stand rocks of every shape about, clear of what matters, and solid as they look", () => {
    const kinds = new Set<string>();
    for (let k = 0; k < 160; k++) {
      const h = generateHole(700 + k * 13, {
        level: k % 7,
        par: 3 + (k % 3),
        feature: (["classic", "highTee", "links", "valley"] as const)[k % 4],
        layout: 2,
        mixed: true,
      });
      h.kit = 4;
      for (const o of h.rocks ?? []) {
        const wide = Math.max(o.a, o.b);
        expect(Math.hypot(o.x - h.tee.x, o.y - h.tee.y)).toBeGreaterThan(wide + 30);
        expect(patchRadius(h.green, o.x, o.y, wide)).toBeGreaterThan(1);
        expect(h.water.some((w) => inPatch(w, o.x, o.y, wide))).toBe(false);
        expect(inRock(o, o.x, o.y, o.z + 1)).toBe(true);
        expect(inRock(o, o.x, o.y, o.z + o.high + 0.5)).toBe(false);
        if (kinds.has(o.kind) && k % 5) continue;
        kinds.add(o.kind);
        // Thrown at from every side, nothing ends up inside it or stays on top of it.
        for (let a = 0; a < 6; a++) {
          const way = a * 1.05;
          const from = { x: o.x - Math.cos(way) * 22, y: o.y - Math.sin(way) * 22 };
          if (lieAt(h, from.x, from.y) === "water") continue;
          for (const item of ["baseball", "football", "aeroring"] as const) {
            const r = simulate(h, from, item, swing(way, 0.3 + 0.1 * a));
            for (const f of r.frames)
              expect(inRock(o, f.x, f.y, f.z, -0.3), `${o.kind} ${item} ${a}`).toBe(false);
            const last = r.frames[r.frames.length - 1];
            if (r.outcome === "rest" && Math.hypot(last.x - o.x, last.y - o.y) < wide + 2)
              expect(last.z - groundZ(h, last.x, last.y), `${o.kind} ${item}`).toBeLessThan(1);
          }
        }
      }
    }
    expect([...kinds].sort()).toEqual(["boulder", "perched", "slab", "spire"]);
  });

  it("stop shots with a tree's leaves where they're drawn, and nowhere further out", () => {
    for (const kind of ["tree", "pine", "palm"] as const) {
      const t = { kind, x: 100, y: 100, s: 5, v: 0, z: 0 };
      const h: GolfHole = { ...make("classic", 0), theme: "meadow", trees: [t], kit: 4 };
      const [{ turn }] = treeTurns(h);
      const mesh = kind === "tree" ? tree(0, 11) : kind === "pine" ? pine(0, 11, false) : palm(1);
      const points: [number, number, number][] = [];
      for (let i = 0; i < mesh.v.length; i += 12) {
        const [x, y, z] = [mesh.v[i] * t.s, mesh.v[i + 1] * t.s, mesh.v[i + 2] * t.s];
        const [c, s] = [Math.cos(turn), Math.sin(turn)];
        points.push([t.x + x * c - y * s, t.y + x * s + y * c, z]);
      }
      // Wherever something is stopped, there's tree drawn right by it.
      let hits = 0;
      for (let x = -6; x <= 6; x += 0.5)
        for (let y = -6; y <= 6; y += 0.5)
          for (let z = 0.25; z < 13; z += 0.5) {
            const hit = treeAt(h, t.x + x, t.y + y, z, 0);
            if (!hit) continue;
            hits++;
            const out = Math.hypot(x, y);
            const seen = points.some(
              (p) =>
                Math.abs(p[2] - z) < 1.2 &&
                Math.hypot(p[0] - t.x, p[1] - t.y) > out - 0.35 &&
                Math.hypot(p[0] - t.x - x, p[1] - t.y - y) < Math.max(1.3, 3.2 - out),
            );
            expect(seen, `${kind} ${x} ${y} ${z}`).toBe(true);
          }
      expect(hits).toBeGreaterThan(100);
      // And most of what's drawn stops things.
      const solid = points.filter((p) => p[2] > 0.5 && treeAt(h, p[0], p[1], p[2], 0.25));
      const all = points.filter((p) => p[2] > 0.5);
      expect(solid.length / all.length, kind).toBeGreaterThan(0.75);
      // The rules before keep the shape they were played with.
      expect(
        treeAt({ ...h, kit: 3 }, t.x + 0.45 * t.s, t.y, t.s * (kind === "palm" ? 1.8 : 0.9), 0),
      ).not.toBeNull();
    }
  });

  it("keep every shot out of the arch's rock, and let the low ones through", () => {
    const h = make("rockArch", 1);
    h.kit = 4;
    const a = h.arches?.[0];
    if (!a) throw new Error("no arch");
    const c = Math.cos(a.rot);
    const s = Math.sin(a.rot);
    /** How far past the arch a spot is, along its way through. */
    const past = (p: Vec2) => (p.x - a.x) * c + (p.y - a.y) * s;
    const from = { x: a.x - c * 28, y: a.y - s * 28 };
    let through = 0;
    let back = 0;
    for (const item of [
      "baseball",
      "driver",
      "football",
      "aeroring",
      "bow",
      "plane",
      "boomerang",
      "puck",
    ] as const)
      for (const off of [0, 0.42, -0.42, 0.2])
        for (const power of [0.35, 0.7, 1]) {
          const r = simulate(h, from, item, swing(a.rot + off, power));
          for (const f of r.frames)
            expect(inArch(a, f.x, f.y, f.z, -0.25), `${item} ${off} ${power}`).toBe(false);
          expect(inArch(a, r.stop.x, r.stop.y, a.z + 0.3, -0.25)).toBe(false);
          // At rest it's on the ground, never up on the rock.
          const last = r.frames[r.frames.length - 1];
          if (r.outcome === "rest" && Math.hypot(last.x - a.x, last.y - a.y) < 20)
            expect(last.z - groundZ(h, last.x, last.y)).toBeLessThan(1.5);
          if (past(r.stop) > a.thick) through++;
          else if (Math.abs(off) > 0.4) back++;
        }
    expect(through).toBeGreaterThan(10);
    expect(back).toBeGreaterThan(5);
  });

  it("start with the course epoch, the new kinds from their first Monday", () => {
    expect(holeFor(addDays(COURSE_EPOCH, -1)).green.shape).toBeUndefined();
    expect(holeFor(COURSE_EPOCH).green.shape).toBeDefined();
    const seen = new Set<string>();
    const newest = new Set<string>();
    for (let k = -30; k < 120; k++) {
      const date = addDays(NEW_KINDS_EPOCH, k);
      const f = featureFor(date);
      if (FEATURES[f].since === NEW_KINDS_EPOCH) {
        expect(k).toBeGreaterThanOrEqual(0);
        seen.add(f);
      }
      if (FEATURES[f].since === MORE_KINDS_EPOCH) {
        expect(date >= MORE_KINDS_EPOCH).toBe(true);
        newest.add(f);
      }
      if (signatureFor(date)) expect(FEATURES[f].signature).toBe(true);
    }
    expect(seen.size).toBe(8);
    expect(newest.size).toBe(6);
  });
});
