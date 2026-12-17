import type { GamesDb } from "../../../db/client.js";
import { stable, utcToday } from "../../../db/content.js";
import type { Prisma } from "../../../db/generated/client.js";
import {
  DOODLE_INVENTORY,
  DOODLE_LIMITS,
  DOODLE_SCHEDULE_DAYS,
  type DoodleMask,
  type DoodlePath,
  type DoodlePoint,
  type DoodleRect,
  type DoodleSource,
  pickDoodleVariants,
  planDoodleSchedule,
  validateDoodleVariant,
} from "../logic.js";
import { doodleLabelProblems } from "./labels.js";
import {
  type DoodleStatus,
  doodleHistory,
  doodlePool,
  doodleStatus,
  fromEngineSource,
  toEngineSource,
} from "./rules.js";

// The Doodle content pipeline, run by packages/engine/scripts/doodle/*.ts against the develop database,
// with a `db` the caller passes in:
//
//   1. sync     — load human-checked sources from content/doodle/sources/*.json
//   2. generate — cut candidate variants (drafts) when the reserve runs low
//   3. review   — an admin approves/rejects drafts
//   4. schedule — keep the next 14 days planned from approved variants
//   5. alert    — tell the host when candidates are ready or the reserve is low (alerts.ts)
//
// Nothing goes live without approval: generated variants are drafts, and only approved variants are
// scheduled.

export interface SyncResult {
  created: string[];
  updated: string[];
  /** Sources whose geometry changed: their drafts were cleared to be regenerated. */
  redrafted: string[];
  /** Sources whose geometry changed under approved variants (needs a look). */
  warnings: string[];
  /** Sources no longer in the files: taken out of the bank (deleted outright if never played). */
  removed: string[];
  deleted: string[];
}

/** Tomorrow (UTC): it may already be someone's today (time zones ahead of UTC), so it's never changed. */
const dayAfterToday = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

/**
 * Sources deleted from content/doodle/sources leave the bank. Their days after
 * tomorrow are freed for the schedule step to refill (today and tomorrow are
 * already someone's puzzle, so they stay). One that was never played is then
 * deleted with its variants (nothing refers to it, and it costs storage); one
 * with played days keeps its row and those days' variants for the history, and
 * everything else of it is deleted. Removed sources are never cut or scheduled
 * again; re-adding the file brings it back.
 */
async function removeMissingSources(db: GamesDb, keep: Set<string>, out: SyncResult) {
  const after = dayAfterToday();
  const gone = await db.doodleSource.findMany({
    where: { id: { notIn: [...keep] } },
    select: { id: true, status: true, variants: { select: { id: true } } },
  });
  for (const g of gone) {
    const { count: freed } = await db.doodleSchedule.deleteMany({
      where: { puzzleDate: { gt: after }, variantId: { in: g.variants.map((v) => v.id) } },
    });
    if (freed)
      out.warnings.push(`${g.id}: removed from the files; ${freed} future day(s) freed to refill`);
    const played = (
      await db.doodleSchedule.findMany({
        where: { variantId: { in: g.variants.map((v) => v.id) } },
        select: { variantId: true },
        distinct: ["variantId"],
      })
    ).map((r) => r.variantId);
    if (played.length === 0) {
      await db.doodleSource.delete({ where: { id: g.id } }); // variants cascade
      out.deleted.push(g.id);
      continue;
    }
    await db.doodleVariant.deleteMany({ where: { sourceId: g.id, id: { notIn: played } } });
    await db.doodleVariant.updateMany({
      where: { id: { in: played } },
      data: { status: "retired" },
    });
    if (g.status !== "removed") {
      await db.doodleSource.update({ where: { id: g.id }, data: { status: "removed" } });
      out.removed.push(g.id);
    }
  }
}

