import { addDays } from "./content.js";

// Pure helpers behind the timed-game leaderboards (leaderboards.ts): shared
// places for equal times, the stats row, and the tags a finish earns (shown in
// the game's "Cleared" panel; dailyGamePlays.ts).

/** The viewer's record on a timed game, for the stats row under the board. */
export interface PlayerStats {
  plays: number;
  /** Fastest finish, seconds. */
  bestSec: number | null;
  /** Consecutive days finished, ending today (or yesterday, if today isn't done yet). */
  streak: number;
  maxStreak: number;
}

/** Consecutive days in `dates` ending on `end` (0 if `end` isn't one of them). */
function streakEndingOn(dates: Set<string>, end: string): number {
  let n = 0;
  while (dates.has(addDays(end, -n))) n++;
  return n;
}

/** The longest run of consecutive days in `dates` (YYYY-MM-DD). */
export function longestStreak(dates: Set<string>): number {
  let best = 0;
  // Count forward from each run's first day.
  for (const d of dates) {
    if (dates.has(addDays(d, -1))) continue;
    let n = 1;
    while (dates.has(addDays(d, n))) n++;
    best = Math.max(best, n);
  }
  return best;
}

/**
 * Standard competition ranking over a list sorted best first: equal values
 * share a place and the next place skips (1, 2, 2, 4).
 */
export function competitionRanks(values: (number | null)[]): number[] {
  const ranks: number[] = [];
  values.forEach((v, i) => ranks.push(i > 0 && v === values[i - 1] ? ranks[i - 1] : i + 1));
  return ranks;
}

/** A finished play's tags, best first, for the game's "Cleared" panel. */
export function playTags(
  play: { puzzleDate: string; durationSec: number | null; hints: number | null },
  history: { puzzleDate: string; durationSec: number | null }[],
  extra: string[] = [],
  /** What the game calls its hints: Box Plot's are checks. */
  hintWord = "hints",
): string[] {
  const tags: string[] = [];
  const earlier = history.filter((h) => h.puzzleDate < play.puzzleDate && h.durationSec !== null);
  // A first-ever finish isn't a personal best: there's nothing to beat yet.
  if (
    play.durationSec !== null &&
    earlier.length > 0 &&
    play.durationSec < Math.min(...earlier.map((h) => h.durationSec as number))
  )
    tags.push("Personal best!");
  if (play.hints === 0) tags.push(`No ${hintWord}!`);
  const streak = streakEndingOn(new Set(history.map((h) => h.puzzleDate)), play.puzzleDate);
  if (streak >= 2) tags.push(`🔥 ${streak}-day streak`);
  return [...tags, ...extra];
}

/** Stats for one player from their finished plays of a game, as of `today`. */
export function playerStats(
  history: { puzzleDate: string; durationSec: number | null }[],
  today: string,
): PlayerStats {
  const dates = new Set(history.map((h) => h.puzzleDate));
  const times = history.map((h) => h.durationSec).filter((t): t is number => t !== null);
  return {
    plays: history.length,
    bestSec: times.length ? Math.min(...times) : null,
    streak: Math.max(streakEndingOn(dates, today), streakEndingOn(dates, addDays(today, -1))),
    maxStreak: longestStreak(dates),
  };
}
