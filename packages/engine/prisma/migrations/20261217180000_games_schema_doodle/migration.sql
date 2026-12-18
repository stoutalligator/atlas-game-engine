-- Doodle's tables move into the engine's "games" schema. DoodleSubmission keeps its foreign key to the study site's "User" (added only where that table exists).
--
-- Safe in any order and on any database: tables still in "public" are MOVED (rows, indexes and
-- foreign keys come along); missing ones are CREATED; running it twice does nothing. Never drops data.

CREATE SCHEMA IF NOT EXISTS "games";

-- 1. Move from public if still there.
ALTER TABLE IF EXISTS "public"."DoodleSource" SET SCHEMA "games";
ALTER TABLE IF EXISTS "public"."DoodleVariant" SET SCHEMA "games";
ALTER TABLE IF EXISTS "public"."DoodleSchedule" SET SCHEMA "games";
ALTER TABLE IF EXISTS "public"."DoodleSubmission" SET SCHEMA "games";

-- 2. Create anything still missing.
CREATE TABLE IF NOT EXISTS "games"."DoodleSource" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "prompt" TEXT,
    "height" INTEGER NOT NULL,
    "geometry" JSONB NOT NULL,
    "provenance" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DoodleSource_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "games"."DoodleVariant" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "difficulty" TEXT NOT NULL,
    "mask" JSONB NOT NULL,
    "metrics" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "rejectReason" TEXT,
    "reviewNote" TEXT,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DoodleVariant_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "games"."DoodleSchedule" (
    "puzzleDate" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DoodleSchedule_pkey" PRIMARY KEY ("puzzleDate")
);

CREATE TABLE IF NOT EXISTS "games"."DoodleSubmission" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "puzzleDate" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "precision" DOUBLE PRECISION NOT NULL,
    "coverage" DOUBLE PRECISION NOT NULL,
    "strokes" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DoodleSubmission_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "DoodleSource_status_idx" ON "games"."DoodleSource"("status");
CREATE INDEX IF NOT EXISTS "DoodleVariant_status_difficulty_idx" ON "games"."DoodleVariant"("status", "difficulty");
CREATE INDEX IF NOT EXISTS "DoodleVariant_sourceId_idx" ON "games"."DoodleVariant"("sourceId");
CREATE INDEX IF NOT EXISTS "DoodleSchedule_variantId_idx" ON "games"."DoodleSchedule"("variantId");
CREATE UNIQUE INDEX IF NOT EXISTS "DoodleSubmission_userId_puzzleDate_key" ON "games"."DoodleSubmission"("userId", "puzzleDate");
CREATE INDEX IF NOT EXISTS "DoodleSubmission_createdAt_idx" ON "games"."DoodleSubmission"("createdAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DoodleVariant_sourceId_fkey' AND connamespace = 'games'::regnamespace) THEN
    ALTER TABLE "games"."DoodleVariant" ADD CONSTRAINT "DoodleVariant_sourceId_fkey"
      FOREIGN KEY ("sourceId") REFERENCES "games"."DoodleSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DoodleSchedule_variantId_fkey' AND connamespace = 'games'::regnamespace) THEN
    ALTER TABLE "games"."DoodleSchedule" ADD CONSTRAINT "DoodleSchedule_variantId_fkey"
      FOREIGN KEY ("variantId") REFERENCES "games"."DoodleVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DoodleSubmission_userId_fkey' AND connamespace = 'games'::regnamespace) AND to_regclass('public."User"') IS NOT NULL THEN
    ALTER TABLE "games"."DoodleSubmission" ADD CONSTRAINT "DoodleSubmission_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
