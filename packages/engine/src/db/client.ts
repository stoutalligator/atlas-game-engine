// The engine's database client for the "games" schema. A host (the games site, the study site,
// a pipeline script) makes one with its connection string and passes it to the engine's
// content functions. No query-engine binary: Prisma talks to Postgres through the `pg` driver.

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "./generated/client.js";

export type GamesDb = PrismaClient;

export interface GamesDbOptions {
  /** A normal Postgres connection string. Do NOT add `?schema=`: the models name their schema. */
  connectionString: string;
  /** Most connections the pool opens. Serverless hosts keep this small (1–3). Default: the driver's (10). */
  max?: number;
}

export function createGamesDb({ connectionString, max }: GamesDbOptions): GamesDb {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString, ...(max ? { max } : {}) }) });
}
