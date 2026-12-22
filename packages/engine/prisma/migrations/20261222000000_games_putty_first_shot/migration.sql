-- Putty long drive events: the first shot's distance. Additive and nullable.
ALTER TABLE "games"."DailyGamePlay" ADD COLUMN "firstShot" DOUBLE PRECISION;
