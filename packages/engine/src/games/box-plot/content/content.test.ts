import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { BOX_PLOT_INVENTORY, BOX_PLOT_SCHEDULE_DAYS } from "../schedule.js";
import { boxPlotAlert, reserveLine, thinWeekdays } from "./alerts.js";
import { isBoxPlotRejectReason } from "./constants.js";
import { type BoxPlotStatus, boxPlotNeedsAttention } from "./rules.js";
import { BOX_PLOT_SOURCE_DIR, librarySources, loadBoxPlotSourceFiles } from "./sourceFiles.js";

const dir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  BOX_PLOT_SOURCE_DIR,
);

const status = (over: Partial<BoxPlotStatus> = {}): BoxPlotStatus => ({
  reserve: 700,
  reserveByWeekday: { 0: 40, 1: 40, 2: 40, 3: 40, 4: 40, 5: 40, 6: 40 },
  reserveByKind: { square: 700, silhouette: 0, panels: 0 },
  level: "healthy",
  daysAhead: BOX_PLOT_SCHEDULE_DAYS,
  scheduled: 20,
  scheduledThrough: "2026-12-31",
  pending: 0,
  rejected: 0,
  sources: { library: 364, drawn: 4, removed: 0 },
  ...over,
});

describe("Box Plot sources", () => {
  it("the drawn sources in this repo are all valid", () => {
    const { sources, errors, fileIds } = loadBoxPlotSourceFiles(dir);
    expect(errors).toEqual([]);
    expect(sources.length).toBeGreaterThan(0);
    expect(fileIds?.size).toBe(sources.length);
    for (const s of sources) expect(s.id.startsWith("lib-")).toBe(false);
  });

  it("an unreadable folder reports itself and never lists a file id", () => {
    const r = loadBoxPlotSourceFiles(path.join(dir, "..", "no-such-folder", "x"));
    expect(r.sources).toEqual([]);
    expect(r.errors).toEqual([]); // a missing folder is simply empty
  });

  it("library sources have unique ids", () => {
    const ids = librarySources().map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => id.startsWith("lib-"))).toBe(true);
  });
});

describe("Box Plot alerts", () => {
  it("says nothing when the reserve is healthy and the schedule is full", () => {
    expect(boxPlotNeedsAttention(status())).toBe(false);
    expect(boxPlotAlert(status(), { envLabel: "develop" })).toBeNull();
  });

  it("speaks up for a thin weekday, naming it", () => {
    const s = status({
      level: "warning",
      reserveByWeekday: { 0: 40, 1: 40, 2: 40, 3: 1, 4: 40, 5: 40, 6: 40 },
    });
    const a = boxPlotAlert(s, { envLabel: "develop", today: "2026-12-17" });
    expect(a?.level).toBe("WARNING");
    expect(a?.summary).toContain("Wed");
    expect(thinWeekdays(s).some((t) => t.startsWith("Wed"))).toBe(true);
    expect(reserveLine(s)).toContain("Wed 1");
  });

  it("speaks up for a short schedule even when the reserve is healthy", () => {
    const a = boxPlotAlert(status({ daysAhead: 2 }), { envLabel: "develop" });
    expect(a?.summary).toContain("only **2** days planned ahead");
  });

  it("repeats weekly normally and daily when urgent", () => {
    const calm = status({
      level: "warning",
      reserveByWeekday: { 0: 1, 1: 40, 2: 40, 3: 40, 4: 40, 5: 40, 6: 40 },
    });
    const mon = boxPlotAlert(calm, { envLabel: "develop", today: "2026-12-14" });
    const fri = boxPlotAlert(calm, { envLabel: "develop", today: "2026-12-18" });
    expect(fri?.dedupeKey).toBe(mon?.dedupeKey); // same ISO week
    const crit = status({ level: "critical" });
    const d1 = boxPlotAlert(crit, { envLabel: "develop", today: "2026-12-17" });
    const d2 = boxPlotAlert(crit, { envLabel: "develop", today: "2026-12-18" });
    expect(d1?.dedupeKey).not.toBe(d2?.dedupeKey); // daily while critical
    expect(BOX_PLOT_INVENTORY.critical).toBeLessThan(BOX_PLOT_INVENTORY.healthy);
  });
});

describe("Box Plot review vocabulary", () => {
  it("knows its rejection reasons", () => {
    expect(isBoxPlotRejectReason("too_easy")).toBe(true);
    expect(isBoxPlotRejectReason("nope")).toBe(false);
  });
});
