-- Plays, saves, settings and the Games Premium pass move to the games schema
--
-- Safe in any order and on any database: tables still in "public" are MOVED (rows, indexes and
-- foreign keys come along); missing ones are CREATED; running it twice does nothing. Never drops data.

CREATE SCHEMA IF NOT EXISTS "games";

-- The purchase status becomes the games schema's own enum (the study site keeps its own for exam purchases).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PurchaseStatus' AND typnamespace = 'games'::regnamespace) THEN
    CREATE TYPE "games"."PurchaseStatus" AS ENUM ('PENDING', 'PAID', 'REFUNDED', 'DISPUTED');
  END IF;
END $$;

-- 1. Move from public if still there.
ALTER TABLE IF EXISTS "public"."DailyGameSetting" SET SCHEMA "games";
ALTER TABLE IF EXISTS "public"."DailyGamePlay" SET SCHEMA "games";
ALTER TABLE IF EXISTS "public"."DailyGameSave" SET SCHEMA "games";
ALTER TABLE IF EXISTS "public"."GamesPass" SET SCHEMA "games";
ALTER TABLE IF EXISTS "public"."GamesPassPurchase" SET SCHEMA "games";

-- A moved table still has the study site's enum type: convert it, keeping every row.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_attribute a JOIN pg_type t ON t.oid = a.atttypid
    WHERE a.attrelid = to_regclass('games."GamesPassPurchase"') AND a.attname = 'status' AND t.typnamespace <> 'games'::regnamespace
  ) THEN
    ALTER TABLE "games"."GamesPassPurchase" ALTER COLUMN "status" DROP DEFAULT;
    ALTER TABLE "games"."GamesPassPurchase" ALTER COLUMN "status" TYPE "games"."PurchaseStatus" USING "status"::text::"games"."PurchaseStatus";
    ALTER TABLE "games"."GamesPassPurchase" ALTER COLUMN "status" SET DEFAULT 'PENDING';
  END IF;
END $$;

-- 2. Create anything still missing.
CREATE TABLE IF NOT EXISTS "games"."DailyGameSetting" (
    "gameId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyGameSetting_pkey" PRIMARY KEY ("gameId")
);

CREATE TABLE IF NOT EXISTS "games"."DailyGamePlay" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "gameId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "puzzleDate" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "solved" BOOLEAN NOT NULL DEFAULT false,
    "durationSec" INTEGER,
    "moves" INTEGER,
    "hints" INTEGER,
    "correct" INTEGER,
    "total" INTEGER,
    "score" INTEGER,
    "rarity" DOUBLE PRECISION,

    CONSTRAINT "DailyGamePlay_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "games"."DailyGameSave" (
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyGameSave_pkey" PRIMARY KEY ("userId","key")
);

CREATE TABLE IF NOT EXISTS "games"."GamesPass" (
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GamesPass_pkey" PRIMARY KEY ("userId")
);

CREATE TABLE IF NOT EXISTS "games"."GamesPassPurchase" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "email" TEXT NOT NULL,
    "status" "games"."PurchaseStatus" NOT NULL DEFAULT 'PENDING',
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'usd',
    "passMonths" INTEGER NOT NULL,
    "stripeCheckoutSession" TEXT NOT NULL,
    "stripePaymentIntent" TEXT,
    "receiptUrl" TEXT,
    "accessExpiresAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "refundedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GamesPassPurchase_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "DailyGamePlay_gameId_scope_puzzleDate_idx" ON "games"."DailyGamePlay"("gameId", "scope", "puzzleDate");
CREATE UNIQUE INDEX IF NOT EXISTS "DailyGamePlay_userId_gameId_scope_puzzleDate_key" ON "games"."DailyGamePlay"("userId", "gameId", "scope", "puzzleDate");
CREATE UNIQUE INDEX IF NOT EXISTS "GamesPassPurchase_stripeCheckoutSession_key" ON "games"."GamesPassPurchase"("stripeCheckoutSession");
CREATE UNIQUE INDEX IF NOT EXISTS "GamesPassPurchase_stripePaymentIntent_key" ON "games"."GamesPassPurchase"("stripePaymentIntent");
CREATE INDEX IF NOT EXISTS "GamesPassPurchase_userId_idx" ON "games"."GamesPassPurchase"("userId");

-- Players belong to the study site's User table (one login across both sites). Prisma cannot model a relation to
-- a table outside this schema, so these foreign keys are SQL-only, and only added where "User" exists.
DO $$
DECLARE
  fk RECORD;
BEGIN
  IF to_regclass('public."User"') IS NULL THEN
    RETURN;
  END IF;
  FOR fk IN SELECT * FROM (VALUES
    ('DailyGamePlay', 'DailyGamePlay_userId_fkey', 'CASCADE'),
    ('DailyGameSave', 'DailyGameSave_userId_fkey', 'CASCADE'),
    ('GamesPass', 'GamesPass_userId_fkey', 'CASCADE'),
    ('GamesPassPurchase', 'GamesPassPurchase_userId_fkey', 'SET NULL')
  ) AS v(tbl, name, on_delete)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = fk.name AND connamespace = 'games'::regnamespace) THEN
      EXECUTE format(
        'ALTER TABLE "games".%I ADD CONSTRAINT %I FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE %s ON UPDATE CASCADE',
        fk.tbl, fk.name, fk.on_delete);
    END IF;
  END LOOP;
END $$;
