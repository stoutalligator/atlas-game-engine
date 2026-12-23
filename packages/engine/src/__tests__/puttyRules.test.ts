import { describe, expect, it } from "vitest";
import { addDays } from "../core/daily.js";
import { itemTrail, shareText } from "../games/putty/PuttyDay.js";
import { freshRound, scoreName } from "../games/putty/PuttyPlay.js";
import { assistedSwing, naturalSwing, puttPath } from "../games/putty/assist.js";
import {
  MEET,
  RALLY,
  fieldGoalSwing,
  kickSwing,
  rallyHeight,
  rallySwing,
  strikeOf,
  touchName,
} from "../games/putty/controls.js";
import {
  BAG_SIZE,
  FULL_DEAL_EPOCH,
  LONG_NOW,
  RULES_EPOCH,
  dealSports,
  holeFor,
  parFor,
} from "../games/putty/day.js";
import { CUP_DEPTH, type GolfHole, WIDE_CUP, groundZ } from "../games/putty/hole.js";
import {
  ITEMS,
  type ItemId,
  type ShotResult,
  bagOf,
  frameAt,
  holedStrokes,
  reach,
  simulate,
  sportOf,
  swing,
} from "../games/putty/items.js";
import { TIGHT, fitsCup } from "../games/putty/physics.js";
import { REEL_CLEAR, inView, planReel, reelTime } from "../games/putty/reel.js";
import { type PuttyProof, verifyPuttyRound } from "../games/putty/verify.js";
import { verifyGameResult } from "../server-entry.js";

const N = Math.PI / 2;
const base = holeFor("2027-01-24", 0);
/** A dead flat green with the pin 80 m up it. */
const flat = (over: Partial<GolfHole> = {}): GolfHole => ({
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
    { x: 0, y: 80 },
  ],
  length: 80,
  par: 4,
  pin: { x: 0, y: 80 },
  tee: { x: 0, y: 0 },
  green: { x: 0, y: 80, rx: 14, ry: 14, rot: 0, tiltDir: 0, grade: 0, tier: null, bumps: [] },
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
  bag: [...ITEMS],
  kit: 4,
  ...over,
});
const has = (r: ShotResult, kind: string) => r.events.some((e) => e.kind === kind);
const putt = (h: GolfHole, power: number, off = 0) =>
  simulate(h, { x: 0, y: 74 }, "croquet", swing(N + off, power));

