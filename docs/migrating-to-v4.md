# Migrating a host to engine v4

v4 makes the engine the owner of every game, its content, its database tables and its play
recording. A host (the study site, the games site) now renders games and calls the engine for the
rest. The design is in [decoupling.md](decoupling.md); how databases get changed is in
[promotion.md](promotion.md).

## What changed

- **New entry `@stoutalligator/engine/db` (server only).** A Prisma client for the `games` Postgres
  schema (`createGamesDb({ connectionString, max })`), the content pipelines, the schedules the
  games read, play recording (`recordGameStart`, `recordGameFinish`), leaderboards, player stats
  and the alert builders. It needs `pg`; it never runs in the browser.
- **Tables moved from `public` to `games`.** Putty, Box Plot, Doodle, Outlier (`BlackSwan*`),
  Seafarer, `DailyGameSetting`, `DailyGamePlay`, `DailyGameSave`, `GamesPass` and
  `GamesPassPurchase`. The engine's migrations do the move (`ALTER TABLE ... SET SCHEMA`), so rows,
  including passes and purchases, are kept. Foreign keys to `public."User"` remain, written as SQL.
- **Packs.** `@stoutalligator/engine/catalog` exports `GAME_PACKS`, `latestLivePack`, `getPack`,
  `listPacks`, `gamesInPack`, `packsForGame`, `visiblePacks`, `unpackagedGames`. A host shows the
  latest live pack; drafts are never served. Archive: Box Plot, Cube Rush, Assumption Drift. Pack 1:
  Putty, Doodle, Outlier, Risk Pool, Word Web. Seafarer is in no pack until Pack 2.
- **Content lives in the engine repo.** Pipelines, source files and banks for Putty, Box Plot,
  Doodle, Outlier, Assumption Drift and Word Web moved here, still writing the same database.
  Hosts delete their copies and their pipeline workflows.
- **Storage key `atlas-games:v2` is now `atlas-games:v3`.** Local progress, streaks and help flags
  saved by v3.x are not read. This is intended: server data is cleared at the same time.
- **Removed:** unlimited and replay modes, and the game badges. The engine awards no badges.

## Order of work for a host

1. Make sure the database is migrated first: run the engine's migrations (the engine repo's `migrate`
   job, or `prisma migrate deploy` with a direct, non-pooler URL ending `?schema=games`). A host built
   against v4 fails on a database that still has the tables in `public`.
2. Bump `@stoutalligator/engine` to `^4.0.0`.
3. Create one `GamesDb` per server instance (`createGamesDb`, keep `max` at 1 to 3 on serverless).
   Do not add `?schema=` to its URL; the models name their schema.
4. Replace the host's own game queries with the engine functions: plays through `recordGameStart` and
   `recordGameFinish`, boards through `dailyLeaderboard`, `blackSwanLeaderboard`, `doodleLeaderboard`,
   `puttyLeaderboard`, `driftAllTimeLeaderboard` and `seafarerLeaderboard`, stats through
   `playerStats`.
5. Remove the host's Prisma models for moved tables, and any relations from `User` to them.
6. Read the pack list from the catalog entry instead of a host constant.

## Contracts a host must honour

- **Users.** The engine reads `public."User"` (`id`, `name`, `avatarColor`, `avatarIcon`,
  `hideFromLeaderboards`, `globalLeaderboards`) in its leaderboard queries. Renaming those columns
  breaks the engine.
- **One play per user, game and day** across every site. `recordGameFinish` keeps the first finish.
- **Passes.** `canPlay` is a callback the host supplies; the engine does not decide who has a pass.
  Stripe stays in the host. The host writes `GamesPass` and `GamesPassPurchase` through the engine's
  client.
- **Alerts.** The engine builds them, the host sends them.
- **Auth.** Two sites that share users must agree on `NEXTAUTH_SECRET`, the session cookie name and
  domain, the token claims, password hashing and the providers.

## Rollback

Releasing v4 changes no database. Tables move only when the migrate job (or a person) runs the
migrations. To go back, a host pins `3.18.0`; if the tables have already moved, move them back with
`ALTER TABLE games."X" SET SCHEMA public` for each moved table.
