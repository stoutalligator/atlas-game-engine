# The games site (`apps/games`)

`games.study-atlas.com` is a Next.js 16 app (App Router, webpack builds) where players play the daily
games, browse packs, buy the Games Pass and see leaderboards. Admins review game content here too.

It uses the engine from the workspace (`workspace:*`), so a change in `packages/engine` shows up on the
site without a release. It shares its database and login with the ATLAS study site.

## Who gets what

| Visitor | Gets |
|---|---|
| **Guest** (no account) | Every game in the latest live pack, today. Progress and streaks stay in the browser. Doodle and Outlier are scored on the server, so a guest gets a signed practice round of an earlier day, never saved. |
| **Signed in** | The same games, plus progress saved to the account (every device), leaderboard entries, and today's Doodle and Outlier. |
| **Games Premium** | Every live pack, and the last 14 days of any game (`?date=`). Replays use throwaway storage and never count toward leaderboards, streaks or the daily status; finishing one only ticks that day on the play page's calendar. |
| **Admin** (`ADMIN` role) | `/admin`: review drafts, the 14-day schedule, Word Web queue stock. |

Premium = staff, an active Games Pass, or an active paid ATLAS exam or course pass. The engine decides
it (`gamesEntitlement` in `/db`), so both sites agree.

## Run it locally

```bash
cp apps/games/.env.example apps/games/.env.local
# DATABASE_URL and NEXTAUTH_SECRET: the DEVELOP values (the same as the study site's develop env).
# NEXTAUTH_URL=http://localhost:3100. Leave AUTH_COOKIE_DOMAIN empty.
pnpm --filter @stoutalligator/engine build     # the site imports the engine's dist
pnpm --filter games dev -p 3100                # http://localhost:3100
```

- Always point local runs at **develop**, never production. Check that the Neon host in the URL is the
  develop branch before you run anything that writes.
- After changing engine code, rebuild the engine (`pnpm --filter @stoutalligator/engine build`). A
  stale `dist` shows up as "has no exported member" type errors in the site.
- Checks: `node ../../node_modules/typescript/bin/tsc --noEmit -p .` and `next build --webpack` in
  `apps/games`, then `biome check apps/games/src` from the root.

## Events

An event is a stretch of puzzle dates on one game with its own leaderboard, listed in
`src/lib/events.ts`. The first, Holiday Long Drive, ranks each player's longest first shot in the daily
Putty. `recordGameFinish` stores that distance in `DailyGamePlay.firstShot` when a round is finished.
Only signed-in players' rounds finished after this shipped have it, and replays never do. The distance
comes from the player's shot log, which is checked for plausibility but not replayed. Prizes are
badges.

Badges (`src/lib/badges.ts`) are worked out from plays when a profile is shown; nothing is stored. Counting
badges have four tiers (Bronze, Silver, Gold, Atlas) and show the count and the way to the next. Each
event has one holder, filled when it ends with the best award the player earned.

## How a page plays a game

```
/play/[game]/page.tsx (server)
  ├─ mayPlayGame(game, premium)        latest pack for everyone, any live pack for premium
  ├─ packsFor(game, daysBack)          the day's content from the games schema (engine /db)
  └─ renders one of:
       GamePlayer            <AtlasGame>; signed in → synced storage + startDailyGame/submitDailyGame
       DoodlePlayer          server-scored: Doodle's api → play/actions.ts
       OutlierPlayer         server-scored: Outlier's api → play/actions.ts
       GuestRoundPlayer      guest (or replay) practice round of a server-scored game
  └─ Leaderboard              getGameLeaderboard (global), not on replays
```

- A finish is sent as `{ game, date, durationSec, proof }` to `submitDailyGame`. The engine's
  `recordGameFinish` replays the proof (`verifyGameResult`), checks the time is plausible and the date
  playable, and only then saves it. The browser's score is never trusted.
- The play page has a pack and game switcher (`PackSwitcher`), the game, and a side column: this week and
  a calendar (`DayPicker`), the leaderboard and how to play. A finished replay is noted by
  `recordDailyReplay` in `DailyGameSave` under `atlas-games:v3:<game>:replays`.
- Saves for signed-in players go through `syncedGameStorage` (server actions over `DailyGameSave`).
  Guests use the engine's default `localStorage`. Replays use `memoryGameStorage`.
- `lib/dailyStatus.ts` powers the home page's "X of 5 complete" markers, the "Next up" chip and the main button. It combines the browser's own
  daily status with the account's play marks.

## Where things are

