import { createHmac, timingSafeEqual } from "node:crypto";

import type { BlackSwanDay } from "../games/black-swan/BlackSwan.js";
import { blackSwanQuestion, blackSwanQuestionIdsFor } from "../games/black-swan/content/rules.js";
import {
  BLACK_SWAN_PROMPTS,
  BLACK_SWAN_SECONDS,
  type BlackSwanSlotResult,
  type GuessMatch,
} from "../games/black-swan/logic.js";
import type { DoodleDay } from "../games/doodle/Doodle.js";
import { doodleVariant } from "../games/doodle/content/rules.js";
import { buildDoodlePuzzle, doodleCredit, doodleReference } from "../games/doodle/puzzle.js";
import { hasInk, parseStrokes, scoreDoodle } from "../games/doodle/score.js";
import type { DoodleResult } from "../games/doodle/types.js";
import type { GamesDb } from "./client.js";
import { DAY_MS } from "./content.js";

// Guest play for visitors without an account: one practice round of Outlier or Doodle, scored on the
// server but never saved (no plays, guesses, leaderboards or streaks). Today's answers stay private until
// the day is over everywhere, so a guest gets the most recent day that has opened for practice, unlocked
// by a pass signed for exactly that round. Self-contained games need none of this.

export type GuestStart =
  | { game: "doodle"; date: string }
  | { game: "black-swan"; questionIds: string[]; date: string };

const MAX_INPUT = 120;
const HOUR_MS = 3_600_000;

/** How long after a date's UTC midnight nobody anywhere is still playing it. */
const opensAfter = (game: string) => (game === "doodle" ? 36 * HOUR_MS : 2 * DAY_MS);

/** The newest day a guest may be served for `game`. */
export function practiceCutoff(game: string, now = new Date()): string {
  return new Date(now.getTime() - opensAfter(game)).toISOString().slice(0, 10);
}

const isPracticeDate = (date: string, game: string, now = new Date()) =>
  /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= practiceCutoff(game, now);

// ── Passes ──────────────────────────────────────────────────────────────────────
const utcDay = (d: Date) => d.toISOString().slice(0, 10);
const sign = (secret: string, round: string, day: string) =>
  createHmac("sha256", secret).update(`guest-round:${round}:${day}`).digest("base64url");

/** The round a pass covers: "doodle:2026-12-03" or "black-swan:id1,id2,…". */
export const guestRoundKey = (start: GuestStart): string =>
  start.game === "doodle" ? `doodle:${start.date}` : `black-swan:${start.questionIds.join(",")}`;

/** A pass for this round, good for the rest of today and tomorrow (UTC). */
export const guestPass = (secret: string, round: string, now = new Date()): string =>
  sign(secret, round, utcDay(now));

export function isGuestPass(
  secret: string,
  pass: unknown,
  round: string,
  now = new Date(),
): boolean {
  if (typeof pass !== "string" || !pass) return false;
  const given = Buffer.from(pass);
  return [utcDay(now), utcDay(new Date(now.getTime() - DAY_MS))].some((day) => {
    const expected = Buffer.from(sign(secret, round, day));
    return expected.length === given.length && timingSafeEqual(expected, given);
  });
}

/** The guest's round of `game` (the most recent day open for practice) and its pass, or null without content. */
export async function guestServerRound(
  db: GamesDb,
  secret: string,
  game: string,
  /** A specific earlier day (Games Premium replays). Without it, the most recent day open for practice. */
  day?: string,
): Promise<{ start: GuestStart; pass: string } | null> {
  const cutoff = day ?? practiceCutoff(game);
  if (!isPracticeDate(cutoff, game)) return null;
  let start: GuestStart | null = null;
  if (game === "doodle") {
    const row = await db.doodleSchedule.findFirst({
      where: { puzzleDate: day ? day : { lte: cutoff } },
      orderBy: { puzzleDate: "desc" },
      select: { puzzleDate: true },
    });
    if (row) start = { game: "doodle", date: row.puzzleDate };
  } else if (game === "black-swan") {
    const questionIds = await blackSwanQuestionIdsFor(db, cutoff);
    if (questionIds.length) start = { game: "black-swan", questionIds, date: cutoff };
  }
  return start ? { start, pass: guestPass(secret, guestRoundKey(start)) } : null;
}

// ── Doodle ──────────────────────────────────────────────────────────────────────
async function pastDoodle(db: GamesDb, date: string) {
  if (!isPracticeDate(date, "doodle")) return null;
  const row = await db.doodleSchedule.findUnique({ where: { puzzleDate: date } });
  return row ? doodleVariant(db, row.variantId) : null;
}

