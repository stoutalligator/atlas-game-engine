import path from "node:path";

import { getServerSession } from "next-auth";

import {
  GAME_CATALOG,
  type GameId,
  type GamePack,
  getLatestPack,
  getPack,
  listPacks,
  packsForGame,
} from "@stoutalligator/engine/catalog";
import { packsFor as enginePacksFor, gamesEntitlement } from "@stoutalligator/engine/db";

import { authOptions } from "./auth";
import { gamesDb } from "./db";
import { signedInUserId } from "./session";

/** The engine package's folder: its Assumption Drift packs are read from here. */
const content = {
  contentRoot: path.join(process.cwd(), "node_modules", "@stoutalligator", "engine"),
};

/** Days back a premium player may replay. */
export const REPLAY_DAYS = 14;

export const packsFor = (game: GameId, daysBack = 1): Promise<unknown[]> =>
  enginePacksFor(gamesDb, content, game, { daysBack });
export const engineContent = content;

/** Whether the signed-in player has Games Premium (pass, exam/course pass, or staff). False for guests. */
export async function isPremium(): Promise<boolean> {
  const userId = await signedInUserId();
  return userId ? (await gamesEntitlement(gamesDb, userId)).premium : false;
}

/** Whether the visitor is an admin. Admins alone see and play unreleased (draft) packs. */
export async function isAdmin(): Promise<boolean> {
  const session = await getServerSession(authOptions);
  return session?.user?.role === "ADMIN";
}

/** Whether a game is in an unreleased pack and in no released one. */
export const isUnreleased = (game: GameId): boolean =>
  packsForGame(game).length === 0 &&
  listPacks({ includeDraft: true }).some((p) => p.games.includes(game));

/** The packs a visitor may open: every live pack for premium, the latest only otherwise, and drafts too for admins. */
export const visiblePacks = (premium: boolean, admin = false): readonly GamePack[] => {
  if (admin) return listPacks({ includeDraft: true });
  return premium ? listPacks() : [getLatestPack()];
};

/** The pack to show: the requested one if the visitor may open it, else the latest. */
export function resolvePack(requested: string | undefined, premium: boolean): GamePack {
  const pack = requested ? getPack(requested) : undefined;
  return pack && visiblePacks(premium).some((p) => p.id === pack.id) ? pack : getLatestPack();
}

export const gamesOf = (pack: GamePack) =>
  pack.games
    .map((id) => GAME_CATALOG.find((g) => g.id === id))
    .filter((g): g is NonNullable<typeof g> => !!g);

/**
 * Whether a visitor may play a game at all: in the latest pack for everyone, in any live pack for
 * premium, and in an unreleased pack for admins only.
 */
export const mayPlayGame = (game: GameId, premium: boolean, admin = false): boolean => {
  if (isUnreleased(game)) return admin;
  return premium ? packsForGame(game).length > 0 : getLatestPack().games.some((g) => g === game);
};

/** Today's (UTC) date and the earlier days a premium player may replay, newest first. */
export function replayDates(now = new Date()): string[] {
  return Array.from({ length: REPLAY_DAYS }, (_, i) =>
    new Date(now.getTime() - (i + 1) * 86_400_000).toISOString().slice(0, 10),
  );
}
export const isReplayDate = (date: string) => replayDates().includes(date);