describe("Putty's cup bonus", () => {
  it("gives the stroke back in the cup, not in the ring, and never scores under 1", () => {
    expect(holedStrokes(2, false)).toBe(3);
    expect(holedStrokes(2, true)).toBe(2);
    expect(holedStrokes(0, true)).toBe(1);
    const h = flat();
    const dropped = putt(h, 6.2 / 25);
    expect(dropped).toMatchObject({ outcome: "holed", cup: true });
    const ring = simulate(h, { x: 0.5, y: 74 }, "croquet", swing(N, 6 / 25));
    expect(ring.outcome).toBe("holed");
    expect(ring.cup).toBeUndefined();
  });

  it("calls only a first shot a hole in one", () => {
    expect(scoreName(1, 4, true, 1)).toBe("Hole in one!");
    expect(scoreName(1, 3, true, 2)).toBe("Eagle!");
    expect(scoreName(3, 4, true, 4)).toBe("Birdie!");
    expect(scoreName(1, 3, true)).toBe("Hole in one!");
  });

  it("only ever drops things narrower than the cup", () => {
    expect(ITEMS.filter(fitsCup).sort()).toEqual(
      ["driver", "wedge", "softball", "baseball", "tennis", "lacrosse", "croquet", "puck"].sort(),
    );
    const h = flat();
    for (const item of ITEMS.filter((i) => !fitsCup(i)))
      for (let k = -6; k <= 6; k++) {
        const from = { x: 0, y: 72 };
        const sw = assistedSwing(h, from, item, swing(N + k * 0.004, 1));
        expect(simulate(h, from, item, sw, { record: false }).cup, item).toBeUndefined();
      }
  });

  const pin = { x: 0, y: 80 };
  const near = { x: 0, y: 74 };
  const proof = (over: Partial<PuttyProof["log"][number]>, strokes: number): PuttyProof => ({
    variant: 0,
    log: [
      { item: "wedge", from: { x: 0, y: 0 }, to: near, outcome: "rest" },
      { item: "croquet", from: near, to: pin, outcome: "holed", ...over },
    ],
    strokes,
    holed: true,
    kit: 4,
  });

  it("is checked by the server", () => {
    const h = flat();
    expect(verifyPuttyRound(h, proof({ cup: true }, 1))).toMatchObject({ strokes: 1, shots: 2 });
    expect(verifyPuttyRound(h, proof({}, 2))).toMatchObject({ strokes: 2 });
    // Claimed without saying so, or the other way round.
    expect(verifyPuttyRound(h, proof({}, 1))).toBeNull();
    expect(verifyPuttyRound(h, proof({ cup: true }, 2))).toBeNull();
    // Stopped in the ring, too big for the cup, or before the rule.
    expect(verifyPuttyRound(h, proof({ cup: true, to: { x: 0.3, y: 80 } }, 1))).toBeNull();
    expect(verifyPuttyRound(h, proof({ cup: true, item: "soccer" }, 1))).toBeNull();
    expect(verifyPuttyRound(flat({ kit: 3 }), proof({ cup: true }, 1))).toBeNull();
  });

  it("shows in the shared result", () => {
    const h = flat();
    const { log, strokes } = proof({ cup: true }, 1);
    const save = { ...freshRound(h), log, strokes, done: true, holed: true };
    expect(itemTrail(save)).toContain("🕳️");
    expect(shareText(9, 4, save)).toContain("Albatross (1)");
  });
});

describe("Putty's flagstick", () => {
  /** Straight at the stick, `z` metres up it. */
  const at = (item: ItemId, up: number, power: number) => {
    const h = flat();
    for (let d = 0.8; d < 12; d += 0.1) {
      const r = simulate(h, { x: 0, y: 80 - d }, item, swing(N, power, { loft: 0.5 }));
      const hit = r.events.find((e) => e.kind === "pin");
      if (!hit) continue;
      const f = frameAt(r, hit.t);
      if (Math.abs(f.z - up) < 0.15) return { r, hit, z: f.z };
    }
    return null;
  };

  it("throws a light ball back, and gives more to a heavy one", () => {
    const back = (item: ItemId) => {
      const s = at(item, 1.5, 1);
      if (!s) throw new Error(`${item} never met the stick`);
      const after = frameAt(s.r, s.hit.t + 0.05);
      return (80 - after.y) / 0.05 / s.hit.speed;
    };
    expect(back("lacrosse")).toBeGreaterThan(0.1);
    expect(back("lacrosse")).toBeGreaterThan(back("soccer"));
  });

  it("is knocked the way it's hit", () => {
    const s = at("soccer", 0.8, 1);
    expect(s?.hit.knock?.[1]).toBeGreaterThan(0.02);
    expect(Math.abs(s?.hit.knock?.[0] ?? 1)).toBeLessThan(0.01);
  });

  it("drops some shots straight in from the air, and stops others in the flag", () => {
    const h = flat();
    let flown = 0;
    let flags = 0;
    // Dead on line, a little longer each time: past the front of the cup to over the flag.
    for (let k = 0; k < 900; k++) {
      const power = 0.79 + k * 0.0001;
      const r = simulate(h, { x: 0, y: 35 }, "wedge", swing(N, power), { record: false });
      if (r.cup && !has(r, "land")) flown++;
      if (has(r, "flag")) flags++;
    }
    expect(flown).toBeGreaterThan(0);
    expect(flags).toBeGreaterThan(0);
  });

  it("stays as it was on the days before", () => {
    const h = flat({ kit: 3 });
    const hard = putt(h, 1);
    expect(hard.events.find((e) => e.kind === "pin")?.knock).toBeUndefined();
    expect(has(hard, "flag")).toBe(false);
  });
});

