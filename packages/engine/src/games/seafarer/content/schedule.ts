import { seafarerPack } from "../packs/index.js";
import type { SeafarerPack } from "../types.js";

// Seafarer's calendar. A pack runs one challenge a day, so on the Nth of the month the latest live
// challenge is N (never more than the pack has). Which pack runs in which month is release data,
// decided here with the packs themselves.

/** Which pack runs in which month (YYYY-MM). Slipping a pack is a one-line change. */
export const SEAFARER_SEASONS: Record<string, string> = {
  "2026-11": "shattered-isles",
  "2026-12": "frozen-passages",
  "2027-01": "lantern-sea",
};

/** The pack running in the month of `date` (YYYY-MM-DD), if any. */
export function seasonPack(date: string): SeafarerPack | null {
  const id = SEAFARER_SEASONS[date.slice(0, 7)];
  return id ? seafarerPack(id) : null;
}

/** The latest live challenge on `date`: the day of the month, within the pack's `total`. */
export const liveChallenge = (date: string, total: number) =>
  Math.min(total, Math.max(1, Number(date.slice(8, 10)) || 1));
