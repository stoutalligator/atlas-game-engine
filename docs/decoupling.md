# Decoupling the game engine from the Atlas study site

Status: **draft for review** (2026-12-17). Nothing in this document is built yet.

## 1. Goal

Today `@stoutalligator/engine` is UI and game logic. The Atlas study site owns everything
else about the games: the puzzle content, the daily schedule, the admin tools, the server
calls, the premium pass and the leaderboards. The goal is to flip that, so the engine repo
is the one authoritative place every game comes from, and it produces two things:

1. **The package.** `@stoutalligator/engine` keeps being published. Products such as the
   Atlas study site install it, take the latest pack and build around it.
2. **The site.** A deployed daily-games site at `games.study-atlas.com`, built from the
   engine repo using its own package, with access to every pack.

Both products are Atlas products on the same company database. If the study site ever
goes away, the games platform must be able to carry on without it.

## 2. Decisions already made

| Topic | Decision |
|---|---|
| Database | Both products connect to the same Atlas Postgres DB directly. No Atlas-exposed API. |
| Users | One shared `User` table. A login on either site works on the other. |
| Content | Doodle, Putty, Box Plot and Outlier content keeps living in the same DB. The pipelines and their ownership move to the engine repo. |
| Plays | One `DailyGamePlay` row per user, game and day, whichever site it was played on. Leaderboards are joint. |
| Existing data | Game plays, saves, streaks and game stats are cleared. Game badges are removed from the Atlas UI and data. **Purchases are kept.** |
| Atlas games UI | Atlas keeps `/games`, `/games/[game]` and `/games/premium` at their current URLs, rendering the latest pack from the package. |
| Atlas admin | `/admin/games` is removed from Atlas in Phase 1, before the games site has its own admin (a fast follower). |
| Mobile | Games are removed from the Atlas Companion app for now. A separate games app may come later. |
| Domain | `games.study-atlas.com`, on Cloudflare DNS and Vercel. |
| Stack | The games site uses the same stack as Atlas (Next.js, Prisma, Tailwind, NextAuth). Large design changes come later. |
| DB client | The engine ships its own Prisma client for the game tables, behind a repository interface at the package boundary (section 5.1). Prototype first. |
| Seafarer on Atlas | Not playable on Atlas until Pack 2. Unpackaged games disappear from Atlas. |
| Which pack Atlas serves | The latest **live** pack, followed automatically. Draft packs are never served. |
| Doodle submissions, Outlier guesses | Cleared with the other game data. |
| Premium | Games premium can be bought on the games site, and an active Atlas exam subscription also unlocks it. |

## 3. Packs

A **pack** is a versioned bundle of 3–5 games that a host can serve. It is the unit of
distribution, like a Jackbox party pack.

| Pack | Games |
|---|---|
| **Archive** | Box Plot, Cube Rush, Assumption Drift (3 games) |
| **Pack 1** | Putty, Doodle, Outlier, Risk Pool, Word Web |
| **Pack 2** (later) | Seafarer, plus new games |

The Atlas study site serves only the **latest** pack. The games site serves all of them.

### 3.1 The contract (built, `packages/engine/src/packs.ts`)

```ts
type PackStatus = "draft" | "live";

interface GamePack {
  id: string;             // "archive", "pack-1"
  title: string;
  tagline: string;
  order: number;          // increases with each pack; "latest" = highest order among LIVE packs
  status: PackStatus;     // only live packs are served to hosts that follow the latest pack
  games: readonly GameId[]; // 3 to 5, in display order
}

// from "@stoutalligator/engine/catalog" (and the client entry)
GAME_PACKS; PACK_SIZE;
listPacks({ includeDraft? }); getPack(id, { includeDraft? }); getLatestPack();
gamesInPack(id); packsForGame(gameId); unpackagedGames();
visiblePacks(packs, includeDraft?); latestLivePack(packs); // pure, for tests and previews
```

