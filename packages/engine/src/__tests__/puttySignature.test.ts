import { describe, expect, it } from "vitest";
import { addDays } from "../core/daily.js";
import { thinPath } from "../games/putty/PuttyPlay.js";
import { checkHole } from "../games/putty/bot.js";
import { softballSwing } from "../games/putty/controls.js";
import {
  BAG_EPOCH,
  BAG_SIZE,
  SIGNATURE_EPOCH,
  SIGNATURE_EVERY,
  SIGNATURE_ORDER,
  dayLook,
  featureFor,
  holeFor,
  nextSignature,
  parFor,
  signatureFor,
} from "../games/putty/day.js";
import {
  FEATURES,
  RARE_V2_EPOCH,
  UNDERWATER_MURK,
  generateHole,
  groundZ,
} from "../games/putty/hole.js";
import { holidayFor } from "../games/putty/holiday.js";
import {
  CLASSIC_BAG,
  ITEMS,
  SLAP_FROM,
  bagOf,
  carryFor,
  decelOn,
  flightScale,
  planeTailwind,
  reach,
  simulate,
  specOf,
  swing,
} from "../games/putty/items.js";
import { puttyFingerprint } from "../games/putty/schedule.js";
import { PENTAGONS } from "../games/putty/sprites.js";
import { verifyPuttyRound } from "../games/putty/verify.js";
import FINGERPRINTS from "./fixtures/puttyFingerprints.json";

describe("Putty's holes already out", () => {
  it("are exactly the holes they were before signature and later rare holes came in", () => {
    // Every day's first variant to 2027-01-10, and all twelve variants on a few
    // of them. Days before COURSE_EPOCH were taken before those changes; from it
    // on they are the newer layouts as first released, and from MORE_KINDS_EPOCH as
    // redrawn with the kinds that joined then. A hole people may have
    // played, or a host has reviewed, must never change under them.
    // From BAG_EPOCH a day also deals a bag (and plays the retuned items): the
    // ground itself must still be exactly what it was.
    const ground = (date: string, v: number) => {
      const { bag: _bag, kit: _kit, ...rest } = holeFor(date, v);
      return rest as ReturnType<typeof holeFor>;
    };
    for (const [date, prints] of Object.entries(FINGERPRINTS as Record<string, string[]>))
      prints.forEach((fp, v) =>
        expect(puttyFingerprint(ground(date, v)), `${date} #${v}`).toBe(fp),
      );
  }, 60_000);
});

describe("Putty's signature holes", () => {
  it("come every other Wednesday from the epoch, round all five in turn", () => {
    expect(signatureFor(addDays(SIGNATURE_EPOCH, -SIGNATURE_EVERY))).toBeNull();
    const seen: string[] = [];
    for (let k = 0; k < SIGNATURE_ORDER.length * 2; k++) {
      const d = addDays(SIGNATURE_EPOCH, k * SIGNATURE_EVERY);
      expect(new Date(`${d}T12:00:00Z`).getUTCDay()).toBe(3);
      const f = signatureFor(d);
      expect(f).toBe(SIGNATURE_ORDER[k % SIGNATURE_ORDER.length]);
      expect(featureFor(d)).toBe(f);
      if (f) seen.push(f);
      // Not on the days between.
      for (let j = 1; j < SIGNATURE_EVERY; j++) expect(signatureFor(addDays(d, j))).toBeNull();
    }
    expect(new Set(seen).size).toBe(5);
    expect(nextSignature("2027-01-14")).toEqual({ date: "2027-01-27", feature: "roadHole" });
  });

  it("never turn up in the weekly draw", () => {
    for (let k = 0; k < 400; k++) {
      const d = addDays("2026-11-15", k);
      const f = featureFor(d);
      if (FEATURES[f].signature) expect(signatureFor(d)).toBe(f);
    }
  });

  it("play their own par and length, name the hole they're after, and can be finished", () => {
    for (const f of SIGNATURE_ORDER) {
      const d = nextSignature(addDays(SIGNATURE_EPOCH, SIGNATURE_ORDER.indexOf(f) * 14)).date;
      const spec = FEATURES[f];
      expect(spec.inspiredBy).toBeTruthy();
      expect(parFor(d)).toBe(spec.pars[0]);
      const h = holeFor(d);
      expect(h.feature).toBe(f);
      expect(h.par).toBe(spec.pars[0]);
      const [lo, hi] = spec.length ?? [0, 0];
      expect(h.length).toBeGreaterThanOrEqual(lo - 1);
      expect(h.length).toBeLessThanOrEqual(hi + 1);
      if (spec.theme) expect(dayLook(d).theme).toBe(spec.theme);
      expect(checkHole(h, 3).best, f).toBeLessThanOrEqual(h.par);
    }
  }, 120_000);

  it("have their own hazards: a tiny green, a creek, a dogleg right, pews and a long carry", () => {
    const at = (f: string) => holeFor(dateOf(f));
    const stamp = at("postageStamp");
    expect(Math.max(stamp.green.rx, stamp.green.ry)).toBeLessThan(10);
    expect(stamp.sand.length).toBeGreaterThanOrEqual(5);
    expect(at("goldenBell").water.length).toBeGreaterThan(0);
    const pews = at("churchPews").sand.filter((s) => s.rx > 20 && s.ry < 2);
    expect(pews.length).toBeGreaterThanOrEqual(6);
    expect(at("cliffCarry").water.length).toBeGreaterThan(0);
    const road = at("roadHole");
    expect(road.decor.filter((d) => d.kind === "rock").length).toBeGreaterThan(20);
  });
});

