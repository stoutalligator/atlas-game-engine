// Putty content rules and reads that need no write access: statuses, rejection reasons,
// bug categories, date helpers, the schedule the game reads, and the review status panel.
// Moved from the study site's src/lib/putty.ts and puttyBugCategories.ts.

import type { GamesDb } from "../../../db/client.js";
import { PUTTY_SCHEDULE_DAYS, type PuttyHoleSummary } from "../schedule.js";

// Putty content lives in the database. The engine makes a hole from a date and a variant
// number, so a PuttyHole row is a suggestion (that date's variant, with the bot's check), an
// admin plays it and approves or rejects it, and PuttySchedule says which hole runs on each
// date. Dates without a row play variant 0, so the game never depends on the schedule.

export const PUTTY_HOLE_STATUSES = ["draft", "approved", "rejected", "retired"] as const;

/** Rejection reasons offered in the review queue. They steer the next suggestions. */
export const PUTTY_REJECT_REASONS = [
  { key: "too_easy", label: "Too easy" },
  { key: "too_hard", label: "Too hard" },
  { key: "unfair", label: "Unfair luck (bounces, hidden hazards)" },
  { key: "boring", label: "Boring layout" },
  { key: "looks_wrong", label: "Looks wrong" },
  { key: "too_similar", label: "Too similar to a recent hole" },
  { key: "bug", label: "Bug (see report)" },
  { key: "other", label: "Other" },
] as const;
export type PuttyRejectReason = (typeof PUTTY_REJECT_REASONS)[number]["key"];
export const isPuttyRejectReason = (v: string): v is PuttyRejectReason =>
  PUTTY_REJECT_REASONS.some((r) => r.key === v);

/** Bug report categories. */
export const PUTTY_BUG_CATEGORIES = [
  { key: "physics", label: "Physics (a shot did something impossible)" },
  { key: "controls", label: "Controls (a gesture didn't do what I meant)" },
  { key: "visuals", label: "Visuals (drawing, camera, map)" },
  { key: "layout", label: "Layout (tee, pin, hazards, out of bounds)" },
  { key: "difficulty", label: "Difficulty (par feels wrong)" },
  { key: "other", label: "Other" },
] as const;
export type PuttyBugCategory = (typeof PUTTY_BUG_CATEGORIES)[number]["key"];
export const isPuttyBugCategory = (v: string): v is PuttyBugCategory =>
  PUTTY_BUG_CATEGORIES.some((c) => c.key === v);

export const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const utcToday = () => new Date().toISOString().slice(0, 10);
/** The first day the pipeline may plan: today and tomorrow (UTC) may already be someone's hole. */
export const firstPlannableDay = (today = utcToday()) => addDays(today, 2);

/** A PuttyHole row's summary, as the engine made it. */
export const holeSummary = (summary: unknown) => summary as PuttyHoleSummary;

/**
 * The scheduled holes a player could need right now, as the game's `packs`
 * (`{ date, variant }`). Puzzle dates are the player's local date, so this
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
): Promise<{ date: string; variant: number }[]> {
  const today = now.toISOString().slice(0, 10);
  try {
    const rows = await db.puttySchedule.findMany({
      where: { puzzleDate: { gte: addDays(today, -daysBack), lte: addDays(today, 1) } },
      select: { puzzleDate: true, variant: true },
    });
    return rows.map((r) => ({ date: r.puzzleDate, variant: r.variant }));
  } catch (err) {
    console.error("[putty] schedule unavailable, variant 0 plays", err);
    return []; // tables not migrated yet
  }
}

export interface PuttyStatus {
  /** Days from the first plannable day (today + 2) planned without a gap. */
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
      select: { puzzleDate: true, unreviewed: true },
    }),
    db.puttyHole.count({ where: { status: "draft", puzzleDate: { gte: today } } }),
    db.puttyHole.count({ where: { status: "approved", puzzleDate: { gte: today } } }),
    db.puttyHole.count({ where: { status: "rejected" } }),
    db.puttyHoleReport.count({ where: { status: "open" } }),
  ]);
  const dates = new Set(planned.map((p) => p.puzzleDate));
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

/** Should the pipeline alert the admins? Holes waiting, a short schedule, or open bug reports. */
export function puttyNeedsAttention(s: PuttyStatus): boolean {
  return s.pending > 0 || s.openReports > 0 || s.daysAhead < PUTTY_SCHEDULE_DAYS / 3;
}
