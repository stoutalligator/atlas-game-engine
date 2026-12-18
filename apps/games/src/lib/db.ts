import { type GamesDb, createGamesDb } from "@stoutalligator/engine/db";

// One client per server instance, created on first use so importing this never connects (builds stay quiet).
const globalForGames = globalThis as unknown as { gamesDb?: GamesDb };

export const gamesDb = new Proxy({} as GamesDb, {
  get(_t, prop) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    globalForGames.gamesDb ??= createGamesDb({
      connectionString: url,
      max: Number(process.env.GAMES_DB_POOL_MAX) || 3,
    });
    return Reflect.get(globalForGames.gamesDb, prop);
  },
});
