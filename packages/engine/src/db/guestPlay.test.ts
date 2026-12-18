import { describe, expect, it } from "vitest";

import { guestPass, guestRoundKey, isGuestPass, practiceCutoff } from "./guestPlay.js";

describe("guest passes", () => {
  const round = guestRoundKey({ game: "doodle", date: "2026-12-10" });
  const now = new Date("2026-12-18T12:00:00Z");

  it("accepts a pass for its own round, today and the next day", () => {
    const pass = guestPass("s", round, now);
    expect(isGuestPass("s", pass, round, now)).toBe(true);
    expect(isGuestPass("s", pass, round, new Date("2026-12-19T03:00:00Z"))).toBe(true);
  });

  it("rejects another round, another secret, a stale or missing pass", () => {
    const pass = guestPass("s", round, now);
    expect(isGuestPass("s", pass, "doodle:2026-12-11", now)).toBe(false);
    expect(isGuestPass("other", pass, round, now)).toBe(false);
    expect(isGuestPass("s", pass, round, new Date("2026-12-20T00:00:00Z"))).toBe(false);
    expect(isGuestPass("s", undefined, round, now)).toBe(false);
  });

  it("serves only days that are over everywhere", () => {
    expect(practiceCutoff("doodle", now)).toBe("2026-12-17");
    expect(practiceCutoff("black-swan", now)).toBe("2026-12-16");
  });
});