/** The first date a signature hole comes round. */
function dateOf(f: string): string {
  for (let k = 0; k < 100; k++) {
    const d = addDays(SIGNATURE_EPOCH, k * SIGNATURE_EVERY);
    if (signatureFor(d) === f) return d;
  }
  throw new Error(f);
}

describe("Putty's later rare holes", () => {
  it("only join the draw from their first week, and debut in turn", () => {
    const firsts: string[] = [];
    for (let k = 0; k < 140; k++) {
      const d = addDays("2026-11-15", k);
      const f = featureFor(d);
      if (!FEATURES[f].rare || !FEATURES[f].since) continue;
      expect(d >= RARE_V2_EPOCH).toBe(true);
      if (!firsts.includes(f)) firsts.push(f);
    }
    expect(firsts).toEqual(["nightGolf", "underwater"]);
  });

  it("are playable", () => {
    for (const [k, feature] of (["nightGolf", "underwater"] as const).entries()) {
      const h = generateHole(900 + k, { level: 5, par: 5, feature });
      expect(checkHole(h, 3).best, feature).toBeLessThanOrEqual(h.par + 1);
    }
  }, 120_000);

  it("under the sea: shorter carry and roll by the same share, never a slow crawl", () => {
    const h = generateHole(77, { level: 5, par: 5, feature: "underwater" });
    expect(h.murk).toBe(UNDERWATER_MURK);
    expect(flightScale(h)).toBeCloseTo(UNDERWATER_MURK);
    expect(decelOn(h, "fairway")).toBeCloseTo(decelOn(undefined, "fairway") / UNDERWATER_MURK);
    const dry = { ...h, murk: undefined };
    const sw = swing(Math.atan2(h.pin.y - h.tee.y, h.pin.x - h.tee.x), 1);
    const wet = carryFor("driver", "tee", sw, h);
    expect(wet / carryFor("driver", "tee", sw, dry)).toBeCloseTo(UNDERWATER_MURK, 1);
    // Shots play out no slower than on land, on average over the bag.
    let wetT = 0;
    let dryT = 0;
    for (const it of ITEMS)
      for (const p of [0.4, 0.8]) {
        const s2 = swing(sw.aim, p);
        wetT += simulate(h, h.tee, it, s2).duration;
        dryT += simulate(dry, h.tee, it, s2).duration;
      }
    expect(wetT).toBeLessThan(dryT);
  });
});

describe("Putty's holidays", () => {
  it("fall on the right days", () => {
    expect(holidayFor("2026-12-25")?.id).toBe("christmas");
    expect(holidayFor("2026-12-31")?.id).toBe("newYear");
    expect(holidayFor("2027-01-01")?.id).toBe("newYear");
    expect(holidayFor("2027-02-14")?.id).toBe("valentine");
    expect(holidayFor("2027-07-04")?.id).toBe("july4");
    expect(holidayFor("2027-10-31")?.id).toBe("halloween");
    expect(holidayFor("2027-03-03")).toBeNull();
    expect(holidayFor(undefined)).toBeNull();
  });
});

