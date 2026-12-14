import { describe, expect, it } from "vitest";
import { addDays, weekday } from "../core/daily.js";
import { distanceField, fieldAt } from "../games/putty/bot.js";
import {
  CELL,
  type MiniHole,
  cellRect,
  feltAt,
  gateWalls,
  generateMiniHole,
  inRect,
  inZone,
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
    terrain: { i0: 0, j0: 0, nx: 1, ny: cells, h: new Array(2 * (cells + 1)).fill(0) },
    mounds: [],
    sand: [],
    water: [],
    bridges: [],
    posts: [],
    ramps: [],
    windmills: [],
    gates: [],
    sweepers: [],
    sliders: [],
  };
}

const features = (h: MiniHole) =>
  h.windmills.length +
  h.gates.length +
  h.ramps.length +
  h.sweepers.length +
  h.sliders.length +
  h.bridges.length +
  h.water.length +
  h.sand.length +
  h.posts.length +
  h.mounds.length;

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
      expect(h.water.some((w) => inZone(w, h.cup.x, h.cup.y))).toBe(false);
      expect(h.water.some((w) => inZone(w, h.tee.x, h.tee.y))).toBe(false);
      expect(h.sand.some((w) => inZone(w, h.cup.x, h.cup.y))).toBe(false);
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
      mon += m.path.length + features(m);
      sun += s.path.length + features(s);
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
        for (const f of res.frames) expect(onFelt(h, f.x, f.y), `${date} shot ${k}`).toBe(true);
      }
    }
  });

  it("puts sand and water on the line of play, not in side pockets", () => {
    for (let k = 0; k < 120; k++) {
      const h = generateMiniHole(500 + k, { level: k % 7 });
      for (const z of [...h.sand, ...h.water]) {
        const cx = (z.x0 + z.x1) / 2;
        const cy = (z.y0 + z.y1) / 2;
        // On the lane, or guarding the cup.
        const onLane = h.path.some((c) => inRect(cellRect(c), cx, cy));
        const byCup = Math.hypot(cx - h.cup.x, cy - h.cup.y) < 0.7;
        expect(onLane || byCup, `seed ${500 + k}`).toBe(true);
      }
    }
  });

  it("pitches the felt smoothly, and the cup sits where a ball can stop", () => {
    let tilted = 0;
    for (let k = 0; k < 60; k++) {
      const h = generateMiniHole(900 + k, { level: k % 7 });
      // Continuous across cell edges.
      for (const c of h.cells) {
        const r = cellRect(c);
        const a = feltAt(h, r.x1 - 1e-6, (r.y0 + r.y1) / 2)[0];
        const b = feltAt(h, r.x1 + 1e-6, (r.y0 + r.y1) / 2)[0];
        if (h.cells.some((d) => d.i === c.i + 1 && d.j === c.j))
          expect(Math.abs(a - b)).toBeLessThan(1e-3);
      }
      for (const [dx, dy] of [
        [0.15, 0],
        [-0.15, 0],
        [0, 0.15],
        [0, -0.15],
      ]) {
        const g = feltAt(h, h.cup.x + dx, h.cup.y + dy);
        expect(Math.hypot(g[1], g[2]), `seed ${900 + k}`).toBeLessThan(0.1);
      }
      if (Math.max(...h.terrain.h) - Math.min(...h.terrain.h) > 0.03) tilted++;
    }
    expect(tilted).toBeGreaterThan(20);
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
    h.water = [{ x0: 0, y0: 3, x1: CELL, y1: 3.5, r: 0 }];
    expect(simulateShot(h, h.tee, Math.PI / 2, 3, 0).outcome).toBe("water");
    const sandy = lane(6);
    sandy.cup = { x: 99, y: 99 };
    sandy.sand = [{ x0: 0, y0: 1, x1: CELL, y1: 8, r: 0 }];
    const flat = simulateShot(lane(6), sandy.tee, Math.PI / 2, 2, 0).end.y;
    expect(simulateShot(sandy, sandy.tee, Math.PI / 2, 2, 0).end.y).toBeLessThan(flat - 1);
  });

  it("crosses water safely on a bridge, and splashes beside it", () => {
    const h = lane(6);
    h.cup = { x: 99, y: 99 };
    h.water = [{ x0: 0, y0: 3, x1: CELL, y1: 3.6, r: 0 }];
    h.bridges = [{ rect: { x0: 0.5, y0: 2.95, x1: 0.9, y1: 3.65 }, dir: 0 }];
    expect(simulateShot(h, { x: 0.7, y: 0.4 }, Math.PI / 2, 3, 0).outcome).toBe("rest");
    expect(simulateShot(h, { x: 0.3, y: 0.4 }, Math.PI / 2, 3, 0).outcome).toBe("water");
  });

  it("breaks a putt downhill on a tilted lane", () => {
    const h = lane(6);
    h.cup = { x: 99, y: 99 };
    // Left edge 5 cm higher than the right.
    h.terrain.h = h.terrain.h.map((_, i) => (i % 2 === 0 ? 0.05 : 0));
    const res = simulateShot(h, { x: 0.3, y: 0.4 }, Math.PI / 2, 1.8, 0);
    expect(res.end.x).toBeGreaterThan(0.45);
  });

  it("rolls back off a hump when too soft, and over it when firm", () => {
    const h = lane(6);
    h.cup = { x: 99, y: 99 };
    h.mounds = [{ x: 0.7, y: 2.5, r: 0.55, h: 0.12 }];
    const soft = simulateShot(h, { x: 0.7, y: 0.4 }, Math.PI / 2, 1.85, 0);
    expect(soft.end.y).toBeLessThan(2.5);
    const firm = simulateShot(h, { x: 0.7, y: 0.4 }, Math.PI / 2, 3.2, 0);
    expect(firm.end.y).toBeGreaterThan(3);
  });

  it("launches off a ramp over a channel when hit hard enough", () => {
    const h = lane(6);
    h.cup = { x: 99, y: 99 };
    h.ramps = [
      { rect: { x0: 0, y0: 2 * CELL, x1: CELL, y1: 3 * CELL }, dir: 0, height: 0.28, base: 0 },
    ];
    h.water = [{ x0: 0, y0: 3 * CELL, x1: CELL, y1: 3 * CELL + 0.6, r: 0 }];
    const soft = simulateShot(h, h.tee, Math.PI / 2, 2.4, 0);
    expect(soft.end.y).toBeLessThan(3 * CELL); // rolls back down the ramp
    const firm = simulateShot(h, h.tee, Math.PI / 2, 4.6, 0, { record: true });
    expect(firm.events.some((e) => e.kind === "ramp")).toBe(true);
    expect(firm.outcome).toBe("rest");
    expect(firm.end.y).toBeGreaterThan(3 * CELL + 0.6);
    // On the ramp the ball is on its surface, never inside it.
    for (const f of firm.frames)
      if (f.y > 2 * CELL && f.y < 3 * CELL)
        expect(f.z).toBeGreaterThan(((f.y - 2 * CELL) / CELL) * 0.28 - 1e-6);
  });

  it("lets a ball through a castle gate's arch, and stops it at the wall", () => {
    const h = lane(6);
    h.cup = { x: 99, y: 99 };
    h.gates = [
      {
        x: 0.7,
        y: 3.5,
        dir: 0,
        width: CELL,
        depth: 0.3,
        height: 0.42,
        arches: [{ at: 0, w: 0.28 }],
      },
    ];
    h.walls = [...h.walls, ...h.gates.flatMap(gateWalls)];
    expect(simulateShot(h, { x: 0.7, y: 0.4 }, Math.PI / 2, 3, 0).end.y).toBeGreaterThan(3.7);
    const blocked = simulateShot(h, { x: 0.25, y: 0.4 }, Math.PI / 2, 3, 0);
    expect(blocked.end.y).toBeLessThan(3.35);
  });

  it("is knocked by a sweeper's bar and a slider's block", () => {
    const h = lane(6);
    h.cup = { x: 99, y: 99 };
    // A bar lying across the lane, still: the ball bounces back.
    h.sweepers = [{ x: 0.7, y: 3, arm: 0.48, speed: 0, phase: 0 }];
    const res = simulateShot(h, { x: 0.45, y: 0.4 }, Math.PI / 2, 2.5, 0, { record: true });
    expect(res.events.some((e) => e.kind === "blade")).toBe(true);
    expect(res.end.y).toBeLessThan(3);
    // A block parked in the middle: a putt down the middle hits it, one down the side passes.
    const s = lane(6);
    s.cup = { x: 99, y: 99 };
    s.sliders = [
      { x: 0.7, y: 3, dir: 0, across: 0.2, along: 0.11, travel: 0.42, speed: 0, phase: 0 },
    ];
    expect(simulateShot(s, { x: 0.7, y: 0.4 }, Math.PI / 2, 3, 0).end.y).toBeLessThan(3);
    expect(simulateShot(s, { x: 0.25, y: 0.4 }, Math.PI / 2, 3, 0).end.y).toBeGreaterThan(3.2);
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
