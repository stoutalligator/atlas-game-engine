-- Box Plot's tables move into the engine's "games" schema.
--
-- Safe in any order and on any database: tables still in "public" are MOVED (rows, indexes and
-- foreign keys come along); missing ones are CREATED; running it twice does nothing. Never drops data.

CREATE SCHEMA IF NOT EXISTS "games";

-- 1. Move from public if still there.
ALTER TABLE IF EXISTS "public"."BoxPlotSource" SET SCHEMA "games";
ALTER TABLE IF EXISTS "public"."BoxPlotVariant" SET SCHEMA "games";
ALTER TABLE IF EXISTS "public"."BoxPlotSchedule" SET SCHEMA "games";

-- 2. Create anything still missing.
CREATE TABLE IF NOT EXISTS "games"."BoxPlotSource" (
    "id" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "picture" JSONB NOT NULL,
    "provenance" JSONB,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BoxPlotSource_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "games"."BoxPlotVariant" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "difficulty" TEXT NOT NULL,
    "effort" INTEGER NOT NULL,
    "size" INTEGER NOT NULL,
    "picture" JSONB NOT NULL,
    "metrics" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "rejectReason" TEXT,
    "reviewNote" TEXT,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BoxPlotVariant_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "games"."BoxPlotSchedule" (
    "puzzleDate" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BoxPlotSchedule_pkey" PRIMARY KEY ("puzzleDate")
);

CREATE INDEX IF NOT EXISTS "BoxPlotSource_status_idx" ON "games"."BoxPlotSource"("status");
CREATE INDEX IF NOT EXISTS "BoxPlotVariant_status_kind_idx" ON "games"."BoxPlotVariant"("status", "kind");
CREATE INDEX IF NOT EXISTS "BoxPlotVariant_sourceId_idx" ON "games"."BoxPlotVariant"("sourceId");
CREATE INDEX IF NOT EXISTS "BoxPlotSchedule_variantId_idx" ON "games"."BoxPlotSchedule"("variantId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BoxPlotVariant_sourceId_fkey' AND connamespace = 'games'::regnamespace) THEN
    ALTER TABLE "games"."BoxPlotVariant" ADD CONSTRAINT "BoxPlotVariant_sourceId_fkey"
      FOREIGN KEY ("sourceId") REFERENCES "games"."BoxPlotSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BoxPlotSchedule_variantId_fkey' AND connamespace = 'games'::regnamespace) THEN
    ALTER TABLE "games"."BoxPlotSchedule" ADD CONSTRAINT "BoxPlotSchedule_variantId_fkey"
      FOREIGN KEY ("variantId") REFERENCES "games"."BoxPlotVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
