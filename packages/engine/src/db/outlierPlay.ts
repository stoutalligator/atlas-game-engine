import type { BlackSwanDay, BlackSwanSlotState } from "../games/black-swan/BlackSwan.js";
import {
  type PlayableQuestion,
  blackSwanQuestion,
  blackSwanQuestionIdsFor,
  blackSwanQuestionsFor,
} from "../games/black-swan/content/rules.js";
import {
  BLACK_SWAN_PROMPTS,
  BLACK_SWAN_SECONDS,
  type BlackSwanDistribution,
  type BlackSwanSlotResult,
  type GuessMatch,
  dayDistribution,
  summarizeDay,
} from "../games/black-swan/logic.js";
import type { GamesDb } from "./client.js";
import { isPlayableDate } from "./content.js";
import { LEADERBOARD_SCOPE } from "./play.js";

// Black Swan's answer lists never leave the server whole: the browser gets a
// prompt, a match for what the player typed, and the scored result.

const GAME_ID = "black-swan";
const LIMIT_MS = BLACK_SWAN_SECONDS * 1000;
/** Network slack on top of the 25 seconds before an answer counts as late. */
const GRACE_MS = 3000;
const MAX_INPUT = 120;

const remainingMs = (openedAt: Date) => Math.max(0, openedAt.getTime() + LIMIT_MS - Date.now());
const isLate = (openedAt: Date) => Date.now() > openedAt.getTime() + LIMIT_MS + GRACE_MS;
const isSlot = (slot: number) => Number.isInteger(slot) && slot >= 0 && slot < BLACK_SWAN_PROMPTS;

/** How many players have locked in each answer to a question on a puzzle date. */
async function pickCounts(
  db: GamesDb,
  questionId: string,
  date: string,
): Promise<Record<string, number>> {
  const groups = await db.blackSwanGuess.groupBy({
    by: ["answer"],
    where: { questionId, puzzleDate: date, lockedAt: { not: null }, answer: { not: null } },
    _count: { _all: true },
  });
  return Object.fromEntries(groups.map((g) => [g.answer as string, g._count._all]));
}

type GuessRow = NonNullable<Awaited<ReturnType<GamesDb["blackSwanGuess"]["findFirst"]>>>;

async function resultOf(db: GamesDb, guess: GuessRow, question: PlayableQuestion, date: string) {
  return question.score(guess.answer, guess.input ?? "", await pickCounts(db, question.id, date));
}

/** Today's prompts and where the player is, for the game to resume from. */
export async function loadOutlierDay(
  db: GamesDb,
  userId: string,
  date: string,
): Promise<BlackSwanDay | null> {
  if (!isPlayableDate(date)) return null;
  const planned = await blackSwanQuestionsFor(db, date);
  if (planned.length < BLACK_SWAN_PROMPTS) return null;
  const guesses = await db.blackSwanGuess.findMany({ where: { userId, puzzleDate: date } });

  // A prompt already opened keeps the question the player saw, even if the plan changed since.
  const questions = await Promise.all(
    planned.map(async (q, slot) => {
      const g = guesses.find((x) => x.slot === slot);
      return (g && g.questionId !== q.id && (await blackSwanQuestion(db, g.questionId))) || q;
    }),
  );
  const slots: BlackSwanSlotState[] = await Promise.all(
    questions.map(async (q, slot) => {
      const g = guesses.find((x) => x.slot === slot);
      if (!g) return { slot, status: "new" as const };
      if (g.lockedAt)
        return { slot, status: "done" as const, result: await resultOf(db, g, q, date) };
      return { slot, status: "open" as const, remainingMs: remainingMs(g.openedAt) };
    }),
  );
  return {
    date,
    prompts: questions.map((q, slot) => ({
      slot,
      questionId: q.id,
      category: q.category,
      prompt: q.prompt,
      answerCount: q.answerCount,
    })),
    slots,
  };
}

/** Starts a prompt's clock (once — reopening resumes it). */
export async function openOutlierSlot(
  db: GamesDb,
  userId: string,
  date: string,
  slot: number,
): Promise<{ remainingMs: number } | null> {
  if (!isPlayableDate(date) || !isSlot(slot)) return null;
  const questionId = (await blackSwanQuestionIdsFor(db, date))[slot];
  if (!questionId) return null;
  const guess = await db.blackSwanGuess.upsert({
    where: { userId_puzzleDate_slot: { userId, puzzleDate: date, slot } },
    update: {},
    create: { userId, puzzleDate: date, slot, questionId },
  });
  await db.dailyGamePlay.upsert({
    where: {
      userId_gameId_scope_puzzleDate: {
        userId,
        gameId: GAME_ID,
        scope: LEADERBOARD_SCOPE,
        puzzleDate: date,
      },
    },
    update: {},
    create: { userId, gameId: GAME_ID, scope: LEADERBOARD_SCOPE, puzzleDate: date },
  });
  return { remainingMs: guess.lockedAt ? 0 : remainingMs(guess.openedAt) };
}

