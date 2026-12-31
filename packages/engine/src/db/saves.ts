// A player's saved game state on the server (DailyGameSave), so a puzzle played on one device opens as
// they left it on another. The engine keeps a day's progress and the player's history under its own
// storage keys ("atlas-games:v3:<game>:<YYYY-MM-DD>" or "...:history"); a host's save actions pass them
// through here. Used by every site that plays the games.
//
// "...:replays" is the days a player finished again after the fact. It only drives the checkmarks on a
// calendar: replays never touch DailyGamePlay, so they never count toward leaderboards or streaks.

import { isGameId } from "../catalog.js";
import type { GamesDb } from "./client.js";
import type { Prisma } from "./generated/client.js";
import { LEADERBOARD_SCOPE } from "./play.js";

const KEY = /^atlas-games:v3:([a-z][a-z-]{0,39}):(\d{4}-\d{2}-\d{2}|history|replays)$/;
/** A day's board is a few KB; history grows by one small entry a day. */
const MAX_BYTES = 200_000;

export function parseGameSaveKey(
  key: unknown,
): { game: string; history: boolean; replays: boolean; date: string | null } | null {
  if (typeof key !== "string") return null;
  const m = KEY.exec(key);
  if (!m || !isGameId(m[1])) return null;
  const history = m[2] === "history";
  const replays = m[2] === "replays";
  return { game: m[1], history, replays, date: history || replays ? null : m[2] };
}

/**
 * A day's save is kept this many days after its puzzle date, then pruned. What a player keeps for good is
 * elsewhere: the history save ("...:history", the game's own stats) and DailyGamePlay (scores,
 * leaderboards, streaks).
 */
export const DAY_SAVE_KEEP_DAYS = 60;

