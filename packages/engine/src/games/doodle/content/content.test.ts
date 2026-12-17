import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { DOODLE_SCHEDULE_DAYS } from "../schedule.js";
import { doodleAlert } from "./alerts.js";
import { DOODLE_SUBMISSION_RETENTION_DAYS, isDoodleRejectReason } from "./constants.js";
import { doodleLabelProblems, estimateLabelWidth } from "./labels.js";
import { type DoodleStatus, doodleNeedsAttention } from "./rules.js";
import { DOODLE_SOURCE_DIR, loadDoodleSourceFiles } from "./sourceFiles.js";

const dir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  DOODLE_SOURCE_DIR,
);

const status = (over: Partial<DoodleStatus> = {}): DoodleStatus => ({
  reserve: 300,
  reserveByDifficulty: { easy: 100, medium: 100, hard: 100 },
  level: "healthy",
  daysAhead: DOODLE_SCHEDULE_DAYS,
  scheduled: 20,
  rejected: 0,
  scheduledThrough: "2026-12-31",
  pending: 0,
  sources: { active: 193, retired: 0 },
  ...over,
});

describe("Doodle source files", () => {
  const loaded = loadDoodleSourceFiles(dir);

  it("all load and validate", () => {
    expect(loaded.errors).toEqual([]);
    expect(loaded.sources.length).toBeGreaterThan(100);
  });

  it("every label fits on its board", () => {
    const bad = loaded.sources.flatMap((s) => doodleLabelProblems(s).map((p) => `${s.id}: ${p}`));
    expect(bad).toEqual([]);
  });

  it("reports a missing folder instead of throwing", () => {
    const r = loadDoodleSourceFiles(path.join(dir, "nope"));
    expect(r.errors).toHaveLength(1);
    expect(r.allIds).toBeNull();
  });
});

describe("Doodle vocabulary", () => {
  it("recognises reject reasons", () => {
    expect(isDoodleRejectReason("not-a-reason")).toBe(false);
    expect(DOODLE_SUBMISSION_RETENTION_DAYS).toBeGreaterThan(0);
  });

  it("labels widen with their text", () => {
    expect(estimateLabelWidth("Mississippi River")).toBeGreaterThan(estimateLabelWidth("Ohio"));
  });
});

describe("doodleAlert", () => {
  it("says nothing when healthy and planned", () => {
    expect(doodleNeedsAttention(status())).toBe(false);
    expect(doodleAlert(status(), { envLabel: "develop" })).toBeNull();
  });

  it("flags a critical reserve, and the key is stable for a day", () => {
    const s = status({ reserve: 10, level: "critical", daysAhead: 1 });
    const a = doodleAlert(s, { envLabel: "develop", today: "2026-12-17" });
    expect(a?.level).toBe("CRITICAL");
    expect(a?.dedupeKey).toBe(
      doodleAlert(s, { envLabel: "develop", today: "2026-12-17" })?.dedupeKey,
    );
  });

  it("mentions label problems even when stock is fine", () => {
    const a = doodleAlert(status(), { envLabel: "develop", labelProblems: ["x: label off"] });
    expect(a?.summary).toContain("x: label off");
  });
});
