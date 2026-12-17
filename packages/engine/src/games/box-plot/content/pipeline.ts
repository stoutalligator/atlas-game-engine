import type { GamesDb } from "../../../db/client.js";
import { firstPlannableDay, stable } from "../../../db/content.js";
import type { Prisma } from "../../../db/generated/client.js";
import type { ColorPicture as BoxPlotPicture } from "../library.js";
import { BOX_PLOT_SCHEDULE_DAYS, planBoxPlotSchedule } from "../schedule.js";
import { boxPlotCandidates } from "../variants.js";
import { BOX_PLOT_LIBRARY_REVIEWER } from "./constants.js";
import { boxPlotHistory, boxPlotPool } from "./rules.js";
import type { BoxPlotSourceInput } from "./sourceFiles.js";

// The Box Plot content pipeline, run by packages/engine/scripts/box-plot/*.ts against the develop
// database, with a `db` the caller passes in:
//
//   1. sync     — the engine library and content/box-plot/sources/*.json
//   2. generate — every board each source makes (square, carved silhouette, drawn shape), validated by
//                 the engine. Library squares were already the daily game, so they arrive approved; every
//                 new shape is a draft for review.
//   3. review   — an admin approves/rejects drafts
//   4. schedule — keep 14 days planned (from the day after tomorrow) from approved boards, to the weekly
//                 shape in the engine
//   5. alert    — tell the host when a weekday's reserve runs thin (alerts.ts); the host sends the email
//
// Today and tomorrow (UTC) are never planned or freed: they may already be someone's puzzle. Unplanned
// days play the built-in library.

const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
const json = (v: unknown) => v as Prisma.InputJsonValue;

/**
 * Removes boards nobody can have played yet (only scheduled after tomorrow):
 * their days are freed for the schedule step. Returns the days freed.
 */
async function dropUnplayed(db: GamesDb, ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  const { count } = await db.boxPlotSchedule.deleteMany({ where: { variantId: { in: ids } } });
  await db.boxPlotVariant.deleteMany({ where: { id: { in: ids } } });
  return count;
}

/** Waiting boards of these sources: drafts, or approved ones not on any day up to tomorrow. */
const waitingWhere = (sourceIds: string[]): Prisma.BoxPlotVariantWhereInput => ({
  sourceId: { in: sourceIds },
  status: { in: ["draft", "approved"] },
  schedule: { every: { puzzleDate: { gt: tomorrow() } } },
});

export interface BoxPlotSyncResult {
  created: string[];
  updated: string[];
  removed: string[];
  deleted: string[];
  warnings: string[];
}

/**
 * Upserts sources. A changed picture drops its waiting boards (generation
 * makes fresh ones); sources gone from the library or the files leave the
 * bank: deleted if never played, otherwise kept as "removed" for history.
 * `fileIds` null (the folder couldn't be read) removes no drawn source.
 */
export async function syncBoxPlotSources(
  db: GamesDb,
  sources: BoxPlotSourceInput[],
  fileIds: Set<string> | null,
): Promise<BoxPlotSyncResult> {
  const out: BoxPlotSyncResult = {
    created: [],
    updated: [],
    removed: [],
    deleted: [],
    warnings: [],
  };
  const existing = new Map((await db.boxPlotSource.findMany()).map((r) => [r.id, r]));
  for (const s of sources) {
    const data = {
      origin: s.origin,
      name: s.picture.name,
      picture: json(s.picture),
      provenance: s.provenance ? json(s.provenance) : undefined,
      status: "active",
    };
    const row = existing.get(s.id);
    if (!row) {
      await db.boxPlotSource.create({ data: { id: s.id, ...data } });
      out.created.push(s.id);
      continue;
    }
    const pictureChanged = stable(row.picture) !== stable(s.picture);
    if (
      !pictureChanged &&
      row.status === "active" &&
      stable(row.provenance) === stable(s.provenance)
    )
      continue;
    await db.boxPlotSource.update({ where: { id: s.id }, data });
    out.updated.push(s.id);
    if (pictureChanged) {
      const stale = (
        await db.boxPlotVariant.findMany({ where: waitingWhere([s.id]), select: { id: true } })
      ).map((v) => v.id);
      const freed = await dropUnplayed(db, stale);
      if (stale.length)
        out.warnings.push(
          `${s.id}: picture changed; ${stale.length} waiting board(s) remade${freed ? `, ${freed} day(s) to refill` : ""}`,
        );
    }
  }
  const keep = new Set(sources.map((s) => s.id));
  for (const row of existing.values()) {
    if (keep.has(row.id)) continue;
    // An unreadable folder or an invalid file never removes a drawn source.
    if (row.origin === "file" && (!fileIds || fileIds.has(row.id))) continue;
    const variants = await db.boxPlotVariant.findMany({
      where: { sourceId: row.id },
      select: { id: true },
    });
    const ids = variants.map((v) => v.id);
    await db.boxPlotSchedule.deleteMany({
      where: { variantId: { in: ids }, puzzleDate: { gt: tomorrow() } },
    });
    const played = new Set(
      (
        await db.boxPlotSchedule.findMany({
          where: { variantId: { in: ids } },
          select: { variantId: true },
        })
      ).map((r) => r.variantId),
    );
    if (!played.size) {
      await db.boxPlotSource.delete({ where: { id: row.id } });
      out.deleted.push(row.id);
      continue;
    }
    await db.boxPlotVariant.deleteMany({ where: { sourceId: row.id, id: { notIn: [...played] } } });
    await db.boxPlotVariant.updateMany({
      where: { id: { in: [...played] } },
      data: { status: "retired" },
    });
    if (row.status !== "removed") {
      await db.boxPlotSource.update({ where: { id: row.id }, data: { status: "removed" } });
      out.removed.push(row.id);
    }
  }
  return out;
}