/** The earliest puzzle date whose day save is kept (UTC; players a day either side make no odds at 60). */
export function daySaveCutoff(now = new Date(), keepDays = DAY_SAVE_KEEP_DAYS): string {
  return new Date(now.getTime() - keepDays * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Games whose day save is kept only while that day is still someone's today. Putty: a round is only ever
 * resumed on its own day, and its stats live in the history save.
 */
export const CURRENT_DAY_ONLY_GAMES: ReadonlySet<string> = new Set(["putty"]);

/**
 * The earliest date that is still "today" somewhere (the calendar at UTC-12). Puzzle dates are the
 * player's local date, so anything earlier is a finished day for everyone.
 */
export function earliestCurrentDate(now = new Date()): string {
  return new Date(now.getTime() - 12 * 3_600_000).toISOString().slice(0, 10);
}

/** The earliest puzzle date whose day save this game keeps. */
export function daySaveCutoffFor(game: string, now = new Date()): string {
  return CURRENT_DAY_ONLY_GAMES.has(game) ? earliestCurrentDate(now) : daySaveCutoff(now);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

export async function loadGameSave(
  db: GamesDb,
  userId: string,
  key: string,
): Promise<unknown | null> {
  if (!parseGameSaveKey(key)) return null;
  const row = await db.dailyGameSave.findUnique({
    where: { userId_key: { userId, key } },
    select: { value: true },
  });
  return row?.value ?? null;
}

export async function saveGameSave(
  db: GamesDb,
  userId: string,
  key: string,
  value: unknown,
): Promise<boolean> {
  const parsed = parseGameSaveKey(key);
  if (!parsed || value === undefined) return false;
  // A day past keeping (an old board a device still holds): accepted, but not stored again.
  if (parsed.date && parsed.date < daySaveCutoffFor(parsed.game)) return true;
  let next = value;
  // History and replays are one entry per day; two devices may each know days the other doesn't, so
  // keep both.
  if (parsed.history || parsed.replays) {
    if (!isRecord(value)) return false;
    const existing = await loadGameSave(db, userId, key);
    next = { ...(isRecord(existing) ? existing : {}), ...value };
  }
  const json = JSON.stringify(next);
  if (json.length > MAX_BYTES) return false;
  const data = JSON.parse(json) as Prisma.InputJsonValue;
  await db.dailyGameSave.upsert({
    where: { userId_key: { userId, key } },
    create: { userId, key, value: data },
    update: { value: data },
  });
  return true;
}

export async function removeGameSave(db: GamesDb, userId: string, key: string): Promise<void> {
  if (!parseGameSaveKey(key)) return;
  await db.dailyGameSave.deleteMany({ where: { userId, key } });
}

/** A day's status from the saved plays: p = started, f = finished unsolved, s = solved. */
export type PlayMark = "p" | "f" | "s";

/** The player's saved plays as game -> day -> mark, for the daily game status tags. */
export async function playMarks(
  db: GamesDb,
  userId: string,
): Promise<Record<string, Record<string, PlayMark>>> {
  const rows = await db.dailyGamePlay.findMany({
    where: { userId, scope: LEADERBOARD_SCOPE },
    orderBy: { puzzleDate: "desc" },
    select: { gameId: true, puzzleDate: true, completedAt: true, solved: true },
    take: 2000,
  });
  const out: Record<string, Record<string, PlayMark>> = {};
  for (const r of rows) {
    const days = out[r.gameId] ?? {};
    days[r.puzzleDate] = !r.completedAt ? "p" : r.solved ? "s" : "f";
    out[r.gameId] = days;
  }
  return out;
}

/** Notes that the player finished an earlier day's puzzle again. */
export async function recordReplay(
  db: GamesDb,
  userId: string,
  game: string,
  date: string,
): Promise<boolean> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  return saveGameSave(db, userId, `atlas-games:v3:${game}:replays`, { [date]: 1 });
}

/** The days the player has replayed, as game -> dates. */
export async function replayMarks(db: GamesDb, userId: string): Promise<Record<string, string[]>> {
  const rows = await db.dailyGameSave.findMany({
    where: { userId, key: { endsWith: ":replays" } },
    select: { key: true, value: true },
  });
  const out: Record<string, string[]> = {};
  for (const r of rows) {
    const parsed = parseGameSaveKey(r.key);
    if (parsed?.replays && isRecord(r.value)) out[parsed.game] = Object.keys(r.value);
  }
  return out;
}

const PRUNE_BATCH = 5000;
const ANY_GAME = "[a-z][a-z-]*";

/** Deletes day saves (never history) of games matching `game`, a regex, dated before `cutoff`, in batches. */
async function deleteDaySaves(db: GamesDb, game: string, cutoff: string): Promise<number> {
  const pattern = `^atlas-games:v3:${game}:[0-9]{4}-[0-9]{2}-[0-9]{2}$`;
  let total = 0;
  for (let batch = 0; batch < 40; batch++) {
    const n = await db.$executeRaw`
      DELETE FROM "games"."DailyGameSave" WHERE ctid IN (
        SELECT ctid FROM "games"."DailyGameSave"
        WHERE "key" ~ ${pattern} AND right("key", 10) < ${cutoff}
        LIMIT ${PRUNE_BATCH}
      )`;
    total += n;
    if (n < PRUNE_BATCH) break;
  }
  return total;
}

/**
 * Deletes day saves past keeping: every game's after DAY_SAVE_KEEP_DAYS, and those of CURRENT_DAY_ONLY_GAMES
 * once their day is over everywhere. History saves are never touched. A host runs it from its daily job.
 */
export async function pruneOldGameSaves(db: GamesDb, now = new Date()): Promise<number> {
  let total = 0;
  try {
    total += await deleteDaySaves(db, ANY_GAME, daySaveCutoff(now));
    for (const game of CURRENT_DAY_ONLY_GAMES)
      total += await deleteDaySaves(db, game, earliestCurrentDate(now));
  } catch (err) {
    console.error("[games] pruning old day saves failed", err);
  }
  return total;
}
