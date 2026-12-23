-- Putty's best round as a ghost: a checked round's shots with their swings, for other players to
-- watch once they have finished the same hole. Additive and nullable.
ALTER TABLE "games"."DailyGamePlay" ADD COLUMN IF NOT EXISTS "round" JSONB;
