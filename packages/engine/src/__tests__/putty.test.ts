import { describe, expect, it } from "vitest";
import { addDays } from "../core/daily.js";
import { puttyStats, shareText } from "../games/putty/PuttyDay.js";
import { freshRound } from "../games/putty/PuttyPlay.js";
import {
  ASSIST_RANGE,
  approachFor,
  assisted,
  assistedPower,
  assistedSwing,
  shareOfPin,
  spreadAt,
} from "../games/putty/assist.js";
import { estimate, maxStrokes, playHole } from "../games/putty/bot.js";
import {
  RUN,
  bowSway,
  discSwing,
  golfSwing,
  javelinSwing,
  kickSwing,
  malletBack,
  runPower,
  runUp,
  softballSwing,
  spiralNeedle,
  throwSwing,
} from "../games/putty/controls.js";
import {
  dayLook,
  dayPlan,
  featureFor,
  holeFor,
  parFor,
  themeWeekOrder,
} from "../games/putty/day.js";
import {
  BLUFF,
  CUP_RADIUS,
  FEATURES,
  FRINGE,
  type GolfHole,
  HOLE_RADIUS,
  type HoleFeature,
  featureName,
  generateHole,
  groundAt,
  groundZ,
  inBounds,
  lieAt,
  lieName,
  pointAlong,
  shoreAt,
  treeShape,
} from "../games/putty/hole.js";
import {
  BREEZE,
  DECEL,
  ITEMS,
  type ItemId,
  dropsIn,
  reach,
  simulate,
  sticks,
  swing,
  windPush,
} from "../games/putty/items.js";

/** A wide open, flat, still test field with the pin far away. */
function field(): GolfHole {
  const h = generateHole(1, { level: 0 });
  h.trees = [];
  h.water = [];
  h.sand = [];
  h.wind = { angle: 0, speed: 0 };
  h.fairwayHalf = 300;
  h.corridor = 400;
  h.fairwayFrom = -50;
  h.line = [
    { x: 0, y: -100 },
    { x: 0, y: 2000 },
  ];
  h.length = 2100;
  h.pin = { x: 0, y: 2000 };
  h.green = { ...h.green, x: 5000, y: 5000, bumps: [], tier: null };
  // A fresh object, so no cached ground from the hilly original carries over.
  return {
    ...h,
    terrain: {
      hills: [],
      tiltX: 0,
      tiltY: 0,
      bank: 0,
      zTee: 0,
      zGreen: 0,
      valley: 0,
      greenFlat: 0,
      forms: [],
      wall: 0,
    },
  };
}
const UP = Math.PI / 2;
const total = (h: GolfHole, item: ItemId, more = {}) =>
  simulate(h, { x: 0, y: 0 }, item, swing(UP, 1, more), { record: false }).stop.y;

