import { describe, expect, it } from "vitest";
import { mulberry32 } from "../core/rng.js";
import { assisted, assistedSwing, naturalSwing } from "../games/putty/assist.js";
import { PHYSICS_EPOCH, holeFor } from "../games/putty/day.js";
import { type GolfHole, groundZ } from "../games/putty/hole.js";
import {
  ITEMS,
  type ItemId,
  type ShotResult,
  type Swing,
  carryFor,
  reach,
  simulate,
  swing,
} from "../games/putty/items.js";
import { windAt } from "../games/putty/physics.js";
import { puttyFingerprint } from "../games/putty/schedule.js";
import { verifyPuttyRound } from "../games/putty/verify.js";

const base = holeFor("2027-01-24", 0);
/** A dead flat range: no trees, sand or water, the pin a long way off. */
const range = (over: Partial<GolfHole> = {}): GolfHole => ({
  ...base,
  theme: "meadow",
  weather: "sunny",
  ice: undefined,
  gravity: undefined,
  murk: undefined,
  decks: undefined,
  oases: undefined,
  line: [
    { x: 0, y: 0 },
    { x: 0, y: 600 },
  ],
  length: 600,
  pin: { x: 0, y: 600 },
  tee: { x: 0, y: 0 },
  green: { x: 0, y: 600, rx: 12, ry: 12, rot: 0, tiltDir: 0, grade: 0, tier: null, bumps: [] },
  terrain: {
    hills: [],
    tiltX: 0,
    tiltY: 0,
    bank: 0,
    zTee: 0,
    zGreen: 0,
    valley: 0,
    greenFlat: 5,
    forms: [],
    wall: 0,
  },
  trees: [],
  decor: [],
  sand: [],
  water: [],
  sea: null,
  fairwayFrom: -15,
  fairwayHalf: 100,
  corridor: 140,
  wind: { angle: 0, speed: 0 },
  kit: 3,
  ...over,
});
const N = Math.PI / 2;
const shot = (
  h: GolfHole,
  item: ItemId,
  over: Partial<Swing> = {},
  power = 1,
  from = { x: 0, y: 0 },
) => simulate(h, from, item, swing(N, power, over));
const speeds = (r: ShotResult) =>
  r.frames.slice(1).map((f, i) => {
    const a = r.frames[i];
    return { t: f.t, z: f.z, v: Math.hypot(f.x - a.x, f.y - a.y) / Math.max(1e-6, f.t - a.t) };
  });