- `GAME_CATALOG` stays the registry of games. A pack only references game ids.
- `AtlasGame` keeps rendering any game by id. Packs decide which games a host lists.
- **Archive** (order 0): Box Plot, Cube Rush, Assumption Drift. **Pack 1** (order 1): Putty,
  Doodle, Outlier, Risk Pool, Word Web. Both are live, so the latest pack is **Pack 1**. The
  Archive has three games because that is the agreed lineup, so the size rule is 3 to 5.
- Seafarer is in no pack until Pack 2, so a host following the latest pack does not show it.
- **Atlas follows the latest live pack automatically.** A pack under development is marked
  `draft` and is never served to Atlas. The games site can show draft packs to staff.
- Atlas promotes through develop, staging and main, and its engine dependency version moves
  with each promotion. So "latest" can legitimately differ between environments while the
  engine moves ahead: develop may be on a newer engine, and therefore a newer live pack,
  than production. That is expected and is how a new pack gets tested before it reaches users.
- A pack is marked `live` in the engine source at release time (decided), so Atlas's promotion
  stages gate it.

## 4. What lives where

### 4.1 Today

Roughly 60 files in Atlas import the engine. The coupling sits in these places:

| Concern | Where it lives today (Atlas) |
|---|---|
| Which games show, and their order | `lib/dailyGames.ts`, table `DailyGameSetting` |
| Assumption Drift and Word Web content | JSON files in `src/packs/` |
| Box Plot content | `BoxPlotSource`/`Variant`/`Schedule`, `lib/boxPlot*`, `/admin/games/box-plot` |
| Doodle content | `DoodleSource`/`Variant`/`Schedule`/`Submission`, `lib/doodle*`, `/admin/games/doodle` |
| Putty content | `PuttyHole`/`Schedule`/`HoleReport`, `lib/putty*`, `/admin/games/putty` |
| Outlier content | `BlackSwanBank/Entity/Question/Answer/Schedule/Guess`, `lib/blackSwan*`, `lib/outlier/` |
| Seafarer | `SeafarerVoyage`, `lib/seafarer*` |
| Result verification | Engine `/server` (`verifyGameResult`), called from Atlas server actions |
| Plays, saves, leaderboards | `DailyGamePlay`, `DailyGameSave`, `lib/dailyGamePlays.ts`, `lib/dailyGameSaves.ts` |
| Premium | `GamesPass`, `GamesPassPurchase`, `lib/gamesPass.ts`, Stripe |
| Game badges | `Badge`/`UserBadge`, `lib/badge*`, `/admin/badges` |
| Mobile | `/api/mobile/games`, `lib/mobileGameApi.ts`, the Companion app |

### 4.2 Target