describe("Putty holes", () => {
  it("is a par 3, 4 or 5 of real golf length, longer as the week goes on", () => {
    const range = { 3: [135, 200], 4: [300, 395], 5: [470, 555] } as const;
    for (const par of [3, 4, 5] as const) {
      const by = (level: number) =>
        Array.from({ length: 6 }, (_, k) => generateHole(1000 + k, { level, par }).length);
      for (const level of [0, 3, 6])
        for (const L of by(level)) {
          expect(L).toBeGreaterThanOrEqual(range[par][0]);
          expect(L).toBeLessThanOrEqual(range[par][1]);
        }
      const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
      expect(avg(by(6))).toBeGreaterThan(avg(by(0)));
      expect(generateHole(5, { level: 2, par }).par).toBe(par);
    }
    expect(generateHole(5, { level: 2 }).par).toBe(5);
  });

  it("builds every feature for the pars it suits", () => {
    for (const f of Object.keys(FEATURES) as HoleFeature[])
      for (const par of FEATURES[f].pars) {
        const h = generateHole(77, { level: 3, par, feature: f });
        expect(h.feature).toBe(f);
        expect(lieAt(h, h.tee.x, h.tee.y)).toBe("tee");
        expect(lieAt(h, h.pin.x, h.pin.y)).toBe("green");
      }
    // A feature that doesn't suit the par falls back to a plain hole.
    expect(generateHole(77, { level: 3, par: 3, feature: "sBend" }).feature).toBe("classic");
  });

  it("runs a sea along one side (or both, on a causeway), falling to it over a bluff", () => {
    for (let k = 0; k < 12; k++) {
      const feature = k % 3 === 2 ? "causeway" : "coast";
      const par = feature === "causeway" ? [4, 5][k % 2] : [3, 4, 5][k % 3];
      const h = generateHole(400 + k, { level: k % 7, par, feature });
      const sea = h.sea;
      expect(sea).not.toBeNull();
      if (!sea) continue;
      expect(sea.side === 0).toBe(feature === "causeway");
      for (const side of [1, -1] as const) {
        if (!(sea.side === 0 || sea.side === side)) continue;
        for (let s = 0; s <= h.length; s += 25) {
          const shore = shoreAt(h, s, side);
          const { p, a } = pointAlong(h, s);
          const at = (d: number) => ({
            x: p.x - Math.sin(a) * side * d,
            y: p.y + Math.cos(a) * side * d,
          });
          const wet = at(shore + 3);
          const dry = at(shore - BLUFF - 1);
          expect(lieAt(h, wet.x, wet.y)).toBe("water");
          expect(lieAt(h, dry.x, dry.y)).not.toBe("water");
          // The water is below the land, and the bed below the water.
          expect(groundZ(h, dry.x, dry.y)).toBeGreaterThan(sea.z + 1.5);
          expect(groundZ(h, wet.x, wet.y)).toBeLessThan(sea.z + 0.11);
          // Out past the boundary on the sea's side is the sea, never out of bounds.
          const far = at(h.corridor + 30);
          expect(lieAt(h, far.x, far.y)).toBe("water");
        }
        // A bag tossed off the bluff lands in the water and is lost there.
        const s = h.length * 0.5;
        const { p, a } = pointAlong(h, s);
        const shore = shoreAt(h, s, side);
        const from = {
          x: p.x - Math.sin(a) * side * (shore - BLUFF - 2),
          y: p.y + Math.cos(a) * side * (shore - BLUFF - 2),
        };
        const r = simulate(h, from, "cornhole", swing(a + (side * Math.PI) / 2, 0.5), {
          record: false,
        });
        expect(r.outcome).toBe("water");
        expect(r.end).toEqual(from);
      }
      // The tee, the green and the pin are on dry land, and nothing grows in the sea.
      expect(lieAt(h, h.tee.x, h.tee.y)).toBe("tee");
      expect(lieAt(h, h.pin.x, h.pin.y)).toBe("green");
      for (const t of [...h.trees, ...h.decor]) expect(lieAt(h, t.x, t.y)).not.toBe("water");
      for (const b of h.sand) expect(lieAt(h, b.x, b.y)).toBe("sand");
    }
    const ocean = Array.from({ length: 40 }, (_, k) =>
      generateHole(500 + k, { level: 2, par: 4, feature: "coast" }),
    );
    for (const h of ocean)
      expect(featureName(h)).toBe(h.theme === "seaside" ? "Ocean Cliffs" : "Lakeshore");
  });

  it("walls a canyon in on both sides and at both ends", () => {
    for (const feature of ["canyon", "volcano"] as const) {
      for (let k = 0; k < 6; k++) {
        const h = generateHole(600 + k, { level: 4, par: k % 2 ? 4 : 5, feature });
        expect(h.terrain.wall).toBeGreaterThan(25);
        for (let s = 0; s <= h.length; s += 40) {
          const { p, a } = pointAlong(h, s);
          const floor = groundZ(h, p.x, p.y);
          for (const side of [-1, 1]) {
            const d = side * (h.corridor + 26);
            const x = p.x - Math.sin(a) * d;
            const y = p.y + Math.cos(a) * d;
            expect(groundZ(h, x, y) - floor).toBeGreaterThan(h.terrain.wall * 0.6);
            expect(lieAt(h, x, y)).toBe("oob");
          }
        }
        // Closed behind the tee and past the green.
        const behind = groundZ(h, h.tee.x, h.tee.y - 50) - groundZ(h, h.tee.x, h.tee.y);
        expect(behind).toBeGreaterThan(h.terrain.wall * 0.6);
        // Nothing scenic perched on the walls' faces.
        for (const d of h.decor) {
          const g = groundAt(h, d.x, d.y);
          expect(Math.hypot(g[1], g[2])).toBeLessThan(1.2);
        }
      }
    }
  });

  it("fills a volcano's pools and flows with lava", () => {
    for (let k = 0; k < 6; k++) {
      const h = generateHole(700 + k, { level: 5, par: 5, feature: "volcano" });
      expect(h.theme).toBe("volcano");
      expect(h.weather).toBe("ash");
      expect(h.liquid).toBe("lava");
      expect(h.water.length).toBeGreaterThan(0);
      const w = h.water[0];
      expect(lieAt(h, w.x, w.y)).toBe("water");
      expect(lieName(h, "water")).toBe("Lava");
    }
    expect(lieName(generateHole(1, { level: 3 }), "water")).toBe("Water");
  });

  it("puts an island green in the middle of a pond", () => {
    const h = generateHole(31, { level: 1, par: 3, feature: "island" });
    const w = h.water[0];
    expect(w.isle).toBeDefined();
    const g = h.green;
    // Between the green and the shore, all the way round, is water.
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const r = Math.max(g.rx, g.ry) + FRINGE + 7;
      expect(lieAt(h, g.x + Math.cos(a) * r, g.y + Math.sin(a) * r)).toBe("water");
    }
    expect(groundZ(h, h.pin.x, h.pin.y)).toBeGreaterThan((w.z ?? 0) + 0.5);
  });

  it("shapes the land for valleys, plateaus and high tees", () => {
    const side = (h: GolfHole, s: number, d: number) => {
      const { p, a } = pointAlong(h, s);
      return groundZ(h, p.x - Math.sin(a) * d, p.y + Math.cos(a) * d);
    };
    const v = generateHole(12, { level: 2, par: 4, feature: "valley" });
    const mid = v.length / 2;
    expect(side(v, mid, v.corridor) - side(v, mid, 0)).toBeGreaterThan(4);
    expect(side(v, mid, -v.corridor) - side(v, mid, 0)).toBeGreaterThan(4);
    const p = generateHole(12, { level: 2, par: 4, feature: "plateau" });
    const front = pointAlong(p, p.length - Math.max(p.green.rx, p.green.ry) - 30).p;
    expect(groundZ(p, p.pin.x, p.pin.y) - groundZ(p, front.x, front.y)).toBeGreaterThan(2);
    const t = generateHole(12, { level: 2, par: 3, feature: "highTee" });
    const below = pointAlong(t, 60).p;
    expect(groundZ(t, t.tee.x, t.tee.y) - groundZ(t, below.x, below.y)).toBeGreaterThan(4);
  });

  it("is the same hole for everyone on a date", () => {
    const a = holeFor("2027-01-07");
    const b = holeFor("2027-01-07");
    expect(a).toEqual(b);
    expect(holeFor("2027-01-08").seed).not.toBe(a.seed);
  });

  it("has the right ground in the right places", () => {
    const h = holeFor("2027-01-04");
    expect(lieAt(h, h.tee.x, h.tee.y)).toBe("tee");
    expect(lieAt(h, h.pin.x, h.pin.y)).toBe("green");
    // Way off to the side is out of bounds.
    expect(lieAt(h, h.tee.x + 500, h.tee.y + 100)).toBe("oob");
    expect(inBounds(h, h.pin.x, h.pin.y)).toBe(true);
  });

  it("keeps the pin on gentle ground and the green slopes rollable", () => {
    for (let k = 0; k < 20; k++) {
      const h = generateHole(300 + k, { level: k % 7 });
      const [, gx, gy] = groundAt(h, h.pin.x, h.pin.y);
      expect(Math.hypot(gx, gy)).toBeLessThan(0.06);
      expect(h.water.some((w) => Math.hypot(w.x - h.pin.x, w.y - h.pin.y) < 2)).toBe(false);
    }
  });

  it("gets tighter on Sunday: narrower fairways and smaller greens", () => {
    const mon = Array.from({ length: 8 }, (_, k) => generateHole(k, { level: 0 }));
    const sun = Array.from({ length: 8 }, (_, k) => generateHole(k, { level: 6 }));
    const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    expect(avg(sun.map((h) => h.fairwayHalf))).toBeLessThan(avg(mon.map((h) => h.fairwayHalf)));
    expect(avg(sun.map((h) => h.green.rx))).toBeLessThan(avg(mon.map((h) => h.green.rx)));
    expect(sun.some((h) => h.line.length > 2)).toBe(true);
    expect(mon.every((h) => h.line.length === 2)).toBe(true);
  });

  it("rolls with hills, but keeps the tee and green level", () => {
    for (let k = 0; k < 8; k++) {
      const h = generateHole(700 + k, { level: k % 7 });
      expect(h.terrain.hills.length).toBeGreaterThan(3);
      // Real relief somewhere along the way.
      const zs = Array.from({ length: 40 }, (_, i) => {
        const { p } = pointAlong(h, (h.length * i) / 40);
        return groundZ(h, p.x, p.y);
      });
      expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThan(1);
      // The tee box is flat to stand on.
      const [, tx, ty] = groundAt(h, h.tee.x, h.tee.y);
      expect(Math.hypot(tx, ty)).toBeLessThan(0.02);
      // Water lies below the ground around it, and trees stand on the ground.
      for (const w of h.water) {
        expect(w.z).toBeDefined();
        expect(groundZ(h, w.x + w.rx * 1.6, w.y)).toBeGreaterThan((w.z ?? 0) - 0.01);
      }
      for (const t of h.trees.slice(0, 20))
        expect(Math.abs((t.z ?? 0) - groundZ(h, t.x, t.y))).toBeLessThan(0.01);
    }
  });
});

