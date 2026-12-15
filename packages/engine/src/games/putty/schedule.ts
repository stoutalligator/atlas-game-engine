// Putty for hosts: which hole plays on a date, what a hole is (for a review
// queue), and the bot check that suggests holes. No React; safe on a server.
//
// Every date has a handful of possible holes, numbered by `variant` (0, 1, 2…).
// A host reviews them, schedules one per date and passes the schedule to the
// game as `{ date, variant }` rows. Days without a row play variant 0.

import { hashString } from "../../core/rng.js";
import { type HoleCheck, checkHole } from "./bot.js";
import { dayPlan, holeFor } from "./day.js";
import { FEATURES, type GolfHole, featureName } from "./hole.js";
import { THEMES, WEATHER } from "./themes.js";

/** Variants a date can have (0 … PUTTY_VARIANTS − 1). */
export const PUTTY_VARIANTS = 12;
/** How far ahead a host plans holes, in days. */
export const PUTTY_SCHEDULE_DAYS = 21;

const isVariant = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) < PUTTY_VARIANTS;

/** "2026-12-20~1": a date's hole, as an id for a review queue and previews. */
export const puttyHoleId = (date: string, variant: number) => `${date}~${variant}`;

export function parsePuttyHoleId(id: string): { date: string; variant: number } | null {
  const m = /^(\d{4}-\d{2}-\d{2})~(\d{1,2})$/.exec(id);
  if (!m) return null;
  const variant = Number(m[2]);
  return isVariant(variant) ? { date: m[1], variant } : null;
}

/** The variant the host scheduled for `date` (rows are `{ date, variant }`, raw JSON), if any. */
export function puttyScheduledVariant(scheduled: readonly unknown[], date: string): number | null {
  for (const row of scheduled) {
    if (!row || typeof row !== "object") continue;
    const r = row as { date?: unknown; variant?: unknown };
    if (r.date === date && isVariant(r.variant)) return r.variant;
  }
  return null;
}

/**
 * A short hash of everything that shapes the hole. A host keeps it with a
 * reviewed hole: if an engine update changes the hole a date and variant
 * make, the fingerprint changes and the hole needs another look.
 */
export function puttyFingerprint(h: GolfHole): string {
  const s = JSON.stringify(h, (_k, v) => (typeof v === "number" ? Math.round(v * 100) / 100 : v));
  const a = hashString(s).toString(16).padStart(8, "0");
  const b = hashString(`putty:${s.length}:${s}`).toString(16).padStart(8, "0");
  return a + b;
}

/** A hole as a review queue shows it. */
export interface PuttyHoleSummary {
  id: string;
  date: string;
  variant: number;
  /** Putty #n. */
  number: number;
  /** 0 = Monday … 6 = Sunday. */
  level: number;
  par: number;
  /** Metres along the centre line. */
  length: number;
  feature: GolfHole["feature"];
  featureName: string;
  rare: boolean;
  theme: GolfHole["theme"];
  themeName: string;
  weather: GolfHole["weather"];
  weatherName: string;
  /** Miles per hour. */
  windMph: number;
  liquid: GolfHole["liquid"];
  ponds: number;
  bunkers: number;
  trees: number;
  /** Water along the side (a coast or causeway). */
  sea: boolean;
  fingerprint: string;
}

export function puttyHoleSummary(
  date: string,
  variant: number,
  hole = holeFor(date, variant),
): PuttyHoleSummary {
  const plan = dayPlan(date);
  return {
    id: puttyHoleId(date, variant),
    date,
    variant,
    number: plan.number,
    level: plan.level,
    par: hole.par,
    length: Math.round(hole.length),
    feature: hole.feature,
    featureName: featureName(hole),
    rare: !!FEATURES[hole.feature].rare,
    theme: hole.theme,
    themeName: THEMES[hole.theme].name,
    weather: hole.weather,
    weatherName: WEATHER[hole.weather].name,
    windMph: Math.round(hole.wind.speed * 2.237),
    liquid: hole.liquid,
    ponds: hole.water.length,
    bunkers: hole.sand.length,
    trees: hole.trees.length,
    sea: !!hole.sea,
    fingerprint: puttyFingerprint(hole),
  };
}

/** A suggested hole: what it is and how the bot played it. */
export interface PuttyCandidate extends PuttyHoleSummary {
  check: HoleCheck;
}

export interface PuttyCandidateOptions {
  /** Holes to suggest for the date (default 2). */
  count?: number;
  /** Variants to skip (already suggested, or rejected). */
  skip?: Iterable<number>;
  /** Bot rounds with a person's wobble per hole (default 6). */
  runs?: number;
}

/**
 * Holes for `date` that the bot can finish in about par, lowest variants
 * first. Each check plays the hole several times, so this takes a moment.
 * Returns fewer than `count` when the variants run out.
 */
export function puttyCandidates(date: string, opts: PuttyCandidateOptions = {}): PuttyCandidate[] {
  const count = opts.count ?? 2;
  const skip = new Set(opts.skip ?? []);
  const out: PuttyCandidate[] = [];
  for (let v = 0; v < PUTTY_VARIANTS && out.length < count; v++) {
    if (skip.has(v)) continue;
    const hole = holeFor(date, v);
    const check = checkHole(hole, opts.runs);
    if (check.ok) out.push({ ...puttyHoleSummary(date, v, hole), check });
  }
  return out;
}
