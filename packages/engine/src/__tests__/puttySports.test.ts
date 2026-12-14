import { describe, expect, it } from "vitest";
import { addDays } from "../core/daily.js";
import { shareDay } from "../games/putty/PuttyDay.js";
import {
  LANE_WIDTH,
  generateBowlingLane,
  pinLayout,
  simulateBowl,
} from "../games/putty/bowling.js";
import {
  HOLE_U,
  boardWorld,
  generateCornholeCourse,
  simulateToss,
} from "../games/putty/cornhole.js";
import { courseFor } from "../games/putty/courses.js";
import { SPORTS, dayLook, dayPlan, weekFor } from "../games/putty/day.js";
import { generateDiscCourse, simulateThrow } from "../games/putty/disc.js";
import { THEMES, type ThemeId } from "../games/putty/themes.js";

describe("Putty day schedule", () => {
  it("gives every sport one or two days a week, never two days running", () => {
    let prev: string | null = null;
    for (let w = 0; w < 30; w++) {
      const monday = addDays("2026-12-07", w * 7);
      const week = weekFor(monday);
      expect(week).toHaveLength(7);
      for (const s of SPORTS) {
        const n = week.filter((x) => x === s).length;
        expect(n).toBeGreaterThanOrEqual(1);
        expect(n).toBeLessThanOrEqual(2);
      }
      for (const s of week) {
        expect(s).not.toBe(prev);
        prev = s;
      }
    }
  });

  it("dresses all three courses of a day in one park and weather", () => {
    for (let d = 0; d < 21; d++) {
      const date = addDays("2026-12-07", d);
      const plan = dayPlan(date);
      const looks = [0, 1, 2].map((k) => {
        const h = courseFor(plan.sport, date, k, plan.level);
        return `${h.theme}/${h.weather}`;
      });
      expect(new Set(looks).size, date).toBe(1);
      expect(looks[0]).toBe(`${plan.look.theme}/${plan.look.weather}`);
    }
  });

  it("visits every park each week and never the same park two days running", () => {
    let prev: ThemeId | null = null;
    for (let w = 0; w < 20; w++) {
      const seen = new Set<ThemeId>();
      for (let d = 0; d < 7; d++) {
        const { theme, weather } = dayLook(addDays("2026-12-07", w * 7 + d));
        expect(theme).not.toBe(prev);
        expect(THEMES[theme].weathers.map(([id]) => id)).toContain(weather);
        prev = theme;
        seen.add(theme);
      }
      expect(seen.size).toBe(Object.keys(THEMES).length);
    }
  });

  it("is the same for a date however it is asked for", () => {
    expect(dayPlan("2027-01-14")).toEqual(dayPlan("2027-01-14"));
    expect(dayPlan("2026-12-14").level).toBe(0);
    expect(dayPlan("2026-12-20").level).toBe(6);
  });

  it("builds three different courses of the day's sport", () => {
    const plan = dayPlan("2026-12-16");
    const seeds = [0, 1, 2].map((i) => courseFor(plan.sport, plan.date, i, plan.level).seed);
    expect(new Set(seeds).size).toBe(3);
  });

  it("shares a scorecard line per day", () => {
    const text = shareDay("2026-12-16", "bowling", [
      { strokes: 1, par: 2, holed: true },
      { strokes: 3, par: 3, holed: true },
      { strokes: 4, par: 3, holed: true },
    ]);
    expect(text).toContain("Bowling E");
    expect(text).toContain("🟦⬜🟨 8 (par 8)");
  });
});

