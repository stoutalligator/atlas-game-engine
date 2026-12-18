# Phase 1 task list

Companion to [decoupling.md](decoupling.md). Order matters: each stage lists what it needs
first. Sizes are rough: S under a day, M a few days, L about a week or more.

Repos: **E** = atlas-game-engine, **A** = atlas (study site), **C** = atlas-companion.
Rule for every stage touching the database: write the migration, and the user runs it,
develop first, then staging, then production.

## Stage 0: Prototype (blocks everything else)

Goal: prove the engine can own a content pipeline and its tables, in a `games` Postgres
schema, behind its own DB client. Use **Putty**, because it has content, a schedule, a
pipeline and an admin, but is smaller than Outlier.

- [x] **0.1 (E, S)** Add `packages/engine/prisma/schema.prisma` with `schemas = ["games"]`,
  declaring only `PuttyHole`, `PuttySchedule`, `PuttyHoleReport`.
- [x] **0.2 (E, M)** Write the migration that creates the `games` schema, moves the three
  tables with `ALTER TABLE ... SET SCHEMA`, and recreates their `User` foreign keys as raw
  SQL, preserving cascade-on-delete. Apply to the local Postgres first.
- [x] **0.3 (E, M)** Add a repository interface (`PuttyRepo`: today's hole, schedule for a
  date, record a report) and a Prisma-backed implementation. Export from `/server`.
- [x] **0.4 (E, M)** Move `puttyPipeline` and the schedule logic out of Atlas `src/lib` into
  the engine as a script. Run it against develop.
- [x] **0.5 (A, S)** In a scratch branch, point one Atlas call site at the engine's
  `PuttyRepo`. Confirm Atlas's own `prisma generate` and a `db push` do not try to drop the
  moved tables (Atlas no longer lists the `games` schema).
- [x] **0.6 (E, S)** Write up the result in decoupling.md. **Go/no-go.** If the foreign keys
  or multi-schema prove awkward, fall back to two schema files in `public` and note why.