describe("Putty's replay", () => {
  it("keeps a short path from tee to rest, on the ground at both ends", () => {
    const h = generateHole(5, { level: 3, par: 4, feature: "classic" });
    const res = simulate(
      h,
      h.tee,
      "driver",
      swing(Math.atan2(h.pin.y - h.tee.y, h.pin.x - h.tee.x), 0.8),
    );
    const p = thinPath(res, h);
    expect(p.length).toBeLessThanOrEqual(18);
    expect(p.length).toBeGreaterThan(5);
    expect(Math.hypot(p[0][0] - h.tee.x, p[0][1] - h.tee.y)).toBeLessThan(0.5);
    const last = p[p.length - 1];
    expect(Math.hypot(last[0] - res.stop.x, last[1] - res.stop.y)).toBeLessThan(1);
    expect(Math.max(...p.map((q) => q[2]))).toBeGreaterThan(3);
    expect(last[2]).toBeLessThan(0.5);
  });
});

describe("the soccer ball's panels", () => {
  it("are twelve pentagons spread evenly round the ball", () => {
    expect(PENTAGONS).toHaveLength(12);
    for (const p of PENTAGONS) {
      expect(Math.hypot(...p.c)).toBeCloseTo(1, 5);
      expect(p.corners).toHaveLength(5);
      // Nearest neighbour: the icosahedron's edge, about 63°.
      const near = Math.min(
        ...PENTAGONS.filter((q) => q !== p).map((q) =>
          Math.acos(p.c[0] * q.c[0] + p.c[1] * q.c[1] + p.c[2] * q.c[2]),
        ),
      );
      expect(near).toBeCloseTo(1.1071, 3);
    }
  });
});

