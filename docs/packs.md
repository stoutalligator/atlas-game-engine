# Packs

A pack is a named set of games released together, like a new box in a game series. Players see packs
on the games site (`/packs`). The newest live pack is what everyone plays for free, on both sites.

| Pack | id | order | Games |
|---|---|---|---|
| Archive Pack | `archive` | 0 | Box Plot, Cube Rush, Assumption Drift |
| Pack 1 | `pack-1` | 1 | Putty, Doodle, Outlier, Risk Pool, Word Web |
| *(none yet)* | | | Seafarer, built and waiting for Pack 2 |

The pack cycle (build, release, build the next in parallel, revisit), and the alternative of a permanent library, are in
[roadmap.md](roadmap.md).

## How packs work

Packs are code, not database rows. They live in `GAME_PACKS` in `packages/engine/src/packs.ts`:

```ts
{
  id: "pack-1",                // stable and URL-safe: /packs/pack-1. Never rename it.
  title: "Pack 1",
  tagline: "Five daily games: golf, doodles, outliers, risk and words.",
  order: 1,                    // goes up by one with each pack
  status: "live",              // "draft" is hidden from players
  games: ["putty", "doodle", "black-swan", "risk-pool", "wordweb"], // 3 to 5, in display order
}
```

- **Latest:** the live pack with the highest `order`.
  - The ATLAS study site shows only this pack, free to signed-in users.
  - The games site shows its games on the home page, free to everyone, guests included.
- **Earlier live packs:** listed on the games site and playable with Games Premium.
- **Drafts:** never shown to players and never the latest, so you can merge a pack early.
- Rules the tests enforce (`src/__tests__/packs.test.ts`):
  - unique ids and orders that go up;
  - 3 to 5 games, no repeats, all in the catalog;
  - **no game in two live packs**.
- A pack only names games. Each game's rules, content and leaderboard stay the same whichever pack it is
  in. A player's history for a game carries over when it moves into a new pack.

## Making a new pack

### 1. Choose the games

Pick 3 to 5 games that don't share a live pack. A good pack mixes play times (one quick game, one
longer one) and kinds of thinking (words, logic, drawing, numbers). Any new games are built first
(see [adding-a-game.md](adding-a-game.md)).

### 2. Make sure each game has content well ahead

A pack must not go live with a game that runs out of puzzles.

- **Date-generated games** (Risk Pool, Cube Rush) are always ready.
- **Scheduled games** need their schedules filled at least two weeks ahead on **production**, after
  promotion. Check `/admin` on the games site (the schedule grid and Word Web stock) and run the
  game's pipeline on develop if it is short. Then promote.
- **Seafarer** runs on monthly packs built with `scripts/build-seafarer-pack.ts`. Make sure the coming
  months exist.

### 3. Add it as a draft

In `packages/engine/src/packs.ts`, add an entry with the next `order` and `status: "draft"`. If a game
moves out of an older live pack, take it out of that pack in the same change, or the "no game in two
live packs" test fails. Update the tests in `packs.test.ts` that name the agreed packs, the latest pack
and the games in no pack.

### 4. Give it a look on the games site

- Cover art: `apps/games/public/art/pack-<n>.png`, portrait (about 156:184). Add it to `PACK_COVER` in
  `apps/games/src/lib/siteArt.ts`. Without art, the site draws a plain cover from the title and the
  games' icons.
- Card art and accent colours for any game that doesn't have them yet (same file).
- The home page hero and its lede line are written from the pack's tagline and game count. Read them
  again with the new pack.

### 5. Go live

1. Change the pack to `status: "live"`. It becomes the latest at once, and the previous latest
   becomes an earlier pack, which needs premium to play.
2. Merge to `develop` and check the develop preview: home page, `/packs`, each game. Then promote to
   `staging` and `main`.
3. Release the engine (minor version). Upgrade ATLAS (`npm install @stoutalligator/engine@^X.Y.Z`) and
   ship it. ATLAS's `/games` then lists the new pack's games.

The games site switches when `main` deploys; ATLAS switches when its upgrade deploys. To switch both
together, release the engine and merge the ATLAS upgrade on the same day.

## Things to know

- **Changing a live pack** changes what players get right away.
  - A game removed from the latest pack disappears from ATLAS and from free play.
  - A game in no live pack can't be played by anyone.

  Leave live packs alone, except to take a game out of an older pack when a new pack takes it.
- **Never reuse or rename a pack id.** Links and premium players' bookmarks use it.
- **Replays** (premium) cover the last 14 days of any game in any live pack, whichever pack the game
  was in on that day.
- Older ATLAS versions keep their own copy of `GAME_PACKS`. A pack only reaches ATLAS through a
  release and an upgrade.
