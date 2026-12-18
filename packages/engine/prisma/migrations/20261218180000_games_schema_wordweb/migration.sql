-- Word Web's queue moves from content/wordweb/queue.json into the database.
--
-- Safe in any order and on any database: creates the two tables if they are missing, and running it
-- twice does nothing. The rows are loaded separately (`pnpm wordweb:import`), never by a migration.

CREATE SCHEMA IF NOT EXISTS "games";

CREATE TABLE IF NOT EXISTS "games"."WordWebDay" (
    "puzzleDate" TEXT NOT NULL,
    "record" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WordWebDay_pkey" PRIMARY KEY ("puzzleDate")
);

CREATE TABLE IF NOT EXISTS "games"."WordWebEvergreen" (
    "id" TEXT NOT NULL,
    "record" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WordWebEvergreen_pkey" PRIMARY KEY ("id")
);