```
src/app/
  page.tsx                  home: the current pack on a map, today's progress, its game cards
  packs/, packs/[id]/       every pack; earlier packs are locked without premium
  how-to-play/              daily format + each game's rules (from the engine catalog)
  events/page.tsx           limited-time tournaments and their boards (list: src/lib/events.ts)
  play/[game]/page.tsx      one game, today or a premium replay
  play/actions.ts           server actions: saves, start/finish, Doodle, Outlier, leaderboards
  play/guestActions.ts      guest practice rounds (each needs a signed pass from the page render)
  premium/                  the Games Pass page and checkout (Stripe)
  api/stripe/webhook/       fulfils `metadata.kind = "games-pass"` only
  account/                  display name, hide from leaderboards
  login/, signup/           credentials auth on public."User" (no email sent)
  admin/                    review drafts, schedule grid, Word Web stock
src/components/             SiteHeader/SiteNav (header, footer, menus), PackCover, GameCard, DailyProgress,
                            GamePlayer, ServerScoredPlayers, GuestRoundPlayer, Leaderboard, admin bits
src/lib/
  games.ts                  premium, which packs/games a visitor may open, replay dates, packsFor
  db.ts                     the engine's Prisma client (lazy, one per server)
  auth.ts, sharedSession.ts NextAuth options; must match ATLAS (docs/shared-auth.md)
  siteArt.ts                card art, accent colours and pack covers per game/pack
  stripe.ts, gamesPassFlow.ts  checkout and fulfilment
  rateLimit.ts              sign-in/sign-up limits in the shared public."RateLimit" table
src/app/globals.css         the site theme (see "Look and feel")
public/brand, public/art    logo, hero, game card art, pack covers
```

## Look and feel

- The theme lives entirely in `src/app/globals.css`. Its tokens are parchment `#FAECD6` (with a paper grain), paper
  `#FFF6E7`, ink `#101F3A`, Atlas blue `#235A8F`, soft blue `#DBE6EE`, coral `#BF402B` (accents and Play), gold `#F0BD55`, sage `#8EAD8B`
  and slate `#5C6A7D`. Main buttons are ink. Headings use Source Serif 4 and body text uses Cabin, loaded in
  `layout.tsx`. The games keep Inter.
- Site classes start with `g-`. A few plain classes (`.panel`, `.notice`, `.muted`, `.lede`, `.board`,
  `form.auth`) style the simpler pages.
- **Never style inside `.ag-root`.** That is the game itself. It must look the same here and on ATLAS,
  so game styling changes belong in the engine (`packages/engine/src/styles`).
- Layouts: a pack's cards share one row on wide screens. Up to 1100px, five become three over two. Up to
  700px they are horizontal cards in one column. A menu button replaces the navigation under 860px.
  Nothing may overflow at 320px.
- Buttons are "stamps": an ink border and a solid offset shadow they press into. See the end of
  `globals.css`. A game card is one stamp button as a whole, with no button inside it.
- Accessibility: keep the skip link, landmarks, `aria-current` on navigation, visible focus, and
  `prefers-reduced-motion`. Status is never shown by colour alone.
- **Loading.** Each game's code is fetched only where it is shown (`gameParts.ts` in the engine), and `SHARED` in the
  engine's `vite.config.ts` keeps one game's data out of another's download. In browser code import helpers from
  `@stoutalligator/engine/catalog`, and components from `@stoutalligator/engine`.
- **Art** (`public/art`). To replace a file, use the same path. To add one, also add it to `siteArt.ts`.
  A game or pack without art falls back to its icon on its accent colour.
  - `games/<game-id>.jpg`: 3:2, 1200×800. Keep the top-left quarter quiet (the status chip sits there) and
    the subject near the centre (phones crop to a narrow strip).
  - `pack-<n>.webp`: the wrapper cut out on a **transparent** background, upright, portrait, about
    1000×1400. The page adds the tilt and shadow.
  - `hero-map.webp`: the painting behind the home page's hero, about 3:1. Keep the left third calm for the
    title; the top and bottom are cropped on wide screens.

## Adding to the site

- **A page:** add `src/app/<route>/page.tsx`. Use `g-page-head`/`g-page-title`/`g-page-lede` for the
  header. If it belongs in the main navigation, add it to `SECTIONS` in `components/SiteNav.tsx`.
- **Something only premium players see:** check `isPremium()` from `lib/games.ts` on the server. Never
  gate on the client alone.
- **A server action that writes:** use `signedInUserId()` from `lib/session.ts`, and validate every input.
  Server actions can be called with any arguments.
- **Raw SQL on ATLAS tables** must name the schema (`public."User"`). The engine's Prisma client is
  bound to `games`.
- **New data:** add a table to the engine's `games` schema (a migration in `packages/engine/prisma`)
  and a function in `/db`. Never add columns to `public."User"`.
- **A new game or pack:** see [adding-a-game.md](adding-a-game.md) and [packs.md](packs.md).

## Deploying

| Branch | Where | Database |
|---|---|---|
| `develop` | Vercel preview (`atlas-games` project) | develop |
| `staging` | Vercel preview | staging |
| `main` | `games.study-atlas.com` | production |

- **Vercel settings:**
  - Root Directory: `apps/games`.
  - "Include source files outside root" is on.
  - Node 22.
  - The build runs the engine build first.
- **Env vars per environment** (see `.env.example`):
  - `DATABASE_URL`: pooled.
  - `NEXTAUTH_SECRET`: the same as the study site for that environment.
  - `NEXTAUTH_URL`.
  - `AUTH_COOKIE_DOMAIN`: production only, `.study-atlas.com`.
  - `GH_TOKEN`: at build.
  - `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`: test keys on previews, live keys on production.
    Without them, checkout does not work (everything else does).
- Previews sit behind Vercel deployment protection. Use `vercel curl <path> --deployment <url>` to
  check one from a terminal.
- Changes travel `develop` → `staging` → `main` by pull request, the same as ATLAS. Schema and content
  move with them ([promotion.md](promotion.md)).
