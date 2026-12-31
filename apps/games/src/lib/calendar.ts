// Calendar days as "YYYY-MM-DD" keys, worked out at noon UTC so they never slip a day.

const at = (date: string) => new Date(`${date}T12:00:00Z`);
const key = (d: Date) => d.toISOString().slice(0, 10);

export const addDays = (date: string, days: number): string =>
  key(new Date(at(date).getTime() + days * 86_400_000));

/** The seven days ending on `today`, oldest first. */
export const weekEnding = (today: string): string[] =>
  Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));

/** "2027-01" moved by `months`. */
export function addMonths(month: string, months: number): string {
  const d = at(`${month}-01`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return key(d).slice(0, 7);
}

/** A month's days, and how many blanks come before the 1st in a Sunday-first grid. */
export function monthGrid(month: string): { lead: number; days: string[] } {
  const first = `${month}-01`;
  const days: string[] = [];
  for (let d = first; d.startsWith(month); d = addDays(d, 1)) days.push(d);
  return { lead: at(first).getUTCDay(), days };
}

export const monthLabel = (month: string): string =>
  at(`${month}-01`).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

export const weekdayShort = (date: string): string =>
  at(date).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