| Concern | Owner |
|---|---|
| Games, packs, rules, UI, scoring and verification | Engine package |
| Content pipelines and their admin tools | Engine repo (scripts first, the site's admin as a fast follower) |
| Game content tables and their migrations | Engine repo |
| Daily schedule: what puzzle runs on which date | Engine repo |
| `User`, auth, study content, exams, subscriptions | Atlas |
| Play recording, saves, leaderboards | Shared tables, written by whichever host serves the game |
| Premium purchase records | Shared tables |
| Game badges | Nobody for now (removed). The games site may add its own later. |

The engine package gains a clear rule: **a host supplies identity, storage and persistence
of results, and the engine supplies everything about the games.**

## 5. The engine/host boundary

What a host passes to the engine, and gets back:

- **In:** the user (id and display name, or a guest), a storage adapter, and the pack to
  show. Content for a date comes from the engine's own content layer, not from props.
- **Out:** a result callback with the verified score. The host decides where to persist it.
- **Server side:** the engine exports the same verification it has today, plus the content
  lookups that currently live in Atlas `src/lib` (today's Box Plot picture, Putty hole,
  Doodle question, Outlier round).

### 5.1 Design question: does the engine ship a DB client?

The engine's content lookups and pipelines need to read and write Postgres. Two options:

- **A. The engine ships its own Prisma schema and client** for the game tables, and a host
  passes a connection string. The engine owns the migrations for those tables.
- **B. The engine exports pure functions and a repository interface**, and each host
  supplies the DB implementation.

Decision: **A for the games site and pipelines, with a repository interface at the
package boundary** so the Atlas study site can still take a pack without caring how
content is fetched. Both hosts then use the same implementation, and "the engine is
authoritative" stays true. This still needs a prototype before we commit to it fully.

## 6. Data and schema ownership

Two apps writing one database is the main risk in this design. Proposed rules:

1. **Atlas owns `User` and the study tables.** The engine repo declares a minimal `User`
   model (id, name, email, image) for relations only, and never migrates it.
2. **The engine repo owns the game tables:** the content tables for Box Plot, Doodle,
   Putty and Outlier, plus `DailyGamePlay`, `DailyGameSave`, `DailyGameSetting`,
   `GamesPass` and `GamesPassPurchase`. Ownership moves; the tables are not recreated.
3. **One migration history per table.** A table is migrated from exactly one repo. The
   transfer is a one-time agreement noted in both repos, not a data move.
4. **Per-environment DBs.** develop, staging and production stay separate, as today. The
   production DB is `ep-frosty-recipe`. The games site gets a matching env per environment.

Tooling choice to settle: a single shared Prisma package versus two schemas. Two schemas
is simpler to start but needs discipline to avoid drift. A shared schema package is safer
long term but is a third thing to version.

### 6.1 One play row across sites

`DailyGamePlay` already has a unique key on `(userId, gameId, scope, puzzleDate)`, so a
play from either site lands on the same row. The requirement is that start and finish are
**idempotent**: a second open of the same day reuses the row, and a verified finish never
overwrites a better recorded result. No new column is planned. Add a `source` column only
if we later need to see which site a play came from.

## 7. Shared login

Both sites use NextAuth (JWT sessions today). The plan:

- A shared auth module, used by both apps, with the same secret and providers.
- A session cookie scoped to `.study-atlas.com`, so a login on one site works on the other.
- Games-site users do not need an Atlas profile or any study data. Account creation on the
  games site must work on its own, since that audience is broader than Atlas's.
- Sign-out on one site signs out of both.

Open: whether the auth module is a package in the engine repo, a package in Atlas, or a
small third repo. If the games site is meant to outlive Atlas, it should not depend on the
Atlas repo. Starting with a copy in the engine repo and revisiting is acceptable.

## 8. Phases

### Phase 1: foundation (engine pack format and Atlas as a consumer)

1. Review and agree this document. Prototype section 5.1.
2. Add `GamePack`, `listPacks`, `getLatestPack`, `gamesInPack`. Define Archive and Pack 1.
3. Move the content lookups, schedule logic and pipelines from Atlas `src/lib` into the
   engine as scripts and server exports. Move table ownership (section 6).
4. Release engine **v4.0.0** (breaking change).
5. Atlas upgrades to v4: `/games` and `/games/[game]` list and render only the latest pack.
6. Atlas removes: game badges (definitions, awarding, UI), `/admin/games`, `DailyGameSetting`
   admin, and the mobile game endpoints. The Companion app removes its games screens.
7. Clear game data (section 9), develop first, then staging, then production.

### Phase 2: deploy the engine site

> Decided and broken into tasks on 2026-12-18: see `phase-2-tasks.md` (regular users get the latest pack each day; premium users switch packs and play past days; the site sells the Games Pass; admins approve games in the site; Word Web's queue moves to the database). The list below is the original sketch.

1. `apps/site` in the engine repo: a Next.js app with minimal styling.
2. Shared login, and the games DB wired per environment.
3. Pages: a list of games per pack, each game's play page, and a leaderboard.
4. Premium purchase on the site, plus the Atlas-subscription entitlement check.
5. The games admin as a fast follower: schedule and pipeline tools, replacing what Atlas had.
6. Create `games.study-atlas.com` (Cloudflare DNS, Vercel project). It is created without a
   deployment in Phase 1 and gets a deployment from the engine repo in Phase 2.
7. Avoid heavy UI work until the DB interactions feel solid.

### Phase 3: long term

Theming and styling of the games site, the business model, how packs are authored and
released, and the badge question for the games site.

## 9. Data clear plan

Destructive, and it touches production, so it is a migration you run, not something done
automatically.

- **Clear:** `DailyGamePlay`, `DailyGameSave`, and the game rows of `UserBadge` and `Badge`.
  Also `DoodleSubmission` and `BlackSwanGuess` (Outlier guess history).
- **Keep:** `GamesPass`, `GamesPassPurchase` (real Stripe payments), and all content tables.
- **Client side:** bump the engine storage key from `atlas-games:v2` to `v3`. Without it,
  browsers keep old local progress and streaks that no longer match the server.
- **Order:** develop, staging, production, with a backup taken immediately before production.
- **Timing:** the clear happens at the Atlas cutover (Phase 1 step 7), not before, so the
  site is never in a state where old and new data disagree.

## 10. Risks

| Risk | Mitigation |
|---|---|
| Two repos migrating one DB | Section 6 ownership rules; one migration history per table |
| Atlas drops its game admin before the site has one | Content for both packs is scheduled with runway first; pipelines run as engine scripts meanwhile |
| Breaking change for Atlas | Release v4 behind the Atlas upgrade PR; Atlas follows the latest live pack, and drafts are never served |
| Losing paid access in the data clear | `GamesPass` and purchases explicitly excluded |
| Cross-domain login subtleties | Cookie domain `.study-atlas.com`, verify on preview environments |
| Games site depends on Atlas auth code | Auth module lives in the engine repo, copy first, extract later |
| Cutting Atlas's game-related mobile endpoints | Companion release removes the screens first, then the endpoints |

## 11. Open questions

Settled: the engine ships its own DB client; Atlas follows the latest live pack; Seafarer
leaves Atlas until Pack 2; Doodle submissions and Outlier guesses are cleared; unlimited
and replay play are removed for now and return per game later; the games site gets its own
profile settings and leaderboard opt-out, so Atlas's setting is not a concern yet; a pack
is marked `live` in the engine source at release time, so Atlas's promotion stages gate it.

None blocking. Two decisions below were settled in conversation; one detail needs a prototype.

- **Schema ownership: settled, option B.** The game tables live in their own Postgres schema
  (`games`) in the same Neon database and project, one per environment. Each repo's Prisma
  lists only the schemas it owns. Atlas does not list `games`; it reads plays and
  leaderboards through the engine's client. The foreign keys from game tables to `User`
  (which delete a user's plays with the user) are added as SQL in the engine's migrations
  and are not modeled in Prisma. **To prove in the prototype.** If it proves awkward, fall
  back to two schema files in `public` with a rule that only the owner migrates.
- **Auth: settled, two separate copies.** Atlas keeps its `auth.ts` and the engine repo gets
  its own. Neither depends on the other, and Atlas gains no new dependency. They must agree
  on: `NEXTAUTH_SECRET`, the session cookie name and domain (`.study-atlas.com`), the token
  claims, the password hashing and the providers. A test in the engine repo decodes a token
  made with Atlas's config. A note in both repos lists these shared requirements.

## 13. Prototype results (Putty, Stage 0)

Branch `feature/games-schema-prototype`. Go for the `games` schema and the engine-owned
client, with the findings below. Tested against an in-memory Postgres (PGlite), never
against Neon.

**What works**
- The engine has its own Prisma schema (`packages/engine/prisma`) with `schemas = ["games"]`.
  Prisma 6.19 generates a client with **no query-engine binary** (`engineType = "client"` plus
  the `pg` driver adapter), so it bundles into the package and runs on Vercel.
- A new entry point, `@stoutalligator/engine/db`, exports `createGamesDb` and the Putty
  pipeline, review rules, schedule read, status and alert logic. It builds, and all 577
  existing tests still pass.
- The migration **moves** the three Putty tables out of `public` (rows, indexes and
  foreign keys travel with them), creates them if absent, and is safe to run twice. Verified
  with an existing populated database and with a fresh one.
- The engine's pipeline ran end to end (refresh, suggest, schedule, status, digest) against
  the new schema, and `puttyDaysFor` reads the schedule the game needs.
- **Atlas's own Prisma does not try to drop the moved tables.** A diff of Atlas's schema
  (Putty models removed) against the database contains no DROP and no mention of Putty.

**What the prototype found**
1. **`_prisma_migrations` collision.** Prisma keeps its history table in the schema named by
   the connection string (default `public`), which is the study site's. The engine must
   migrate with a URL ending `?schema=games` so its history lives in `games`. The runtime
   client takes a plain URL, since the models name their schema.
2. **Migration order.** The tables already exist in `public` (the study site made them in
   `20261215230000_putty`). The engine's migration is therefore written to move-or-create. The
   study site needs a matching guarded move in its own history (`ALTER TABLE IF EXISTS ...
   SET SCHEMA games`, skipped if the table already exists in `games`), never a `DROP`, so
   whichever repo migrates first the other finds nothing to do. Do not let Atlas generate a
   plain `DROP TABLE` migration.
3. **Putty has no `User` foreign keys** (`reportedBy` is plain text). The `User` foreign key
   question is still **unproven** and belongs to `DailyGamePlay` and `DailyGameSave` in
   Stage 2.6.
4. **The pipeline was tied to Atlas in two places.** It sent email and looked up admins
   through the study site's mailer and `User` table. The engine now returns what an alert
   should say, plus a dedupe key (`puttyAlert`), and the host sends it. Expect the same for
   Box Plot, Doodle and Outlier.
5. **Content promotion lists tables by name.** `scripts/content-promote.ts` in Atlas hardcodes
   `"PuttyHole"` and the others and compares rows across environments. Those tables must be
   addressed as `games."PuttyHole"` (or promotion must move to the engine repo) at cutover.
6. **Connection pooling.** `createGamesDb` takes `max`. Serverless hosts should keep it small.
7. **Tooling.** The engine repo uses pnpm 10; the generated client is git-ignored and made by
   `prisma generate`, which `build`, `typecheck` and `test` now run first.

**Stage 0.5, Atlas on the engine (branch `scratch/engine-games-prototype` in the study site, not for merge)**
- The three Putty models are gone from Atlas's Prisma schema, and a guarded migration
  (`20261217000000_putty_to_games_schema`) moves the tables. Every Putty call, in the game
  page, the admin, the schedule read, the unlimited-mode lookup and the pipeline scripts, now
  goes through the engine's client. The behaviour is unchanged.
- Atlas typechecks, lints clean, and its unit tests pass (98 passed, 1 skipped for lack of a
  real database). Atlas's own `scripts/putty/pipeline.ts` ran against the `games` schema.
- The move was tested in five orders against an in-memory database: Atlas first, engine
  first, populated and fresh, and a conflicting populated copy (which it refuses and does not
  overwrite). Rows survived every time.
- Atlas wraps the engine in about 60 lines (`lib/gamesDb.ts`, `lib/putty.ts`,
  `lib/puttyPipeline.ts`). Everything else is a rename from `prisma.putty*` to `gamesDb.putty*`.

**More findings from 0.5**
8. **Client-safe constants.** The bug categories are used by a browser component, so they
   are exported from `/catalog` (pure) and not from `/db` (server only, needs `pg`). The same
   split will apply to every game's review vocabulary.
9. **The installed engine was stale.** Atlas's `node_modules` held 3.12.0 while `package.json`
   wanted ^3.17.0. Run `npm ci` before trusting a typecheck.
10. **Content promotion needs real work.** `scripts/content-promote.ts` compares tables with
    unqualified names, `::regclass` and a `public.` prefix strip. Moved tables print as
    `games."PuttyHole"` and are not found. Options: make the script schema-aware (a
    `schema.table` list), or set `search_path = public, games` on its connections. The latter
    is not possible through Neon's pooler, so it would need the direct URL. Not changed here
    and not testable without Neon. Promotion for game tables may be better owned by the engine.
11. **Neon pooler.** Prisma migrate and any `options=-c search_path` setting need Neon's
    *direct* (non-pooler) host. The runtime client does not.
12. **Where Putty is still in Atlas:** the email template text, the `putty-pipeline.yml`
    workflow, the admin pages and the in-game bug-report action. These keep working but are
    still Atlas code, and go away in Stage 4.5.

**Real run on the develop database (2026-12-17)**
- Preflight confirmed the host was develop (`ep-fragrant-sunset`), not staging or production.
  A JSON backup of the three tables was taken first (56 holes, 2 scheduled days, 1 report).
- `prisma migrate deploy` with the direct (non-pooler) URL and `?schema=games` applied
  `20261217000000_games_schema_putty`. All rows and both foreign keys came across. The engine's
  history lives in `games._prisma_migrations`; Atlas's 112 migrations in
  `public._prisma_migrations` were untouched, which confirms finding 1.
- The engine client read the moved tables through Neon's **pooler** URL, which is how the apps
  connect at runtime. Migrations need the direct host; runtime does not.
- **Side effect:** until Atlas's matching change reaches develop, the deployed develop study site
  looks for `public."Putty*"` and does not find it. The Putty game falls back to variant 0, the
  Putty admin pages error, and the daily Putty pipeline workflow fails. Atlas's guarded
  migration will then do nothing, because the tables are already moved.
- **Rollback**, if ever needed, is three statements and loses nothing:
  `ALTER TABLE games."PuttyHole" SET SCHEMA public;` and the same for `"PuttySchedule"` and
  `"PuttyHoleReport"`.

**Promotion (decided):** content in the `games` schema is promoted by the **engine repo**, not by
Atlas. The engine repo adopts the same develop, staging, main flow: content is made in develop,
and a promotion script compares and copies the `games` tables between environments. Atlas's
`content-promote.ts` stops covering the moved tables (finding 10). This is a Stage 2 task.

**Not run:** a full `next build` of Atlas (static generation needs a real database).

## 14. Stage 2 notes (content moves)

**Box Plot (engine side done).** Same shape as Putty: engine tables in `games` with an idempotent
move-or-create migration, a content module (`rules`, `pipeline`, `alerts`, `sourceFiles`), scripts
under `packages/engine/scripts/box-plot`, and the four hand-drawn source files moved into the engine
repo (`packages/engine/content/box-plot/sources`), since the engine is where puzzles are authored.

What the second game taught us, and the tooling that came out of it:
- **Migrations are generated, then proven.** A small generator turns a host's original create-table
  migration into the move-or-create form. Each migration is then proven in two ways: (1) apply the
  host's history then the engine's, in both orders, and check the data survives; (2) apply only the
  engine's migrations to an empty database and ask Prisma to diff that database against the engine
  schema. It must report *"This is an empty migration"*. Both pass for Putty and Box Plot.
- **Shared helpers** (`src/db/content.ts`): UTC day arithmetic, the first plannable day, the ISO week
  for alert dedupe keys, and a stable JSON comparison, so each game stops re-implementing them.
- **Content scripts share one env helper** (`scripts/lib/env.ts`): refuses production, takes
  `DATABASE_URL`, and builds the `games` client.
- **Alerts follow the Putty pattern**: the engine returns a summary, a level and a dedupe key; the
  host sends the email.
- **Content pipelines are scheduled by GitHub workflows in Atlas** (`box-plot-pipeline.yml`,
  `putty-pipeline.yml`). They move to the engine repo with their secrets once the engine repo has its
  own develop/staging flow (task 2.8). Until then they keep running from Atlas.
- **Atlas must switch the same day the tables move.** Moving a game's tables on the develop database
  breaks the deployed Atlas for that game until Atlas's swap deploys, so the migration is run only
  when that game's Atlas PR is ready to merge.

## 12. Next steps

1. Settle the remaining open questions in section 11.
2. Prototype section 5.1 (one content pipeline, for example Putty, behind the engine's DB
   layer) to prove the approach before moving the rest.
3. Break Phase 1 into tickets once the prototype is accepted.
