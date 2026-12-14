// Box Plot scheduling: which approved puzzle runs on which day, and how
// healthy the reserve is. Pure, like Doodle's: the host loads the bank and
// history, calls these, and saves the result.

import { addDays, dayIndex, isDateKey, weekday } from "../../core/daily.js";
import { hashString } from "../../core/rng.js";
import type { ColorPicture } from "./library.js";
import { BOX_PLOT_DIFFICULTIES, type BoxPlotDifficulty, type BoxPlotKind } from "./variants.js";

/** Days the schedule is kept filled ahead. */
export const BOX_PLOT_SCHEDULE_DAYS = 14;
/** A source (one picture, square or carved) can't run again within this many days. */
export const BOX_PLOT_SOURCE_COOLDOWN = 180;

/** What a weekday wants. */
export interface BoxPlotSlot {
  label: string;
  kinds: readonly BoxPlotKind[];
  /** Square sizes (longest side) allowed; any when absent. */
  sizes?: readonly number[];
  difficulties: readonly BoxPlotDifficulty[];
  /** Pick the most effortful puzzle that fits (Sunday). */
  hardest?: boolean;
}

const SHAPED: readonly BoxPlotKind[] = ["silhouette", "panels"];

/**
 * The week, 0 = Sunday. Squares grow Monday to Saturday; Wednesday and
 * Friday are shaped boards; Sunday is the hardest puzzle of any kind.
 */
export const BOX_PLOT_WEEK: Record<number, BoxPlotSlot> = {
  1: { label: "5×5 square", kinds: ["square"], sizes: [5], difficulties: ["easy"] },
  2: {
    label: "7×7 or 8×8 square",
    kinds: ["square"],
    sizes: [7, 8],
    difficulties: ["easy", "medium"],
  },
  3: { label: "Shaped, easier", kinds: SHAPED, difficulties: ["easy", "medium"] },
  4: { label: "10×10 square", kinds: ["square"], sizes: [10], difficulties: ["medium", "hard"] },
  5: { label: "Shaped, harder", kinds: SHAPED, difficulties: ["medium", "hard"] },
  6: { label: "12×12 square", kinds: ["square"], sizes: [12], difficulties: ["hard"] },
  0: {
    label: "Hardest, any kind",
    kinds: ["square", ...SHAPED],
    difficulties: ["hard"],
    hardest: true,
  },
};

export const boxPlotSlotFor = (date: string) => BOX_PLOT_WEEK[weekday(date)];

/** What the scheduler needs to know about an approved puzzle. */
export interface BoxPlotPoolItem {
  id: string;
  sourceId: string;
  kind: BoxPlotKind;
  /** Longest side of the board. */
  size: number;
  difficulty: BoxPlotDifficulty;
  effort: number;
  /** ISO timestamp; older approvals go first when otherwise equal. */
  approvedAt: string;
  /** Has a split corner showing 0: allowed, used after the others. */
  zeroCorner?: boolean;
}

export const fitsSlot = (v: BoxPlotPoolItem, slot: BoxPlotSlot) =>
  slot.kinds.includes(v.kind) &&
  (!slot.sizes || v.kind !== "square" || slot.sizes.includes(v.size)) &&
  slot.difficulties.includes(v.difficulty);

export interface BoxPlotPlanOptions {
  /** First date to fill (YYYY-MM-DD). */
  start: string;
  days?: number;
  /** Every day already used or planned: date → puzzle id. Kept, and counted for cooldowns. */
  history?: Record<string, string>;
  /** Puzzle id → source id for history entries no longer in the pool. */
  sourceOf?: Record<string, string>;
  cooldownDays?: number;
  /**
   * Substitute another kind or difficulty when nothing fits a day (default
   * true). With false such days stay open, so boards approved later can
   * still take them; hosts relax it only for the last day they can plan.
   */
  fallback?: boolean;
}

export interface BoxPlotPlan {
  schedule: Record<string, string>;
  added: string[];
  warnings: string[];
}

const RANK: Record<BoxPlotDifficulty, number> = { easy: 0, medium: 1, hard: 2 };

/**
 * Fills every unplanned day from `start` for `days` days. Rules, in order:
 * never repeat a puzzle; never reuse a source within the cooldown (either
 * side of the day); fit the weekday's slot (kind, size, difficulty), else
 * the same difficulty in another kind, else the nearest difficulty, with a
 * warning; Sunday takes the most effortful; puzzles without a 0 corner
 * first; older approvals first; then a deterministic hash of date + id.
 */
