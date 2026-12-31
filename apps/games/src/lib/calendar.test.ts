import { describe, expect, it } from "vitest";

import { addDays, addMonths, monthGrid, weekEnding, weekdayShort } from "./calendar";

describe("calendar days", () => {
  it("moves across months and years", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
    expect(addMonths("2027-01", -1)).toBe("2026-12");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
  });

  it("ends the week on today", () => {
    const week = weekEnding("2027-01-02");
    expect(week[0]).toBe("2026-12-27");
    expect(week[6]).toBe("2027-01-02");
    expect(weekdayShort(week[0])).toBe("Sun");
  });

  it("lays out a month from Sunday", () => {
    const { lead, days } = monthGrid("2026-12");
    expect(lead).toBe(2);
    expect(days).toHaveLength(31);
  });
});
