// Recording a daily game's plays, the same way for every host (the study site, the games site, a mobile API).
// One DailyGamePlay row per user, game and day: starting and finishing are idempotent, so a second site
// opening the same day reuses the row and the first finish is never overwritten.

import path from "node:path";

import { isGameId } from "../catalog.js";
import type { GameId } from "../core/types.js";
import { DRIFT_PACK_DIR, loadDriftPacks } from "../games/assumption-drift/content/files.js";
import { boxPlotDaysFor } from "../games/box-plot/content/rules.js";
import { puttyDaysFor } from "../games/putty/content/rules.js";
import { loadWordWebQueue } from "../games/wordweb/content/db.js";
import { wordWebPuzzlesFor } from "../games/wordweb/content/files.js";
import { cubeRushPar, minPlausibleSeconds, verifyGameResult } from "../server-entry.js";
import type { GamesDb } from "./client.js";
import { isPlayableDate } from "./content.js";
import type { Prisma } from "./generated/client.js";
import { playTags } from "./stats.js";

/** Every game stores its plays in one scope; each board narrows it to who the viewer may see when read. */
export const LEADERBOARD_SCOPE = "all";

/** What Box Plot calls its hints. */
export const hintWord = (game: GameId) => (game === "box-plot" ? "check" : "hint");

/** Where a host keeps the engine's file content. `contentRoot` is the engine package's folder. */
export interface PlayContent {
  contentRoot: string;
}

const driftDir = (c: PlayContent) => path.join(c.contentRoot, DRIFT_PACK_DIR);

/**
 * The content a game needs to be played and verified: Assumption Drift's packs, Word Web's puzzles
 * around today, Box Plot's scheduled boards, or Putty's scheduled holes. `daysBack` reaches further
 * back for replays. Other games rebuild any day from its date and need nothing.
 */
export async function packsFor(
  db: GamesDb,
  content: PlayContent,
  game: GameId,
  opts: { now?: Date; daysBack?: number } = {},
): Promise<unknown[]> {
  const { now = new Date(), daysBack = 1 } = opts;
  if (game === "assumption-drift") return loadDriftPacks(driftDir(content));
  if (game === "wordweb")
    return wordWebPuzzlesFor((await loadWordWebQueue(db)).queue, now, daysBack);
  if (game === "box-plot") return boxPlotDaysFor(db, now, daysBack);
  if (game === "putty") return puttyDaysFor(db, now, daysBack);
  return [];
}

/** Notes when a player first opens a puzzle (bounds how fast they can finish). Safe to call again. */
export async function recordGameStart(
  db: GamesDb,
  userId: string,
  game: string,
  date: string,
): Promise<void> {
  if (!isGameId(game) || !isPlayableDate(date)) return;
  await db.dailyGamePlay.upsert({
    where: {
      userId_gameId_scope_puzzleDate: {
        userId,
        gameId: game,
        scope: LEADERBOARD_SCOPE,
        puzzleDate: date,
      },
    },
    update: {},
    create: { userId, gameId: game, scope: LEADERBOARD_SCOPE, puzzleDate: date },
  });
}

/** Timed games show tags in their "Cleared" panel; the score games don't. */
const TAGGED = new Set<GameId>(["box-plot", "cube-rush", "risk-pool", "wordweb"]);

/** Tags a finish earned ("Personal best!", "No hints!", "🔥 5-day streak"), from the player's saved plays. */
export async function finishTags(
  db: GamesDb,
  userId: string,
  game: GameId,
  date: string,
): Promise<string[]> {
  if (!TAGGED.has(game)) return [];
  const plays = await db.dailyGamePlay.findMany({
    where: {
      userId,
      gameId: game,
      scope: LEADERBOARD_SCOPE,
      solved: true,
      completedAt: { not: null },
      puzzleDate: { lte: date },
    },
    select: { puzzleDate: true, durationSec: true, hints: true, moves: true },
  });
  const today = plays.find((p) => p.puzzleDate === date);
  if (!today) return [];
  const optimal =
    game === "cube-rush" && (today.moves ?? Number.POSITIVE_INFINITY) <= cubeRushPar(date);
  return playTags(today, plays, optimal ? ["★ Optimal moves!"] : [], `${hintWord(game)}s`);
}

export interface FinishInput {
  game: string;
  date: string;
  durationSec: number;
  proof: unknown;
}

export interface FinishContext {
  content: PlayContent;
  /**
   * Whether this player may play this game at all (a premium game, say). The host knows who has a
   * pass; omit it and every game is open.
   */
  canPlay?: (game: GameId) => Promise<boolean>;
  now?: Date;
}

/**
 * Records a finished puzzle after replaying the player's proof on the server. Only the first finish
 * counts: finishing again changes nothing and returns the same tags. The claimed time is clamped
 * between a plausible floor and the wall-clock time since the puzzle was opened.
 */
export async function recordGameFinish(
  db: GamesDb,
  userId: string,
  input: FinishInput,
  ctx: FinishContext,
): Promise<{ ok: boolean; tags: string[] }> {
  const { game, date } = input;
  if (!isGameId(game) || !isPlayableDate(date)) return { ok: false, tags: [] };
  if (ctx.canPlay && !(await ctx.canPlay(game))) return { ok: false, tags: [] };

  const verified = verifyGameResult({
    game,
    date,
    proof: input.proof,
    packs: await packsFor(db, ctx.content, game, { now: ctx.now }),
  });
  if (!verified) return { ok: false, tags: [] };

  const key = {
    userId_gameId_scope_puzzleDate: {
      userId,
      gameId: game,
      scope: LEADERBOARD_SCOPE,
      puzzleDate: date,
    },
  };
  const existing = await db.dailyGamePlay.findUnique({ where: key });
  if (existing?.completedAt) return { ok: true, tags: await finishTags(db, userId, game, date) };

  const now = ctx.now ?? new Date();
  const claimed = Number.isFinite(input.durationSec) ? Math.round(input.durationSec) : 0;
  const wall = existing
    ? Math.ceil((now.getTime() - existing.startedAt.getTime()) / 1000) + 5
    : Number.POSITIVE_INFINITY;
  const durationSec = Math.max(minPlausibleSeconds(game, verified), Math.min(claimed, wall));

  // Make sure the row exists, then finish it only if nobody else has: two requests racing both pass
  // the check above, and only one update matches `completedAt: null`.
  await db.dailyGamePlay.upsert({
    where: key,
    update: {},
    create: { userId, gameId: game, scope: LEADERBOARD_SCOPE, puzzleDate: date },
  });
  await db.dailyGamePlay.updateMany({
    where: { userId, gameId: game, scope: LEADERBOARD_SCOPE, puzzleDate: date, completedAt: null },
    data: {
      completedAt: now,
      solved: verified.solved,
      durationSec,
      moves: verified.moves ?? null,
      hints: verified.hints ?? null,
      correct: verified.correct ?? null,
      total: verified.total ?? null,
      firstShot: verified.firstShot ?? null,
      ...(verified.round && { round: verified.round as unknown as Prisma.InputJsonObject }),
    },
  });
  return { ok: true, tags: await finishTags(db, userId, game, date) };
}
