import { DAY_MS } from "../../../db/content.js";

// Which Outlier (id black-swan) questions run on a day. Pure, so the game, the
// scheduling script and any checks pick the same way.
//
// The rule is "whatever ran longest ago": with N approved questions a question
// comes back about every N / prompts-per-day days. Categories aren't forced onto
// every day (a small category would repeat far more often than a big one), only
// stopped from crowding one.

export interface PlanCandidate {
  id: string;
  category: string;
  /** "family--variant" marks one of many versions of the same template. */
  slug?: string;
}

/** A question that runs, or ran, on a date (YYYY-MM-DD). */
export interface PlanUse {
  date: string;
  questionId: string;
}

/** How far either side of a day is looked at; anything further off counts as never used. */
export const PLAN_HISTORY_DAYS = 180;

const at = (date: string) => Date.parse(`${date}T00:00:00Z`);

export const shiftDate = (date: string, days: number) =>
  new Date(at(date) + days * DAY_MS).toISOString().slice(0, 10);

/** FNV-1a: a stable shuffle, so two servers planning the same day agree. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

const familyOf = (q: PlanCandidate) =>
  q.slug?.includes("--") ? q.slug.slice(0, q.slug.indexOf("--")) : undefined;

/**
 * No more than a category's fair share of a day, plus one. A family counts once,
 * however many versions it has, so it can't swell its category's share.
 */
function categoryLimits(pool: PlanCandidate[], size: number): Map<string, number> {
  const kinds = new Map([...new Map(pool.map((q) => [familyOf(q) ?? q.id, q.category]))]);
  const counts = new Map<string, number>();
  for (const category of kinds.values()) counts.set(category, (counts.get(category) ?? 0) + 1);
  return new Map(
    [...counts].map(([c, n]) => [c, Math.max(2, Math.ceil((size * n) / kinds.size) + 1)]),
  );
}

/**
 * Fills a day's slots. `fixed[slot]` is a question already settled for that slot
 * (planned or played) and is kept; the other slots get the questions whose
 * nearest other use is furthest away, never-used ones first. A day takes at most
 * one question from a family.
 */
export function planDay(
  date: string,
  size: number,
  pool: PlanCandidate[],
  uses: PlanUse[],
  fixed: Array<string | undefined> = [],
): string[] {
  const day = at(date);
  const gap = new Map<string, number>();
  for (const u of uses) {
    if (u.date === date) continue;
    const days = Math.abs(at(u.date) - day) / DAY_MS;
    if (days < (gap.get(u.questionId) ?? Number.POSITIVE_INFINITY)) gap.set(u.questionId, days);
  }
  const ranked = [...pool].sort(
    (a, b) =>
      // Infinity - Infinity is NaN, so never-used questions compare by hash.
      (gap.get(b.id) ?? Number.POSITIVE_INFINITY) - (gap.get(a.id) ?? Number.POSITIVE_INFINITY) ||
      hash(`${date}:${a.id}`) - hash(`${date}:${b.id}`),
  );

  const byId = new Map(pool.map((q) => [q.id, q]));
  const limits = categoryLimits(pool, size);
  const taken = new Set<string>();
  const inDay = new Map<string, number>();
  const families = new Set<string>();
  const take = (q: PlanCandidate) => {
    taken.add(q.id);
    const family = familyOf(q);
    if (family) families.add(family);
    inDay.set(q.category, (inDay.get(q.category) ?? 0) + 1);
    return q.id;
  };

  const slots: Array<string | undefined> = Array.from({ length: size }, (_, i) => {
    const q = byId.get(fixed[i] ?? "");
    return q && !taken.has(q.id) ? take(q) : undefined;
  });
  for (let i = 0; i < size; i++) {
    if (slots[i]) continue;
    const free = ranked.filter((q) => !taken.has(q.id));
    const open = free.filter((q) => !families.has(familyOf(q) ?? ""));
    const next =
      open.find((q) => (inDay.get(q.category) ?? 0) < (limits.get(q.category) ?? 0)) ??
      open[0] ??
      free[0];
    if (next) slots[i] = take(next);
  }
  return slots.filter((id): id is string => !!id);
}
