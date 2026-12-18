// Calendar and comparison helpers shared by every game's content pipeline. Days are "YYYY-MM-DD"
// strings and the arithmetic runs on UTC midnights, so daylight saving never shifts a day.

export const DAY_MS = 86_400_000;

/** Today in UTC, as "YYYY-MM-DD". */
export const utcToday = () => new Date().toISOString().slice(0, 10);

/** The day `n` days after `day` (before it when negative). */
export const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** The first day a pipeline may plan: today and tomorrow (UTC) may already be someone's puzzle. */
export const firstPlannableDay = (today = utcToday()) => addDays(today, 2);

/** The ISO week of a day, "2026-W51", for alerts that repeat at most weekly. */
export function isoWeek(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week =
    1 +
    Math.round(
      ((d.getTime() - firstThursday.getTime()) / DAY_MS -
        3 +
        ((firstThursday.getUTCDay() + 6) % 7)) /
        7,
    );
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** JSON with sorted keys, so a jsonb round trip (which reorders keys) compares equal. */
export function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v as object)
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v);
}

/** Puzzle dates are the player's local date, so allow ±1 day around UTC today. */
export function isPlayableDate(date: string, now = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const t = Date.parse(`${date}T00:00:00Z`);
  const today = Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
  return Math.abs(t - today) <= 86_400_000;
}