describe("The field goal kick", () => {
  it("is a mid-to-short football of its own that only finishes in the ring", () => {
    expect(sportOf("fieldgoal")).toBe(sportOf("football"));
    expect(sportOf("fieldgoal")).toBe(sportOf("vortex"));
    expect(fitsCup("fieldgoal")).toBe(false);
    const far = reach("fieldgoal", "fairway", { kit: 4 });
    expect(far).toBeGreaterThan(40);
    expect(far).toBeLessThan(reach("football", "fairway", { kit: 4 }));
  });

  const swipe = (end: number, marker = 0, ms = 16) => {
    const sw = fieldGoalSwing(
      Array.from({ length: 9 }, (_, k) => ({ x: 200, y: 630 + ((end - 630) * k) / 8, t: k * ms })),
      620,
      marker,
    );
    if (!sw) throw new Error("no kick");
    return sw;
  };
  const kick = (end: number, marker = 0, ms = 16) => {
    const { aimOff, power, loft, spiral } = swipe(end, marker, ms);
    const h = flat();
    const r = simulate(h, h.tee, "fieldgoal", swing(N + aimOff, power, { loft, spiral }));
    return {
      far: Math.hypot(r.stop.x - h.tee.x, r.stop.y - h.tee.y),
      high: Math.max(...r.frames.map((f) => f.z)) - r.frames[0].z,
      right: r.stop.x - h.tee.x,
      wobble: r.wobble ?? 0,
    };
  };

  it("is a dinky kick, a hard one or a lob by where the swipe ends", () => {
    const [dinky, hard, lob] = [kick(500), kick(340), kick(60)];
    expect(hard.far).toBeGreaterThan(lob.far + 8);
    expect(lob.far).toBeGreaterThan(dinky.far);
    expect(lob.high).toBeGreaterThan(hard.high * 1.4);
    expect(dinky.high).toBeLessThan(hard.high * 0.4);
    // How fast it's swiped makes no difference.
    expect(kick(340, 0, 40).far).toBeCloseTo(hard.far, 5);
    // It has to go up.
    const down = [
      { x: 200, y: 600, t: 0 },
      { x: 200, y: 640, t: 99 },
    ];
    expect(fieldGoalSwing(down, 620, 0)).toBeNull();
  });

  it("goes as straight as its marker was stopped", () => {
    expect([0, 0.19, -0.4, 0.7, -1].map(strikeOf)).toEqual([
      "green",
      "green",
      "yellow",
      "red",
      "red",
    ]);
    expect(swipe(340, 0.19)).toMatchObject({ aimOff: 0, spiral: 1 });
    const [green, yellow, red, left] = [0.1, 0.4, 0.95, -0.95].map((n) => kick(340, n));
    expect(green.wobble).toBe(0);
    expect(yellow.wobble).toBeGreaterThan(0);
    expect(red.wobble).toBeGreaterThan(yellow.wobble);
    expect(red.right).toBeGreaterThan(8);
    expect(left.right).toBeLessThan(-8);
    // Met on the green, a person's usual scatter doesn't turn it.
    const h = flat();
    const at = { x: 0, y: -40 };
    for (const spiral of [1, 0.6]) {
      const off = naturalSwing(h, at, "fieldgoal", swing(N, 1, { spiral }), () => 0.9).aim - N;
      if (spiral === 1) expect(off).toBe(0);
      else expect(off).not.toBe(0);
    }
  });

  it("is in some bags from the first day of the new rules", () => {
    const with3 = Array.from({ length: 12 }, (_, v) => dealSports(RULES_EPOCH, v, 4));
    expect(with3.some((b) => b.includes("fieldgoal"))).toBe(true);
    expect(bagOf(holeFor(addDays(RULES_EPOCH, -1), 0))).not.toContain("fieldgoal");
  });
});

