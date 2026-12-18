# Game Packs

Content for the daily games that need it: **Assumption Drift** (below),
**WordWeb** (`wordweb/`), both described at the end of this file.

## Folder Structure

All packs live in one shared pool. Assumption Drift isn't tied to an exam: every
player gets the same puzzle each day and there's one global leaderboard.

```
content/
  assumption-drift/
    001.json
    002.json
    003.json
    ...
```

## File Format

Each pack is a JSON file named with a zero-padded sequence number: `NNN.json`

Example: `001.json`, `002.json`, `015.json`

Packs are validated against the `AssumptionDriftPack` schema from the engine at runtime; an invalid pack is skipped (and logged) so one typo doesn't take the game down.

## How pack selection works

The game selects today's pack by computing:

```
index = (days since Unix epoch) % total packs in folder
```

So packs cycle in order and loop back to `001.json` once all are used. No dates required: add more files to extend the rotation. Adding a pack changes which pack lands on which future day, but never the past.

## How to add a pack

1. Create the next numbered JSON file, e.g. `content/assumption-drift/034.json`.
2. Populate it according to the `AssumptionDriftPack` schema. Write scenarios that make sense to any actuarial student, not just one exam's.
3. The game includes it in the rotation automatically.

---

# WordWeb puzzles

`wordweb/` holds WordWeb's content:

- `bank/<group>.json`: the category bank, one file per category group, named after it
  (`animals.json` holds every category whose group is `animals`; the check enforces this).
  To add a category, append it to its group's file, or start a new file for a new group.
  Each category has an `id`, a display `category`, a
  `group` (related categories, which never run on consecutive days), `breadth` (0 narrow
  and concrete … 1 broad and conceptual), `ambiguity` (0 … 1: how often members compete
  for the same space), `actuarial: true` for the occasional actuarial category, its
  `answers` (`display`, a one-sentence `fit` rationale, `familiarity` 1–5, and `kind:
  "abbreviation"` for approved actuarial abbreviations), and `alsoValid`, other real
  members that only serve as "Close!" alternates.
- The validated rolling queue lives in the database now (`games.WordWebDay`: date → puzzle record
  with its full generation and validation report, and `games.WordWebEvergreen` fallbacks), so refilling it
  needs no release. `queue.json` here is the retired file the one-off `wordweb:import` loads. It's
  generated: don't hand-edit anything in the queue.

```bash
pnpm --filter @stoutalligator/engine wordweb:plan                  # fill yesterday → 14 days ahead (never changes a queued day)
pnpm --filter @stoutalligator/engine wordweb:check                 # re-run every rule on the bank and the queue
pnpm --filter @stoutalligator/engine wordweb:report -- 2026-11-02  # print one day's grid, unlock tree, difficulty and validators
pnpm --filter @stoutalligator/engine wordweb:report -- evergreen   # the fallbacks
```

Keep at least 7 days queued (the check fails below that). The game serves the queued
puzzle for a date, then an evergreen one for the same weekday, then the built-in
HOUSEHOLD PETS puzzle, so a missed top-up never breaks the page. Players get the puzzles
for UTC yesterday, today and tomorrow (`src/lib/wordweb.ts`) and their browser picks its
local date, like every other daily game.

How a day is made (all in `@stoutalligator/engine/server`): a generator proposes a
category and candidate answers; the pipeline normalizes them, applies the deny-lists
and the brand/proper-noun/abbreviation policy, builds alternates, constructs legal
layouts, builds the unlock tree, picks the starting letters, scores difficulty against
the weekday's band, re-runs every hard validator and the recurrence rules (no category
within 60 days, no answer within 30, no related category on consecutive days, at most
one actuarial category a week; ATLAS sets these gaps in `scripts/wordweb/content.ts`), and only then writes the record. Rejections are retried
and logged in the record's `generation.rejected`.

**Adding a generator.** The only generator today is the deterministic local bank
(`createBankGenerator`); there's no AI provider in this repo. To add an approved one,
implement the engine's `WordWebGenerator` interface (`propose(request)` returning a
category, candidate answers with `fit` and `familiarity`, and `alsoValid` near-misses)
in a server-side module here, then pass it as `generator` in `scripts/wordweb/plan.ts`
instead of the bank. Keep credentials in server env vars; the engine never calls the
network, and the proposal is checked by the same deterministic pipeline, so a provider
can't publish anything the validators reject. The plan runs on a schedule in
`.github/workflows/wordweb-queue.yml` (against the develop database, behind `GAMES_DB_AUTOMATION`).
