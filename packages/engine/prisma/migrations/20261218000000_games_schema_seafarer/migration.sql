-- Seafarer: the voyage table moves to the games schema
--
-- Safe in any order and on any database: tables still in "public" are MOVED (rows, indexes and
-- foreign keys come along); missing ones are CREATED; running it twice does nothing. Never drops data.

CREATE SCHEMA IF NOT EXISTS "games";

-- 1. Move from public if still there.
ALTER TABLE IF EXISTS "public"."SeafarerVoyage" SET SCHEMA "games";

-- 2. Create anything still missing.
CREATE TABLE IF NOT EXISTS "games"."SeafarerVoyage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "packId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "localDate" TEXT NOT NULL,
    "stars" INTEGER NOT NULL,
    "days" INTEGER NOT NULL,
    "cargo" INTEGER NOT NULL DEFAULT 0,
    "restarts" INTEGER NOT NULL DEFAULT 0,
    "taps" JSONB NOT NULL,
    "durationSec" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SeafarerVoyage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "SeafarerVoyage_userId_packId_localDate_idx" ON "games"."SeafarerVoyage"("userId", "packId", "localDate");
CREATE INDEX IF NOT EXISTS "SeafarerVoyage_packId_idx" ON "games"."SeafarerVoyage"("packId");
CREATE UNIQUE INDEX IF NOT EXISTS "SeafarerVoyage_userId_packId_number_key" ON "games"."SeafarerVoyage"("userId", "packId", "number");

-- The player belongs to the study site's User table (one login across both sites). Prisma cannot model a
-- relation to a table outside this schema, so the foreign key is SQL-only, and only added where "User" exists.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SeafarerVoyage_userId_fkey' AND connamespace = 'games'::regnamespace)
     AND to_regclass('public."User"') IS NOT NULL THEN
    ALTER TABLE "games"."SeafarerVoyage" ADD CONSTRAINT "SeafarerVoyage_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
