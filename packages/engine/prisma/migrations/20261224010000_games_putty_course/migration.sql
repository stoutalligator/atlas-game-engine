-- Putty as a course of three holes: the two holes that go with a day's own. Additive and nullable
-- (a day without them plays the engine's defaults), so an engine that doesn't know of them is unaffected.
ALTER TABLE "games"."PuttySchedule" ADD COLUMN IF NOT EXISTS "secondId" TEXT;
ALTER TABLE "games"."PuttySchedule" ADD COLUMN IF NOT EXISTS "thirdId" TEXT;
CREATE UNIQUE INDEX "PuttySchedule_secondId_key" ON "games"."PuttySchedule"("secondId");
CREATE UNIQUE INDEX "PuttySchedule_thirdId_key" ON "games"."PuttySchedule"("thirdId");
ALTER TABLE "games"."PuttySchedule" ADD CONSTRAINT "PuttySchedule_secondId_fkey" FOREIGN KEY ("secondId") REFERENCES "games"."PuttyHole"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "games"."PuttySchedule" ADD CONSTRAINT "PuttySchedule_thirdId_fkey" FOREIGN KEY ("thirdId") REFERENCES "games"."PuttyHole"("id") ON DELETE SET NULL ON UPDATE CASCADE;