describe("Putty real physics", () => {
  it("starts on its own day, and changes the fingerprint of holes from then on", () => {
    expect(holeFor("2026-12-21", 0).kit).toBe(2);
    const h = holeFor(PHYSICS_EPOCH, 0);
    expect(h.kit).toBe(3);
    expect(puttyFingerprint(h)).not.toBe(puttyFingerprint({ ...h, kit: 2 }));
  });

  it("sends each item a believable way", () => {
    const h = range();
    const between: Record<ItemId, [number, number]> = {
      driver: [225, 275],
      frisbee: [175, 205],
      lacrosse: [105, 145],
      bow: [125, 160],
      baseball: [120, 155],
      javelin: [90, 115],
      puck: [95, 135],
      boomerang: [75, 115],
      plane: [60, 95],
      tennis: [70, 105],
      softball: [85, 115],
      football: [60, 85],
      wedge: [45, 65],
      aeroring: [175, 205],
      flyer: [80, 110],
      vortex: [165, 200],
      volleyball: [70, 90],
      fieldgoal: [42, 62],
      soccer: [60, 85],
      cornhole: [10, 14],
      croquet: [8, 12],
    };
    for (const id of ITEMS) {
      const [lo, hi] = between[id];
      expect(reach(id, "fairway", h), id).toBeGreaterThanOrEqual(lo);
      expect(reach(id, "fairway", h), id).toBeLessThanOrEqual(hi);
    }
  });

  it("never speeds up over flat ground, in the air's drag or along the turf", () => {
    const h = range();
    for (const id of ITEMS) {
      const r = shot(h, id, { loft: 0.5 });
      const v = speeds(r);
      for (let i = 1; i < v.length; i++)
        expect(v[i].v, `${id} at ${v[i].t.toFixed(2)} s`).toBeLessThan(v[i - 1].v + 0.6);
    }
  });

  it("goes further with more power, for every item", () => {
    const h = range();
    for (const id of ITEMS) {
      let last = 0;
      for (const p of [0.2, 0.4, 0.6, 0.8, 1]) {
        const d = shot(h, id, {}, p).stop.y;
        expect(d, `${id} ${p}`).toBeGreaterThan(last * 0.98);
        last = d;
      }
    }
  });

  it("bounces off the slope it lands on", () => {
    const at = (tiltY: number) => {
      const h = range({ terrain: { ...range().terrain, tiltY, zTee: 0, zGreen: 600 * tiltY } });
      const r = shot(h, "baseball", { loft: 0.6 });
      const land = r.events.find((e) => e.kind === "land");
      const f = r.frames.find((q) => q.t >= (land?.t ?? 0));
      return r.stop.y - (f?.y ?? 0);
    };
    expect(at(-0.08)).toBeGreaterThan(at(0) + 2);
    expect(at(0.08)).toBeLessThan(at(0));
  });

  it("feels the wind more higher up, and light things most", () => {
    expect(windAt(20)).toBeGreaterThan(windAt(2));
    const calm = range();
    const blow = range({ wind: { angle: 0, speed: 6 } });
    const drift = (id: ItemId) => shot(blow, id).stop.x - shot(calm, id).stop.x;
    expect(drift("frisbee")).toBeGreaterThan(drift("lacrosse"));
    expect(drift("lacrosse")).toBeGreaterThan(0.5);
    const tail = range({ wind: { angle: N, speed: 6 } });
    const head = range({ wind: { angle: -N, speed: 6 } });
    expect(shot(tail, "plane").stop.y).toBeGreaterThan(shot(head, "plane").stop.y * 1.3);
  });

  it("plays twice as far on the Moon", () => {
    const moon = range({ gravity: 0.5 });
    const on = (h: GolfHole) =>
      carryFor("driver", "fairway", { power: 1, loft: 0.5, spiral: 1 }, h);
    expect(on(moon) / on(range())).toBeCloseTo(2, 1);
  });

  /** A flat green with the pin 6 m on from the ball. */
  const green = () => range({ pin: { x: 0, y: 306 }, green: { ...range().green, y: 300 } });
  const putt = (power: number, aim = N) =>
    simulate(green(), { x: 0, y: 300 }, "croquet", swing(aim, power));

  it("drops a putt in the cup, rattles the stick, and lips out", () => {
    // 25 m at full power: distance goes with power.
    const dies = putt(6.2 / 25);
    expect(dies.events.some((e) => e.kind === "cup")).toBe(true);
    expect(dies.outcome).toBe("holed");
    const smashed = putt(1);
    expect(smashed.events.some((e) => e.kind === "pin")).toBe(true);
    expect(smashed.events.some((e) => e.kind === "cup")).toBe(false);
    let lips = 0;
    for (let k = -14; k <= 14; k++)
      if (putt(8 / 25, N + k * 0.001).events.some((e) => e.kind === "lip")) lips++;
    expect(lips).toBeGreaterThan(0);
  });

  it("still counts stopping inside the ring", () => {
    const r = simulate(green(), { x: 0.5, y: 300 }, "croquet", swing(N, 6 / 25));
    expect(r.events.some((e) => e.kind === "cup")).toBe(false);
    expect(r.outcome).toBe("holed");
  });

  it("holes a full, straight gesture from close in, with every assisted item", () => {
    const h = green();
    for (const id of ITEMS.filter(assisted))
      for (const d of [2, 3, 5]) {
        const from = { x: 0, y: 300 - d };
        const sw = assistedSwing(h, from, id, swing(N, 1, { loft: 0.5 }));
        expect(simulate(h, from, id, sw).outcome, `${id} from ${d} m`).toBe("holed");
      }
  });

  it("holes each kind of field goal kick from close in", () => {
    const h = { ...green(), kit: 4 };
    for (const loft of [0.05, 0.25, 0.5, 0.75, 1])
      for (const d of [1.2, 1.5, 2, 2.5, 3, 4, 5]) {
        const from = { x: 0, y: 300 - d };
        const sw = assistedSwing(h, from, "fieldgoal", swing(N, 1, { loft }));
        const r = simulate(h, from, "fieldgoal", sw);
        expect(r.outcome, `loft ${loft} from ${d} m`).toBe("holed");
      }
  });

  it("spins discs flat and rolls balls the way they go", () => {
    const h = range();
    const f = shot(h, "frisbee").frames;
    const mid = f[Math.floor(f.length / 3)];
    expect(Math.abs(mid.w?.[2] ?? 0)).toBeGreaterThan(10);
    expect(mid.n?.[2] ?? 0).toBeGreaterThan(0.8);
    const roll = putt(0.8).frames[10];
    // Rolling up the hole (+y) turns about −x.
    expect(roll.w?.[0] ?? 0).toBeLessThan(-5);
  });

  it("ends every shot on real holes, on the ground, within what the server allows", () => {
    for (let d = 11; d < 25; d++) {
      const h = holeFor(`2027-01-${d}`, 0);
      for (const id of h.bag ?? [])
        for (const off of [-0.25, 0, 0.25]) {
          const a = Math.atan2(h.line[1].y - h.tee.y, h.line[1].x - h.tee.x) + off;
          const r = simulate(h, h.tee, id, swing(a, 1, { loft: 0.6, curve: off * 2 }), {
            dt: 1 / 120,
          });
          expect(r.duration, `${d} ${id}`).toBeLessThan(45);
          expect(Number.isFinite(r.stop.x + r.stop.y)).toBe(true);
          if (r.outcome === "rest")
            expect(
              Math.abs((r.frames.at(-1)?.z ?? 0) - groundZ(h, r.stop.x, r.stop.y)),
            ).toBeLessThan(0.5);
          if (r.outcome !== "rest") continue;
          const log = [{ item: id, from: h.tee, to: r.stop, outcome: r.outcome }];
          // Not a whole round, but far shots must not be why it's refused: the same log up to the cap checks out.
          const far = Math.hypot(r.stop.x - h.tee.x, r.stop.y - h.tee.y);
          expect(far, `${d} ${id}`).toBeLessThan(
            reach(id, "fairway", h) * 1.8 * (id === "plane" ? 1.2 : 1) + 20,
          );
          expect(verifyPuttyRound(h, { variant: 0, log, strokes: 1, holed: false })).toBeNull();
        }
    }
  });

  it("a driven golf ball takes a couple of low hops on the fairway, then rolls", () => {
    for (const power of [1, 0.7, 0.4]) {
      const h = range();
      const r = simulate(h, h.tee, "driver", swing(Math.PI / 2, power));
      const hops: number[] = [];
      let top = 0;
      for (const f of r.frames) {
        const z = f.z - groundZ(h, f.x, f.y);
        if (z > 0.03) top = Math.max(top, z);
        else {
          if (top > 0.1) hops.push(top);
          top = 0;
        }
      }
      expect(Math.max(...hops.slice(1)), String(power)).toBeLessThan(1);
      expect(hops.length, String(power)).toBeLessThan(6);
    }
  });

  it("no two full shots are quite alike, but none is wild, and tap-ins stay true", () => {
    const h = range();
    const rng = mulberry32(5);
    const sw = swing(Math.PI / 2, 0.95);
    for (const item of ["driver", "frisbee", "softball", "bow"] as const) {
      const ends = Array.from(
        { length: 60 },
        () =>
          simulate(h, h.tee, item, naturalSwing(h, h.tee, item, sw, rng), { record: false }).stop,
      );
      const spread = (xs: number[]) => {
        const m = xs.reduce((a, b) => a + b, 0) / xs.length;
        return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
      };
      const far = ends.reduce((a, e) => a + e.y, 0) / ends.length;
      const wide = spread(ends.map((e) => e.x)) / far;
      const long = spread(ends.map((e) => e.y)) / far;
      expect(wide, item).toBeGreaterThan(0.005);
      expect(wide, item).toBeLessThan(0.06);
      expect(long, item).toBeGreaterThan(0.005);
      expect(long, item).toBeLessThan(0.06);
    }
    const near = { x: h.pin.x, y: h.pin.y - 3 };
    expect(naturalSwing(h, near, "croquet", sw, rng)).toBe(sw);
  });

  it("a full slap shot clears the rough in front of a tee; a slide doesn't", () => {
    const h = range({ fairwayFrom: 45 });
    expect(shot(h, "puck").stop.y).toBeGreaterThan(90);
    expect(shot(h, "puck", {}, 0.5).stop.y).toBeLessThan(20);
  });
});