describe("Things thrown flat", () => {
  it("barely slide once they are down, on the green or the fairway", () => {
    const h = flat({
      pin: { x: 60, y: 80 },
      green: { ...flat().green, rx: 70, ry: 200, x: 0, y: 100 },
    });
    for (const item of ["aeroring", "flyer", "boomerang", "plane"] as const)
      for (const power of [0.1, 0.25, 0.5]) {
        const r = simulate(h, { x: 0, y: 0 }, item, swing(N, power));
        const down = r.events.find((e) => e.kind === "land");
        if (!down || r.outcome !== "rest") continue;
        const at = r.frames.find((f) => f.t >= down.t);
        if (!at) throw new Error("no landing");
        expect(Math.hypot(r.stop.x - at.x, r.stop.y - at.y), `${item} ${power}`).toBeLessThan(1);
      }
  });
});

describe("The soccer ball", () => {
  it("is kicked hard by a full swipe, wherever on the ball it starts and however fast", () => {
    const ball = { x: 200, y: 620, r: 36 };
    const from = (y: number, end: number, ms: number, n = 8) =>
      kickSwing(
        Array.from({ length: n }, (_, k) => ({
          x: 200,
          y: y + ((end - y) * k) / (n - 1),
          t: (ms * k) / (n - 1),
        })),
        ball,
        700,
      );
    for (const [y, ms, n] of [
      [690, 900, 20],
      [620, 200, 8],
      [600, 1500, 30],
      // A flick with hardly a point on the way.
      [690, 60, 2],
    ])
      expect(from(y, 80, ms, n)).toMatchObject({ power: 1, loft: 0.7 });
    const half = from(690, 445, 300)?.power ?? 0;
    expect(half).toBeGreaterThan(0.4);
    expect(half).toBeLessThan(0.6);
  });
});