Done when (verified on develop 2026-12-17, see decoupling.md section 13; the deployed develop study site needs Atlas's matching change): Putty plays on the Atlas develop site with its content read through the engine,
and neither repo's Prisma wants to drop or alter the other's tables.

## Stage 1: Packs (needs 0.6)

- [x] **1.1 (E, S)** Add `GamePack` with `status: "draft" | "live"`, plus `listPacks`,
  `getLatestPack` (highest-order live pack), `getPack`, `gamesInPack`. Export from `/catalog`.
- [x] **1.2 (E, S)** Define **Archive** (Box Plot, Cube Rush, Assumption Drift) and **Pack 1**
  (Putty, Doodle, Outlier, Risk Pool, Word Web), both `live`; Pack 1 is the latest. Leave Seafarer in no pack.
- [x] **1.3 (E, S)** Tests: every pack has 3 to 5 games, every id resolves in the catalog, no
  draft pack is returned by `getLatestPack`.
- [x] **1.4 (E, S)** Playground gets a pack switcher so packs can be tried before release.

## Stage 2: Move the content layers (needs 0.6; can run in parallel per game)

Same shape as the prototype for each game. Order from simplest: Box Plot, Doodle, Outlier.

- [x] **2.1 (E, M)** Box Plot: tables, repo, pipeline, schedule. Tables: `BoxPlotSource`,
  `BoxPlotVariant`, `BoxPlotSchedule`. **Engine side done** on `feature/box-plot-content` (tables and
  migration, pipeline, rules, alerts, sources and scripts). Still to do for Box Plot: Atlas swaps its
  calls over, and the migration is run on develop at the same moment (stage 4 / the next Atlas PR).
- [x] **2.2 (E, M)** Doodle: `DoodleSource`, `DoodleVariant`, `DoodleSchedule`,
  `DoodleSubmission` (cleared in stage 6), plus the Doodle label and submission logic.
  **Engine side done** on `feature/doodle-content`: tables and migration, pipeline, rules, labels,
  alerts, 193 source files, authoring scripts (`doodle:*`). Verified on PGlite: Atlas history then the
  engine migration (twice) is idempotent, `migrate diff` reports no difference, and the pipeline made
  476 candidates. `DoodleSubmission.userId` has no modelled relation; its FK to `public."User"` is
  created in SQL only when that table exists. Still to do: the play flow (`doodleSubmissions.ts`) is
  task 2.7, and Atlas swaps its calls over when the tables move.
- [x] **2.3 (E, L)** Outlier: `BlackSwanBank`, `BlackSwanEntity`, `BlackSwanQuestion`,
  `BlackSwanQuestionAnswer`, `BlackSwanSchedule`, `BlackSwanGuess`, plus the rule library, the
  aliases and plan code. **Engine side done** on `feature/outlier-content` (stacked on
  `feature/doodle-content`): tables and migration, `content/outlier/` (rules, summaries, tiers,
  matching), question loading, day planning and status (`content/rules.ts`), and the pipeline
  scripts (`outlier:bank|build|review|schedule|convert`). Verified on PGlite: Atlas history then the
  engine migration (twice) is idempotent, no drift, a bank built a question, a typo matched through
  `levenshtein_less_equal`, and a day was planned and saved.
  Findings: (1) the driver adapter sets `search_path = games`, so the typo query now calls
  `public.levenshtein_less_equal` and the migration pins `fuzzystrmatch` to `public`.
  (2) `BlackSwanGuess.userId` is SQL-only like Doodle. (3) The scripts' download cache
  (`scripts/outlier/.cache`, about 390 MB in Atlas) is git-ignored and was not copied; copy it from
  Atlas before refreshing a bank. (4) Guess writes and the play flow are task 2.7.
- [x] **2.4 (E, S)** Assumption Drift and Word Web: move the JSON packs from Atlas
  `src/packs/` into the engine repo. Kept as files. **Engine side done** on `feature/file-content`
  (stacked on `feature/outlier-content`): `content/assumption-drift` (all packs), `content/wordweb`
  (bank and queue), `loadDriftPacks(dir)`, `readWordWebQueue(dir)`, `wordWebPuzzlesFor` and
  `wordWebQueueStatus` in the `/db` entry, and the `wordweb:check|plan|report` scripts. The Word Web
  queue workflow (it commits `queue.json`) moves to this repo with 2.8; until then Atlas's copy and
  the engine's copy can drift, so the queue must be copied again at cutover. The files are bundled
  into the host's build, so a host needs them at the path it passes in (the games site: this package's
  `content/`; Atlas, if it ever needs them, gets them from the package).
- [x] **2.5 (E, M)** Seafarer: move `SeafarerVoyage` and `lib/seafarer*` so the ownership is
  clean, even though it is in no pack yet. **Engine side done** on `feature/seafarer-content`
  (stacked on `feature/file-content`): `games.SeafarerVoyage` (idempotent move, SQL-only User FK,
  verified on PGlite with a row kept and no drift), and the calendar (`SEAFARER_SEASONS`,
  `seasonPack`, `liveChallenge`) in the catalog entry. Not moved: `recordSeafarerVoyage` and
  `loadSeafarerState` (play flow, task 2.7) and `seafarerTileThemes` (Atlas styling, goes in stage 4).