/** Upserts sources from files. Changed geometry clears drafts; approved variants are kept but flagged. */
export async function syncDoodleSources(
  db: GamesDb,
  sources: DoodleSource[],
  /** Every id in the files (valid or not); sources missing from it leave the bank. Omit to remove nothing. */
  allIds?: Set<string> | null,
): Promise<SyncResult> {
  const out: SyncResult = {
    created: [],
    updated: [],
    redrafted: [],
    warnings: [],
    removed: [],
    deleted: [],
  };
  const existing = new Map(
    (await db.doodleSource.findMany({ where: { id: { in: sources.map((s) => s.id) } } })).map(
      (r) => [r.id, r],
    ),
  );
  for (const s of sources) {
    const data = fromEngineSource(s);
    const row = existing.get(s.id);
    if (!row) {
      await db.doodleSource.create({ data });
      out.created.push(s.id);
      continue;
    }
    // Families and allowed cuts live in the geometry JSON but don't change the outline.
    // Rounding to whole units (storage) doesn't count as a new outline either.
    // "Drawing changed" means the scored paths moved: cut masks are positions on
    // them. Rounding, dropped repeat points (storage compaction), new guides,
    // labels, families or cuts don't move them.
    const pathsOf = (g: unknown) => ((g ?? {}) as { paths?: DoodlePath[] }).paths ?? [];
    const geometryChanged =
      row.height !== data.height || !samePaths(pathsOf(row.geometry), pathsOf(data.geometry));
    const tagsChanged = stable(row.geometry) !== stable(data.geometry) && !geometryChanged;
    const metaChanged =
      row.type !== data.type ||
      row.category !== data.category ||
      row.title !== data.title ||
      row.prompt !== data.prompt ||
      stable(row.provenance) !== stable(data.provenance);
    if (!geometryChanged && !metaChanged && !tagsChanged) continue;
    await db.doodleSource.update({ where: { id: s.id }, data });
    out.updated.push(s.id);
    // A source that now limits its cuts retires unscheduled variants cut another way.
    if (s.cuts) {
      const variants = await db.doodleVariant.findMany({
        where: { sourceId: s.id, status: { in: ["draft", "approved"] }, schedule: { none: {} } },
        select: { id: true, mask: true },
      });
      const off = variants.filter(
        (v) => !s.cuts?.includes((v.mask as { strategy?: string }).strategy ?? ""),
      );
      if (off.length) {
        await db.doodleVariant.updateMany({
          where: { id: { in: off.map((v) => v.id) } },
          data: { status: "retired" },
        });
        out.warnings.push(
          `${s.id}: retired ${off.length} variant(s) whose cut isn't in its allowed cuts`,
        );
      }
    }
    if (geometryChanged) {
      // Masks are positions on the old drawing: drafts go, and approved cuts not
      // yet played (or only scheduled from the day after tomorrow) are retired
      // with their days freed. Generation cuts fresh drafts for the new drawing.
      const { count } = await db.doodleVariant.deleteMany({
        where: { sourceId: s.id, status: "draft", schedule: { none: {} } },
      });
      if (count) out.redrafted.push(s.id);
      const stale = (
        await db.doodleVariant.findMany({
          where: {
            sourceId: s.id,
            status: "approved",
            schedule: { every: { puzzleDate: { gt: dayAfterToday() } } },
          },
          select: { id: true },
        })
      ).map((v) => v.id);
      if (stale.length) {
        await dropUnplayedVariants(db, stale);
        out.warnings.push(
          `${s.id}: drawing changed; removed ${stale.length} unplayed approved cut(s) made for the old one (new drafts follow)`,
        );
      }
      const live = await db.doodleVariant.count({
        where: {
          sourceId: s.id,
          status: "approved",
          schedule: { some: { puzzleDate: { lte: dayAfterToday(), gte: utcToday() } } },
        },
      });
      if (live)
        out.warnings.push(
          `${s.id}: drawing changed under ${live} cut(s) scheduled for today or tomorrow; check them in the review queue`,
        );
    }
  }
  if (allIds && allIds.size > 0) await removeMissingSources(db, allIds, out);
  await removeFailingVariants(db, out);
  return out;
}

/** Distance from p to the nearest point of a polyline. */
function distToPath(p: DoodlePoint, path: DoodlePath): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = path[i - 1];
    const [bx, by] = path[i];
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(p[0] - ax - t * dx, p[1] - ay - t * dy));
  }
  return path.length === 1 ? Math.hypot(p[0] - path[0][0], p[1] - path[0][1]) : best;
}

/** Same drawing: as many paths, each within `tol` canvas units of the other (both ways). */
export function samePaths(a: DoodlePath[], b: DoodlePath[], tol = 3): boolean {
  if (a.length !== b.length) return false;
  const within = (p: DoodlePath, q: DoodlePath) => p.every((pt) => distToPath(pt, q) <= tol);
  return a.every((p, i) => within(p, b[i]) && within(b[i], p));
}

