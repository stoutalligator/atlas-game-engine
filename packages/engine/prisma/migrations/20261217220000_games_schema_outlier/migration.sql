-- Outlier (id black-swan): bank, entity, question, answer, schedule and guess tables move to the games schema
--
-- Safe in any order and on any database: tables still in "public" are MOVED (rows, indexes and
-- foreign keys come along); missing ones are CREATED; running it twice does nothing. Never drops data.

CREATE SCHEMA IF NOT EXISTS "games";

-- Rule-based questions match typos with public.levenshtein_less_equal(). The study site already installed it in
-- "public"; pinned there so a migration run with search_path = games cannot put it somewhere the client cannot see.
CREATE EXTENSION IF NOT EXISTS fuzzystrmatch WITH SCHEMA public;

-- 1. Move from public if still there.
ALTER TABLE IF EXISTS "public"."BlackSwanBank" SET SCHEMA "games";
ALTER TABLE IF EXISTS "public"."BlackSwanEntity" SET SCHEMA "games";
ALTER TABLE IF EXISTS "public"."BlackSwanQuestion" SET SCHEMA "games";
ALTER TABLE IF EXISTS "public"."BlackSwanQuestionAnswer" SET SCHEMA "games";
ALTER TABLE IF EXISTS "public"."BlackSwanSchedule" SET SCHEMA "games";
ALTER TABLE IF EXISTS "public"."BlackSwanGuess" SET SCHEMA "games";

-- 2. Create anything still missing.
CREATE TABLE IF NOT EXISTS "games"."BlackSwanBank" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "source" TEXT,
    "refreshedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BlackSwanBank_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "games"."BlackSwanEntity" (
    "id" TEXT NOT NULL,
    "bankId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "keys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "familiarity" DOUBLE PRECISION,
    "sourceId" TEXT,
    "attributes" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "BlackSwanEntity_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "games"."BlackSwanQuestion" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "bankId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "source" TEXT,
    "notes" TEXT,
    "summary" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "approvedAt" TIMESTAMP(3),

    CONSTRAINT "BlackSwanQuestion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "games"."BlackSwanQuestionAnswer" (
    "questionId" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "tier" TEXT NOT NULL,
    "fact" TEXT,

    CONSTRAINT "BlackSwanQuestionAnswer_pkey" PRIMARY KEY ("questionId","entityId")
);

CREATE TABLE IF NOT EXISTS "games"."BlackSwanSchedule" (
    "puzzleDate" TEXT NOT NULL,
    "slot" INTEGER NOT NULL,
    "questionId" TEXT NOT NULL,

    CONSTRAINT "BlackSwanSchedule_pkey" PRIMARY KEY ("puzzleDate","slot")
);

CREATE TABLE IF NOT EXISTS "games"."BlackSwanGuess" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "puzzleDate" TEXT NOT NULL,
    "slot" INTEGER NOT NULL,
    "questionId" TEXT NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "input" TEXT,
    "answer" TEXT,
    "tier" TEXT,
    "points" INTEGER,
    "position" DOUBLE PRECISION,

    CONSTRAINT "BlackSwanGuess_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "BlackSwanBank_slug_key" ON "games"."BlackSwanBank"("slug");
CREATE INDEX IF NOT EXISTS "BlackSwanEntity_keys_idx" ON "games"."BlackSwanEntity" USING GIN ("keys");
CREATE UNIQUE INDEX IF NOT EXISTS "BlackSwanEntity_bankId_label_key" ON "games"."BlackSwanEntity"("bankId", "label");
CREATE UNIQUE INDEX IF NOT EXISTS "BlackSwanQuestion_slug_key" ON "games"."BlackSwanQuestion"("slug");
CREATE INDEX IF NOT EXISTS "BlackSwanQuestion_status_category_idx" ON "games"."BlackSwanQuestion"("status", "category");
CREATE INDEX IF NOT EXISTS "BlackSwanQuestion_bankId_idx" ON "games"."BlackSwanQuestion"("bankId");
CREATE INDEX IF NOT EXISTS "BlackSwanQuestionAnswer_entityId_idx" ON "games"."BlackSwanQuestionAnswer"("entityId");
CREATE INDEX IF NOT EXISTS "BlackSwanSchedule_questionId_idx" ON "games"."BlackSwanSchedule"("questionId");
CREATE INDEX IF NOT EXISTS "BlackSwanGuess_questionId_puzzleDate_answer_idx" ON "games"."BlackSwanGuess"("questionId", "puzzleDate", "answer");
CREATE UNIQUE INDEX IF NOT EXISTS "BlackSwanGuess_userId_puzzleDate_slot_key" ON "games"."BlackSwanGuess"("userId", "puzzleDate", "slot");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BlackSwanEntity_bankId_fkey' AND connamespace = 'games'::regnamespace) THEN
    ALTER TABLE "games"."BlackSwanEntity" ADD CONSTRAINT "BlackSwanEntity_bankId_fkey"
      FOREIGN KEY ("bankId") REFERENCES "games"."BlackSwanBank"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BlackSwanQuestion_bankId_fkey' AND connamespace = 'games'::regnamespace) THEN
    ALTER TABLE "games"."BlackSwanQuestion" ADD CONSTRAINT "BlackSwanQuestion_bankId_fkey"
      FOREIGN KEY ("bankId") REFERENCES "games"."BlackSwanBank"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BlackSwanQuestionAnswer_questionId_fkey' AND connamespace = 'games'::regnamespace) THEN
    ALTER TABLE "games"."BlackSwanQuestionAnswer" ADD CONSTRAINT "BlackSwanQuestionAnswer_questionId_fkey"
      FOREIGN KEY ("questionId") REFERENCES "games"."BlackSwanQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BlackSwanQuestionAnswer_entityId_fkey' AND connamespace = 'games'::regnamespace) THEN
    ALTER TABLE "games"."BlackSwanQuestionAnswer" ADD CONSTRAINT "BlackSwanQuestionAnswer_entityId_fkey"
      FOREIGN KEY ("entityId") REFERENCES "games"."BlackSwanEntity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BlackSwanSchedule_questionId_fkey' AND connamespace = 'games'::regnamespace) THEN
    ALTER TABLE "games"."BlackSwanSchedule" ADD CONSTRAINT "BlackSwanSchedule_questionId_fkey"
      FOREIGN KEY ("questionId") REFERENCES "games"."BlackSwanQuestion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BlackSwanGuess_questionId_fkey' AND connamespace = 'games'::regnamespace) THEN
    ALTER TABLE "games"."BlackSwanGuess" ADD CONSTRAINT "BlackSwanGuess_questionId_fkey"
      FOREIGN KEY ("questionId") REFERENCES "games"."BlackSwanQuestion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- The player belongs to the study site's User table (one login across both sites). Prisma cannot model a
-- relation to a table outside this schema, so the foreign key is SQL-only, and only added where "User" exists.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'BlackSwanGuess_userId_fkey' AND connamespace = 'games'::regnamespace)
     AND to_regclass('public."User"') IS NOT NULL THEN
    ALTER TABLE "games"."BlackSwanGuess" ADD CONSTRAINT "BlackSwanGuess_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
