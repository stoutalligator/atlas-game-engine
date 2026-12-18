import path from "node:path";

import { GAME_CATALOG, type GameId, getLatestPack } from "@stoutalligator/engine/catalog";
import { packsFor as enginePacksFor } from "@stoutalligator/engine/db";

import { gamesDb } from "./db";

/** The engine package's folder: its Assumption Drift packs are read from here. */
const content = {
  contentRoot: path.join(process.cwd(), "node_modules", "@stoutalligator", "engine"),
};

export const packsFor = (game: GameId): Promise<unknown[]> =>
  enginePacksFor(gamesDb, content, game);
export const engineContent = content;

/** The latest live pack's games, in the pack's order. Every visitor plays these today. */
export function todaysGames() {
  const inPack = getLatestPack().games;
  return inPack
    .map((id) => GAME_CATALOG.find((g) => g.id === id))
    .filter((g): g is NonNullable<typeof g> => !!g);
}

export const isTodaysGame = (id: string) => getLatestPack().games.some((g) => g === id);
