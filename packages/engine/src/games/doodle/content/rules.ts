import type { GamesDb } from "../../../db/client.js";
import { addDays, utcToday } from "../../../db/content.js";
import type { Prisma } from "../../../db/generated/client.js";
import {
  DOODLE_SCHEDULE_DAYS,
  type DoodleDifficulty,
  type DoodleInventoryLevel,
  type DoodlePoolItem,
  type DoodleSource,
  type DoodleType,
  type DoodleVariant,
  doodleInventoryLevel,
  planDoodleSchedule,
} from "../logic.js";
import { DOODLE_SUBMISSION_RETENTION_DAYS } from "./constants.js";

export { addDays, utcToday } from "../../../db/content.js";
export {
  DOODLE_REJECT_REASONS,
  DOODLE_SUBMISSION_RETENTION_DAYS,
  type DoodleRejectReason,
  isDoodleRejectReason,
} from "./constants.js";

// Doodle content lives in the database: a DoodleSource holds one canonical shape/path/series, a
// DoodleVariant is only a mask over it, and DoodleSchedule says which approved variant runs on each
// date. The pipeline writes sources and draft variants in develop; an admin approves them; content
// promotion carries them on.

type SourceRow = {
  id: string;
  type: string;
  category: string;
  title: string;
  prompt: string | null;
  height: number;
  geometry: Prisma.JsonValue;
  provenance: Prisma.JsonValue;
};
type VariantRow = {
  id: string;
  sourceId: string;
  difficulty: string;
  mask: Prisma.JsonValue;
  metrics: Prisma.JsonValue;
};

/** A source row in the engine's shape. */
export function toEngineSource(row: SourceRow): DoodleSource {
  const g = (row.geometry ?? {}) as Partial<DoodleSource>;
  return {
    id: row.id,
    type: row.type as DoodleType,
    category: row.category,
    title: row.title,
    prompt: row.prompt ?? undefined,
    height: row.height,
    paths: g.paths ?? [],
    guides: g.guides,
    labels: g.labels,
    series: g.series,
    cuts: (g as { cuts?: string[] }).cuts,
    family: (g as { family?: string[] }).family,
    provenance: row.provenance as unknown as DoodleSource["provenance"],
  };
}

/** The columns a source row stores, from an engine source (used by the pipeline). */
/** Whole canvas units: the canvas is 1000 wide and scoring tolerates 20, so decimals only cost storage. */
const intPaths = (paths: DoodleSource["paths"]) =>
  paths.map((p) => p.map(([x, y]) => [Math.round(x), Math.round(y)] as [number, number]));

export function fromEngineSource(s: DoodleSource) {
  return {
    id: s.id,
    type: s.type,
    category: s.category,
    title: s.title,
    prompt: s.prompt ?? null,
    height: s.height,
    geometry: {
      paths: intPaths(s.paths),
      ...(s.guides ? { guides: intPaths(s.guides) } : {}),
      ...(s.labels ? { labels: s.labels } : {}),
      ...(s.series ? { series: s.series } : {}),
      ...(s.cuts ? { cuts: s.cuts } : {}),
      ...(s.family ? { family: s.family } : {}),
    } as unknown as Prisma.InputJsonValue,
    provenance: s.provenance as unknown as Prisma.InputJsonValue,
  };
}

export function toEngineVariant(row: VariantRow): DoodleVariant {
  return {
    id: row.id,
    sourceId: row.sourceId,
    difficulty: row.difficulty as DoodleDifficulty,
    mask: row.mask as unknown as DoodleVariant["mask"],
    metrics: row.metrics as unknown as DoodleVariant["metrics"],
  };
}

const variantInclude = { source: true } as const;

/** A variant with its source, in the engine's shapes. */
export async function doodleVariant(
  db: GamesDb,
  id: string,
): Promise<{ source: DoodleSource; variant: DoodleVariant } | null> {
  const row = await db.doodleVariant.findUnique({ where: { id }, include: variantInclude });
  return row ? { source: toEngineSource(row.source), variant: toEngineVariant(row) } : null;
}

