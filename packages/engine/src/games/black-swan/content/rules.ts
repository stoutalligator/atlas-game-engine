import type { GamesDb } from "../../../db/client.js";
import {
  BLACK_SWAN_PROMPTS,
  type BlackSwanQuestion,
  type BlackSwanSlotResult,
  type GuessMatch,
  matchGuess,
  parseBlackSwanQuestions,
  questionsForDate,
  scoreGuess,
} from "../logic.js";
import { dedupeAliases } from "./aliases.js";
import { matchRuleGuess, scoreRuleGuess } from "./outlier/play.js";
import { questionBySlug } from "./outlier/questions.js";
import type { QuestionSummary } from "./outlier/summary.js";
import { PLAN_HISTORY_DAYS, type PlanUse, planDay, shiftDate } from "./plan.js";

/** Puzzle dates are the player's local date, so allow ±1 day around UTC today. */
export function isPlayableDate(date: string, now = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const t = Date.parse(`${date}T00:00:00Z`);
  const today = Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
  return Math.abs(t - today) <= 86_400_000;
}

// Black Swan content lives in the database. A bank (BlackSwanBank) holds a list
// of entities ("countries"), each stored once with its aliases and facts; a
// question is a rule over one bank (./outlier/questions.ts) plus a saved
// summary. Older questions instead list each answer and its tier in
// BlackSwanQuestionAnswer. Only "approved" questions are ever scheduled; the
// pipeline in scripts/outlier/ writes drafts.

export const BLACK_SWAN_STATUSES = ["draft", "approved", "retired"] as const;
export type BlackSwanStatus = (typeof BLACK_SWAN_STATUSES)[number];

/** A question as the game plays it, however its answers are stored. */
export interface PlayableQuestion {
  id: string;
  category: string;
  prompt: string;
  answerCount: number;
  /** The accepted answer a typed guess means, or null if it isn't one. */
  match: (input: string) => Promise<GuessMatch | null>;
  /** Scores a locked-in answer (null for a miss); `counts` is how often each has been picked. */
  score: (
    label: string | null,
    input: string,
    counts?: Record<string, number>,
  ) => Promise<BlackSwanSlotResult>;
}

/**
 * Cached for a few minutes per server instance: older questions carry every
 * answer, and the engine builds its match index once per object.
 */
const CACHE_MS = 5 * 60 * 1000;
const caches = new WeakMap<
  GamesDb,
  Map<string, { question: PlayableQuestion | null; at: number }>
>();
const cacheFor = (db: GamesDb) => {
  let c = caches.get(db);
  if (!c) {
    c = new Map();
    caches.set(db, c);
  }
  return c;
};

export async function blackSwanQuestion(
  db: GamesDb,
  id: string,
): Promise<PlayableQuestion | undefined> {
  const cache = cacheFor(db);
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.question ?? undefined;
  const row = await db.blackSwanQuestion.findUnique({ where: { id } });
  let question: PlayableQuestion | null = null;
  if (row) {
    try {
      question = row.summary
        ? ruleQuestion(db, row, row.summary as unknown as QuestionSummary)
        : await listedQuestion(db, row);
    } catch (err) {
      console.error(`[blackSwan] question ${row.slug} is invalid:`, (err as Error).message);
    }
  }
  cache.set(id, { question, at: Date.now() });
  return question ?? undefined;
}

type StoredQuestion = {
  id: string;
  slug: string;
  bankId: string;
  category: string;
  prompt: string;
};

function ruleQuestion(
  db: GamesDb,
  row: StoredQuestion,
  summary: QuestionSummary,
): PlayableQuestion {
  if (!questionBySlug(row.slug)) throw new Error("no rule with this slug in this build");
  const q = { ...row, summary };
  return {
    id: row.id,
    category: row.category,
    prompt: row.prompt,
    answerCount: summary.count,
    match: (input) => matchRuleGuess(db, q, input),
    score: (label, input, counts) => scoreRuleGuess(db, q, label, input, counts),
  };
}