describe("Putty's sports", () => {
  const twice = (bag: readonly ItemId[]) => new Set(bag.map(sportOf)).size !== bag.length;

  it("never deals two of one sport, for a year of every possible hole", () => {
    const seen = new Map<ItemId, number>();
    let bags = 0;
    for (let d = 0; d < 372; d++) {
      const date = addDays(RULES_EPOCH, d);
      const par = parFor(date);
      for (let v = 0; v < 12; v++) {
        const bag = dealSports(date, v, par);
        expect(twice(bag), `${date}~${v}: ${bag}`).toBe(false);
        expect(bag).toHaveLength(BAG_SIZE);
        expect(bag).not.toContain("frisbee");
        expect(bag.filter((i) => LONG_NOW.includes(i)).length).toBeGreaterThanOrEqual(
          par >= 5 ? 2 : 1,
        );
        expect(bag.some((i) => i === "croquet" || i === "cornhole")).toBe(true);
        if (date === RULES_EPOCH) expect(bag).toContain("volleyball");
        if (date < FULL_DEAL_EPOCH) {
          // No long item is taken away while the Long Drive event is on.
          const was = bagOf(holeFor(date, v, true));
          for (const i of ["driver", "lacrosse", "bow", "baseball"] as const)
            if (was.includes(i)) expect(bag).toContain(i);
          if (was.includes("frisbee")) expect(bag).toContain("aeroring");
          if (bag.includes("vortex"))
            expect(bag.includes("driver") || bag.includes("aeroring")).toBe(true);
        } else {
          bags++;
          for (const i of bag) seen.set(i, (seen.get(i) ?? 0) + 1);
        }
      }
    }
    // Everything comes round (three footballs share one place in the bag).
    for (const i of ITEMS)
      if (i !== "frisbee") expect((seen.get(i) ?? 0) / bags, i).toBeGreaterThan(0.18);
  });

  it("leaves the days before as they were dealt", () => {
    const day = holeFor(addDays(RULES_EPOCH, -1), 0);
    expect(day.kit).toBe(3);
    expect(bagOf(holeFor(RULES_EPOCH, 0, true)).every((i) => i !== "volleyball")).toBe(true);
  });

  it("accepts a round begun with the old bag just after the change, and only then", () => {
    const old = holeFor(RULES_EPOCH, 0, true);
    const now = holeFor(RULES_EPOCH, 0);
    const gone = bagOf(old).find((i) => !bagOf(now).includes(i)) as ItemId;
    const round = (date: string, h: GolfHole, item: ItemId, kit?: number) =>
      verifyGameResult({
        game: "putty",
        date,
        proof: {
          variant: 0,
          log: [{ item, from: h.tee, to: h.pin, outcome: "holed" }],
          strokes: 1,
          holed: true,
          kit,
        },
      });
    // A whole round with the old bag, each item played well inside its reach.
    const walk = (kit?: number) => {
      let at = old.tee;
      const log: PuttyProof["log"] = [];
      for (const item of [gone, ...bagOf(old).filter((i) => i !== gone)]) {
        const left = Math.hypot(old.pin.x - at.x, old.pin.y - at.y);
        const go = Math.min(
          left,
          simulate(old, at, item, swing(N, 1), { record: false }).stop.y - at.y,
        );
        const u = Math.max(0, go * 0.7) / left;
        const near = left * (1 - u) < 1.5 || left < 25;
        const to = near
          ? { x: old.pin.x + 0.5, y: old.pin.y }
          : { x: at.x + (old.pin.x - at.x) * u, y: at.y + (old.pin.y - at.y) * u };
        log.push({ item, from: at, to, outcome: near ? "holed" : "rest" });
        if (near) break;
        at = to;
      }
      return verifyGameResult({
        game: "putty",
        date: RULES_EPOCH,
        proof: { variant: 0, log, strokes: log.length, holed: true, kit },
      });
    };
    expect(walk()).not.toBeNull();
    expect(walk(4)).toBeNull();
    expect(round(RULES_EPOCH, now, gone, 4)).toBeNull();
    const later = "2027-01-02";
    const spare = ITEMS.find((i) => !bagOf(holeFor(later, 0)).includes(i)) as ItemId;
    expect(round(later, holeFor(later, 0), spare)).toBeNull();
  });

  it("each variant flies its own way", () => {
    const h = flat({
      line: [
        { x: 0, y: 0 },
        { x: 0, y: 900 },
      ],
      length: 900,
      pin: { x: 0, y: 900 },
      green: { ...flat().green, y: 900 },
    });
    const go = (item: ItemId, over = {}) =>
      simulate(h, { x: 0, y: 0 }, item, swing(N, 1, { loft: 0.5, spiral: 1, ...over }));
    const total = (item: ItemId, over = {}) => go(item, over).stop.y;
    const top = (item: ItemId) => Math.max(...go(item).frames.map((f) => f.z));
    expect(total("wedge")).toBeLessThan(total("driver") / 2);
    // Up steeply: high for how far it goes.
    expect(top("wedge") / total("wedge")).toBeGreaterThan((2 * top("driver")) / total("driver"));
    // The wedge checks up: no run after it lands.
    const w = go("wedge");
    const land = frameAt(w, w.events.find((e) => e.kind === "land")?.t ?? 0);
    expect(w.stop.y - land.y).toBeLessThan(3);
    expect(go("aeroring").stop).toEqual(go("frisbee").stop);
    expect(total("flyer")).toBeLessThan(total("aeroring") * 0.6);
    expect(total("vortex")).toBeGreaterThan(total("football") * 2);
    expect(total("vortex")).toBeLessThan(total("driver"));
    // Let go near the centre it goes as far as the map says; well off it, far shorter.
    expect(total("vortex", { spiral: 0.8 })).toBeGreaterThan(total("vortex") * 0.97);
    expect(total("vortex", { spiral: 0.65 })).toBeGreaterThan(total("vortex") * 0.8);
    expect(total("vortex", { spiral: 0.1 })).toBeLessThan(total("vortex") * 0.6);
    expect(reach("vortex", "fairway", h) / total("vortex")).toBeCloseTo(1, 0);
  });

  it("the puck slides on ice as it did, and grips on grass from the new rules on", () => {
    const run = (kit: number, over: Partial<GolfHole> = {}) =>
      reach("puck", "fairway", flat({ kit, ...over }));
    expect(run(4)).toBeLessThan(run(3) * 0.85);
    for (const snow of [{ theme: "alpine" }, { theme: "glacier" }, { weather: "snow" }] as const)
      expect(run(4, snow)).toBe(run(3, snow));
  });
});