export async function practiceDoodleDay(db: GamesDb, date: string): Promise<DoodleDay | null> {
  const found = await pastDoodle(db, date);
  return found ? { date, puzzle: buildDoodlePuzzle(found.source, found.variant) } : null;
}

/** Scores a practice drawing like the real submission; saves nothing. */
export async function practiceDoodleScore(
  db: GamesDb,
  date: string,
  puzzleId: unknown,
  rawStrokes: unknown,
): Promise<DoodleResult | null> {
  const found = await pastDoodle(db, date);
  if (!found || found.variant.id !== puzzleId) return null;
  const puzzle = buildDoodlePuzzle(found.source, found.variant);
  const strokes = parseStrokes(rawStrokes, puzzle.width, puzzle.height);
  if (!strokes || !hasInk(strokes, puzzle.region)) return null;
  const reference = doodleReference(found.source, found.variant);
  const scored = scoreDoodle(reference, strokes, puzzle.region, puzzle.width, puzzle.height);
  return { ...scored, strokes, reference, credit: doodleCredit(found.source) };
}

// ── Outlier ─────────────────────────────────────────────────────────────────────
/** Questions shown on days at least two days back (scheduled, and what players actually saw). */
async function pastQuestionIds(db: GamesDb): Promise<Set<string>> {
  const cutoff = practiceCutoff("black-swan");
  const [scheduled, seen] = await Promise.all([
    db.blackSwanSchedule.findMany({
      where: { puzzleDate: { lte: cutoff } },
      distinct: ["questionId"],
      select: { questionId: true },
    }),
    db.blackSwanGuess.findMany({
      where: { puzzleDate: { lte: cutoff } },
      distinct: ["questionId"],
      select: { questionId: true },
    }),
  ]);
  return new Set([...scheduled, ...seen].map((r) => r.questionId));
}

/** The round's question for a slot, only if it really is a past question (no fishing for future answers). */
async function roundQuestion(db: GamesDb, ids: unknown, slot: number) {
  if (!Array.isArray(ids) || ids.length !== BLACK_SWAN_PROMPTS) return null;
  if (!Number.isInteger(slot) || slot < 0 || slot >= BLACK_SWAN_PROMPTS) return null;
  const id = ids[slot];
  if (typeof id !== "string" || !(await pastQuestionIds(db)).has(id)) return null;
  return (await blackSwanQuestion(db, id)) ?? null;
}

export async function practiceOutlierRound(
  db: GamesDb,
  ids: unknown,
  date: string,
): Promise<BlackSwanDay | null> {
  if (!Array.isArray(ids) || ids.length !== BLACK_SWAN_PROMPTS) return null;
  const questions = await Promise.all(ids.map((_, slot) => roundQuestion(db, ids, slot)));
  const all = questions.filter((q): q is NonNullable<typeof q> => !!q);
  if (all.length !== questions.length) return null;
  return {
    date,
    prompts: all.map((q, slot) => ({
      slot,
      questionId: q.id,
      category: q.category,
      prompt: q.prompt,
      answerCount: q.answerCount,
    })),
    slots: all.map((_, slot) => ({ slot, status: "new" as const })),
  };
}

/** The practice clock runs in the browser (nothing counts), so there is no lateness check. */
export const practiceOutlierOpen = () => ({ remainingMs: BLACK_SWAN_SECONDS * 1000 });

export async function practiceOutlierCheck(
  db: GamesDb,
  ids: unknown,
  slot: number,
  input: string,
): Promise<GuessMatch | null> {
  const q = await roundQuestion(db, ids, slot);
  return q ? q.match(String(input ?? "").slice(0, MAX_INPUT)) : null;
}

/** Scores a practice answer by its tier, with its rarity among everyone who ever answered the question. */
export async function practiceOutlierLock(
  db: GamesDb,
  ids: unknown,
  slot: number,
  label: string | null,
  input: string,
): Promise<BlackSwanSlotResult | null> {
  const q = await roundQuestion(db, ids, slot);
  if (!q) return null;
  const typed = String(input ?? "").slice(0, MAX_INPUT);
  const matched = label ? await q.match(typed) : null;
  const answer = matched && matched.label === label ? label : null;
  const groups = await db.blackSwanGuess.groupBy({
    by: ["answer"],
    where: { questionId: q.id, lockedAt: { not: null }, answer: { not: null } },
    _count: { _all: true },
  });
  const counts = Object.fromEntries(groups.map((g) => [g.answer as string, g._count._all]));
  return q.score(answer, typed, counts);
}
