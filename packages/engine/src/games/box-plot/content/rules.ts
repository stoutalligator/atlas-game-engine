import type { GamesDb } from "../../../db/client.js";
import { addDays, firstPlannableDay, utcToday } from "../../../db/content.js";
import type { ColorPicture as BoxPlotPicture } from "../library.js";
import {
  BOX_PLOT_SCHEDULE_DAYS,
  type BoxPlotInventoryLevel,
  type BoxPlotPoolItem,
  type BoxPlotScheduledDay,
  boxPlotInventoryLevel,
  boxPlotReserveByWeekday,
} from "../schedule.js";
import type { BoxPlotDifficulty, BoxPlotKind } from "../variants.js";

export { addDays, firstPlannableDay, utcToday } from "../../../db/content.js";
export {
  BOX_PLOT_LIBRARY_REVIEWER,
  BOX_PLOT_REJECT_REASONS,
  type BoxPlotRejectReason,
  isBoxPlotRejectReason,
} from "./constants.js";

// Box Plot content lives in the database: a BoxPlotSource is one picture, a BoxPlotVariant is a board
// made from it (the square, a carved silhouette, or a drawn shape) and BoxPlotSchedule says which
// approved board runs on each date. Days without a row play the engine's built-in library, so the
// game never depends on the schedule.

/** Approved boards as the scheduler sees them. */
export async function boxPlotPool(db: GamesDb): Promise<BoxPlotPoolItem[]> {
  const rows = await db.boxPlotVariant.findMany({
    where: { status: "approved" },
    select: {
      id: true,
      sourceId: true,
      kind: true,
      size: true,
      difficulty: true,
      effort: true,
      metrics: true,
      approvedAt: true,
      createdAt: true,
    },
  });
  return rows.map((r) => ({
    id: r.id,
    sourceId: r.sourceId,
    kind: r.kind as BoxPlotKind,
    size: r.size,
    difficulty: r.difficulty as BoxPlotDifficulty,
    effort: r.effort,
    approvedAt: (r.approvedAt ?? r.createdAt).toISOString(),
    zeroCorner: ((r.metrics as { zeroCorners?: number } | null)?.zeroCorners ?? 0) > 0,
  }));
}

/** Every scheduled day (past and future), and each scheduled board's source. */
export async function boxPlotHistory(db: GamesDb) {
  const rows = await db.boxPlotSchedule.findMany({
    select: { puzzleDate: true, variantId: true, variant: { select: { sourceId: true } } },
  });
  const history: Record<string, string> = {};
  const sourceOf: Record<string, string> = {};
  for (const r of rows) {
    history[r.puzzleDate] = r.variantId;
    sourceOf[r.variantId] = r.variant.sourceId;
  }
  return { history, sourceOf };
}

/**
 * The scheduled boards a player could need right now, as the game's `packs`.
 * Puzzle dates are the player's local date, so this covers UTC yesterday to
 * tomorrow (and `daysBack` more for Games Premium replays). Days without a
 * row aren't listed: the game plays the built-in library's picture then.
 */
export async function boxPlotDaysFor(
  db: GamesDb,
  now = new Date(),
  daysBack = 1,
): Promise<BoxPlotScheduledDay[]> {
  const today = now.toISOString().slice(0, 10);
  try {
    const rows = await db.boxPlotSchedule.findMany({
      where: { puzzleDate: { gte: addDays(today, -daysBack), lte: addDays(today, 1) } },
      select: { puzzleDate: true, variant: { select: { picture: true } } },
    });
    return rows.map((r) => ({
      date: r.puzzleDate,
      picture: r.variant.picture as unknown as BoxPlotPicture,
    }));
  } catch (err) {
    console.error("[box-plot] schedule unavailable, the library plays", err);
    return []; // tables not migrated yet
  }
}

export interface BoxPlotStatus {
  /** Approved, never scheduled. */
  reserve: number;
  /** Approved, unused boards that fit each weekday (0 = Sunday). */
  reserveByWeekday: Record<number, number>;
  reserveByKind: Record<BoxPlotKind, number>;
  level: BoxPlotInventoryLevel;
  /** Days from the first plannable day (today + 2) planned without a gap. */
  daysAhead: number;
  scheduled: number;
  scheduledThrough: string | null;
  pending: number;
  rejected: number;
  sources: { library: number; drawn: number; removed: number };
}

/** Inventory and review state, for the admin panel, header warnings and alerts. */
export async function boxPlotStatus(db: GamesDb, today = utcToday()): Promise<BoxPlotStatus> {
  const [pool, used, planned, pending, rejected, library, drawn, removed] = await Promise.all([
    boxPlotPool(db),
    db.boxPlotSchedule.findMany({ select: { variantId: true }, distinct: ["variantId"] }),
    db.boxPlotSchedule.findMany({
      where: { puzzleDate: { gte: today } },
      select: { puzzleDate: true },
    }),
    db.boxPlotVariant.count({ where: { status: "draft" } }),
    db.boxPlotVariant.count({ where: { status: "rejected" } }),
    db.boxPlotSource.count({ where: { status: "active", origin: "library" } }),
    db.boxPlotSource.count({ where: { status: "active", origin: "file" } }),
    db.boxPlotSource.count({ where: { status: "removed" } }),
  ]);
  const usedIds = new Set(used.map((u) => u.variantId));
  const unused = pool.filter((v) => !usedIds.has(v.id));
  const reserveByKind: Record<BoxPlotKind, number> = { square: 0, silhouette: 0, panels: 0 };
  for (const v of unused) reserveByKind[v.kind]++;
  const reserveByWeekday = boxPlotReserveByWeekday(pool, usedIds);
  const dates = new Set(planned.map((p) => p.puzzleDate));
  const first = firstPlannableDay(today);
  let daysAhead = 0;
  while (dates.has(addDays(first, daysAhead))) daysAhead++;
  const sorted = [...dates].sort();
  return {
    reserve: unused.length,
    reserveByWeekday,
    reserveByKind,
    level: boxPlotInventoryLevel(reserveByWeekday),
    daysAhead,
    scheduled: dates.size,
    scheduledThrough: sorted[sorted.length - 1] ?? null,
    pending,
    rejected,
    sources: { library, drawn, removed },
  };
}

/** Should the pipeline email admins? A thin weekday or a schedule under two weeks. */
export function boxPlotNeedsAttention(s: BoxPlotStatus): boolean {
  return s.level === "warning" || s.level === "critical" || s.daysAhead < BOX_PLOT_SCHEDULE_DAYS;
}