- [x] **2.6 (E, M)** Plays, saves and settings tables: move `DailyGamePlay`, `DailyGameSave`,
  `DailyGameSetting` into the `games` schema, and `GamesPass` and `GamesPassPurchase` too.
  Keep every row of the pass and purchase tables. **Engine side done** on `feature/plays-tables`
  (stacked on `feature/seafarer-content`): idempotent move migration, verified on PGlite with a
  paid purchase, a pass and a play kept, the four `userId` foreign keys back (purchases stay
  `SET NULL`, so a deleted account keeps its financial record), and no drift. Findings:
  (1) `GamesPassPurchase.status` used the study site's `PurchaseStatus` enum; the migration makes
  the games schema its own enum and converts the column in place (`USING status::text`), keeping
  every row. (2) Atlas loses its Prisma relations to these tables (`User.dailyGamePlays` and the
  pass includes), so admin and stats queries that join them must read both schemas explicitly in
  stage 4. (3) The Stripe checkout and webhook for the pass still live in Atlas and write through
  the engine client; `hasGamesPremium` also reads Atlas's exam purchases, so it stays host-side.
- [x] **2.8 (E, L)** Promotion for the `games` schema, in the engine repo: develop, staging,
  main. **Done** on `feature/promotion` (stacked on `feature/play-server`); design in
  `docs/promotion.md`. `scripts/promote.ts` (pure core in `scripts/lib/promote.ts`, 7 tests) is
  schema-aware and compares only content tables. Verified on two PGlite databases standing in for
  develop and staging: dry run, apply, verified rerun with no differences, production refused
  without `--confirm-production`. Two rules added beyond Atlas's script: each database owns schedule
  days that are already playable, and a row the target still references (a hole on a played day, a
  question with guesses) is kept instead of blocking the promotion. Workflows: `ci.yml` gains
  `migrate` and `promote` jobs and the `staging` branch; `promote-preview.yml`; `pipelines.yml`
  (Putty, Box Plot, Doodle); `wordweb-queue.yml`. All database workflows stay off until the
  repository variable `GAMES_DB_AUTOMATION` is `on`, so merging them cannot move any tables. The
  user needs to: create the `staging` branch, add the three `DATABASE_URL_*` secrets, add reviewers to
  the `production` environment. Atlas's `content-promote.ts` drops the moved tables in stage 4, and
  its Putty, Box Plot, Doodle and Word Web workflows are deleted then. Lost in the move: those
  workflows emailed admins through the study site; here alerts are workflow warnings until the games
  site has its own admin.
## Stage 3: Release v4 (needs stages 1 and 2)

- [x] **3.1 (E, S)** Bump to 4.0.0 and write the migration notes for hosts. Notes are in `docs/migrating-to-v4.md`. `publish.yml` sets the published version from the tag; `packages/engine/package.json` is bumped to match.
- [x] **3.2 (E, S)** Bump the storage key `atlas-games:v2` to `v3`. Changed in `core/storage.ts`, `Shell.tsx`, `Seafarer.tsx`, the playground and the schema comment.
- [x] **3.3 (E, S)** Tag and publish (the `v*` tag triggers `publish.yml`). The user pushes it.

## Stage 4: Atlas cutover (needs 3.3)

Do on a feature branch off develop, then promote through the usual PRs.

- [x] **4.1 (A, S)** Upgrade to engine v4. Done on Atlas `feature/engine-4-cutover`: engine ^4.0.1 (4.0.0 did not publish the file content; fixed in 4.0.1), save keys read `atlas-games:v3`.
- [x] **4.2 (A, M)** `/games` and `/games/[game]` list and render only the latest live pack. `getPlayableGames` follows `getLatestPack()`; a game outside the latest live pack is a 404.
  An unknown or unpackaged game id gives the 404 page. Keep `/games/premium` at its URL.
- [x] **4.3 (A, M)** Swap the Atlas `src/lib` game code for engine calls, then delete it: Plays, boards, saves, Games Pass, Doodle submissions and Outlier guesses go through the engine's games-schema client (`src/lib/gamesDb.ts`). Content libraries, pipelines, scripts, workflows and the Drift packs are deleted from Atlas. Seafarer is removed. Left for Stage 5: the iOS game bundle and `/api/mobile/games` routes.
  `blackSwan*`, `boxPlot*`, `doodle*`, `putty*`, `wordweb`, `seafarer*`, `outlier/`,
  `dailyGames` and the pipelines. Atlas keeps recording plays for its own leaderboard
  through the engine's play functions.