export function planBoxPlotSchedule(
  pool: readonly BoxPlotPoolItem[],
  opts: BoxPlotPlanOptions,
): BoxPlotPlan {
  const { start } = opts;
  if (!isDateKey(start)) throw new Error(`Bad start date ${start}`);
  const days = opts.days ?? BOX_PLOT_SCHEDULE_DAYS;
  const cooldown = opts.cooldownDays ?? BOX_PLOT_SOURCE_COOLDOWN;
  const byId = new Map(pool.map((v) => [v.id, v]));
  const schedule: Record<string, string> = { ...(opts.history ?? {}) };
  const used = new Set(Object.values(schedule));
  const sourceDays = new Map<string, number[]>();
  const note = (id: string, day: number) => {
    const src = byId.get(id)?.sourceId ?? opts.sourceOf?.[id];
    if (src) sourceDays.set(src, [...(sourceDays.get(src) ?? []), day]);
  };
  for (const [date, id] of Object.entries(schedule)) note(id, dayIndex(date));

  const added: string[] = [];
  const warnings: string[] = [];
  const unfilled: string[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(start, i);
    if (schedule[date]) continue;
    const today = dayIndex(date);
    const slot = boxPlotSlotFor(date);
    const eligible = pool.filter(
      (v) =>
        !used.has(v.id) &&
        (sourceDays.get(v.sourceId) ?? []).every((d) => Math.abs(d - today) >= cooldown),
    );
    let candidates = eligible.filter((v) => fitsSlot(v, slot));
    const fallback = opts.fallback ?? true;
    if (!candidates.length && !fallback) {
      if (eligible.length)
        warnings.push(`${date}: no ${slot.label} puzzle approved yet; left open.`);
      else unfilled.push(date);
      continue;
    }
    if (!candidates.length && eligible.length) {
      candidates = eligible.filter((v) => slot.difficulties.includes(v.difficulty));
      if (candidates.length)
        warnings.push(
          `${date}: no ${slot.label} puzzle available; using another kind at the same difficulty.`,
        );
    }
    if (!candidates.length && eligible.length) {
      const gap = (v: BoxPlotPoolItem) =>
        Math.min(...slot.difficulties.map((d) => Math.abs(RANK[d] - RANK[v.difficulty])));
      const best = Math.min(...eligible.map(gap));
      candidates = eligible.filter((v) => gap(v) === best);
      warnings.push(
        `${date}: no ${slot.difficulties.join("/")} puzzle available; using ${candidates[0].difficulty} instead.`,
      );
    }
    if (!candidates.length) {
      unfilled.push(date);
      continue;
    }
    const tie = (v: BoxPlotPoolItem) => hashString(`${date}:${v.id}`);
    candidates.sort(
      (a, b) =>
        (slot.hardest ? b.effort - a.effort : 0) ||
        Number(!!a.zeroCorner) - Number(!!b.zeroCorner) ||
        a.approvedAt.localeCompare(b.approvedAt) ||
        tie(a) - tie(b),
    );
    const pick = candidates[0];
    schedule[date] = pick.id;
    used.add(pick.id);
    note(pick.id, today);
    added.push(date);
  }
  if (unfilled.length)
    warnings.push(
      `${unfilled.length === 1 ? unfilled[0] : `${unfilled.length} days (${unfilled[0]} to ${unfilled[unfilled.length - 1]})`}: ` +
        `no eligible Box Plot (${pool.length === 0 ? "nothing is approved yet" : "every approved puzzle is used or its picture is cooling down"}); the built-in library fills in.`,
    );
  const sorted = Object.fromEntries(
    Object.entries(schedule).sort(([a], [b]) => a.localeCompare(b)),
  );
  return { schedule: sorted, added, warnings };
}

/**
 * Reserve thresholds, in weeks: the weekday with the fewest approved,
 * unused puzzles that fit it decides the level.
 */
export const BOX_PLOT_INVENTORY = { healthy: 8, generate: 4, critical: 2 } as const;
export type BoxPlotInventoryLevel = "healthy" | "generate" | "warning" | "critical";

/** Approved, unused puzzles that fit each weekday (a puzzle can fit several). */
export function boxPlotReserveByWeekday(
  pool: readonly BoxPlotPoolItem[],
  used: ReadonlySet<string>,
): Record<number, number> {
  const out: Record<number, number> = {};
  for (const [wd, slot] of Object.entries(BOX_PLOT_WEEK))
    out[Number(wd)] = pool.filter((v) => !used.has(v.id) && fitsSlot(v, slot)).length;
  return out;
}

export function boxPlotInventoryLevel(
  reserveByWeekday: Record<number, number>,
): BoxPlotInventoryLevel {
  const weeks = Math.min(...Object.values(reserveByWeekday));
  if (weeks >= BOX_PLOT_INVENTORY.healthy) return "healthy";
  if (weeks >= BOX_PLOT_INVENTORY.generate) return "generate";
  if (weeks >= BOX_PLOT_INVENTORY.critical) return "warning";
  return "critical";
}

// ── Scheduled pictures in the game ───────────────────────────────────────

/** A scheduled day as the host passes it to the game (AtlasGame `packs`) and to verifyGameResult. */
export interface BoxPlotScheduledDay {
  date: string;
  picture: ColorPicture;
}

const isPicture = (v: unknown): v is ColorPicture => {
  if (!v || typeof v !== "object") return false;
  const p = v as Record<string, unknown>;
  return (
    typeof p.name === "string" &&
    !!p.palette &&
    typeof p.palette === "object" &&
    Array.isArray(p.rows) &&
    p.rows.length > 0 &&
    p.rows.every((r) => typeof r === "string") &&
    (p.panels === undefined || Array.isArray(p.panels))
  );
};

/** The host's picture for a date, from raw `packs`; null when it has none (the library plays). */
export function boxPlotScheduledPicture(
  packs: readonly unknown[],
  date: string,
): ColorPicture | null {
  for (const raw of packs) {
    if (!raw || typeof raw !== "object") continue;
    const day = raw as Partial<BoxPlotScheduledDay>;
    if (day.date === date && isPicture(day.picture)) return day.picture;
  }
  return null;
}

export { BOX_PLOT_DIFFICULTIES };
