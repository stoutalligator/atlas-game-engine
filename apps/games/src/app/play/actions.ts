"use server";

import type { BlackSwanDay, DoodleDay, DoodleResult, PuttyBestRound } from "@stoutalligator/engine";
import { isGameId } from "@stoutalligator/engine/catalog";
import {
  blackSwanLeaderboard,
  checkOutlierGuess,
  dailyLeaderboard,
  doodleLeaderboard,
  driftAllTimeLeaderboard,
  loadDoodleDay,
  loadGameSave,
  loadOutlierDay,
  lockOutlierGuess,
  openOutlierSlot,
  outlierDistribution,
  playMarks,
  puttyBestRound,
  puttyLeaderboard,
  recordGameFinish,
  recordGameStart,
  recordReplay,
  removeGameSave,
  replayMarks,
  saveGameSave,
  submitDoodleDay,
} from "@stoutalligator/engine/db";
import type { LeaderboardData } from "@stoutalligator/engine/db";
import type {
  BlackSwanDistribution,
  BlackSwanSlotResult,
  GuessMatch,
} from "@stoutalligator/engine/server";

import { gamesDb } from "@/lib/db";
import {
  engineContent,
  isAdmin,
  isPremium,
  isReplayDate,
  isUnreleased,
  mayPlayGame,
} from "@/lib/games";
import { signedInUserId } from "@/lib/session";

// Every action runs for the signed-in player; a guest gets null/false and the game keeps its own
// browser storage. Rules (one play per user, game and day; first finish counts) live in the engine.

/** Plays of an unreleased game are recorded for admins only. */
const mayRecord = async (game: string): Promise<boolean> =>
  !isGameId(game) || !isUnreleased(game) || (await isAdmin());

export async function startDailyGame(game: string, date: string): Promise<void> {
  const userId = await signedInUserId();
  if (userId && (await mayRecord(game))) await recordGameStart(gamesDb, userId, game, date);
}

export async function submitDailyGame(input: {
  game: string;
  date: string;
  durationSec: number;
  proof: unknown;
}): Promise<{ ok: boolean; tags: string[] }> {
  const userId = await signedInUserId();
  if (!userId) return { ok: false, tags: [] };
  const res = await recordGameFinish(gamesDb, userId, input, {
    content: engineContent,
    canPlay: mayRecord,
  });
  return { ok: res.ok, tags: res.tags };
}

/** The player's saved plays (game -> day -> mark) for the status chips and progress strip; null for a guest. */
export async function getDailyGameMarks(): Promise<Record<string, Record<string, string>> | null> {
  const userId = await signedInUserId();
  return userId ? playMarks(gamesDb, userId) : null;
}

export async function loadDailyGameSave(key: string): Promise<{ value: unknown | null } | null> {
  const userId = await signedInUserId();
  return userId ? { value: await loadGameSave(gamesDb, userId, String(key)) } : null;
}
export async function saveDailyGameSave(key: string, value: unknown): Promise<boolean> {
  const userId = await signedInUserId();
  return userId ? saveGameSave(gamesDb, userId, String(key), value) : false;
}
export async function removeDailyGameSave(key: string): Promise<void> {
  const userId = await signedInUserId();
  if (userId) await removeGameSave(gamesDb, userId, String(key));
}

/** A finished replay of an earlier day: a checkmark only, never a leaderboard entry. */
export async function recordDailyReplay(game: string, date: string): Promise<void> {
  const userId = await signedInUserId();
  if (userId && isReplayDate(date) && (await isPremium()) && (await mayRecord(String(game))))
    await recordReplay(gamesDb, userId, String(game), date);
}

/** The days the player has replayed (game -> dates); null for a guest. */
export async function getDailyReplays(): Promise<Record<string, string[]> | null> {
  const userId = await signedInUserId();
  return userId ? replayMarks(gamesDb, userId) : null;
}

/** Putty's best round of the day, to watch as a ghost; null for a guest or before the player's own is in. */
export async function getPuttyBestRound(date: string): Promise<PuttyBestRound | null> {
  const userId = await signedInUserId();
  if (!userId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return puttyBestRound(gamesDb, date, userId, { view: "global", circle: [userId] });
}

// ── Doodle ───────────────────────────────────────────────────────────────────
export async function loadDoodle(date: string): Promise<DoodleDay | null> {
  const userId = await signedInUserId();
  return userId ? loadDoodleDay(gamesDb, userId, date) : null;
}
export async function submitDoodle(
  date: string,
  puzzleId: string,
  strokes: unknown,
): Promise<DoodleResult | null> {
  const userId = await signedInUserId();
  return userId ? submitDoodleDay(gamesDb, userId, date, puzzleId, strokes) : null;
}

// ── Outlier (id black-swan) ──────────────────────────────────────────────────
export async function loadBlackSwan(date: string): Promise<BlackSwanDay | null> {
  const userId = await signedInUserId();
  return userId ? loadOutlierDay(gamesDb, userId, date) : null;
}
export async function openBlackSwanSlot(
  date: string,
  slot: number,
): Promise<{ remainingMs: number } | null> {
  const userId = await signedInUserId();
  return userId ? openOutlierSlot(gamesDb, userId, date, slot) : null;
}
export async function checkBlackSwanGuess(
  date: string,
  slot: number,
  input: string,
): Promise<GuessMatch | null> {
  const userId = await signedInUserId();
  return userId ? checkOutlierGuess(gamesDb, userId, date, slot, input) : null;
}
export async function lockBlackSwanGuess(
  date: string,
  slot: number,
  label: string | null,
  input: string,
): Promise<BlackSwanSlotResult | null> {
  const userId = await signedInUserId();
  return userId ? lockOutlierGuess(gamesDb, userId, date, slot, label, input) : null;
}
export async function blackSwanDistribution(date: string): Promise<BlackSwanDistribution | null> {
  const userId = await signedInUserId();
  return userId ? outlierDistribution(gamesDb, userId, date) : null;
}

// ── Leaderboard: global only for now; guests can look, signed-in players see their own rank ──────────
export async function getGameLeaderboard(
  game: string,
  date: string,
): Promise<LeaderboardData | null> {
  if (!isGameId(game) || !mayPlayGame(game, true) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const viewer = (await signedInUserId()) ?? "";
  const audience = { view: "global" as const, circle: viewer ? [viewer] : [] };
  switch (game) {
    case "sleight":
      return null;
    case "assumption-drift":
      return driftAllTimeLeaderboard(gamesDb, viewer, audience);
    case "black-swan":
      return blackSwanLeaderboard(gamesDb, date, viewer, audience);
    case "doodle":
      return doodleLeaderboard(gamesDb, date, viewer, audience);
    case "putty":
      return puttyLeaderboard(gamesDb, date, viewer, audience);
    case "seafarer":
      return null;
    default:
      return dailyLeaderboard(gamesDb, game, date, viewer, audience);
  }
}
