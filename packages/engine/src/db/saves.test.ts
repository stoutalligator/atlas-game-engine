import { describe, expect, it } from "vitest";

import {
  DAY_SAVE_KEEP_DAYS,
  daySaveCutoff,
  daySaveCutoffFor,
  earliestCurrentDate,
  parseGameSaveKey,
} from "./saves.js";

describe("saved game keys", () => {
  it("day saves carry their date; history saves don't", () => {
    expect(parseGameSaveKey("atlas-games:v3:putty:2026-12-16")).toEqual({
      game: "putty",
      history: false,
      replays: false,
      date: "2026-12-16",
    });
    expect(parseGameSaveKey("atlas-games:v3:putty:history")).toEqual({
      game: "putty",
      history: true,
      replays: false,
      date: null,
    });
    expect(parseGameSaveKey("atlas-games:v3:putty:history:rounds")).toBeNull();
  });

  it("refuses unknown games, old key versions and non-strings", () => {
    expect(parseGameSaveKey("atlas-games:v3:nope:2026-12-16")).toBeNull();
    expect(parseGameSaveKey("atlas-games:v2:putty:2026-12-16")).toBeNull();
    expect(parseGameSaveKey(42)).toBeNull();
  });
});

describe("how long saves are kept", () => {
  it("day saves are kept for 60 days", () => {
    expect(DAY_SAVE_KEEP_DAYS).toBe(60);
    const now = new Date("2026-12-16T09:00:00Z");
    expect(daySaveCutoff(now)).toBe("2026-10-17");
    expect("2026-10-17" >= daySaveCutoff(now)).toBe(true);
    expect("2026-10-16" < daySaveCutoff(now)).toBe(true);
  });

  it("Putty keeps only a day that is still someone's today", () => {
    expect(earliestCurrentDate(new Date("2026-12-16T14:00:00Z"))).toBe("2026-12-16");
    expect(earliestCurrentDate(new Date("2026-12-16T05:00:00Z"))).toBe("2026-12-15");
    const now = new Date("2026-12-16T14:00:00Z");
    expect(daySaveCutoffFor("putty", now)).toBe("2026-12-16");
    expect(daySaveCutoffFor("box-plot", now)).toBe(daySaveCutoff(now));
  });
});
