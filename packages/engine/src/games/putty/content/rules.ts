// Putty content rules and reads that need no write access: statuses, rejection reasons,
// bug categories, date helpers, the schedule the game reads, and the review status panel.
// Moved from the study site's src/lib/putty.ts and puttyBugCategories.ts.

import type { GamesDb } from "../../../db/client.js";
import { holesOn } from "../day.js";
import { PUTTY_SCHEDULE_DAYS, type PuttyHoleSummary, parsePuttyHoleId } from "../schedule.js";

// Putty content lives in the database. The engine makes a hole from a date and a variant
// number, so a PuttyHole row is a suggestion (that date's variant, with the bot's check), an
// admin plays it and approves or rejects it, and PuttySchedule says which hole runs on each
// date. Dates without a row play variant 0, so the game never depends on the schedule.
// From `THREE_HOLES_EPOCH` a date has three holes (the engine's slots): its own, and the
// two beside it, each suggested and reviewed the same way.

export {
  PUTTY_BUG_CATEGORIES,
  PUTTY_HOLE_STATUSES,
  PUTTY_REJECT_REASONS,
  isPuttyBugCategory,
  isPuttyRejectReason,
} from "./constants.js";
export type { PuttyBugCategory, PuttyRejectReason } from "./constants.js";

export { addDays, firstPlannableDay, utcToday } from "../../../db/content.js";
import { addDays, firstPlannableDay, utcToday } from "../../../db/content.js";

/** A PuttyHole row's summary, as the engine made it. */
export const holeSummary = (summary: unknown) => summary as PuttyHoleSummary;

/**
 * The scheduled holes a player could need right now, as the game's `packs`
 * (`{ date, variant }`, and `sides` once the day's other two holes are planned). Puzzle dates are the player's local date, so this
 * covers UTC yesterday to tomorrow (and `daysBack` more for replays). Days without
 * a row aren't listed: the game plays variant 0.
 *
 * This is the read a host such as the study site makes through the engine, so it
 * needs only a `db` and never the Prisma schema.
 */
export async function puttyDaysFor(
  db: GamesDb,
  now = new Date(),
  daysBack = 1,
): Promise<{ date: string; variant: number; sides?: (number | null)[] }[]> {
  const today = now.toISOString().slice(0, 10);
  try {
    const rows = await db.puttySchedule.findMany({
      where: { puzzleDate: { gte: addDays(today, -daysBack), lte: addDays(today, 1) } },
      select: { puzzleDate: true, variant: true, secondId: true, thirdId: true },
    });
    const side = (id: string | null) => (id && parsePuttyHoleId(id)?.variant) || null;
    return rows.map((r) => ({
      date: r.puzzleDate,
      variant: r.variant,
      ...((r.secondId || r.thirdId) && { sides: [side(r.secondId), side(r.thirdId)] }),
    }));
  } catch (err) {
    console.error("[putty] schedule unavailable, variant 0 plays", err);
    return []; // tables not migrated yet
  }
}

export interface PuttyStatus {
  /** Days from the first plannable day (today + 2) planned without a gap, every hole of them. */
  daysAhead: number;
  scheduledThrough: string | null;
  /** Planned days still to come that nobody reviewed (the last-chance pick). */
  unreviewedAhead: number;
  pending: number;
  approved: number;
  rejected: number;
  openReports: number;
}

/** Review state, for the admin panel, header warnings and alerts. */
export async function puttyStatus(db: GamesDb, today = utcToday()): Promise<PuttyStatus> {
  const [planned, pending, approved, rejected, openReports] = await Promise.all([
    db.puttySchedule.findMany({
      where: { puzzleDate: { gte: today } },
      select: { puzzleDate: true, unreviewed: true, secondId: true, thirdId: true },
    }),
    db.puttyHole.count({ where: { status: "draft", puzzleDate: { gte: today } } }),
    db.puttyHole.count({ where: { status: "approved", puzzleDate: { gte: today } } }),
    db.puttyHole.count({ where: { status: "rejected" } }),
    db.puttyHoleReport.count({ where: { status: "open" } }),
  ]);
  const dates = new Set(
    planned
      .filter((p) => holesOn(p.puzzleDate) === 1 || (p.secondId && p.thirdId))
      .map((p) => p.puzzleDate),
  );
  const first = firstPlannableDay(today);
  let daysAhead = 0;
  while (dates.has(addDays(first, daysAhead))) daysAhead++;
  const sorted = [...dates].sort();
  return {
    daysAhead,
    scheduledThrough: sorted[sorted.length - 1] ?? null,
    unreviewedAhead: planned.filter((p) => p.unreviewed).length,
    pending,
    approved,
    rejected,
    openReports,
  };
}

/** Should the pipeline alert the admins? A short schedule, or open bug reports (holes are approved without them). */
export function puttyNeedsAttention(s: PuttyStatus): boolean {
  return s.openReports > 0 || s.daysAhead < PUTTY_SCHEDULE_DAYS / 3;
}
