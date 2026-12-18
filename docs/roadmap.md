# Development roadmap

Two possible strategies for how ATLAS Games grows. Both build original daily games that run indefinitely
with no ongoing maintenance, and both can revisit popular games with a v2. They differ in **how games
reach players**: in packs released together, or one at a time into a permanent library.

The engine supports strategy A today. [What each strategy means for the code](#what-each-strategy-means-for-the-code)
covers what B would change.

---

## Strategy A: the pack cycle

![Strategy A, the pack cycle: build and refine, release the pack, play and build next, evolve and revisit, then repeat](images/roadmap-packs.png)

A continuous cycle of building, refining, releasing and evolving a collection of original games, shipped
as packs.

### The cycle

1. **Build and refine.** Create a new pack of 4 to 5 games and iterate until each one is great:
   prototype, playtest, iterate, refine, polish. New games start in the playground and join a pack as a
   `draft`, which players never see ([adding-a-game.md](adding-a-game.md), [packs.md](packs.md)).
2. **Release the pack.** Launch a polished pack to players:
   - 4 to 5 games;
   - daily puzzles, generated or scheduled well ahead;
   - designed for long-term play;
   - no ongoing maintenance, because content pipelines keep it stocked.

   Releasing sets the pack's `status` to `live`. It becomes the latest pack, free on both sites.
3. **Play and build next.** Players enjoy the live pack while the next one is built in parallel. Pack 01
   runs indefinitely (earlier packs stay playable with Games Premium), Pack 02 is built as a draft, and
   new ideas are explored in the playground.
4. **Evolve and revisit.** Future packs can revisit popular games with a fresh take, for example
   **Putty (v1) → Putty 2 (v2)**. Reimagine and improve past games, and keep the library fresh.

Then **repeat**.

### Typical timeline (example)

| | Q1 | Q2 | Q3 | Q4 |
|---|---|---|---|---|
| **Pack 1** | Build and refine | Live, ongoing → | → | → |
| **Pack 2** | | Build and refine | Live, ongoing → | → |
| **Pack 3** | | | Build and refine | Live, ongoing → |

Each pack takes about a quarter to build. Building overlaps the previous pack's release, and every
released pack keeps running.

### The big picture

- A growing library of packs.
- Refined, evergreen games that can run indefinitely.
- Opportunities to revisit and improve games over time.

---

## Strategy B: a permanent games library

![Strategy B, a permanent games library: build, refine, release, play daily, evolve (optional)](images/roadmap-library.png)

A long-term approach to building, launching and growing a timeless collection of original daily games.
Each game is released on its own, when it's ready, into one library that keeps growing.

### The model

1. **Build:** create a new game concept with long-term potential.
2. **Refine:** iterate until it's polished, balanced and evergreen.
3. **Release:** add it to the permanent ATLAS Games library.
4. **Play daily:** a new puzzle every day, indefinitely, with no ongoing maintenance.
5. **Evolve (optional):** revisit popular games over time with a major update (such as a v2). The original
   stays in the library.

### The development cycle

**Ideate** (explore and prototype new game ideas) → **Build and refine** (develop and polish) →
**Release** (add to the permanent library) → **Evolve** (optional: revisit and improve popular games) →
back to ideate.

### Library growth over time

| Year 1 | Year 2 | Year 3 | Year 4+ |
|---|---|---|---|
| 5 games | +5 games (10 total) | +5 games (15 total) | A growing, permanent library of diverse, evergreen games |

### Key benefits

- **Evergreen library:** a growing collection of high-quality games that live on indefinitely.
- **More flexibility:** release games when they're ready, not tied to a pack schedule.
- **Room to evolve:** revisit and improve games with larger updates (v2, new modes and so on).
- **Long-term value:** a lasting platform and recognizable games that keep players coming back.

---

## Comparing the two

| | A: pack cycle | B: permanent library |
|---|---|---|
| Release unit | A pack of 4 to 5 games | One game at a time |
| Release timing | When the whole pack is ready (about quarterly) | When each game is ready |
| What's free | The latest pack | To decide: the whole library, or a daily selection |
| What premium adds | Earlier packs, past days | Past days; possibly the full library |
| Story for players | "Pack 2 is out": a launch moment | "A new game joined the library" |
| Old games | Stay in their pack | Stay in the library |
| Revisiting a game | A v2 in a later pack | A v2 added to the library |

## What each strategy means for the code

Both strategies use the same games, catalog, scoring, content pipelines and promotion. Only how games are
grouped and offered to players differs.

- **A (today):** packs live in `GAME_PACKS` (`packages/engine/src/packs.ts`). ATLAS shows the latest pack,
  and the games site shows the latest free with earlier packs for premium ([packs.md](packs.md)).
- **B would change:**
  - a release status per game (draft or live) instead of per pack;
  - the games site home showing the library (or today's selection), with "new" tags instead of a
    current pack;
  - a decision on what's free and what premium unlocks once there is no "latest pack";
  - what the ATLAS study site shows, which today is "the latest pack";
  - packs could stay as optional themed collections over the same library.
- **Either way, a v2** is a new game with its own id (such as `putty-2`). The original keeps its id, its
  history and its leaderboards.

## Where we are (December 2026)

| Pack | Status | Games |
|---|---|---|
| Archive Pack | Live (earlier pack, premium) | Box Plot, Cube Rush, Assumption Drift |
| Pack 1 | Live (latest, free) | Putty, Doodle, Outlier, Risk Pool, Word Web |
| Next | Not started | Seafarer is built and waiting to be released |

The engine allows 3 to 5 games per pack (`PACK_SIZE`), which covers the Archive Pack. Strategy A's new
packs aim for 4 to 5.