describe("Putty's playtest fixes", () => {
  it("draws a putt's line where the putt goes, so following it finds the cup", () => {
    for (let d = 0; d < 6; d++) {
      const h = holeFor(addDays(RULES_EPOCH, d), 0);
      const from = { x: h.pin.x + 3, y: h.pin.y - 2 };
      const straight = Math.atan2(h.pin.y - from.y, h.pin.x - from.x);
      const missBy = (aim: number) =>
        Math.min(
          ...puttPath(h, from, "croquet", aim, 1).map((q) =>
            Math.hypot(q.x - h.pin.x, q.y - h.pin.y),
          ),
        );
      let aim = straight;
      for (let o = -0.15; o <= 0.15; o += 0.01)
        if (missBy(straight + o) < missBy(aim)) aim = straight + o;
      expect(missBy(aim)).toBeLessThan(0.05);
      const sw = assistedSwing(h, from, "croquet", swing(aim, 1));
      expect(simulate(h, from, "croquet", sw).cup).toBe(true);
    }
  });
  it("never leaves a ball that fits sitting over the hole", () => {
    let dropped = 0;
    // Dying at every distance from just short of the cup to just past it, on line and off it.
    for (let k = 0; k <= 60; k++)
      for (const off of [0, 0.008, 0.016]) {
        const r = putt(flat(), 0.3 + k * 0.004, off);
        const d = Math.hypot(r.stop.x, r.stop.y - 80);
        if (r.cup) dropped++;
        else expect(d, `${k} ${off}`).toBeGreaterThanOrEqual(WIDE_CUP);
      }
    expect(dropped).toBeGreaterThan(20);
  });
  it("sinks to the bottom of the cup, clear of the green", () => {
    const h = flat();
    const r = assistedSwing(h, { x: 0, y: 74 }, "croquet", swing(N, 1));
    const shot = simulate(h, { x: 0, y: 74 }, "croquet", r);
    expect(shot.cup).toBe(true);
    const end = shot.frames[shot.frames.length - 1];
    expect(end.z).toBeCloseTo(groundZ(h, 0, 80) - CUP_DEPTH, 3);
    expect(Math.hypot(end.x, end.y - 80)).toBeLessThan(WIDE_CUP);
  });
  it("calms the baseball's hop from the new rules on", () => {
    const hop = (kit: number) => {
      const end = { x: 0, y: 300 };
      const h = flat({ kit, length: 300, line: [{ x: 0, y: 0 }, end], pin: end });
      const r = simulate(h, { x: 0, y: 0 }, "baseball", swing(N, 1));
      expect(r.outcome).toBe("rest");
      const land = r.events.find((e) => e.kind === "land")?.t ?? 0;
      return Math.max(...r.frames.filter((f) => f.t > land + 0.02).map((f) => f.z));
    };
    expect(hop(4)).toBeLessThan(1.5);
    expect(hop(3)).toBeGreaterThan(2.5);
  });
  it("wobbles a football let go outside the green, and only then", () => {
    for (const item of ["football", "vortex"] as const) {
      const wobble = (spiral: number) =>
        simulate(flat(), { x: 0, y: 0 }, item, swing(N, 1, { spiral })).wobble;
      expect(wobble(1)).toBeUndefined();
      expect(wobble(1 - TIGHT + 0.01)).toBeUndefined();
      expect(wobble(0.5)).toBeCloseTo(0.5);
    }
  });
});