- [x] **4.4 (A, M)** Remove unlimited and replay modes: `unlimitedActions`, Replays, unlimited play, the hub date switcher and the mobile replay route are gone; guest practice rounds stay.
  `lib/unlimitedPlay`, replay passes and their UI. They return per game later.
- [x] **4.5 (A, M)** Remove `/admin/games` and its subpages, and `DailyGameSetting` admin. `/admin/games`, its warnings and the admin previews are gone. Nothing reviews Doodle, Box Plot or Putty drafts until the games site has an admin.
- [x] **4.6 (A, M)** Remove game badges: definitions, awarding in `lib/badges*`, mobile The 19 game badge definitions and their awarding are gone; existing rows are cleared in Stage 6.
  badges, and the game entries in `/admin/badges`. The badge tables stay for non-game badges.
- [x] **4.7 (A, S)** Remove the `User` relations to the moved tables from Atlas's schema, and Models and `User` relations removed; Atlas migration `20261218150000_games_tables_to_games_schema` moves any remaining public game tables (tested on PGlite). `next build` passes.
  drop `prisma.dailyGame*` usage. Re-run `prisma generate`.
- [x] **4.8 (A, S)** Note the shared auth requirements in the Atlas repo (see decoupling.md
  section 7).
- [x] **4.9 (A, S)** Update the Version Log post and release label for the promotion. (Draft text is in Atlas `docs/RELEASE_NOTES_ENGINE_4.md`; the post is made from the staging to main release PR, label `release:major`.)

## Stage 5: Companion (needs 4.2; ships before 5.2)

- [x] **5.1 (C, M)** Remove games screens, tabs and API calls from the Expo app. Ship a build. (Shipped as an OTA update to the production channel; a store build can follow.)
- [x] **5.2 (A, S)** Remove `/api/mobile/games` routes and `lib/mobileGameApi.ts` once the
  new Companion build is out, so no installed build calls a missing endpoint.

## Stage 6: Data clear (needs 4.2 on the target environment)

Destructive. You run it. Backup immediately before production.

- [x] **6.1 (E, S)** Write the clear migration (done as a backed-up script run per environment, not a migration): truncate `DailyGamePlay`, `DailyGameSave`,
  `DoodleSubmission`, `BlackSwanGuess`, and delete the game rows of `UserBadge` and `Badge`.
  Explicitly leave `GamesPass`, `GamesPassPurchase` and all content tables alone.
- [ ] **6.2 (E, S)** Dry run on a copy: row counts before and after for each table.
- [ ] **6.3** Run on develop, check the site, then staging (both done 2026-12-18), then take a backup and run on
  production.

## Stage 7: Domain (no deployment yet)

- [ ] **7.1 (user, S)** Add `games.study-atlas.com` in Cloudflare and as a Vercel domain with
  no deployment attached. (Cloudflare record created 2026-12-18, set up like `dev.study-atlas.com`; the Vercel
  domain comes with the games site's project.)

## Dependencies at a glance

```
0 prototype ──► 1 packs ──┐
      └──────► 2 content ─┴─► 3 release v4 ─► 4 Atlas cutover ─► 6 data clear
                                                   └─► 5 Companion ─► 5.2
7 domain: any time
```

## Risks to watch while doing this

- Stage 4.3 deletes a lot of Atlas code. Do it in small PRs so each one is reviewable.
- Stage 2.6 moves the tables Atlas's leaderboard reads, so the leaderboard on develop is
  broken until Stage 4 lands. Accepted: all work goes to the develop DB first and is
  promoted to staging and production only when ready, so production is never in that state.
- A clean `prisma generate` is not enough proof for 0.5. Run `db push --dry-run` equivalent
  checks (`prisma migrate diff`) against develop.
