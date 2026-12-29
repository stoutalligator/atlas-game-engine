# ATLAS Game Engine

This repo is the home of the ATLAS daily games. Every game's rules, UI, content and database tables live
here, and so does the site that sells and plays them.

It holds two products:

| Product | Where | What it is | Who uses it |
|---|---|---|---|
| **The engine** `@stoutalligator/engine` | `packages/engine` | An npm package (GitHub Packages): the games as React components, plus their catalog, packs, server scoring and database layer | The games site, and the ATLAS study site (`www.study-atlas.com`, the `atlas` repo) |
| **The games site** | `apps/games` | A Next.js app at `games.study-atlas.com`: every pack, guest play, accounts, leaderboards, the Games Pass, admin review | Players; admins |

It also has a dev sandbox, `apps/playground` (Vite), for building a game on its own.

```
                    ┌──────────────────────────────┐
                    │  packages/engine             │
                    │  games · catalog · packs     │
                    │  /server scoring · /db layer │
                    └──────────────┬───────────────┘
              workspace link       │       npm package (vX.Y.Z tag)
            ┌──────────────────────┴──────────────────────┐
            ▼                                             ▼
  apps/games (games.study-atlas.com)           atlas repo (www.study-atlas.com)
  every live pack, guests, Games Pass,         the latest live pack only,
  admin review                                 free to signed-in users
            │                                             │
            └──────────────┐               ┌──────────────┘
                           ▼               ▼
                 one Neon Postgres database per environment
                 public.*  = ATLAS tables (User, RateLimit, ...)
                 games.*   = engine tables (plays, saves, content, passes)
```

## The ideas to know first

- **A game** is one daily puzzle type, such as Putty or Word Web. Each has an id (`GameId`), a catalog
  entry (title, rules, play time) and a component. Every player gets the same puzzle for a date, and a
  new puzzle unlocks at the player's local midnight.
- **A pack** is a named set of 3 to 5 games that is released together, such as "Pack 1". Packs are
  defined in `packages/engine/src/packs.ts`.
  - The **latest live pack** is free for everyone: on ATLAS (signed in) and on the games site (also for guests).
  - Earlier packs and past days open with **Games Premium**: a Games Pass, an active ATLAS exam or course
    pass, or staff.
- **Content** is what a game plays each day, such as holes, boards, questions and word puzzles. It is
  made and reviewed on develop, then copied forward to staging and production
  (see [docs/promotion.md](docs/promotion.md)). Some games need no content: they generate the puzzle
  from the date.
- **One database, two schemas.** Both sites use the same Neon database per environment. The engine owns
  the `games` schema and its migrations. ATLAS owns `public`, which includes the `User` table both sites
  log in with. Neither site writes to the other's tables.
- **One login.** Both sites share NextAuth JWT sessions (see [docs/shared-auth.md](docs/shared-auth.md)).

## Repo layout

```
packages/engine/                 @stoutalligator/engine
  src/
    index.ts                     client entry: <AtlasGame>, game components, hooks
    catalog-entry.ts             /catalog: server-safe metadata, icons, packs, daily status
    server-entry.ts              /server: scoring, verification, content pipelines (pure)
    db-entry.ts                  /db: Prisma client for the games schema + plays, saves,
                                 leaderboards, entitlement, Games Pass, content loaders
    catalog.ts                   GAME_CATALOG: title, tagline, rules, accent, minutes
    packs.ts                     GAME_PACKS: which games ship together
    AtlasGame.tsx                renders any game by id
    core/                        daily calendar, seeded RNG, storage, progress hooks, share text
    ui/                          shared game shell, GameIcon
    games/<id>/                  one folder per game: logic (pure, tested) + component
    db/                          the /db functions
    auth/sharedSession.ts        the shared-login settings both sites must match
    styles/                      game styles, scoped under .ag-root
    __tests__/                   vitest
  prisma/                        games schema + migrations
  content/                       file content shipped in the package (Assumption Drift)
  scripts/                       content pipelines, imports, promotion
apps/games/                      the games site (Next.js 16): see docs/games-site.md
apps/playground/                 Vite sandbox: any game, any date, mocked servers
docs/                            guides (below)
.github/workflows/               CI, migrations, promotion, pipelines, publish
```

## Getting started