describe("Putty items", () => {
  it("carry and roll about as far as the bag says", () => {
    const h = field();
    const near = (v: number, want: number, tol: number) =>
      expect(Math.abs(v - want)).toBeLessThan(tol);
    near(total(h, "driver"), 250, 12);
    near(total(h, "softball"), 105, 10);
    near(total(h, "frisbee"), 170, 8);
    near(total(h, "bow"), 150, 1);
    near(total(h, "javelin"), 120, 3);
    near(total(h, "cornhole"), 12.5, 1.5);
    near(total(h, "soccer", { loft: 0 }), 68, 6);
    near(total(h, "soccer", { loft: 1 }), 62, 6);
    near(total(h, "croquet"), 10, 0.6);
  });

  it("lose distance from bad lies (the driver) but not the rest", () => {
    const h = field();
    // A strip of sand and one of rough for the ball to sit in.
    h.sand = [{ x: 0, y: 0, rx: 3, ry: 3, rot: 0 }];
    expect(total(h, "driver")).toBeLessThan(130);
    expect(total(h, "softball")).toBeGreaterThan(95);
    h.sand = [];
    h.tee = { x: 1000, y: -1000 };
    h.fairwayHalf = 1;
    h.fairwayFrom = 1000;
    expect(total(h, "driver")).toBeLessThan(200);
    // The croquet ball barely moves in the rough.
    expect(total(h, "croquet")).toBeLessThan(4);
  });

  it("an arrow and a javelin stick where they land", () => {
    const h = field();
    expect(ITEMS).toHaveLength(9);
    expect(ITEMS.filter(sticks)).toEqual(["bow", "javelin"]);
    for (const it of ["bow", "javelin"] as ItemId[]) {
      const r = simulate(h, { x: 0, y: 0 }, it, swing(UP, 0.5));
      const land = r.events.find((e) => e.kind === "land");
      expect(land).toBeDefined();
      expect(r.duration - (land?.t ?? 0)).toBeLessThan(0.05);
      expect(r.pose.stuck).toBe(true);
    }
  });

  it("a javelin arcs over trees that stop an arrow", () => {
    const h = field();
    h.trees = [{ kind: "tree", x: 0, y: 40, s: 5, v: 0 }];
    const jav = simulate(h, { x: 0, y: 0 }, "javelin", swing(UP, 0.8), { record: false });
    expect(jav.stop.y).toBeGreaterThan(80);
  });

  it("a tree knocks things down, and an arrow drops under it where it went in", () => {
    const h = field();
    h.trees = [{ kind: "tree", x: 0, y: 40, s: 5, v: 0 }];
    const sh = treeShape(h.trees[0]);
    for (const it of ["driver", "frisbee", "football", "bow"] as ItemId[]) {
      const r = simulate(h, { x: 0, y: 0 }, it, swing(UP, it === "driver" ? 0.25 : 0.7), {
        record: false,
      });
      expect(
        r.events.some((e) => e.kind === "canopy" || e.kind === "trunk" || e.kind === "stick"),
      ).toBe(true);
      expect(r.stop.y).toBeLessThan(60);
    }
    const arrow = simulate(h, { x: 0, y: 0 }, "bow", swing(UP, 0.8));
    const off = Math.hypot(arrow.stop.x, arrow.stop.y - 40);
    // Under the branches on our side, never inside the trunk.
    expect(off).toBeLessThan(sh.canopy + 0.5);
    expect(off).toBeGreaterThan(sh.trunk + 0.25);
    expect(arrow.stop.y).toBeLessThan(40);
    // It comes straight down: no jump sideways from frame to frame.
    for (let i = 1; i < arrow.frames.length; i++) {
      const a = arrow.frames[i - 1];
      const b = arrow.frames[i];
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThan(1.5);
    }
  });

  it("water costs the item and plays again from the same spot", () => {
    const h = field();
    h.water = [{ x: 0, y: 60, rx: 50, ry: 8, rot: 0 }];
    const r = simulate(h, { x: 0, y: 0 }, "bow", swing(UP, 60 / 150), { record: false });
    expect(r.outcome).toBe("water");
    expect(r.end).toEqual({ x: 0, y: 0 });
  });

  it("finishes inside the ring counts as holed, and the cup takes a slow roll", () => {
    const h = field();
    h.pin = { x: 0, y: 7 };
    // Croquet on fairway: full power rolls about 10 m; 0.7 rolls about 7.
    const r = simulate(h, { x: 0, y: 0 }, "croquet", swing(UP, 0.7));
    expect(r.outcome).toBe("holed");
    h.pin = { x: 0, y: 30 };
    const far = simulate(h, { x: 0, y: 0 }, "croquet", swing(UP, 0.7));
    expect(far.outcome).toBe("rest");
    expect(Math.hypot(far.stop.x - h.pin.x, far.stop.y - h.pin.y)).toBeGreaterThan(HOLE_RADIUS);
  });

  it("wind pushes a frisbee further than a golf ball", () => {
    const h = field();
    h.wind = { angle: 0, speed: 6 };
    const disc = simulate(h, { x: 0, y: 0 }, "frisbee", swing(UP, 1), { record: false }).stop.x;
    const ball = simulate(h, { x: 0, y: 0 }, "driver", swing(UP, 1), { record: false }).stop.x;
    expect(disc).toBeGreaterThan(5);
    expect(disc / 110).toBeGreaterThan(ball / 230);
  });

  it("wind under 10 mph barely moves anything; stronger wind pushes at half strength", () => {
    expect(windPush(0)).toBe(0);
    expect(windPush(BREEZE)).toBeCloseTo(BREEZE / 2, 6);
    expect(windPush(8)).toBeCloseTo(4, 6);
    expect(windPush(2)).toBeLessThan(0.25);
    const h = field();
    const drift = (speed: number) => {
      h.wind = { angle: 0, speed };
      return simulate(h, { x: 0, y: 0 }, "frisbee", swing(UP, 1), { record: false }).stop.x;
    };
    const still = drift(0);
    expect(Math.abs(drift(2) - still)).toBeLessThan(0.12 * Math.abs(drift(6) - still));
    expect(drift(6) - still).toBeGreaterThan(3);
  });

  it("a bean bag stays exactly where it lands, even on a slope", () => {
    const h = field();
    h.terrain = { ...h.terrain, tiltX: 0.18 };
    for (const power of [0.4, 0.8, 1]) {
      const r = simulate(h, { x: 0, y: 200 }, "cornhole", swing(UP, power));
      const land = r.events.find((e) => e.kind === "land");
      expect(land).toBeDefined();
      const after = r.frames.filter((f) => f.t >= (land?.t ?? 0));
      for (const f of after) {
        expect(f.x).toBeCloseTo(r.stop.x, 6);
        expect(f.y).toBeCloseTo(r.stop.y, 6);
      }
      expect(r.duration - (land?.t ?? 0)).toBeLessThan(0.05);
    }
  });

  it("a ball on a slope just short of beating its grip settles, not inching on for ages", () => {
    const h = field();
    // Across the line of play, just under what the fairway's grip holds.
    h.terrain = { ...h.terrain, tiltX: (0.97 * DECEL.fairway) / ((9.81 * 5) / 7) };
    for (const power of [0.005, 0.02, 0.05]) {
      // Well away from the tee, which is levelled.
      const r = simulate(h, { x: 0, y: 200 }, "croquet", swing(UP, power), { record: false });
      expect(r.duration).toBeLessThan(10);
    }
  });

  it("no shot on a real hole takes much more than 20 seconds to settle", () => {
    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (const date of ["2026-11-22", "2027-01-09", "2027-02-23"]) {
      const h = holeFor(date);
      for (let k = 0; k < 40; k++) {
        const from = { x: (rnd() - 0.5) * 80, y: rnd() * h.length };
        const item = ITEMS[Math.floor(rnd() * ITEMS.length)];
        const aim = Math.atan2(h.pin.y - from.y, h.pin.x - from.x);
        const r = simulate(h, from, item, swing(aim, 0.3 + rnd(), { loft: rnd() }), {
          record: false,
        });
        expect(r.duration).toBeLessThan(26);
      }
    }
  });

  it("a chosen bend comes back to the aim line; a mistimed swing curves away", () => {
    const h = field();
    const disc = simulate(
      h,
      { x: 0, y: 0 },
      "frisbee",
      swing(UP, 1, { curve: 1, bendsBack: true }),
    );
    const peak = Math.min(...disc.frames.map((f) => f.x));
    expect(peak).toBeLessThan(-5);
    expect(Math.abs(disc.stop.x)).toBeLessThan(8);
    const slice = simulate(h, { x: 0, y: 0 }, "driver", swing(UP, 1, { curve: 1 }), {
      record: false,
    });
    expect(slice.stop.x).toBeGreaterThan(20);
  });

  it("a wobbly football bounces wilder than a tight spiral", () => {
    const h = field();
    const spread = (spiral: number) => {
      const xs = Array.from(
        { length: 12 },
        (_, k) =>
          simulate(h, { x: 0, y: 0 }, "football", swing(UP + k * 0.001, 1, { spiral }), {
            record: false,
          }).stop.x,
      );
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(spread(0)).toBeGreaterThan(spread(1));
    // A tight spiral runs on true: it ends up within a couple of metres of the line.
    expect(spread(1)).toBeLessThan(3);
  });

  it("rolls down the green's slope", () => {
    const h = field();
    h.green = {
      x: 0,
      y: 0,
      rx: 20,
      ry: 20,
      rot: 0,
      tiltDir: 0,
      grade: 0.03,
      tier: null,
      bumps: [],
    };
    h.pin = { x: 0, y: 500 };
    // Putt straight up the screen: the slope falls towards +x and takes it there.
    const r = simulate(h, { x: 0, y: -6 }, "croquet", swing(UP, 0.3));
    expect(r.stop.x).toBeGreaterThan(0.3);
  });
});

describe("Putty approach assist", () => {
  /** A flat green round the pin, nothing in the way. */
  const flat = (pin = { x: 0, y: 60 }) => {
    const h = field();
    h.pin = pin;
    h.green = { ...h.green, x: pin.x, y: pin.y, rx: 22, ry: 22, grade: 0, tier: null, bumps: [] };
    return h;
  };
  const SHORT: ItemId[] = ["driver", "frisbee", "softball", "soccer", "cornhole", "croquet"];
  /** Play a gesture of strength `g` from `d` metres short of the pin, straight at it. */
  const play = (h: GolfHole, it: ItemId, d: number, g: number, more = {}) => {
    const from = { x: h.pin.x, y: h.pin.y - d };
    const sw = swing(UP, g, { loft: it === "soccer" ? 0 : 0.5, ...more });
    const r = simulate(
      h,
      from,
      it,
      { ...sw, power: assistedPower(h, from, it, sw) },
      { record: false },
    );
    return {
      r,
      miss: Math.hypot(r.stop.x - h.pin.x, r.stop.y - h.pin.y),
      along: r.stop.y - from.y,
    };
  };

  it("is for the items whose landing isn't set directly, near the pin and aimed at it", () => {
    expect(ITEMS.filter((it) => !assisted(it))).toEqual(["bow", "javelin", "football"]);
    const h = flat({ x: 0, y: 2000 });
    const at = (d: number) => ({ x: 0, y: 2000 - d });
    expect(approachFor(h, at(40), "driver", UP)).not.toBeNull();
    expect(approachFor(h, at(40), "bow", UP)).toBeNull();
    // Too far, or beyond what the item can reach: a full swing is full power.
    expect(approachFor(h, at(ASSIST_RANGE + 10), "driver", UP)).toBeNull();
    expect(approachFor(h, at(reach("cornhole") + 6), "cornhole", UP)).toBeNull();
    // Aimed well away from the pin (laying up, going round something): no assist.
    expect(approachFor(h, at(40), "driver", UP + 0.8)).toBeNull();
    expect(approachFor(h, at(40), "driver", UP + 0.2)).not.toBeNull();
  });

  it("a full gesture finishes at the hole with every assisted item", () => {
    const h = flat();
    for (const it of SHORT)
      for (const d of [2, 5, 9, 14]) {
        const { r, miss } = play(h, it, d, 1);
        expect(miss, `${it} from ${d} m`).toBeLessThan(it === "frisbee" ? 1.5 : 1);
        if (it !== "frisbee") expect(r.outcome, `${it} from ${d} m`).toBe("holed");
      }
  });

  it("brings longer approaches in close, not a full drive past the green", () => {
    const h = flat({ x: 0, y: 200 });
    for (const it of ["driver", "frisbee", "softball", "soccer"] as ItemId[])
      for (const d of [25, 45, 90]) {
        if (d > reach(it)) continue;
        const { miss } = play(h, it, d, 1);
        // Within the scatter a long approach is meant to have (and nowhere near full power).
        expect(miss, `${it} from ${d} m`).toBeLessThan(Math.max(1.5, d * 0.1));
      }
  });

  it("a softer gesture finishes that much short, and a slightly off one still close", () => {
    const h = flat();
    for (const it of ["softball", "cornhole", "croquet"] as ItemId[]) {
      const d = 10;
      const half = play(h, it, d, 0.6).along;
      expect(half).toBeGreaterThan((d + 0.3) * shareOfPin(0.6) - 0.6);
      expect(half).toBeLessThan((d + 0.3) * shareOfPin(0.6) + 0.6);
      // 10% off a full gesture either way is under half a metre from 10 m.
      expect(Math.abs(play(h, it, d, 0.9).along - d)).toBeLessThan(0.6);
      // An overswing runs a touch past, as it should (unless the cup takes it).
      const over = play(h, it, d, 1.08);
      if (over.r.outcome !== "holed") expect(over.along - d).toBeGreaterThan(0.3);
      expect(over.along - d).toBeLessThan(1.1);
    }
    expect(shareOfPin(1)).toBe(1);
    expect(shareOfPin(0.5)).toBeLessThan(shareOfPin(0.8));
  });

  it("allows for a sloping green and the wind in the distance, not the line", () => {
    const h = flat();
    h.green.grade = 0.03;
    h.green.tiltDir = UP; // falls away towards the pin and beyond: downhill putts
    h.wind = { angle: UP, speed: 6 };
    for (const it of ["croquet", "cornhole", "softball", "soccer"] as ItemId[]) {
      const { along } = play(h, it, 8, 1);
      expect(Math.abs(along - 8.3), it).toBeLessThan(0.8);
    }
    // A cross-slope still breaks the putt: reading the line is the player's.
    h.green.tiltDir = 0;
    h.wind = { angle: 0, speed: 0 };
    expect(Math.abs(play(h, "croquet", 12, 1).r.stop.x)).toBeGreaterThan(0.3);
  });

  it("scatters longer approaches a little: close, but not chipped in every time", () => {
    expect(spreadAt(5)).toEqual({ length: 0, line: 0 });
    expect(spreadAt(45).length).toBeGreaterThan(spreadAt(20).length);
    const h = flat({ x: 0, y: 200 });
    const from = { x: 0, y: 155 };
    const misses: number[] = [];
    let holed = 0;
    for (let k = 0; k < 30; k++) {
      // Thirty full swings, each a hair different (as a finger's would be).
      const sw = swing(UP + (k - 15) * 0.0004, 1 - k * 0.001);
      const r = simulate(h, from, "softball", assistedSwing(h, from, "softball", sw), {
        record: false,
      });
      misses.push(Math.hypot(r.stop.x, r.stop.y - 200));
      if (r.outcome === "holed") holed++;
    }
    const mean = misses.reduce((a, b) => a + b, 0) / misses.length;
    expect(mean).toBeGreaterThan(0.8);
    expect(mean).toBeLessThan(4);
    expect(holed).toBeLessThan(15);
    // The same shot always scatters the same way.
    const sw = swing(UP, 1);
    expect(assistedSwing(h, from, "softball", sw)).toEqual(assistedSwing(h, from, "softball", sw));
  });

  it("holes most short putts on the real courses with a person's gesture", () => {
    let holed = 0;
    let tries = 0;
    for (let k = 0; k < 10; k++) {
      const h = holeFor(addDays("2027-01-04", k));
      for (const d of [3, 6]) {
        const toward = pointAlong(h, h.length - 20).p;
        const len = Math.hypot(h.pin.x - toward.x, h.pin.y - toward.y);
        const from = {
          x: h.pin.x + ((toward.x - h.pin.x) / len) * d,
          y: h.pin.y + ((toward.y - h.pin.y) / len) * d,
        };
        const aim = Math.atan2(h.pin.y - from.y, h.pin.x - from.x);
        for (const [it, g] of [
          ["croquet", 0.9],
          ["cornhole", 1],
          ["softball", 0.95],
        ] as [ItemId, number][]) {
          const sw = swing(aim, g);
          const p = assistedPower(h, from, it, sw);
          const r = simulate(h, from, it, { ...sw, power: p }, { record: false });
          tries++;
          if (r.outcome === "holed") holed++;
        }
      }
    }
    expect(holed / tries).toBeGreaterThan(0.6);
  });
});

describe("Putty controls", () => {
  it("golf: pull back then drag up through; speed is power, a straight line is straight", () => {
    const H = 700;
    /** Pull back 80 px, then up through over `ms` with a sideways bow. */
    const stroke = (ms: number, bow = 0, lean = 0) => {
      const pts = [
        { x: 200, y: 500, t: 0 },
        { x: 200, y: 540, t: 80 },
        { x: 200, y: 580, t: 160 },
      ];
      for (let k = 1; k <= 10; k++)
        pts.push({
          x: 200 + Math.sin((k / 10) * Math.PI) * bow + lean * k,
          y: 580 - k * 36,
          t: 160 + (ms * k) / 10,
        });
      return pts;
    };
    const fast = golfSwing(stroke(130), H);
    const slow = golfSwing(stroke(600), H);
    expect(fast?.power).toBeGreaterThan(0.9);
    expect(slow?.power).toBeLessThan(0.35);
    expect(fast?.curve).toBe(0);
    expect(fast?.aimOff).toBeCloseTo(0);
    // Bowing to the right slices right; to the left hooks left.
    expect(golfSwing(stroke(130, 50), H)?.curve).toBeGreaterThan(0);
    expect(golfSwing(stroke(130, -50), H)?.curve).toBeLessThan(0);
    // Running off up and to the right pushes it right.
    expect(golfSwing(stroke(130, 0, 6), H)?.aimOff).toBeLessThan(0);
    // No pull back, or no follow-through, is no swing.
    expect(golfSwing(stroke(130).slice(2), H)).toBeNull();
    expect(golfSwing(stroke(130).slice(0, 5), H)).toBeNull();
  });

  it("softball: timing pulls or pushes, contact height sets the launch", () => {
    expect(softballSwing(-0.1, 0)?.aimOff).toBeGreaterThan(0);
    expect(softballSwing(0.1, 0)?.aimOff).toBeLessThan(0);
    expect(softballSwing(0, 1)?.loft).toBeGreaterThan(0.6);
    expect(softballSwing(0, -1)?.loft).toBeLessThan(0.4);
    expect(softballSwing(0, 3)).toBeNull();
  });

  it("frisbee and soccer: the swipe's curve sets the bend", () => {
    const arc = (bulge: number) =>
      Array.from({ length: 11 }, (_, k) => ({
        x: 200 + Math.sin((k / 10) * Math.PI) * bulge,
        y: 600 - k * 30,
        t: k * 16,
      }));
    expect(discSwing(arc(0), 700)?.curve).toBe(0);
    expect(discSwing(arc(60), 700)?.curve).toBeLessThan(0);
    expect(discSwing(arc(-60), 700)?.curve).toBeGreaterThan(0);
    // Soccer must go through the ball; low contact lofts it.
    const ball = { x: 200, y: 560, r: 36 };
    expect(kickSwing(arc(0), { ...ball, x: 50 }, 700)).toBeNull();
    const low = kickSwing(
      arc(0).map((p) => ({ ...p, y: p.y + 20 })),
      ball,
      700,
    );
    const mid = kickSwing(
      arc(0).map((p) => ({ ...p, y: p.y })),
      { ...ball, y: 470 },
      700,
    );
    expect(low).not.toBeNull();
    expect(mid).not.toBeNull();
  });

  it("football: letting go on the beat throws a tight spiral", () => {
    expect(spiralNeedle(0)).toBeCloseTo(0);
    expect(throwSwing(0, 200, 0, 700)?.spiral).toBe(1);
    expect(throwSwing(0, 200, 0.8, 700)?.spiral).toBeCloseTo(0.2);
  });

  it("bow: steady at first, wandering the longer it's held", () => {
    const amp = (held: number) =>
      Math.max(...Array.from({ length: 200 }, (_, k) => Math.abs(bowSway(held, k * 0.05))));
    expect(amp(0.5)).toBeLessThan(0.01);
    expect(amp(4)).toBeGreaterThan(amp(1.5));
  });

  it("javelin: the run builds power; over the line is a foul", () => {
    expect(runPower(runUp(0))).toBe(0);
    expect(runPower(RUN.full)).toBeCloseTo(1);
    expect(runPower(0.5)).toBeLessThan(runPower(0.8));
    expect(runPower(1.05)).toBe(RUN.foul);
    expect(javelinSwing(0.02, 0, 400)).toBeNull();
    const left = javelinSwing(0.8, 100, 400);
    const right = javelinSwing(0.8, -100, 400);
    expect(left?.aimOff).toBeLessThan(0);
    expect(right?.aimOff).toBeGreaterThan(0);
  });

  it("croquet: the longer the hold, the further back the mallet", () => {
    expect(malletBack(0)).toBe(0);
    expect(malletBack(1)).toBeGreaterThan(malletBack(0.5));
    expect(malletBack(10)).toBe(1);
  });
});

describe("Putty days", () => {
  it("rotates parks through the week with no repeats on consecutive days", () => {
    let monday = "2027-01-04";
    let before = null as ReturnType<typeof themeWeekOrder>[number] | null;
    for (let w = 0; w < 6; w++) {
      const order = themeWeekOrder(monday, before);
      expect(order).toHaveLength(7);
      for (let i = 1; i < 7; i++) expect(order[i]).not.toBe(order[i - 1]);
      if (before) expect(order[0]).not.toBe(before);
      before = order[6];
      monday = addDays(monday, 7);
    }
    expect(holeFor("2027-01-06").theme).toBe(dayLook("2027-01-06").theme);
  });

  it("plays par 3s early in the week, working up to par 5s at the weekend", () => {
    const byDay: number[][] = Array.from({ length: 7 }, () => []);
    for (let k = 0; k < 140; k++) {
      const date = addDays("2027-01-04", k);
      byDay[dayPlan(date).level].push(parFor(date));
    }
    const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    expect(byDay[0].every((p) => p <= 4)).toBe(true);
    expect(byDay[0].filter((p) => p === 3).length).toBeGreaterThan(byDay[0].length / 2);
    expect(byDay[5].every((p) => p === 5) && byDay[6].every((p) => p === 5)).toBe(true);
    for (let d = 1; d < 7; d++) expect(avg(byDay[d])).toBeGreaterThanOrEqual(avg(byDay[d - 1]));
    expect(holeFor("2027-01-04").par).toBe(parFor("2027-01-04"));
  });

  it("gives every day a feature that suits its par, none twice in a week", () => {
    for (let w = 0; w < 8; w++) {
      const week = Array.from({ length: 7 }, (_, d) => addDays("2027-01-04", w * 7 + d));
      const fs = week.map(featureFor);
      expect(new Set(fs).size).toBe(7);
      week.forEach((date, d) => expect(FEATURES[fs[d]].pars).toContain(parFor(date)));
      expect(holeFor(week[0]).feature).toBe(fs[0]);
    }
  });

  it("brings a rare hole now and then, at a weekend, never two weeks running, in its own park", () => {
    let weeks = 0;
    let rare = 0;
    let lastRare = -9;
    for (let w = 0; w < 52; w++) {
      const week = Array.from({ length: 7 }, (_, d) => addDays("2027-01-04", w * 7 + d));
      const fs = week.map(featureFor);
      weeks++;
      fs.forEach((f, d) => {
        if (!FEATURES[f].rare) return;
        rare++;
        expect(d).toBeGreaterThanOrEqual(4);
        expect(w - lastRare).toBeGreaterThan(1);
        lastRare = w;
        const theme = FEATURES[f].theme;
        if (theme) {
          expect(dayLook(week[d]).theme).toBe(theme);
          expect(holeFor(week[d]).theme).toBe(theme);
        }
      });
    }
    // About one week in five: special, but not so rare it never comes.
    expect(rare).toBeGreaterThan(weeks / 12);
    expect(rare).toBeLessThan(weeks / 3.5);
    // The volcano's park never turns up in the ordinary rotation.
    for (let k = 0; k < 120; k++) {
      const date = addDays("2027-01-04", k);
      if (!FEATURES[featureFor(date)].rare) expect(dayLook(date).theme).not.toBe("volcano");
    }
  });

  it("numbers the days and runs Monday to Sunday difficulty", () => {
    expect(dayPlan("2026-12-15").number).toBe(1);
    expect(dayPlan("2026-12-16").number).toBe(2);
    expect(dayPlan("2027-01-04").level).toBe(0);
    expect(dayPlan("2027-01-10").level).toBe(6);
  });

  it("shares the items used, in order", () => {
    const h = holeFor("2027-01-04");
    const save = {
      ...freshRound(h),
      strokes: 4,
      holed: true,
      done: true,
      log: (["driver", "frisbee", "football", "cornhole"] as ItemId[]).map((item) => ({
        item,
        from: h.tee,
        to: h.tee,
        outcome: "rest" as const,
      })),
    };
    expect(shareText(12, 5, save)).toBe("ATLAS Putty #12 · Birdie (4) 🏌️🥏🏈🌽");
    const wet = { ...save, log: [{ ...save.log[0], outcome: "water" as const }, ...save.log] };
    expect(shareText(3, 5, { ...wet, strokes: 9, holed: false })).toContain("Picked up (9) 🏌️💦");
  });
  it("counts a streak of days in a row, and the best and average round", () => {
    const day = (strokes: number) => ({ strokes, holed: true, par: 5 });
    const history = {
      "2027-01-01": day(6),
      "2027-01-03": day(4),
      "2027-01-04": day(5),
      "2027-01-05": day(7),
    };
    const s = puttyStats(history, "2027-01-05");
    expect(s).toEqual({ played: 4, streak: 3, best: -1, avgToPar: 0.5 });
    // Best is against par: a par-3 birdie beats a par-5 par.
    const mixed = puttyStats(
      { "2027-01-01": day(5), "2027-01-02": { strokes: 2, holed: true, par: 3 } },
      "2027-01-02",
    );
    expect(mixed.best).toBe(-1);
    expect(puttyStats(history, "2027-01-06").streak).toBe(0);
    expect(puttyStats({}, "2027-01-06")).toEqual({
      played: 0,
      streak: 0,
      best: null,
      avgToPar: null,
    });
  });
});

describe("Putty bot", () => {
  it("estimates more strokes from further away and with less in the bag", () => {
    // A Saturday: always a par 5.
    const h = holeFor("2027-01-09");
    const far = estimate(h, h.tee, [...ITEMS]);
    expect(far).toBeGreaterThan(estimate(h, { x: h.pin.x, y: h.pin.y - 40 }, [...ITEMS]));
    expect(estimate(h, h.tee, ["cornhole", "croquet"])).toBe(maxStrokes(h.par));
  });

  it("can finish a Monday hole around par with a person's wobble", () => {
    const h = holeFor("2027-01-04");
    const r = playHole(h, 1, 7);
    expect(r.holed).toBe(true);
    expect(r.strokes).toBeGreaterThanOrEqual(1);
    expect(r.strokes).toBeLessThanOrEqual(h.par + 2);
    expect(new Set(r.items).size).toBe(r.items.length);
  });
});

describe("Putty cup", () => {
  /** A flat green round the pin, nothing in the way. */
  const green = (pin: { x: number; y: number }) => {
    const h = field();
    h.pin = pin;
    h.green = { ...h.green, x: 0, y: 60, rx: 22, ry: 22, grade: 0, tier: null, bumps: [] };
    return h;
  };
  /** Where a mallet shot from 8 m short of (0, 60) would stop with no cup in the way. */
  const runOut = (power: number) =>
    simulate(green({ x: 40, y: 400 }), { x: 0, y: 52 }, "croquet", swing(UP, power), {
      record: false,
    }).stop.y;

  it("drops a ball that rolls over the cup, even too quick to stop in the ring", () => {
    // A putt that would run well past the ring if the cup weren't there.
    const power = [0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6].find((p) => runOut(p) > 62.5);
    expect(power).toBeDefined();
    const r = simulate(green({ x: 0, y: 60 }), { x: 0, y: 52 }, "croquet", swing(UP, power ?? 0));
    expect(r.outcome).toBe("holed");
    expect(r.events.some((e) => e.kind === "cup")).toBe(true);
  });

  it("lets a ball wide of the cup, or racing over it, run on", () => {
    const power = [0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6].find((p) => runOut(p) > 62.5) ?? 0;
    const wide = simulate(green({ x: 0.4, y: 60 }), { x: 0, y: 52 }, "croquet", swing(UP, power));
    expect(wide.outcome).toBe("rest");
    const hard = simulate(green({ x: 0, y: 60 }), { x: 0, y: 52 }, "croquet", swing(UP, 1));
    expect(runOut(1)).toBeGreaterThan(64);
    expect(hard.outcome).toBe("rest");
  });

  it("catches the edge only when slow", () => {
    const h = green({ x: 0, y: 60 });
    const edge = CUP_RADIUS + 0.06;
    expect(dropsIn(h, edge, 59, { x: edge, y: 61 }, 1, 0.045)).toBe(true);
    expect(dropsIn(h, edge, 59, { x: edge, y: 61 }, 3, 0.045)).toBe(false);
    expect(dropsIn(h, 0, 59, { x: 0, y: 61 }, 3, 0.045)).toBe(true);
    expect(dropsIn(h, 0.3, 59, { x: 0.3, y: 61 }, 0.5, 0.045)).toBe(false);
  });
});
