import { describe, expect, it } from "vitest";
import { addDays, weekday } from "../core/daily.js";
import { distanceField, fieldAt } from "../games/putty/bot.js";
import {
  CELL,
  type MiniHole,
  cellRect,
  generateMiniHole,
  inRect,
  levelForWeekday,
  miniHoleForDate,
  windmillBlocked,
} from "../games/putty/course.js";
import { FELT_DECEL, simulateShot, speedForPower } from "../games/putty/physics.js";

const onFelt = (h: MiniHole, x: number, y: number) =>
  h.cells.some((c) => inRect(cellRect(c), x, y));

/** A plain straight lane: no features, for physics checks. */
function lane(cells = 8): MiniHole {
  const h = generateMiniHole(1, { level: 0 });
  const path = Array.from({ length: cells }, (_, j) => ({ i: 0, j }));
  return {
    ...h,
    path,
    cells: path,
    tee: { x: CELL / 2, y: 0.35 },
    cup: { x: CELL / 2, y: cells * CELL - 0.5 },
    walls: [
      { ax: 0, ay: 0, bx: CELL, by: 0, nx: 0, ny: 1 },
      { ax: 0, ay: cells * CELL, bx: CELL, by: cells * CELL, nx: 0, ny: -1 },
      { ax: 0, ay: 0, bx: 0, by: cells * CELL, nx: 1, ny: 0 },
      { ax: CELL, ay: 0, bx: CELL, by: cells * CELL, nx: -1, ny: 0 },
    ],
    slopes: [],
    sand: [],
    water: [],
    posts: [],
    ramps: [],
    windmills: [],
  };
}

describe("Putty mini golf: generator", () => {
  const dates = Array.from({ length: 21 }, (_, k) => addDays("2026-12-14", k));

  it("is deterministic for a date", () => {
    const a = miniHoleForDate("2026-12-17", 3);
    const b = miniHoleForDate("2026-12-17", 3);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(miniHoleForDate("2026-12-17", 3, 1))).not.toBe(JSON.stringify(a));
  });

  it("puts the tee and cup on the felt, clear of hazards, and the cup within reach", () => {
    for (const date of dates) {
      const h = miniHoleForDate(date, levelForWeekday(weekday(date)));
      expect(onFelt(h, h.tee.x, h.tee.y), date).toBe(true);
      expect(onFelt(h, h.cup.x, h.cup.y), date).toBe(true);
      expect(h.water.some((w) => inRect(w, h.cup.x, h.cup.y))).toBe(false);
      expect(h.water.some((w) => inRect(w, h.tee.x, h.tee.y))).toBe(false);
      const f = distanceField(h);
      expect(
        Number.isFinite(fieldAt(f, h.tee.x, h.tee.y)),
        `${date}: cup reachable from the tee`,
      ).toBe(true);
    }
  });

  it("gets longer and busier through the week", () => {
    let mon = 0;
    let sun = 0;
    for (let k = 0; k < 40; k++) {
      const m = generateMiniHole(1000 + k, { level: 0 });
      const s = generateMiniHole(1000 + k, { level: 6 });
      mon += m.path.length + m.windmills.length + m.ramps.length + m.slopes.length;
      sun += s.path.length + s.windmills.length + s.ramps.length + s.slopes.length;
    }
    expect(sun).toBeGreaterThan(mon * 1.4);
  });

  it("closes every lane with rails (no gaps for the ball to escape)", () => {
    for (const date of dates) {
      const h = miniHoleForDate(date, levelForWeekday(weekday(date)));
      for (let k = 0; k < 12; k++) {
        const res = simulateShot(h, h.tee, (k / 12) * Math.PI * 2, speedForPower(1), 0, {
          record: true,
        });
        for (const f of res.frames)
          expect(onFelt(h, f.x, f.y) || f.z > 0, `${date} shot ${k}`).toBe(true);
      }
    }
  });
});