/** Approved variants as the scheduler sees them. */
/** Each source's families (stored in its geometry JSON), read without loading the outlines. */
async function sourceFamilies(db: GamesDb): Promise<Map<string, string[]>> {
  const rows = await db.$queryRaw<Array<{ id: string; family: unknown }>>`
    SELECT "id", "geometry"->'family' AS "family" FROM "games"."DoodleSource"`;
  return new Map(
    rows.map((r) => [
      r.id,
      Array.isArray(r.family) ? r.family.filter((f): f is string => typeof f === "string") : [],
    ]),
  );
}

export async function doodlePool(db: GamesDb): Promise<DoodlePoolItem[]> {
  const families = await sourceFamilies(db);
  const rows = await db.doodleVariant.findMany({
    where: { status: "approved" },
    select: {
      id: true,
      sourceId: true,
      difficulty: true,
      approvedAt: true,
      createdAt: true,
      source: { select: { category: true, type: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    sourceId: r.sourceId,
    difficulty: r.difficulty as DoodleDifficulty,
    category: r.source.category,
    type: r.source.type as DoodleType,
    approvedAt: (r.approvedAt ?? r.createdAt).toISOString(),
    family: families.get(r.sourceId),
  }));
}

/** Every scheduled day (past and future), with what the scheduler needs about retired variants. */
export async function doodleHistory(db: GamesDb) {
  const families = await sourceFamilies(db);
  const rows = await db.doodleSchedule.findMany({
    select: {
      puzzleDate: true,
      variantId: true,
      variant: { select: { sourceId: true, source: { select: { category: true, type: true } } } },
    },
  });
  const history: Record<string, string> = {};
  const sourceOf: Record<string, string> = {};
  const metaOf: Record<string, { category: string; type: DoodleType; family?: string[] }> = {};
  for (const r of rows) {
    history[r.puzzleDate] = r.variantId;
    sourceOf[r.variantId] = r.variant.sourceId;
    metaOf[r.variantId] = {
      category: r.variant.source.category,
      type: r.variant.source.type as DoodleType,
      family: families.get(r.variant.sourceId),
    };
  }
  return { history, sourceOf, metaOf };
}

/**
 * The variant id for a puzzle date: the schedule, or — if the day was never
 * planned (e.g. content promotion lagged) — the scheduler's pick from the
 * approved pool, worked out the same way for everyone and saved as the day's
 * schedule row so it can't change under players.
 */
const FALLBACK_MS = 10 * 60 * 1000;
const fallbackCache = new Map<string, { id: string | null; at: number }>();

export async function doodleVariantIdFor(db: GamesDb, date: string): Promise<string | null> {
  const row = await db.doodleSchedule.findUnique({ where: { puzzleDate: date } });
  if (row) return row.variantId;
  const hit = fallbackCache.get(date);
  if (hit && Date.now() - hit.at < FALLBACK_MS) return hit.id;
  const [pool, { history, sourceOf, metaOf }] = await Promise.all([
    doodlePool(db),
    doodleHistory(db),
  ]);
  const plan = planDoodleSchedule(pool, { start: date, days: 1, history, sourceOf, metaOf });
  // With nothing fresh left, replay the least recently used approved variant rather than show nothing.
  let id: string | null = plan.schedule[date] ?? null;
  if (!id && pool.length) {
    const lastUse = new Map<string, string>();
    for (const [d, v] of Object.entries(history)) if ((lastUse.get(v) ?? "") < d) lastUse.set(v, d);
    id = [...pool].sort((a, b) =>
      (lastUse.get(a.id) ?? "").localeCompare(lastUse.get(b.id) ?? ""),
    )[0].id;
  }
  if (!id) console.error(`[doodle] no puzzle for ${date}: the approved bank is empty`);
  else if (plan.schedule[date] === id) {
    // Save the pick, so approving more puzzles later in the day can't change a
    // puzzle people are already drawing (their submissions would be refused).
    // Two requests at once both insert the same deterministic pick; the first wins.
    try {
      await db.doodleSchedule.createMany({
        data: [{ puzzleDate: date, variantId: id }],
        skipDuplicates: true,
      });
      const saved = await db.doodleSchedule.findUnique({ where: { puzzleDate: date } });
      if (saved) id = saved.variantId;
    } catch (err) {
      console.error("[doodle] couldn't save the day's pick", err);
    }
  }
  fallbackCache.set(date, { id, at: Date.now() });
  return id;
}

/** Whether Doodle has anything to play (an approved variant or a planned day). */
export async function hasDoodleContent(db: GamesDb): Promise<boolean> {
  try {
    const [approved, planned] = await Promise.all([
      db.doodleVariant.count({ where: { status: "approved" }, take: 1 }),
      db.doodleSchedule.count({ take: 1 }),
    ]);
    return approved > 0 || planned > 0;
  } catch {
    return false; // tables not migrated yet
  }
}

export interface DoodleStatus {
  /** Approved, never scheduled: the reserve beyond the planned queue. */
  reserve: number;
  reserveByDifficulty: Record<DoodleDifficulty, number>;
  level: DoodleInventoryLevel;
  /** Days from today (inclusive) planned without a gap. */
  daysAhead: number;
  /** Planned days from today on. */
  scheduled: number;
  scheduledThrough: string | null;
  /** Draft variants waiting for review. */
  pending: number;
  sources: { active: number; retired: number };
  rejected: number;
}

/** Inventory and review state, for the admin panel, header warnings and alerts. */
export async function doodleStatus(db: GamesDb, today = utcToday()): Promise<DoodleStatus> {
  const [approved, planned, pending, rejected, active, retired] = await Promise.all([
    db.doodleVariant.findMany({
      where: { status: "approved" },
      select: { id: true, difficulty: true, _count: { select: { schedule: true } } },
    }),
    db.doodleSchedule.findMany({
      where: { puzzleDate: { gte: today } },
      select: { puzzleDate: true },
    }),
    db.doodleVariant.count({ where: { status: "draft" } }),
    db.doodleVariant.count({ where: { status: "rejected" } }),
    db.doodleSource.count({ where: { status: "active" } }),
    db.doodleSource.count({ where: { status: "retired" } }),
  ]);
  const unused = approved.filter((v) => v._count.schedule === 0);
  const reserveByDifficulty: Record<DoodleDifficulty, number> = { easy: 0, medium: 0, hard: 0 };
  for (const v of unused) reserveByDifficulty[v.difficulty as DoodleDifficulty]++;
  const dates = new Set(planned.map((p) => p.puzzleDate));
  let daysAhead = 0;
  while (dates.has(addDays(today, daysAhead))) daysAhead++;
  const sorted = [...dates].sort();
  return {
    reserve: unused.length,
    reserveByDifficulty,
    level: doodleInventoryLevel(unused.length),
    daysAhead,
    scheduled: dates.size,
    scheduledThrough: sorted[sorted.length - 1] ?? null,
    pending,
    sources: { active, retired },
    rejected,
  };
}

/**
 * Should the pipeline email admins? A low reserve or a schedule under
 * DOODLE_SCHEDULE_DAYS (two weeks). Candidates waiting for review alone
 * don't: they're mentioned in the email when one goes out for those reasons.
 */
export function doodleNeedsAttention(s: DoodleStatus): boolean {
  return s.level === "warning" || s.level === "critical" || s.daysAhead < DOODLE_SCHEDULE_DAYS;
}

/** Deletes players' stored strokes once they're older than the retention window. */
export async function pruneDoodleSubmissions(db: GamesDb, today = utcToday()): Promise<number> {
  const cutoff = addDays(today, -DOODLE_SUBMISSION_RETENTION_DAYS);
  try {
    const { count } = await db.doodleSubmission.deleteMany({
      where: { puzzleDate: { lt: cutoff } },
    });
    return count;
  } catch (err) {
    console.error("[doodle] pruning submissions failed", err);
    return 0;
  }
}
