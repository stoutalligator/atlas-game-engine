import { describe, expect, it } from "vitest";
import { addDays } from "../core/daily.js";
import { thinPath } from "../games/putty/PuttyPlay.js";
import { checkHole } from "../games/putty/bot.js";
import {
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
import { FEATURES, RARE_V2_EPOCH, UNDERWATER_MURK, generateHole } from "../games/putty/hole.js";
import { holidayFor } from "../games/putty/holiday.js";
import { ITEMS, carryFor, decelOn, flightScale, simulate, swing } from "../games/putty/items.js";
import { puttyFingerprint } from "../games/putty/schedule.js";
import { PENTAGONS } from "../games/putty/sprites.js";
import FINGERPRINTS from "./fixtures/puttyFingerprints.json";

describe("Putty's holes already out", () => {
  it("are exactly the holes they were before signature and later rare holes came in", () => {
    // Taken before those changes: every day's first variant to 2027-01-10, and
    // all twelve variants on a few of them. A hole people may have played, or
    // a host has reviewed, must never change under them.
    for (const [date, prints] of Object.entries(FINGERPRINTS as Record<string, string[]>))
      prints.forEach((fp, v) =>
        expect(puttyFingerprint(holeFor(date, v)), `${date} #${v}`).toBe(fp),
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
      if (!FEATURES[f].since) continue;
      expect(d >= RARE_V2_EPOCH).toBe(true);
      if (!firsts.includes(f)) firsts.push(f);
    }
    expect(firsts).toEqual(["nightGolf", "treetops", "underwater"]);
  });

  it("are playable", () => {
    for (const [k, feature] of (["nightGolf", "treetops", "underwater"] as const).entries()) {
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