/** A question with every answer listed, scored by the engine. */
async function listedQuestion(db: GamesDb, row: StoredQuestion): Promise<PlayableQuestion> {
  const answers = await db.blackSwanQuestionAnswer.findMany({
    where: { questionId: row.id },
    select: {
      tier: true,
      fact: true,
      entity: { select: { label: true, aliases: true, familiarity: true } },
    },
  });
  const [question] = parseBlackSwanQuestions([
    toEngineQuestion({
      ...row,
      answers: dedupeAliases(answers.map((a) => ({ ...a.entity, tier: a.tier, fact: a.fact }))),
    }),
  ]);
  return {
    id: row.id,
    category: row.category,
    prompt: row.prompt,
    answerCount: question.answers.length,
    match: async (input) => matchGuess(question, input),
    score: async (label, input, counts) => scoreGuess(question, label, input, counts),
  };
}

type QuestionRow = {
  id: string;
  category: string;
  prompt: string;
  answers: Array<{
    label: string;
    aliases: string[];
    tier: string;
    familiarity: number | null;
    fact: string | null;
  }>;
};

/** A database question as the engine's raw JSON (validate with parseBlackSwanQuestions). */
export function toEngineQuestion(row: QuestionRow) {
  return {
    id: row.id,
    category: row.category,
    prompt: row.prompt,
    answers: row.answers.map((a) => ({
      label: a.label,
      aliases: a.aliases,
      tier: a.tier,
      ...(a.familiarity !== null ? { familiarity: a.familiarity } : {}),
      ...(a.fact ? { fact: a.fact } : {}),
    })),
  };
}

/** Approved questions, ids and categories only: enough to plan or top up a day. */
async function approvedStubs(db: GamesDb): Promise<BlackSwanQuestion[]> {
  const rows = await db.blackSwanQuestion.findMany({
    where: { status: "approved" },
    select: { id: true, slug: true, category: true, prompt: true },
    orderBy: { id: "asc" },
  });
  return rows.map((r) => ({ ...r, answers: [] }));
}

/** What has run, or is planned, around a date: the schedule, plus what players were actually shown. */
async function usesAround(db: GamesDb, date: string): Promise<PlanUse[]> {
  const puzzleDate = {
    gte: shiftDate(date, -PLAN_HISTORY_DAYS),
    lte: shiftDate(date, PLAN_HISTORY_DAYS),
  };
  const [scheduled, seen] = await Promise.all([
    db.blackSwanSchedule.findMany({
      where: { puzzleDate },
      select: { puzzleDate: true, questionId: true },
    }),
    db.blackSwanGuess.findMany({
      where: { puzzleDate },
      distinct: ["puzzleDate", "questionId"],
      select: { puzzleDate: true, questionId: true },
    }),
  ]);
  return [...scheduled, ...seen].map((u) => ({ date: u.puzzleDate, questionId: u.questionId }));
}

/** The question each slot of a date was opened with, for days played without a saved plan. */
async function playedSlots(db: GamesDb, date: string): Promise<Array<string | undefined>> {
  const opened = await db.blackSwanGuess.findMany({
    where: { puzzleDate: date },
    orderBy: { openedAt: "asc" },
    distinct: ["slot"],
    select: { slot: true, questionId: true },
  });
  const slots: Array<string | undefined> = [];
  for (const g of opened) slots[g.slot] = g.questionId;
  return slots;
}

/**
 * Picks a playable day's questions and saves them, so the day stays the same for
 * everyone and later days know what has already run.
 */
