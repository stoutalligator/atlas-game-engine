# Development roadmap

![ATLAS Games development roadmap: build and refine, release the pack, play and build next, evolve and revisit, then repeat](images/roadmap.png)

ATLAS Games is a continuous cycle: build a pack of original games, refine it, release it, keep it running,
and start the next one in parallel.

## The cycle

### 1. Build and refine

Create a new pack of 4 to 5 games and iterate until each one is great: **prototype, playtest, iterate,
refine, polish.** New games start in the playground and are added to a pack as a `draft`, which players
never see ([adding-a-game.md](adding-a-game.md), [packs.md](packs.md)).

### 2. Release the pack

Launch a polished pack to players. A released pack is:

- **4 to 5 games.**
- **Daily puzzles**, generated or scheduled well ahead.
- **Designed for long-term play.**
- **No ongoing maintenance:** content pipelines keep it stocked, so it runs without hands-on work.

Releasing sets the pack's `status` to `live`. It becomes the latest pack, free on both sites.

### 3. Play and build next

Players enjoy the live pack while the next one is built in parallel.

- Pack 01 runs indefinitely. Earlier packs stay playable with Games Premium.
- Pack 02 is built and refined as a draft.
- New games and ideas are explored in the playground.

### 4. Evolve and revisit

Future packs can revisit popular games with a fresh take, for example **Putty (v1) → Putty 2 (v2)**.

- Reimagine and improve past games.
- Keep the library fresh and evolving.

A new version is a new game in the engine (its own id, such as `putty-2`). The original keeps its id,
its history and its leaderboards in its own pack. No game is in two live packs at once.

Then **repeat**.

## Typical timeline (example)

| | Q1 | Q2 | Q3 | Q4 |
|---|---|---|---|---|
| **Pack 1** | Build and refine | Live, ongoing → | → | → |
| **Pack 2** | | Build and refine | Live, ongoing → | → |
| **Pack 3** | | | Build and refine | Live, ongoing → |

Each pack takes about a quarter to build. Building overlaps with the previous pack's release, and every
released pack keeps running.

## The big picture

- A growing library of packs.
- Refined, evergreen games that can run indefinitely.
- Opportunities to revisit and improve games over time.

## Where we are (December 2026)

| Pack | Status | Games |
|---|---|---|
| Archive Pack | Live (earlier pack, premium) | Box Plot, Cube Rush, Assumption Drift |
| Pack 1 | Live (latest, free) | Putty, Doodle, Outlier, Risk Pool, Word Web |
| Pack 2 | Next | Seafarer is built and waiting; more games to come |

The engine allows 3 to 5 games per pack (`PACK_SIZE`), which covers the Archive Pack. New packs aim for
4 to 5.