describe("Putty mini golf: physics", () => {
  it("rolls about v²/2a on flat felt", () => {
    const h = lane(14);
    h.cup = { x: 99, y: 99 };
    const v = 2.5;
    const res = simulateShot(h, h.tee, Math.PI / 2, v, 0);
    expect(res.outcome).toBe("rest");
    const rolled = res.end.y - h.tee.y;
    expect(rolled).toBeGreaterThan(((v * v) / (2 * FELT_DECEL)) * 0.95);
    expect(rolled).toBeLessThan(((v * v) / (2 * FELT_DECEL)) * 1.05);
  });

  it("drops a firm, centred putt and lips out a far too fast one", () => {
    const h = lane(4);
    const from = { x: h.cup.x, y: h.cup.y - 1 };
    const just = Math.sqrt(2 * FELT_DECEL * 1) + 0.6; // arrives ~0.8 m/s
    expect(simulateShot(h, from, Math.PI / 2, just, 0).outcome).toBe("holed");
    const blast = simulateShot(h, from, Math.PI / 2, 4.5, 0, { record: true });
    expect(blast.outcome).not.toBe("holed");
    expect(blast.events.some((e) => e.kind === "lip")).toBe(true);
  });

  it("bounces off rails and keeps the ball in the lane", () => {
    const h = lane(3);
    h.cup = { x: 99, y: 99 };
    const res = simulateShot(h, { x: 0.7, y: 1 }, 0.2, 3, 0, { record: true });
    expect(res.events.some((e) => e.kind === "wall")).toBe(true);
    for (const f of res.frames) {
      expect(f.x).toBeGreaterThan(0);
      expect(f.x).toBeLessThan(CELL);
    }
  });

  it("is a splash in water, and slow in sand", () => {
    const h = lane(6);
    h.cup = { x: 99, y: 99 };
    h.water = [{ x0: 0, y0: 3, x1: CELL, y1: 3.5 }];
    expect(simulateShot(h, h.tee, Math.PI / 2, 3, 0).outcome).toBe("water");
    const sandy = lane(6);
    sandy.cup = { x: 99, y: 99 };
    sandy.sand = [{ x0: 0, y0: 1, x1: CELL, y1: 8 }];
    const flat = simulateShot(lane(6), sandy.tee, Math.PI / 2, 2, 0).end.y;
    expect(simulateShot(sandy, sandy.tee, Math.PI / 2, 2, 0).end.y).toBeLessThan(flat - 1);
  });

  it("breaks a putt downhill on a slope", () => {
    const h = lane(6);
    h.cup = { x: 99, y: 99 };
    h.slopes = [{ rect: { x0: 0, y0: 0, x1: CELL, y1: 6 * CELL }, ax: 0.35, ay: 0 }];
    const res = simulateShot(h, { x: 0.3, y: 0.4 }, Math.PI / 2, 1.8, 0);
    expect(res.end.x).toBeGreaterThan(0.45);
  });

  it("launches off a ramp over a channel when hit hard enough", () => {
    const h = lane(6);
    h.cup = { x: 99, y: 99 };
    h.ramps = [{ rect: { x0: 0, y0: 2 * CELL, x1: CELL, y1: 3 * CELL }, dir: 0, height: 0.28 }];
    h.water = [{ x0: 0, y0: 3 * CELL, x1: CELL, y1: 3 * CELL + 0.6 }];
    const soft = simulateShot(h, h.tee, Math.PI / 2, 2.4, 0);
    expect(soft.end.y).toBeLessThan(3 * CELL); // rolls back down the ramp
    const firm = simulateShot(h, h.tee, Math.PI / 2, 4.6, 0, { record: true });
    expect(firm.events.some((e) => e.kind === "ramp")).toBe(true);
    expect(firm.outcome).toBe("rest");
    expect(firm.end.y).toBeGreaterThan(3 * CELL + 0.6);
  });

  it("windmill blades block part of the time", () => {
    const h = generateMiniHole(7, { level: 4 });
    const w = h.windmills[0] ?? {
      x: 0,
      y: 0,
      dir: 0,
      width: CELL,
      depth: 0.55,
      height: 1.1,
      gap: 0.3,
      speed: 1,
      phase: 0,
    };
    let blocked = 0;
    for (let k = 0; k < 1000; k++) if (windmillBlocked(w, k * 0.01)) blocked++;
    expect(blocked).toBeGreaterThan(100);
    expect(blocked).toBeLessThan(400);
  });
});