/**
 * Removes variants nobody has played (only ever scheduled from the day after
 * tomorrow on): their future days are freed for the schedule step, and their
 * ids are free for fresh cuts of the same strategy. Returns the days freed.
 */
async function dropUnplayedVariants(db: GamesDb, ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  const { count } = await db.doodleSchedule.deleteMany({ where: { variantId: { in: ids } } });
  await db.doodleVariant.deleteMany({ where: { id: { in: ids } } });
  return count;
}

/**
 * Re-checks every waiting variant (draft, approved and unscheduled, or only
 * scheduled from the day after tomorrow on) against the engine's current
 * rules, which get stricter over time (e.g. the symmetric-shape check), and
 * removes the ones that no longer pass. Their future days are freed for the
 * schedule step to refill, and their sources get fresh cuts in the generate step.
 */
async function removeFailingVariants(db: GamesDb, out: SyncResult) {
  const after = dayAfterToday();
  const rows = await db.doodleSource.findMany({
    where: { status: "active" },
    include: {
      variants: {
        where: {
          status: { in: ["draft", "approved"] },
          schedule: { every: { puzzleDate: { gt: after } } },
        },
        select: { id: true, mask: true },
      },
    },
  });
  for (const row of rows) {
    if (row.variants.length === 0) continue;
    const source = toEngineSource(row);
    const failing = row.variants
      .filter(
        (v) =>
          !validateDoodleVariant(source, (v.mask as unknown as { rects: DoodleRect[] }).rects).ok,
      )
      .map((v) => v.id);
    if (!failing.length) continue;
    const count = await dropUnplayedVariants(db, failing);
    out.warnings.push(
      `${row.id}: removed ${failing.length} unplayed variant(s) that no longer pass validation${count ? ` (${count} future day(s) to refill)` : ""}`,
    );
  }
}

export interface GenerateResult {
  skipped: string | null;
  created: Array<{ id: string; difficulty: string; visibility: number }>;
  /** Sources with no valid cut at all (worth fixing or removing). */
  noCandidates: string[];
  retired: string[];
}

/**
 * Generates draft variants when the reserve is below the healthy level (or
 * always with `force`). Picks sources that are least represented first —
 * sources with no variants yet, then categories and types the bank has fewest
 * of — and makes at most DOODLE_LIMITS.maxVariantsPerSource strong, distinct
 * cuts per source. Sources whose useful variants are all used are retired.
 */