describe("Putty's volleyball", () => {
  it("goes furthest and straightest on the beat", () => {
    const best = rallySwing([0, 0, 0]);
    expect(best).toMatchObject({ curve: 0, loft: 0.5 });
    expect(best?.power).toBeCloseTo(1);
    expect(best?.aimOff).toBeCloseTo(0);
    for (const offs of [
      [0.2, 0, 0],
      [0, -0.2, 0],
      [0, 0, 0.2],
    ])
      expect(rallySwing(offs)?.power).toBeLessThan(0.95);
    expect(rallySwing([0, 0, -0.2])?.aimOff).toBeGreaterThan(0);
    expect(rallySwing([0, 0, 0.2])?.aimOff).toBeLessThan(0);
    expect(rallySwing([0, 0.2, 0])?.loft).toBeGreaterThan(0.6);
    expect(rallySwing([0, 0, RALLY.window + 0.01])).toBeNull();
    expect(rallySwing([0, 0])).toBeNull();
  });

  it("is bumped low, then set and spiked up high", () => {
    expect(MEET[0]).toBe(0);
    expect(MEET[1]).toBeGreaterThan(0.5);
    expect(MEET[2]).toBeGreaterThan(MEET[1]);
  });

  it("brings the ball to each touch on the beat, from wherever it was met", () => {
    for (const from of [0, 0.3]) {
      expect(rallyHeight(0, 0, from)).toBeCloseTo(from);
      for (const n of [0, 1, 2]) expect(rallyHeight(n, RALLY.beat, from)).toBeCloseTo(MEET[n]);
    }
    expect(touchName(0)).toBe("Perfect");
    expect(touchName(-0.1)).toBe("Good");
    expect(touchName(-0.2)).toBe("Early");
    expect(touchName(0.2)).toBe("Late");
  });
});

describe("Putty's highlight reel", () => {
  it("never films from under or in the grass, and sees the finish, on real holes", () => {
    let clips = 0;
    let clear = 0;
    for (let d = 0; d < 24; d++) {
      const h = holeFor(addDays(RULES_EPOCH, d), d % 3);
      for (const [far, turn, item] of [
        [5, 0.4, "croquet"],
        [45, 0.1, "wedge"],
        [90, -0.1, "baseball"],
        [160, 0, "driver"],
      ] as const) {
        // From down the hole's line, towards the pin.
        const a = Math.atan2(h.tee.y - h.pin.y, h.tee.x - h.pin.x) + turn;
        const from = { x: h.pin.x + Math.cos(a) * far, y: h.pin.y + Math.sin(a) * far };
        const aim = Math.atan2(h.pin.y - from.y, h.pin.x - from.x);
        const r = simulate(h, from, item, assistedSwing(h, from, item, swing(aim, 1), 1 / 60));
        // (Some of these spots are in a pond or out of bounds: nothing to film.)
        if (r.duration < 0.4) continue;
        const reel = planReel(h, r, true);
        expect(reel.map((c) => c.name)).toEqual(["Ball cam", "Greenside", "From above"]);
        const time = reelTime(reel);
        expect(time).toBeGreaterThan(3);
        expect(time).toBeLessThan(15);
        for (const c of reel) {
          for (let k = 0; k <= 60; k++) {
            const cam = c.cam(c.from + ((c.to - c.from) * k) / 60);
            expect(cam.z - groundZ(h, cam.x, cam.y)).toBeGreaterThanOrEqual(REEL_CLEAR - 1e-6);
            expect(Number.isFinite(cam.yaw + cam.pitch)).toBe(true);
          }
          const e = c.cam(c.to);
          const z = Math.max(r.frames[r.frames.length - 1].z, groundZ(h, r.stop.x, r.stop.y));
          clips++;
          if (inView(h, [e.x, e.y, e.z], [r.stop.x, r.stop.y, z + 0.1])) clear++;
        }
      }
    }
    expect(clear / clips).toBeGreaterThan(0.95);
  });

  it("has nothing to show for a shot without frames", () => {
    const h = flat();
    const r = simulate(h, { x: 0, y: 74 }, "croquet", swing(N, 0.25), { record: false });
    expect(planReel(h, r, false)).toEqual([]);
  });
});
