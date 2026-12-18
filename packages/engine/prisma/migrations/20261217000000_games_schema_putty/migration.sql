-- Putty's tables move into the engine's own "games" schema.
--
-- Safe in either order and on any database:
--   * a database that already has the tables in "public" (the study site made them in
--     20261215230000_putty): they are MOVED, so every row, index and foreign key comes along;
--   * a database that has never seen them (a fresh games-only database): they are CREATED;
--   * a database where this already ran: nothing happens.
-- The study site has the matching guarded move in its own history, so whichever repo's
-- migration runs first, the other finds nothing left to do. Nothing here drops data.

CREATE SCHEMA IF NOT EXISTS "games";

-- 1. Move from public if they are still there (parent table first; foreign keys follow).
ALTER TABLE IF EXISTS "public"."PuttyHole" SET SCHEMA "games";
ALTER TABLE IF EXISTS "public"."PuttySchedule" SET SCHEMA "games";
ALTER TABLE IF EXISTS "public"."PuttyHoleReport" SET SCHEMA "games";

-- 2. Create anything still missing.
CREATE TABLE IF NOT EXISTS "games"."PuttyHole" (
    "id" TEXT NOT NULL,
    "puzzleDate" TEXT NOT NULL,
    "variant" INTEGER NOT NULL,
    "par" INTEGER NOT NULL,
    "feature" TEXT NOT NULL,
    "summary" JSONB NOT NULL,
    "botBest" INTEGER NOT NULL,
    "botMean" DOUBLE PRECISION NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "rejectReason" TEXT,
    "reviewNote" TEXT,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PuttyHole_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "games"."PuttySchedule" (
    "puzzleDate" TEXT NOT NULL,
    "holeId" TEXT NOT NULL,
    "variant" INTEGER NOT NULL,
    "unreviewed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PuttySchedule_pkey" PRIMARY KEY ("puzzleDate")
);

CREATE TABLE IF NOT EXISTS "games"."PuttyHoleReport" (
    "id" TEXT NOT NULL,
    "holeId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "shot" TEXT,
    "reportedBy" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "resolution" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PuttyHoleReport_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "PuttyHole_puzzleDate_status_idx" ON "games"."PuttyHole"("puzzleDate", "status");
CREATE INDEX IF NOT EXISTS "PuttyHole_status_feature_idx" ON "games"."PuttyHole"("status", "feature");
CREATE UNIQUE INDEX IF NOT EXISTS "PuttySchedule_holeId_key" ON "games"."PuttySchedule"("holeId");
CREATE INDEX IF NOT EXISTS "PuttyHoleReport_status_category_idx" ON "games"."PuttyHoleReport"("status", "category");
CREATE INDEX IF NOT EXISTS "PuttyHoleReport_holeId_idx" ON "games"."PuttyHoleReport"("holeId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PuttySchedule_holeId_fkey' AND connamespace = 'games'::regnamespace) THEN
    ALTER TABLE "games"."PuttySchedule" ADD CONSTRAINT "PuttySchedule_holeId_fkey"
      FOREIGN KEY ("holeId") REFERENCES "games"."PuttyHole"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PuttyHoleReport_holeId_fkey' AND connamespace = 'games'::regnamespace) THEN
    ALTER TABLE "games"."PuttyHoleReport" ADD CONSTRAINT "PuttyHoleReport_holeId_fkey"
      FOREIGN KEY ("holeId") REFERENCES "games"."PuttyHole"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
