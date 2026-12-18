import type { GamesDb } from "../../../db/client.js";
import { parseWordWebQueue } from "../schema.js";
import type { WordWebQueue, WordWebRecord } from "../types.js";

/**
 * Word Web's validated queue, kept in the games schema (WordWebDay, WordWebEvergreen) so refilling it
 * needs no release. Reading validates every record: a bad day is dropped (and listed in `errors`) so
 * the rest still serves, and serving falls back to an evergreen, then the built-in fixture.
 */
export async function loadWordWebQueue(
  db: GamesDb,
): Promise<{ queue: WordWebQueue; errors: string[] }> {
  const [days, evergreen] = await Promise.all([
    db.wordWebDay.findMany({ orderBy: { puzzleDate: "asc" } }),
    db.wordWebEvergreen.findMany({ orderBy: { id: "asc" } }),
  ]);
  return parseWordWebQueue({
    days: Object.fromEntries(days.map((d) => [d.puzzleDate, d.record])),
    evergreen: evergreen.map((e) => e.record),
  });
}

/**
 * Adds the days and evergreen puzzles in `queue` that the database doesn't have yet. A date that
 * already has a puzzle is never changed (a date is never reassigned), so this is safe to rerun.
 */
export async function saveWordWebQueue(
  db: GamesDb,
  queue: WordWebQueue,
): Promise<{ daysAdded: number; evergreenAdded: number }> {
  const asJson = (r: WordWebRecord) => JSON.parse(JSON.stringify(r));
  const days = await db.wordWebDay.createMany({
    data: Object.entries(queue.days).map(([puzzleDate, r]) => ({ puzzleDate, record: asJson(r) })),
    skipDuplicates: true,
  });
  const evergreen = await db.wordWebEvergreen.createMany({
    data: queue.evergreen.map((r) => ({ id: r.puzzle.id, record: asJson(r) })),
    skipDuplicates: true,
  });
  return { daysAdded: days.count, evergreenAdded: evergreen.count };
}
