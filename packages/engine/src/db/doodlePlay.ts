import type { DoodleDay } from "../games/doodle/Doodle.js";
import { doodleVariant, doodleVariantIdFor } from "../games/doodle/content/rules.js";
import { strokesForSubmit } from "../games/doodle/drawing.js";
import { buildDoodlePuzzle, doodleCredit, doodleReference } from "../games/doodle/puzzle.js";
import { hasInk, parseStrokes, scoreDoodle } from "../games/doodle/score.js";
import type { DoodlePath, DoodleResult } from "../games/doodle/types.js";
import type { GamesDb } from "./client.js";
import { isPlayableDate } from "./content.js";
import type { Prisma } from "./generated/client.js";
import { LEADERBOARD_SCOPE } from "./play.js";

// A player's Doodle day, by user id (the web's server actions wrap these with
// the session). The answer never leaves the server before the player submits:
// the browser gets the visible part and the drawing region, sends back
// strokes, and gets the server's score plus the answer for the reveal. One
// submission per player per day; a second returns the first result.

const GAME_ID = "doodle";

const playKey = (userId: string, date: string) => ({
  userId_gameId_scope_puzzleDate: {
    userId,
    gameId: GAME_ID,
    scope: LEADERBOARD_SCOPE,
    puzzleDate: date,
  },
});

async function resultFor(
  db: GamesDb,
  sub: {
    variantId: string;
    score: number;
    precision: number;
    coverage: number;
    strokes: Prisma.JsonValue;
  },
): Promise<DoodleResult | null> {
  const found = await doodleVariant(db, sub.variantId);
  if (!found) return null;
  return {
    score: sub.score,
    precision: sub.precision,
    coverage: sub.coverage,
    strokes: sub.strokes as unknown as DoodlePath[],
    reference: doodleReference(found.source, found.variant),
    credit: doodleCredit(found.source),
  };
}

/** Today's puzzle (and the player's result, if they've submitted). Notes that they've started. */
export async function loadDoodleDay(
  db: GamesDb,
  userId: string,
  date: string,
): Promise<DoodleDay | null> {
  if (!isPlayableDate(date)) return null;
  const sub = await db.doodleSubmission.findUnique({
    where: { userId_puzzleDate: { userId, puzzleDate: date } },
  });
  // A player who already submitted keeps the puzzle they drew, even if the plan changed since.
  const variantId = sub?.variantId ?? (await doodleVariantIdFor(db, date));
  if (!variantId) return null;
  const found = await doodleVariant(db, variantId);
  if (!found) return null;

  await db.dailyGamePlay.upsert({
    where: playKey(userId, date),
    update: {},
    create: { userId, gameId: GAME_ID, scope: LEADERBOARD_SCOPE, puzzleDate: date },
  });
  return {
    date,
    puzzle: buildDoodlePuzzle(found.source, found.variant),
    result: sub ? ((await resultFor(db, sub)) ?? undefined) : undefined,
  };
}

/**
 * Scores the player's one submission on the server and saves it. Only
 * strokes come in: the score is never taken from the client.
 */
export async function submitDoodleDay(
  db: GamesDb,
  userId: string,
  date: string,
  puzzleId: unknown,
  rawStrokes: unknown,
): Promise<DoodleResult | null> {
  if (!isPlayableDate(date) || typeof puzzleId !== "string") return null;
  const prior = await db.doodleSubmission.findUnique({
    where: { userId_puzzleDate: { userId, puzzleDate: date } },
  });
  if (prior) return resultFor(db, prior); // final: no second score

  if ((await doodleVariantIdFor(db, date)) !== puzzleId) return null; // stale page: reload for today's puzzle
  const found = await doodleVariant(db, puzzleId);
  if (!found) return null;
  const puzzle = buildDoodlePuzzle(found.source, found.variant);
  const strokes = parseStrokes(rawStrokes, puzzle.width, puzzle.height);
  if (!strokes) return null;
  // Empty drawings can't be submitted (the button stays off); refuse them here too.
  if (!hasInk(strokes, puzzle.region)) return null;
  const reference = doodleReference(found.source, found.variant);
  const scored = scoreDoodle(reference, strokes, puzzle.region, puzzle.width, puzzle.height);

  try {
    await db.doodleSubmission.create({
      data: {
        userId,
        puzzleDate: date,
        variantId: puzzleId,
        score: scored.score,
        precision: scored.precision,
        coverage: scored.coverage,
        // Stored compact (whole units, lightly simplified), whatever the browser sent.
        strokes: strokesForSubmit(strokes) as unknown as Prisma.InputJsonValue,
      },
    });
  } catch (err) {
    // Two submits at once: the unique index lets only one through; return that one.
    if ((err as { code?: string })?.code === "P2002") {
      const first = await db.doodleSubmission.findUnique({
        where: { userId_puzzleDate: { userId, puzzleDate: date } },
      });
      return first ? resultFor(db, first) : null;
    }
    throw err;
  }

  const now = new Date();
  const existing = await db.dailyGamePlay.findUnique({ where: playKey(userId, date) });
  const durationSec = existing
    ? Math.max(1, Math.ceil((now.getTime() - existing.startedAt.getTime()) / 1000))
    : null;
  const data = { completedAt: now, solved: true, score: scored.score, durationSec };
  await db.dailyGamePlay.upsert({
    where: playKey(userId, date),
    update: data,
    create: { userId, gameId: GAME_ID, scope: LEADERBOARD_SCOPE, puzzleDate: date, ...data },
  });
  return { ...scored, strokes, reference, credit: doodleCredit(found.source) };
}
