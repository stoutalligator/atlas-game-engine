import { describe, expect, it } from "vitest";
import { shareText } from "../games/putty/PuttyDay.js";
import { freshRound } from "../games/putty/PuttyPlay.js";
import {
  LIQUIDS,
  deckAt,
  generateHole,
  groundZ,
  lieAt,
  lieName,
  pointAlong,
} from "../games/putty/hole.js";
import { ICE_RUN, reach, simulate, swing } from "../games/putty/items.js";

const UP = Math.PI / 2;

describe("Putty's rare holes", () => {
  it("leaves the ordinary holes exactly as they were", () => {
    const h = generateHole(5, { level: 3, par: 4, feature: "valley" });
    for (const k of ["gravity", "ice", "decks", "floor", "oases"]) expect(k in h).toBe(false);
  });

  it("floats sky islands and roofs with drops between them", () => {
    for (const [feature, liquid] of [
      ["skyIslands", "sky"],
      ["rooftops", "street"],
    ] as const) {
      for (let k = 0; k < 4; k++) {
        const h = generateHole(300 + k, { level: 4 + (k % 3), par: k % 2 ? 4 : 5, feature });
        expect(h.liquid).toBe(liquid);
        const decks = (h.decks ?? []).filter((d) => d.play);
        expect(decks.length).toBeGreaterThanOrEqual(3);
        // The tee and the green are on decks.
        expect(deckAt(h, h.tee.x, h.tee.y)).toBe(decks[0]);
        expect(deckAt(h, h.pin.x, h.pin.y)).toBe(decks[decks.length - 1]);
        expect(lieAt(h, h.tee.x, h.tee.y)).toBe("tee");
        expect(lieAt(h, h.pin.x, h.pin.y)).toBe("green");
        // Walking up the line, it goes off a deck and onto the next, again and again.
        let gaps = 0;
        let on = true;
        for (let s = 0; s < h.length; s += 1) {
          const p = pointAlong(h, s).p;
          const now = !!deckAt(h, p.x, p.y);
          if (on && !now) {
            gaps++;
            expect(lieAt(h, p.x, p.y)).toBe("water");
            expect(lieName(h, "water")).toBe(LIQUIDS[liquid].name);
            // The drop goes well down.
            expect(groundZ(h, p.x, p.y)).toBeLessThan(Math.min(...decks.map((d) => d.z)) - 20);
          }
          on = now;
        }
        expect(gaps).toBe(decks.length - 1);
      }
    }
  });

  it("makes a shot that comes down in a gap a penalty, and one on a deck stays", () => {
    const h = generateHole(301, { level: 4, par: 5, feature: "skyIslands" });
    const outcomes = new Set<string>();
    for (let power = 0.1; power <= 1; power += 0.02) {
      const r = simulate(h, h.tee, "driver", swing(UP, power), { record: false });
      if (r.outcome === "water") {
        // Off the edge: played again from the tee.
        expect(deckAt(h, r.stop.x, r.stop.y)).toBeNull();
        expect(r.end).toEqual(h.tee);
      } else expect(deckAt(h, r.stop.x, r.stop.y)).not.toBeNull();
      outcomes.add(r.outcome);
    }
    expect(outcomes.has("water")).toBe(true);
    expect(outcomes.has("rest")).toBe(true);
  });

  it("is all sand in the dunes but for the oases", () => {
    const h = generateHole(42, { level: 5, par: 5, feature: "dunes" });
    const oases = h.oases ?? [];
    expect(oases.length).toBeGreaterThanOrEqual(3);
    expect(lieAt(h, h.tee.x, h.tee.y)).toBe("tee");
    expect(lieAt(h, h.pin.x, h.pin.y)).toBe("green");
    expect(h.sand).toHaveLength(0);
    let sand = 0;
    let grass = 0;
    for (let s = 20; s < h.length - 30; s += 3) {
      const p = pointAlong(h, s).p;
      const l = lieAt(h, p.x, p.y);
      if (l === "sand") sand++;
      if (l === "fairway" || l === "rough") grass++;
    }
    expect(sand).toBeGreaterThan(grass);
    expect(grass).toBeGreaterThan(0);
    const o = oases[1];
    expect(lieAt(h, o.x, o.y)).toBe("fairway");
    expect(lieName(h, "sand")).toBe("Dunes");
  });

  it("sends everything twice as far on the Moon, with no wind", () => {
    const moon = generateHole(7, { level: 4, par: 5, feature: "moon" });
    const earth = generateHole(7, { level: 4, par: 5, feature: "classic" });
    expect(moon.gravity).toBe(0.5);
    expect(moon.wind.speed).toBe(0);
    expect(moon.trees).toHaveLength(0);
    expect(moon.length).toBeGreaterThan(earth.length * 1.6);
    expect(reach("driver", "fairway", moon)).toBeCloseTo(reach("driver", "fairway") * 2, -1);
    // A flat drive straight up a flat plane, on the Moon and on Earth.
    const flat = { ...earth, terrain: { ...earth.terrain, hills: [], tiltX: 0, tiltY: 0 } };
    const far = (h: typeof earth) => {
      const r = simulate(h, h.tee, "driver", swing(UP, 0.7), { record: false });
      const land = r.events.find(
        (e) => e.kind === "land" || e.kind === "splash" || e.kind === "sand",
      );
      return { land: land?.t ?? 0, carry: Math.hypot(r.stop.x - h.tee.x, r.stop.y - h.tee.y) };
    };
    const a = far(flat);
    const b = far({ ...flat, gravity: 0.5, wind: { ...flat.wind, speed: 0 } });
    // Twice the hang time, and much further.
    expect(b.land).toBeGreaterThan(a.land * 1.8);
    expect(b.carry).toBeGreaterThan(a.carry * 1.5);
  });

  it("runs things on further over a glacier's ice, with crevasses to cross", () => {
    const h = generateHole(11, { level: 5, par: 5, feature: "glacier" });
    expect(h.ice).toBe(true);
    expect(h.liquid).toBe("crevasse");
    expect(h.water.length).toBeGreaterThanOrEqual(1);
    expect(lieName(h, "water")).toBe("Crevasse");
    expect(lieName(h, "fairway")).toBe("Ice");
    expect(reach("croquet", "fairway", h)).toBeCloseTo(reach("croquet", "fairway") * ICE_RUN, -1);
    // Rough isn't ice: no further there.
    expect(reach("croquet", "rough", h)).toBe(reach("croquet", "rough"));
  });

  it("marks a fall in the share text by what it was", () => {
    const save = {
      ...freshRound(generateHole(1, { level: 0, par: 5 })),
      log: [
        {
          item: "driver" as const,
          from: { x: 0, y: 0 },
          to: { x: 0, y: 0 },
          outcome: "water" as const,
        },
      ],
    };
    expect(shareText(1, 5, save, "sky")).toContain("🏌️☁️");
    expect(shareText(1, 5, save, "street")).toContain("🏌️🏙️");
    expect(shareText(1, 5, save, "crevasse")).toContain("🏌️🧊");
    expect(shareText(1, 5, save)).toContain("🏌️💦");
  });
});