You need Node 20 or later (Vercel builds on 22) and pnpm 10. `.npmrc` reads `GH_TOKEN`, so set it in
your shell. This repo installs nothing from GitHub Packages, so any value works here
(`export GH_TOKEN=unused`). Hosts that install the package need a real token with `read:packages`.

```bash
pnpm install            # also generates the Prisma client
pnpm dev                # playground: http://localhost:5173/?game=risk-pool&date=2026-10-14
pnpm test               # vitest: rules, generators, every library puzzle verified
pnpm typecheck
pnpm lint               # biome
pnpm build              # packages/engine/dist
```

To run the games site, follow [docs/games-site.md](docs/games-site.md#run-it-locally). It needs a
develop database URL.

> **Windows:** run Biome on specific files or folders (`biome check --write apps/games/src`), never on
> the whole repo. Whole-repo runs rewrite line endings in hundreds of files.

## Guides

| I want to… | Read |
|---|---|
| See the two possible roadmap strategies (pack cycle or permanent library) | [docs/roadmap.md](docs/roadmap.md) |
| Understand or change the games site | [docs/games-site.md](docs/games-site.md) |
| Add a new game | [docs/adding-a-game.md](docs/adding-a-game.md) |
| Put together and release a new pack | [docs/packs.md](docs/packs.md) |
| Look up how a specific game works (content, scoring, pipelines) | [docs/games-reference.md](docs/games-reference.md) |
| Move schema or content from develop to staging to production | [docs/promotion.md](docs/promotion.md) |
| Change anything about login | [docs/shared-auth.md](docs/shared-auth.md) |
| Write Assumption Drift packs | [packages/engine/content/README.md](packages/engine/content/README.md) |
| Make a promo video (the template and its voice) | [docs/promo-videos.md](docs/promo-videos.md) |
| Work on Seafarer | [docs/seafarer.md](docs/seafarer.md) |
| Read the history and reasoning of the split | [docs/decoupling.md](docs/decoupling.md), [phase-1](docs/phase-1-tasks.md), [phase-2](docs/phase-2-tasks.md), [migrating to v4](docs/migrating-to-v4.md) |

## Using the engine in a host

```tsx
"use client";
import { AtlasGame } from "@stoutalligator/engine";
import "@stoutalligator/engine/styles.css";

<AtlasGame game="risk-pool" />
<AtlasGame game="wordweb" packs={puzzlesFromTheServer} storage={syncedStorage} onComplete={save} />
```

```ts
// Server components, admin pages: no hooks, no client bundle
import { GAME_CATALOG, GameIcon, getLatestPack } from "@stoutalligator/engine/catalog";
// Server only
import { createGamesDb, packsFor, recordGameFinish } from "@stoutalligator/engine/db";
import { verifyGameResult } from "@stoutalligator/engine/server";
```

The props of `AtlasGame` (every game component takes the same ones):

| Prop | Default | |
|---|---|---|
| `game` | — | a `GameId` |
| `date` | player's local date | `"YYYY-MM-DD"`: pins a date (previews, replays) |
| `storage` | `localStorageAdapter` | any `{ load, save, remove }`, such as a server-synced store |
| `onComplete` | — | fires with a `GameResult` (stats, share text, proof) when the puzzle is finished |
| `packs` | `[]` | the day's content, from `packsFor(db, content, game)` on the server |
| `resultTags` | `[]` | tags for the result panel ("Personal best!") |
| `blackSwanApi`, `doodleApi` | — | server calls for the server-scored games |
| `boxPlotPicture`, `puttyVariant`, `seafarer` | — | game-specific overrides (see the reference) |

The games inherit the host's font and draw no outer panel, so the host frames them. All their styles
are scoped under `.ag-root`, so a host's theme never changes how a game looks. The games site's
redesign touched only `apps/games`.

## Releasing the engine

The package publishes to GitHub Packages when a GitHub release is created with a `vX.Y.Z` tag
(`.github/workflows/publish.yml`). The tag sets the version.

- The games site uses the workspace copy, so it needs no release.
- ATLAS only picks up a change after a release: in the `atlas` repo run
  `npm install @stoutalligator/engine@^X.Y.Z` and ship that.
- Use semver:
  - **Patch:** fixes.
  - **Minor:** a new game, a new pack, new exports or new `games` tables (hosts must run the migration first).
  - **Major:** a breaking API change.

Schema and content changes don't go out in a release: they ride the branches. See
[docs/promotion.md](docs/promotion.md).