async function planAndSave(
  db: GamesDb,
  date: string,
  pool: BlackSwanQuestion[],
): Promise<string[]> {
  const [rows, uses, played] = await Promise.all([
    db.blackSwanSchedule.findMany({ where: { puzzleDate: date } }),
    usesAround(db, date),
    playedSlots(db, date),
  ]);
  const fixed = [...played];
  for (const r of rows) fixed[r.slot] = r.questionId;
  const ids = planDay(date, BLACK_SWAN_PROMPTS, pool, uses, fixed);
  if (ids.length < BLACK_SWAN_PROMPTS) return ids;

  // Two requests can plan at once: they pick the same way, and the first save wins.
  await db.blackSwanSchedule.createMany({
    data: ids.map((questionId, slot) => ({ puzzleDate: date, slot, questionId })),
    skipDuplicates: true,
  });
  // A planned question that has since been retired is replaced in place.
  const stale = rows.filter((r) => ids[r.slot] && ids[r.slot] !== r.questionId);
  for (const r of stale) {
    await db.blackSwanSchedule.update({
      where: { puzzleDate_slot: { puzzleDate: date, slot: r.slot } },
      data: { questionId: ids[r.slot] },
    });
  }
  return ids;
}

/**
 * The question ids for a puzzle date: the saved plan. A day that can be played
 * now and isn't fully planned gets planned here, from what ran longest ago.
 */
export async function blackSwanQuestionIdsFor(db: GamesDb, date: string): Promise<string[]> {
  const [planned, pool] = await Promise.all([
    db.blackSwanSchedule.findMany({ where: { puzzleDate: date }, orderBy: { slot: "asc" } }),
    approvedStubs(db),
  ]);
  const approved = new Set(pool.map((q) => q.id));
  const usable = planned.filter((p) => approved.has(p.questionId)).map((p) => p.questionId);
  if (usable.length >= BLACK_SWAN_PROMPTS) return usable.slice(0, BLACK_SWAN_PROMPTS);
  if (isPlayableDate(date) && pool.length >= BLACK_SWAN_PROMPTS) return planAndSave(db, date, pool);

  // An older day with no full plan: what was played then, topped up by date (nothing is saved).
  const seen = (await playedSlots(db, date)).filter((id): id is string => !!id && approved.has(id));
  return questionsForDate(pool, { [date]: [...new Set([...usable, ...seen])] }, date).map(
    (q) => q.id,
  );
}

/** The day's prompts, ready to play. */
export async function blackSwanQuestionsFor(
  db: GamesDb,
  date: string,
): Promise<PlayableQuestion[]> {
  const ids = await blackSwanQuestionIdsFor(db, date);
  const questions = await Promise.all(ids.map((id) => blackSwanQuestion(db, id)));
  return questions.filter((q): q is PlayableQuestion => !!q);
}

/** Enough approved questions for a full day. */
export async function hasBlackSwanContent(db: GamesDb): Promise<boolean> {
  try {
    return (
      (await db.blackSwanQuestion.count({ where: { status: "approved" } })) >= BLACK_SWAN_PROMPTS
    );
  } catch (err) {
    console.warn("[blackSwan] questions unavailable:", (err as Error).message);
    return false;
  }
}

export interface BlackSwanContentStatus {
  approved: number;
  draft: number;
  retired: number;
  categories: number;
  scheduledThrough: string | null;
}

/** Counts for the admin page. */
export async function blackSwanContentStatus(db: GamesDb): Promise<BlackSwanContentStatus> {
  const [byStatus, categories, last] = await Promise.all([
    db.blackSwanQuestion.groupBy({ by: ["status"], _count: { _all: true } }),
    db.blackSwanQuestion.findMany({
      where: { status: "approved" },
      distinct: ["category"],
      select: { category: true },
    }),
    db.blackSwanSchedule.findFirst({
      orderBy: { puzzleDate: "desc" },
      select: { puzzleDate: true },
    }),
  ]);
  const count = (s: BlackSwanStatus) => byStatus.find((r) => r.status === s)?._count._all ?? 0;
  return {
    approved: count("approved"),
    draft: count("draft"),
    retired: count("retired"),
    categories: categories.length,
    scheduledThrough: last?.puzzleDate ?? null,
  };
}
