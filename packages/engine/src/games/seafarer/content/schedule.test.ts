import { describe, expect, it } from "vitest";

import { SEAFARER_SEASONS, liveChallenge, seasonPack } from "./schedule.js";

describe("Seafarer calendar", () => {
  it("the latest live challenge is the day of the month, within the pack", () => {
    expect(liveChallenge("2026-11-01", 30)).toBe(1);
    expect(liveChallenge("2026-11-20", 30)).toBe(20);
    expect(liveChallenge("2026-12-31", 31)).toBe(31);
    // A 30-challenge pack never offers more than 30, even on the 31st.
    expect(liveChallenge("2026-10-31", 30)).toBe(30);
  });

  it("every scheduled month names a real pack", () => {
    for (const [month, id] of Object.entries(SEAFARER_SEASONS)) {
      expect(seasonPack(`${month}-15`)?.id).toBe(id);
    }
    expect(seasonPack("2026-10-15")).toBeNull();
  });
});