describe("Putty's dealt bag", () => {
  const UP = Math.PI / 2;
  /** Flat open ground running up +y, tilted `tiltY` (negative: downhill ahead). */
  const ground = (tiltY = 0) => {
    const h = generateHole(1, { level: 0 });
    Object.assign(h, {
      trees: [],
      water: [],
      sand: [],
      wind: { angle: 0, speed: 0 },
      fairwayHalf: 300,
      corridor: 400,
      fairwayFrom: -50,
      line: [
        { x: 0, y: -100 },
        { x: 0, y: 2000 },
      ],
      length: 2100,
      pin: { x: 0, y: 2000 },
      kit: 2,
    });
    h.green = { ...h.green, x: 5000, y: 5000, bumps: [], tier: null };
    return {
      ...h,
      terrain: {
        hills: [],
        tiltX: 0,
        tiltY,
        bank: 0,
        zTee: 0,
        zGreen: 0,
        valley: 0,
        greenFlat: 0,
        forms: [],
        wall: 0,
      },
    };
  };
  const far = (h: ReturnType<typeof ground>, item: (typeof ITEMS)[number]) =>
    simulate(h, { x: 0, y: 0 }, item, swing(UP, 1), { record: false }).stop.y;

  it("is dealt from its start, the same for everyone, with something long and a finisher", () => {
    expect(holeFor(addDays(BAG_EPOCH, -1)).bag).toBeUndefined();
    expect(bagOf(holeFor(addDays(BAG_EPOCH, -1)))).toEqual(CLASSIC_BAG);
    const seen = new Set<string>();
    for (let k = 0; k < 60; k++) {
      const date = addDays(BAG_EPOCH, k);
      const h = holeFor(date);
      const bag = h.bag ?? [];
      expect(bag).toHaveLength(BAG_SIZE);
      expect(holeFor(date).bag).toEqual(bag);
      // Longest first, no repeats.
      expect(bag).toEqual(ITEMS.filter((i) => bag.includes(i)));
      const long = bag.filter((i) =>
        ["driver", "frisbee", "aeroring", "vortex", "lacrosse", "bow"].includes(i),
      );
      expect(long.length).toBeGreaterThanOrEqual(h.par >= 5 ? 2 : 1);
      expect(bag.some((i) => ["croquet", "bowling", "cornhole"].includes(i))).toBe(true);
      seen.add(bag.join());
    }
    // It really does change from day to day.
    expect(seen.size).toBeGreaterThan(40);
  });

  it("is checked: an item that wasn't dealt can't be played", () => {
    const h = holeFor(BAG_EPOCH);
    const missing = ITEMS.find((i) => !bagOf(h).includes(i));
    expect(missing).toBeDefined();
    const log = [{ item: missing, from: h.tee, to: h.tee, outcome: "rest" }];
    expect(verifyPuttyRound(h, { variant: 0, log, strokes: 1, holed: false })).toBeNull();
  });

  it("plays the old items as they always were before it, and retuned after", () => {
    expect(specOf("driver")).toEqual(specOf("driver", { kit: undefined }));
    expect(specOf("driver", { kit: 2 }).lie.rough).toBeLessThan(specOf("driver").lie.rough ?? 1);
    expect(specOf("bow", { kit: 2 }).wind).toBeGreaterThan(specOf("bow").wind);
  });

  it("a paper airplane goes far with the wind behind it and nowhere into it", () => {
    const h = ground();
    const calm = far(h, "plane");
    h.wind = { angle: UP, speed: 8 };
    const behind = far(h, "plane");
    h.wind = { angle: -UP, speed: 8 };
    const into = far(h, "plane");
    expect(behind).toBeGreaterThan(calm * 1.8);
    expect(into).toBeLessThan(calm * 0.4);
  });

  it("a puck slides far on short grass and stops dead in the rough", () => {
    const h = ground();
    expect(far(h, "puck")).toBeGreaterThan(90);
    // Off a real tee there's rough before the fairway: the puck doesn't get through it.
    const real = holeFor(BAG_EPOCH);
    const aim = Math.atan2(real.pin.y - real.tee.y, real.pin.x - real.tee.x);
    const r = simulate(real, real.tee, "puck", swing(aim, SLAP_FROM), { record: false });
    expect(Math.hypot(r.stop.x - real.tee.x, r.stop.y - real.tee.y)).toBeLessThan(25);
  });

  it("a paper airplane comes down at the end of its glide, never gliding on over a dip", () => {
    for (let k = 0; k < 40; k++) {
      const date = addDays(BAG_EPOCH, k);
      const h = holeFor(date, k % 3);
      for (const da of [-0.3, 0, 0.3]) {
        const aim = Math.atan2(h.pin.y - h.tee.y, h.pin.x - h.tee.x) + da;
        const r = simulate(h, h.tee, "plane", swing(aim, 1), { record: false });
        // (From a raised tee it has further to come down, so it glides a little further.)
        const drop = Math.max(0, groundZ(h, 0, 0) - groundZ(h, r.stop.x, r.stop.y));
        const most = reach("plane", "fairway", h) * planeTailwind(h) * 1.3 + 15 + drop * 2;
        expect(Math.hypot(r.stop.x - h.tee.x, r.stop.y - h.tee.y), `${date} ${da}`).toBeLessThan(
          most,
        );
      }
    }
  });

  it("a puck is at its best on a winter course: far on the fairway, through the rough", () => {
    const grass = far(ground(), "puck");
    const h = ground();
    h.theme = "alpine";
    const snow = far(h, "puck");
    expect(snow).toBeGreaterThan(grass * 1.4);
    expect(snow).toBeLessThan(grass * 1.9);
    // Off a real tee a full slap shot lands in the rough and slides on over the snow.
    const real = { ...holeFor(BAG_EPOCH), theme: "alpine" as const };
    const aim = Math.atan2(real.pin.y - real.tee.y, real.pin.x - real.tee.x);
    const r = simulate(real, real.tee, "puck", swing(aim, 1), { record: false });
    expect(Math.hypot(r.stop.x - real.tee.x, r.stop.y - real.tee.y)).toBeGreaterThan(80);
  });

  it("a puck hit past half power is a slap shot: off the ground, then down and sliding", () => {
    const h = ground();
    const high = (pw: number) =>
      Math.max(...simulate(h, { x: 0, y: 0 }, "puck", swing(UP, pw)).frames.map((f) => f.z));
    expect(high(SLAP_FROM)).toBeLessThan(0.05);
    expect(high(0.75)).toBeGreaterThan(0.5);
    expect(high(1)).toBeGreaterThan(1.2);
    expect(high(1)).toBeLessThan(2.5);
    const r = simulate(h, { x: 0, y: 0 }, "puck", swing(UP, 1));
    const land = r.events.find((e) => e.kind === "land");
    expect(land).toBeDefined();
    // It flies a way, then slides further than it flew.
    const down = r.frames.find((f) => f.t >= (land?.t ?? 0));
    expect(down?.y).toBeGreaterThan(25);
    expect(r.stop.y - (down?.y ?? 0)).toBeGreaterThan(down?.y ?? 0);
  });

  it("a lacrosse ball skips on lower and slower after it lands, never faster", () => {
    for (const pw of [0.4, 0.7, 1]) {
      const r = simulate(ground(), { x: 0, y: 0 }, "lacrosse", swing(UP, pw));
      const land = r.events.find((e) => e.kind === "land");
      expect(land).toBeDefined();
      const at = (i: number) => r.frames[i];
      let apex = 0;
      let fastest = 0;
      for (let i = 1; i < r.frames.length; i++) {
        if (at(i).t - at(i - 1).t < 1e-6) continue;
        const sp =
          Math.hypot(at(i).x - at(i - 1).x, at(i).y - at(i - 1).y) / (at(i).t - at(i - 1).t);
        if (at(i).t <= (land?.t ?? 0)) apex = Math.max(apex, at(i).z);
        else if (at(i - 1).t > (land?.t ?? 0) + 0.02) {
          fastest = Math.max(fastest, sp);
          expect(at(i).z).toBeLessThan(apex * 0.5);
        }
      }
      expect(fastest).toBeLessThan((land?.speed ?? 0) * 0.5);
    }
  });

  it("a paper airplane glides: up quickly, then a long way down", () => {
    const r = simulate(ground(), { x: 0, y: 0 }, "plane", swing(UP, 1));
    const top = r.frames.reduce((a, b) => (b.z > a.z ? b : a));
    expect(top.t / r.duration).toBeLessThan(0.3);
  });

  it("a boomerang always curves, slowing a little, and comes in near the line", () => {
    const r = simulate(ground(), { x: 0, y: 0 }, "boomerang", swing(UP, 1));
    const widest = Math.max(...r.frames.map((f) => Math.abs(f.x)));
    expect(widest).toBeGreaterThan(10);
    expect(Math.abs(r.stop.x)).toBeLessThan(6);
    const land = r.events.find((e) => e.kind === "land");
    expect(land?.speed).toBeLessThan(r.events[0].speed);
  });

  it("flat things skid to a stop instead of rolling away down a slope", () => {
    for (const it of ["plane", "boomerang"] as const) {
      const h = ground(-0.08);
      const r = simulate(h, { x: 0, y: 0 }, it, swing(UP, 1));
      const land = r.events.find((e) => e.kind === "land");
      const at = r.frames.find((f) => f.t >= (land?.t ?? 0));
      expect(r.stop.y - (at?.y ?? 0)).toBeLessThan(5);
    }
  });

  it("a baseball goes further than a softball but is harder to hit", () => {
    const flat = ground();
    expect(far(flat, "baseball")).toBeGreaterThan(far(flat, "softball") * 1.15);
    // A swing a little late still connects with a softball, not a baseball.
    expect(softballSwing(0.3, 0)).not.toBeNull();
    expect(softballSwing(0.3, 0, 0.65)).toBeNull();
  });

  it("a tennis ball's spin decides it: topspin runs on, slice checks up", () => {
    const run = (loft: number) => {
      const r = simulate(ground(), { x: 0, y: 0 }, "tennis", swing(UP, 1, { loft }));
      const land = r.events.find((e) => e.kind === "land");
      return r.stop.y - (r.frames.find((f) => f.t >= (land?.t ?? 0))?.y ?? 0);
    };
    expect(run(0.1)).toBeGreaterThan(30);
    expect(run(0.9)).toBeLessThan(12);
    // And the wind takes it further than a baseball.
    const h = ground();
    h.wind = { angle: 0, speed: 6 };
    const side = (it: "tennis" | "baseball") =>
      simulate(h, { x: 0, y: 0 }, it, swing(UP, 1), { record: false }).stop.x;
    expect(side("tennis")).toBeGreaterThan(side("baseball") * 1.5);
  });

  it("a softball thuds and stops, a baseball skids on, a tennis ball hops highest", () => {
    const landing = (it: "softball" | "baseball" | "tennis") => {
      const r = simulate(ground(), { x: 0, y: 0 }, it, swing(UP, 0.8, { loft: 0.5 }));
      const land = r.events.find((e) => e.kind === "land");
      const lf = r.frames.find((f) => f.t >= (land?.t ?? 0));
      const later = r.frames.filter((f) => f.t > (land?.t ?? 0) + 0.02);
      return {
        run: r.stop.y - (lf?.y ?? 0),
        hop: Math.max(0, ...later.map((f) => f.z)),
        hops: r.events.filter((e) => e.kind === "bounce").length,
      };
    };
    const soft = landing("softball");
    const base = landing("baseball");
    const tennis = landing("tennis");
    expect(soft.run).toBeLessThan(base.run * 0.4);
    expect(soft.hop).toBeLessThan(1.5);
    expect(tennis.hop).toBeGreaterThan(base.hop);
    expect(tennis.hops).toBeGreaterThan(soft.hops);
  });
});
