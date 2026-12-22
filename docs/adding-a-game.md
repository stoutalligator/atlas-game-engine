# Adding a game

A new game is built in the engine, tried in the playground, wired into the games site, and then
shipped in a pack. Work on a feature branch off `develop`.

Start by deciding two things, because they change how much there is to build:

| Question | Simple answer | Harder answer |
|---|---|---|
| **Where does each day's puzzle come from?** | Generated from the date by a seeded RNG (Risk Pool, Cube Rush). No database, no pipeline. | Made ahead of time and reviewed (Putty, Box Plot, Doodle, Word Web): tables in `games`, a pipeline, admin review, promotion. |
| **Who scores it?** | The browser. It sends a *proof* (the moves) and the server replays it (`verifyGameResult`). | The server only, when the answer must stay hidden until the player submits (Doodle, Outlier): an `api` prop and server actions on each host. |

Choose the simple answer unless the game needs the harder one.

## 1. The game itself (`packages/engine`)

1. **Id:** add it to `GameId` in `src/core/types.ts`. Use kebab-case, and keep it forever: storage
   keys, database rows and URLs all use it.
2. **Logic:** write `src/games/<id>/logic.ts`, pure TypeScript with no React:
   - `generate(date)` (or a loader for scheduled content), seeded from the date with `core/rng.ts`, so
     every player gets the same puzzle;
   - the rules: valid moves and when the puzzle is solved;
   - difficulty by weekday if it has any (the convention: easy Monday, hardest at the weekend).
3. **Tests:** add `src/__tests__/<id>.test.ts`. Test determinism (same date, same puzzle), that
   every generated puzzle is solvable, and the rules.
4. **Component:** add `src/games/<id>/<Game>.tsx` and build it from the shared pieces:
   - `useDailyProgress` for state saved per date, through the `storage` prop;
   - `useTicker`/`useCompletion` for the clock and the finish;
   - `GameShell` and `ResultPanel` from `ui/Shell.tsx` for the header, rules and result.

   It takes `DailyGameProps` like every game. On finish it must call `onComplete` with a `GameResult`
   that includes a `proof` the server can replay.
5. **Styles:** put them in `src/styles/atlas-games.css`, or in its own file in `src/styles` imported from `src/index.ts` (as
   `seafarer.css` is). Scope them under `.ag-root[data-game="<id>"]` and use the existing `--ag-*` tokens. Inherit the host's font and draw no outer panel.
6. **Register it** in four places:
   - `GAME_CATALOG` in `src/catalog.ts`: title, tagline, description, `howToPlay` lines, accent,
     `minutes`, `needsContent`. The games site's cards and How to Play page read these.
   - A `case` in `src/AtlasGame.tsx`.
   - An icon in `src/ui/GameIcon.tsx`: a 24×24 stroke SVG, like the others.
   - Exports in `src/index.ts`, and in `catalog-entry.ts` if servers need any of it.
7. **Verification** in `src/server-entry.ts`:
   - a `case` in `verifyGameResult` that replays the proof and returns the score, or `null` if it
     doesn't solve the puzzle;
   - a `case` in `minPlausibleSeconds`, the fastest believable finish.

   TypeScript's exhaustive switches point at anything you miss.
8. **Leaderboard:** a timed game uses `dailyLeaderboard` in `src/db/leaderboards.ts` for free (fastest
   first). A scored game needs its own board function, and a `case` for it in each host's
   `getGameLeaderboard`. If the result panel should show tags such as "Personal best!", add the game to
   `TAGGED` in `src/db/play.ts`.

Then run `pnpm test`, `pnpm typecheck` and `pnpm lint`.

## 2. Try it in the playground

```bash
pnpm dev     # http://localhost:5173/?game=<id>&date=2026-12-21
```

The playground lists every catalog game and can pin any date. Play a Monday and a Sunday, and try it
on a phone-width window.

## 3. Content in the database (only if the game needs it)

Skip this section for games that generate their puzzle from the date.

1. **Tables:** add them to `packages/engine/prisma/schema.prisma` (schema `games`). Write a migration in
   `prisma/migrations/<timestamp>_games_schema_<id>/` that can run twice safely and never drops data,
   like the existing ones.
2. **Loader:** add a function in `src/db/` and a branch in `packsFor` (`src/db/play.ts`), so hosts get
   the day's content through the `packs` prop. Return nothing for days not yet playable.
3. **Pipeline:** add a script under `scripts/<id>/` with a `package.json` script (`<id>:pipeline`) that
   writes **drafts** to develop. Add a step to `.github/workflows/pipelines.yml` if it should run daily.
4. **Promotion:** add the content tables to `CONTENT_TABLES` in `scripts/lib/promote.ts`, so they
   travel develop → staging → production. Player data (plays, saves, guesses) is never promoted.
5. **Review:** add the game to `REVIEW_GAMES` in `apps/games/src/lib/admin.ts`. Then handle it in the
   admin pages (`app/admin/[game]/…`), in `reviewDraft` (`app/admin/actions.ts`) and in
   `components/AdminPreview.tsx`, so admins can play a draft and approve or reject it.

## 4. The games site (`apps/games`)

Most of the site picks up a new catalog game by itself. Cards, How to Play, `/play/<id>`, leaderboards
and the progress strip all read from the catalog and packs. To finish the job:

- **Card art:** add `public/art/games/<id>.jpg` (3:2, 1200×800), plus an entry in `GAME_ART` and
  `GAME_ACCENT` in `src/lib/siteArt.ts`. Without art the card shows the icon on the accent colour.
- **Server-scored games** need a player component in `components/ServerScoredPlayers.tsx`, their
  server actions in `app/play/actions.ts`, a branch in `app/play/[game]/page.tsx` (`SERVER_SCORED`),
  and a guest practice round in the engine's `db/guestPlay.ts`.
- **Leaderboard:** a `case` in `getGameLeaderboard` (`app/play/actions.ts`) if the game isn't timed.

A game in no live pack can't be opened on the site (`mayPlayGame`), so you can merge it safely before
its pack goes live.

## 5. Ship it

1. Add the game to a pack (see [packs.md](packs.md)). Until then it is built but hidden, as Seafarer is
   today.
2. Merge to `develop`, check the develop preview, then promote to `staging` and `main`
   ([promotion.md](promotion.md)).
3. **Release the engine** (a minor version) so ATLAS can upgrade. ATLAS only shows the latest live pack,
   so it shows the game once that pack is live and ATLAS is on the new version.
   - ATLAS has its own per-game code in `src/app/games/` and `src/lib/dailyGames.ts`: leaderboards,
     server-scored players, readiness checks. A game that needs more than `<AtlasGame>` needs a
     matching change there.

## Checklist

- [ ] `GameId`, logic, tests, component, styles
- [ ] Catalog entry, `AtlasGame` case, icon, exports
- [ ] `verifyGameResult` and `minPlausibleSeconds`
- [ ] Leaderboard (timed: free; scored: its own) and `TAGGED` if wanted
- [ ] Content: tables + migration, `packsFor`, pipeline, `CONTENT_TABLES`, admin review *(if needed)*
- [ ] Games site art and accent; server-scored wiring *(if needed)*
- [ ] In a pack; promoted; engine released; ATLAS upgraded