export interface BoxPlotGenerateResult {
  drafts: string[];
  /** Library squares added straight to the approved bank. */
  libraryApproved: number;
  /** Waiting boards dropped because the engine no longer makes them (rules tightened). */
  dropped: string[];
  /** Sources that make no board at all. */
  noBoards: string[];
}

/**
 * Makes every board each active source gives that isn't in the bank yet.
 * Rejected boards are never remade (same id). Waiting boards the engine no
 * longer makes, or makes differently, are dropped first.
 */
export async function generateBoxPlotBoards(db: GamesDb): Promise<BoxPlotGenerateResult> {
  const out: BoxPlotGenerateResult = { drafts: [], libraryApproved: 0, dropped: [], noBoards: [] };
  const rows = await db.boxPlotSource.findMany({
    where: { status: "active" },
    include: { variants: { select: { id: true, status: true, picture: true } } },
  });
  const waiting = new Set(
    (
      await db.boxPlotVariant.findMany({
        where: waitingWhere(rows.map((r) => r.id)),
        select: { id: true },
      })
    ).map((v) => v.id),
  );
  const now = new Date();
  for (const row of rows) {
    const { candidates } = boxPlotCandidates(row.picture as unknown as BoxPlotPicture);
    if (!candidates.length) out.noBoards.push(row.id);
    const made = new Map(candidates.map((c) => [`${row.id}~${c.key}`, c]));
    const stale = row.variants
      .filter((v) => waiting.has(v.id))
      .filter((v) => {
        const c = made.get(v.id);
        return !c || stable(c.picture) !== stable(v.picture);
      })
      .map((v) => v.id);
    if (stale.length) {
      await dropUnplayed(db, stale);
      out.dropped.push(...stale);
    }
    const have = new Set(row.variants.filter((v) => !stale.includes(v.id)).map((v) => v.id));
    for (const [id, c] of made) {
      if (have.has(id)) continue;
      const preApproved = row.origin === "library" && c.key === "square";
      await db.boxPlotVariant.create({
        data: {
          id,
          sourceId: row.id,
          key: c.key,
          kind: c.kind,
          difficulty: c.difficulty,
          effort: c.effort,
          size: Math.max(c.metrics.width, c.metrics.height),
          picture: json(c.picture),
          metrics: json(c.metrics),
          status: preApproved ? "approved" : "draft",
          ...(preApproved
            ? { approvedAt: now, reviewedAt: now, reviewedBy: BOX_PLOT_LIBRARY_REVIEWER }
            : {}),
        },
      });
      if (preApproved) out.libraryApproved++;
      else out.drafts.push(id);
    }
  }
  return out;
}

export interface BoxPlotScheduleResult {
  added: Array<{ date: string; variantId: string }>;
  warnings: string[];
  through: string | null;
}

/** Plans any unplanned days from the day after tomorrow (or a later `start`). Planned days never change. */
export async function scheduleBoxPlots(
  db: GamesDb,
  opts: { days?: number; start?: string } = {},
): Promise<BoxPlotScheduleResult> {
  const first = firstPlannableDay();
  const start = opts.start && opts.start > first ? opts.start : first;
  const [pool, { history, sourceOf }] = await Promise.all([boxPlotPool(db), boxPlotHistory(db)]);
  // A weekday with nothing that fits (e.g. no shaped board approved yet) stays open, so
  // boards approved later can take it; only the first plannable day, the last chance
  // to plan it, takes the nearest substitute. Days left open play the built-in library.
  const strict = planBoxPlotSchedule(pool, {
    start,
    days: opts.days ?? BOX_PLOT_SCHEDULE_DAYS,
    history,
    sourceOf,
    fallback: false,
  });
  const plan =
    start === first
      ? planBoxPlotSchedule(pool, { start, days: 1, history: strict.schedule, sourceOf })
      : strict;
  const warnings = [
    ...strict.warnings.filter((w) => !(start === first && w.startsWith(first))),
    ...(plan === strict ? [] : plan.warnings),
  ];
  const addedDates = [...new Set([...strict.added, ...(plan === strict ? [] : plan.added)])].sort();
  const added = addedDates.map((date) => ({ date, variantId: plan.schedule[date] }));
  if (added.length)
    await db.boxPlotSchedule.createMany({
      data: added.map((a) => ({ puzzleDate: a.date, variantId: a.variantId })),
      skipDuplicates: true,
    });
  const dates = Object.keys(plan.schedule).sort();
  return { added, warnings, through: dates[dates.length - 1] ?? null };
}