describe("Putty bowling", () => {
  const plain = () => {
    const lane = generateBowlingLane(1, { level: 0 });
    lane.blockers = [];
    lane.pits = [];
    lane.ramps = [];
    lane.pins = pinLayout("classic", lane.length);
    return lane;
  };

  it("strikes from the pocket and leaves pins on a head-on hit", () => {
    const lane = plain();
    const pocket = simulateBowl(lane, lane.pins, { x: 0.06, angle: 0, power: 0.9, spin: 0 }, 0);
    expect(pocket.cleared).toBe(true);
    const head = simulateBowl(lane, lane.pins, { x: 0, angle: 0, power: 0.8, spin: 0 }, 0);
    expect(head.knocked).toBeGreaterThan(3);
    expect(head.cleared).toBe(false);
  });

  it("hooks towards the spin once off the oil", () => {
    const lane = plain();
    lane.pins = [];
    const ends = [-1, 0, 1].map((spin) => {
      const r = simulateBowl(lane, [], { x: 0, angle: 0, power: 0.8, spin }, 0, { record: true });
      return r.frames.find((f) => f.y > lane.length - 1)?.x ?? Number.NaN;
    });
    expect(ends[0]).toBeLessThan(-0.15);
    expect(Math.abs(ends[1])).toBeLessThan(0.01);
    expect(ends[2]).toBeGreaterThan(0.15);
  });

  it("drops a ball off the lane edge into the gutter", () => {
    const lane = plain();
    const r = simulateBowl(lane, lane.pins, { x: 0.4, angle: 0.08, power: 0.8, spin: 0 }, 0);
    expect(r.ball).toBe("gutter");
    expect(r.knocked).toBe(0);
  });

  it("generates ten pins on the lane for every layout", () => {
    for (let s = 0; s < 40; s++) {
      const lane = generateBowlingLane(s, { level: s % 7 });
      expect(lane.pins).toHaveLength(10);
      for (const p of lane.pins) expect(Math.abs(p.x)).toBeLessThan(LANE_WIDTH / 2 - 0.05);
    }
  });
});

describe("Putty cornhole", () => {
  const open = () => {
    const h = generateCornholeCourse(5, 0);
    h.trees = [];
    h.water = [];
    h.sand = [];
    h.hedges = [];
    h.wind = { angle: 0, speed: 0 };
    return h;
  };

  it("lands a slider further than a lob at the same power, and lobs drift in the wind", () => {
    const h = open();
    const lob = simulateToss(h, { x: 0, y: -30 }, { angle: Math.PI / 2, power: 0.6, arc: "lob" });
    const slide = simulateToss(
      h,
      { x: 0, y: -30 },
      { angle: Math.PI / 2, power: 0.6, arc: "slider" },
    );
    expect(slide.end.y).toBeGreaterThan(lob.end.y);
    h.wind = { angle: 0, speed: 6 };
    const windy = simulateToss(h, { x: 0, y: -30 }, { angle: Math.PI / 2, power: 0.6, arc: "lob" });
    expect(windy.end.x).toBeGreaterThan(0.1);
  });

  it("drops a bag through the hole from close by", () => {
    const h = open();
    const hole = boardWorld(h, HOLE_U, 0);
    const from = boardWorld(h, -2.2, 0);
    const a = Math.atan2(hole.y - from.y, hole.x - from.x);
    let holed = false;
    for (let p = 0.05; p <= 0.6 && !holed; p += 0.005)
      holed = simulateToss(h, from, { angle: a, power: p, arc: "lob" }).outcome === "holed";
    expect(holed).toBe(true);
  });
});

describe("Putty disc golf", () => {
  const open = () => {
    const h = generateDiscCourse(5, 0);
    h.trees = [];
    h.water = [];
    h.sand = [];
    h.wind = { angle: 0, speed: 0 };
    return h;
  };
  const fly = (disc: "driver" | "mid" | "putter", tilt: number) =>
    simulateThrow(open(), { x: 0, y: 0 }, { angle: Math.PI / 2, power: 1, disc, tilt }).end;

  it("flies drivers furthest and putters shortest", () => {
    const d = fly("driver", 0).y;
    const m = fly("mid", 0).y;
    const p = fly("putter", 0).y;
    expect(d).toBeGreaterThan(90);
    expect(m).toBeGreaterThan(p);
    expect(d).toBeGreaterThan(m);
  });

  it("curves left on hyzer and right on anhyzer", () => {
    expect(fly("mid", -1).x).toBeLessThan(-5);
    expect(fly("mid", 1).x).toBeGreaterThan(5);
  });

  it("catches a gentle putt in the chains", () => {
    const h = open();
    const from = { x: h.target.x, y: h.target.y - 5 };
    let holed = false;
    for (let p = 0.05; p <= 0.5 && !holed; p += 0.01)
      holed =
        simulateThrow(h, from, { angle: Math.PI / 2, power: p, disc: "putter", tilt: 0 })
          .outcome === "holed";
    expect(holed).toBe(true);
  });
});