async function openGuess(db: GamesDb, userId: string, date: string, slot: number) {
  if (!isPlayableDate(date) || !isSlot(slot)) return null;
  const guess = await db.blackSwanGuess.findUnique({
    where: { userId_puzzleDate_slot: { userId, puzzleDate: date, slot } },
  });
  const question = guess && (await blackSwanQuestion(db, guess.questionId));
  return guess && question ? { guess, question } : null;
}

/** Is this guess on the list? Locks nothing in, so the player can retry. */
export async function checkOutlierGuess(
  db: GamesDb,
  userId: string,
  date: string,
  slot: number,
  input: string,
): Promise<GuessMatch | null> {
  const found = await openGuess(db, userId, date, slot);
  if (!found || found.guess.lockedAt || isLate(found.guess.openedAt)) return null;
  return found.question.match(String(input).slice(0, MAX_INPUT));
}

/**
 * Locks in an answer and scores it by its fixed tier. The label only counts if
 * what the player typed really matches it and they were inside the time limit;
 * anything else is a miss.
 */
export async function lockOutlierGuess(
  db: GamesDb,
  userId: string,
  date: string,
  slot: number,
  label: string | null,
  input: string,
): Promise<BlackSwanSlotResult | null> {
  const found = await openGuess(db, userId, date, slot);
  if (!found) return null;
  const { guess, question } = found;
  if (guess.lockedAt) return resultOf(db, guess, question, date);

  const typed = String(input ?? "").slice(0, MAX_INPUT);
  const matched = label && !isLate(guess.openedAt) ? await question.match(typed) : null;
  const answer = matched && matched.label === label ? label : null;
  const scored = await question.score(answer, typed);

  const { count } = await db.blackSwanGuess.updateMany({
    where: { id: guess.id, lockedAt: null },
    data: {
      lockedAt: new Date(),
      input: typed,
      answer: scored.label,
      tier: scored.tier,
      points: scored.points,
      position: scored.p,
    },
  });
  const saved = await db.blackSwanGuess.findUniqueOrThrow({ where: { id: guess.id } });
  // count === 0: another request locked it first; either way, report what was saved.
  if (count > 0) await finishDayIfComplete(db, userId, date);
  return resultOf(db, saved, question, date);
}

/** After the last answer: record the day's score for the leaderboard. */
async function finishDayIfComplete(db: GamesDb, userId: string, date: string) {
  const guesses = await db.blackSwanGuess.findMany({ where: { userId, puzzleDate: date } });
  if (guesses.length < BLACK_SWAN_PROMPTS || guesses.some((g) => !g.lockedAt)) return;
  const day = summarizeDay(
    guesses.map((g) => ({
      points: g.points ?? 0,
      p: g.position,
      tier: g.tier as BlackSwanSlotResult["tier"],
    })),
  );
  const durationSec = Math.round(
    guesses.reduce((t, g) => t + ((g.lockedAt as Date).getTime() - g.openedAt.getTime()), 0) / 1000,
  );
  const data = {
    completedAt: new Date(),
    solved: true,
    durationSec,
    score: day.score,
    rarity: day.rarity,
    correct: guesses.filter((g) => g.answer).length,
    total: guesses.length,
  };
  await db.dailyGamePlay.upsert({
    where: {
      userId_gameId_scope_puzzleDate: {
        userId,
        gameId: GAME_ID,
        scope: LEADERBOARD_SCOPE,
        puzzleDate: date,
      },
    },
    update: data,
    create: { userId, gameId: GAME_ID, scope: LEADERBOARD_SCOPE, puzzleDate: date, ...data },
  });
}

/** Everyone's day scores, for the summary's distribution chart (after the player has finished). */
export async function outlierDistribution(
  db: GamesDb,
  userId: string,
  date: string,
): Promise<BlackSwanDistribution | null> {
  if (!isPlayableDate(date)) return null;
  const where = {
    gameId: GAME_ID,
    scope: LEADERBOARD_SCOPE,
    puzzleDate: date,
    completedAt: { not: null },
  };
  const [mine, plays] = await Promise.all([
    db.dailyGamePlay.findFirst({ where: { ...where, userId }, select: { score: true } }),
    db.dailyGamePlay.findMany({ where, select: { score: true } }),
  ]);
  if (!mine || mine.score === null) return null;
  return dayDistribution(
    plays.map((p) => p.score ?? 0),
    mine.score,
  );
}