export async function generateDoodleCandidates(
  db: GamesDb,
  opts: { force?: boolean; limit?: number; status?: DoodleStatus } = {},
): Promise<GenerateResult> {
  const status = opts.status ?? (await doodleStatus(db));
  const out: GenerateResult = { skipped: null, created: [], noCandidates: [], retired: [] };
  // A healthy reserve only skips topping up from existing sources: sources nobody
  // has cut yet (just added to content/doodle/sources) always get their drafts.
  const healthy = !opts.force && status.reserve + status.pending >= DOODLE_INVENTORY.healthy;
  // The cap only limits topping up from sources that already have variants.
  const limit = opts.limit ?? 150;
  let toppedUp = 0;
  const rows = await db.doodleSource.findMany({
    where: { status: "active" },
    include: {
      variants: {
        select: { id: true, status: true, mask: true, _count: { select: { schedule: true } } },
      },
    },
  });
  // Balance: count approved/draft variants per category and type.
  const catCount = new Map<string, number>();
  const typeCount = new Map<string, number>();
  for (const r of rows) {
    const live = r.variants.filter((v) => v.status === "approved" || v.status === "draft").length;
    catCount.set(r.category, (catCount.get(r.category) ?? 0) + live);
    typeCount.set(r.type, (typeCount.get(r.type) ?? 0) + live);
  }
  const ordered = [...rows].sort(
    (a, b) =>
      Number(a.variants.length > 0) - Number(b.variants.length > 0) ||
      (catCount.get(a.category) ?? 0) - (catCount.get(b.category) ?? 0) ||
      (typeCount.get(a.type) ?? 0) - (typeCount.get(b.type) ?? 0) ||
      a.createdAt.getTime() - b.createdAt.getTime() ||
      a.id.localeCompare(b.id),
  );

  for (const row of ordered) {
    // "New" = nothing waiting (never cut, or every waiting cut was just retired).
    const isNew = !row.variants.some(
      (v) => v.status === "draft" || (v.status === "approved" && v._count.schedule === 0),
    );
    if (!isNew && (healthy || toppedUp >= limit)) continue;
    const source = toEngineSource(row);
    // Retired cuts free their slot and don't block similar ones.
    const live = row.variants.filter((v) => v.status === "draft" || v.status === "approved");
    const room = DOODLE_LIMITS.maxVariantsPerSource - live.length;
    const picks =
      room > 0
        ? pickDoodleVariants(source, {
            existing: row.variants
              .filter((v) => v.status !== "retired")
              .map((v) => v.mask as unknown as DoodleMask),
            max: room,
          }).filter((p) => !row.variants.some((v) => v.id === p.id))
        : [];
    if (picks.length === 0) {
      if (row.variants.length === 0) out.noCandidates.push(row.id);
      // Exhausted: nothing new to cut, nothing waiting, every approved cut already used.
      const waiting = row.variants.some(
        (v) => v.status === "draft" || (v.status === "approved" && v._count.schedule === 0),
      );
      if (row.variants.length > 0 && !waiting) {
        await db.doodleSource.update({ where: { id: row.id }, data: { status: "retired" } });
        out.retired.push(row.id);
      }
      continue;
    }
    const take = isNew ? picks : picks.slice(0, limit - toppedUp);
    if (!isNew) toppedUp += take.length;
    await db.doodleVariant.createMany({
      data: take.map((v) => ({
        id: v.id,
        sourceId: v.sourceId,
        difficulty: v.difficulty,
        mask: v.mask as unknown as Prisma.InputJsonValue,
        metrics: v.metrics as unknown as Prisma.InputJsonValue,
        status: "draft",
      })),
      skipDuplicates: true,
    });
    for (const v of take)
      out.created.push({ id: v.id, difficulty: v.difficulty, visibility: v.metrics.visibility });
  }
  if (healthy && out.created.length === 0)
    out.skipped = `reserve ${status.reserve} + ${status.pending} awaiting review is healthy (≥ ${DOODLE_INVENTORY.healthy}) and every source has been cut`;
  return out;
}

export interface ScheduleResult {
  added: Array<{ date: string; variantId: string }>;
  warnings: string[];
  through: string | null;
}

/**
 * Plans any unplanned days from `start` (default today) for `days` days.
 * Planned days are never changed. An unplanned today gets the same pick the
 * game was already serving for it (the same planner, the same inputs).
 */
export async function scheduleDoodles(
  db: GamesDb,
  opts: { days?: number; start?: string } = {},
): Promise<ScheduleResult> {
  const today = utcToday();
  const start = opts.start && opts.start > today ? opts.start : today;
  const days = opts.days ?? DOODLE_SCHEDULE_DAYS;
  const [pool, { history, sourceOf, metaOf }] = await Promise.all([
    doodlePool(db),
    doodleHistory(db),
  ]);
  const plan = planDoodleSchedule(pool, { start, days, history, sourceOf, metaOf });
  const added = plan.added.map((date) => ({ date, variantId: plan.schedule[date] }));
  if (added.length)
    await db.doodleSchedule.createMany({
      data: added.map((a) => ({ puzzleDate: a.date, variantId: a.variantId })),
      skipDuplicates: true,
    });
  const dates = Object.keys(plan.schedule).sort();
  return { added, warnings: plan.warnings, through: dates[dates.length - 1] ?? null };
}

/** The alert email's template key. */

/**
 * Labels that run off the board on the days already scheduled (today onward),
 * e.g. "2026-11-20 wiki-bitcoin~…: label "-29.7" runs 32 units off the left edge".
 * Checks the source as saved in the database, which a scheduled day keeps
 * even after its file changed or was removed.
 */
export async function scheduledLabelProblems(db: GamesDb, today = utcToday()): Promise<string[]> {
  const rows = await db.doodleSchedule.findMany({
    where: { puzzleDate: { gte: today } },
    orderBy: { puzzleDate: "asc" },
    select: { puzzleDate: true, variantId: true, variant: { select: { source: true } } },
  });
  return rows.flatMap((r) =>
    doodleLabelProblems(toEngineSource(r.variant.source)).map(
      (p) => `${r.puzzleDate} ${r.variantId}: ${p}`,
    ),
  );
}
