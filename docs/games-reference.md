# Game reference

How each game works inside the engine: its content, its server-side pieces and its quirks. For the
repo overview see the [README](../README.md); to add a game see [adding-a-game.md](adding-a-game.md).

| Game | id | Content comes from |
|---|---|---|
| Assumption Drift | `assumption-drift` | JSON packs shipped in the package (`packages/engine/content/assumption-drift`) |
| Risk Pool | `risk-pool` | Built-in board library (`pnpm risk-pool:build` regenerates it); date-seeded squares before 2027-01-04 |
| Box Plot | `box-plot` | Built-in picture library, or scheduled boards in the `games` schema |
| Cube Rush | `cube-rush` | Built-in verified library (`pnpm build:cube-rush` regenerates it) |
| Word Web | `wordweb` | Queue in the `games` schema (`WordWebDay`, `WordWebEvergreen`); built-in fixture as a last fallback |
| Outlier | `black-swan` | Question banks and guesses in the `games` schema, scored on the server |
| Doodle | `doodle` | Sources and variants in the `games` schema, scored on the server |
| Putty | `putty` | Holes and schedule in the `games` schema |
| Seafarer | `seafarer` | Built-in monthly hex packs (`scripts/build-seafarer-pack.ts`); design in [seafarer.md](seafarer.md) |

## Putty rules by date

A day's hole never changes once it can be played, so each change to the rules starts on a date and
older holes keep theirs. A hole's `kit` says which it uses (it is part of the hole's fingerprint).

| `kit` | From | What it adds |
|---|---|---|
| 2 | `BAG_EPOCH` | A dealt bag of nine |
| 3 | 2026-12-22 | Real ball physics |
| 4 | 2026-12-30 (`RULES_EPOCH`) | The cup bonus, a full flagstick, new items, one item per sport |

- **Cup bonus.** Stopping in the 1 m ring holes out. Dropping in the cup itself also takes a stroke
  off, never below 1. Only items narrower than the cup can drop (`fitsCup`). "Hole in one" always
  means one shot played, not two less the bonus. The server takes the bonus only when the last
  shot ended at the cup with an item that fits.
- **Wide cup.** From `kit` 4 the cup is 9 cm in radius (`WIDE_CUP`; 5.4 cm before), to match balls drawn
  larger than life. A ball that fits drops if it dies anywhere over it. Which items fit has not changed.
  The green is open there, and `CUP_FS` draws the inside, so the ball sinks out of sight.
- **Flagstick.** Light balls spring back off it and heavy ones push through; it is firm at the bottom
  and bends at the top, and the flag slows what hits it.
- **One item per sport** (`sportOf`): driver or wedge, Aeroring or frisbee, football, Vortex or field goal.
  Softball and baseball are separate sports. The id `frisbee` is the older name of the Aeroring's
  flight, kept for days before the change; the newer, shorter frisbee is `flyer`.
- **Field goal kick** (`fieldgoal`). A football kicked off a tee, end over end (`tumbles`): about 50 m, high, with
  a hop that can go anywhere. It finishes only in the ring. The first tap stops a marker sweeping a diamond
  (`kickMarker`), which decides how straight it goes (`strike`): dead straight on the green, a little wide and wobbly on
  the yellow, far off on the red. Then a swipe up kicks it, and where that ends picks the kick (`fieldGoalSwing`):
  low down a dinky one, the middle of the screen a hard one that goes furthest, near the top a high lob. Once
  stopped, the marker and the aim are kept till the kick, so there are no second goes.
- **Soccer.** How far the swipe goes is its power (`kickSwing`), whatever its speed: from the ball to a little past the
  middle of the screen is all of it.
- **Discs** (Aeroring, frisbee, boomerang, paper plane). From `kit` 4 they stop within about half a metre of landing,
  except on ice.
- **Trees.** From `kit` 4 shots hit a tree's leaves and trunk as drawn (`touches`, with `PUFFS`, `pineTier` and
  `PALM_TOP`), turned the way each one is (`treeTurns`). Before, it was a cylinder round them. The mesh uses the same
  numbers, so change them there.
- **Puck.** It slides far only on winter courses (`wintry`: alpine, glacier or snow). On grass it grips
  about twice as hard as it did before `kit` 4.
- **Putting.** From `kit` 4 slopes on the green turn a rolling ball half as much, and near the pin the
  aim line is the path the putt will take (`puttPath`), not a straight line.
- **Baseball.** From `kit` 4 it hops off the turf about half as high.
- **Loose spirals.** A football or Vortex let go outside the green on its meter (`TIGHT`) wobbles in flight.
- **Rounds in progress.** A round begun on an engine without `kit` in its save is finished, and
  checked, by the rules it began with, for puzzle dates up to `LATE_UNTIL`.
- **`LAUNCH_DEALS`** re-deals eight bags on 2026-12-30 and 31, whose holes may already be scheduled, so
  the bot can finish them in about par. Later days go through review as usual.
- **Highlight reel** (`reel.ts`). Under par, or a hole in one, the last shot is shown again before the
  scorecard. Every camera path is checked against the ground and trees before it plays. It does not
  start by itself for players who prefer reduced motion.

- **Newest kinds of hole**, from the week of 2027-01-04 (`MORE_KINDS_EPOCH`; earlier weeks are drawn as
  they were):
  - *Crossroads*: the line curls round a wood, and a narrow mown ride (`trails`) runs straight through it.
  - *Snake River*: one winding river, drawn along a smooth `course` (`riverBank` is its shape for lies, heights and
    drawing). One crossing up an edge, three up the middle.
  - *The Dare*: a curl round a lake, short enough to drive straight over.
  - *Treetop Tee*: a high tee, woods, and a round green on a rise in a clearing.
  - *Spiral Hill*: a `spiral` landform with the fairway as its ramp. The line is `wound`: it stops at the
    green rather than running on, since past its end is another turn of itself.
  - *Rock Arch*: solid rock (`Arch`). `inArch` is its shape for shots and cameras, `arch` in
    `scene/meshes.ts` its mesh; change them together. `archAt` gives its two unlike legs.
  - *Mixed in* (`mixed`, from the same week): a Rock Arch hole can have two or three arches, one or two can stand on
    other ordinary kinds (`ARCH_GUESTS`), and a winding river can run through some (`RIVER_GUESTS`). About one hole
    in twelve has one of those.
  - *Rocks* (`rocks.ts`, also `mixed`): boulders, spires, slabs on edge and boulders balanced on a neck of stone, one to
    four on about a quarter of the ordinary kinds (`ROCK_GUESTS`). `rockEdge` is their one shape, for shots, cameras,
    the mesh and the map. Whole shapes, such as Spiral Hill (left or right), stay kinds of their own.

### Three holes a day

From `THREE_HOLES_EPOCH` (2026-12-30) a day is a par 3, a par 4 and a par 5 in the same park and weather,
par 12 in all. To move the start, change that one date (never to a day already being played).

- **Slots.** Slot 0 is the day's own hole, exactly as it was before; slots 1 and 2 are the two beside it.
  Variants 0–11 are slot 0, 12–23 slot 1 and 24–35 slot 2 (`slotOf`), so `date~variant` ids still name any hole.
  `courseOrder` is the order they are played in; a rare or signature hole is last.
- **Schedule.** `PuttySchedule.holeId` is slot 0, and the nullable `secondId` and `thirdId` are the others.
  `puttyDaysFor` returns them as `sides`; `puttyCourse(packs, date)` gives the variants in play order and fills
  anything missing with variants 0, 12 and 24. The pipeline suggests, plans and frees each slot by itself.
- **Score.** Total strokes; a hole not holed out counts par + 4. Everyone who plays all three is ranked
  (`solved` is true, `total` is 3, `correct` the holes holed out). `firstShot` is the longest of the three.
- **Proof.** `{ holes: PuttyProof[] }` in play order, checked by `verifyPuttyCourse`.
- **One-hole rounds on the first days.** A round begun on an engine from before is played out, saved and checked
  as it was (up to `LATE_UNTIL`). It is listed after every full course.
- **Hosts** need this engine version, and its migrations, before that date: an older one plays, checks and
  ranks one hole.

### Watching the best round

After finishing the day, a player can watch the day's best round as a ghost beside their own, hole by hole.
The server keeps each verified round's swings (`DailyGamePlay.round`), and the game plays them again:
nothing about the flight is stored. `puttyBestRound` (from `/db`) gives nothing until the viewer's own
round for that date is finished and saved, and follows the leaderboard's rules on who can be seen.
Guests have no saved round, so they are not offered it. A round that no longer comes out as it did
(`playAgain`) is not shown. Hosts pass `puttyBestRound` to `AtlasGame` to turn it on.

## Box Plot boards

A picture is rows of characters: `.` empty, ` ` (space) outside the board, any other character a
palette colour. Squares have no spaces, so the built-in library is unchanged. With spaces, the
board is any union of rectangles (a stacked snowman, an L-shaped giraffe); with `panels`, the
rectangles overlap and each keeps its own rows and columns.

- A **line** is any unbroken straight run of board cells, so a row that crosses a gap is two lines,
  each with its own clue. Clues sit against the outline where their line starts.
- A **split corner** is an empty cell with the board to its right and below it. A diagonal from the
  board's corner splits it: the row's number above, the column's below. Corner clues are always one number.
- `validateBoxPlotSource(picture)` (from `/server`) is the content gate: at most 150 cells, one piece,
  no holes (an open U is fine), solvable by line logic alone, single-number corner clues, room for every
  clue, few one-cell lines, and an outline that doesn't trace the picture. It returns the problems in
  plain words and metrics (cells, solver passes, choppiness, corners, 0-corners) for review and scheduling.
- `verifyGameResult` takes `boxPlotPicture` too, so the server re-checks the picture it scheduled.
- The playground's Board menu (`?game=box-plot&bp=Snowman`) previews the shaped samples.
- **Scheduled days**: pass `packs` as `{ date, picture }` for the days around today (like Word Web);
  the game plays the entry for the player's own date and falls back to the built-in library. Pass the
  same `packs` to `verifyGameResult`.
- **Content pipeline** (from `/server`, pure like Doodle's): `boxPlotCandidates(picture)` gives the
  validated drafts one source makes (a square gives itself and, when its corners are empty enough, a
  silhouette carved one empty cell clear of the picture; a drawn shape gives itself), each with
  `kind`, `effort` and `difficulty`. `planBoxPlotSchedule(pool, { start, history })` fills 14 days to
  `BOX_PLOT_WEEK`: Mon 5×5, Tue 7×7/8×8, Wed shaped (easier), Thu 10×10, Fri shaped (harder), Sat 12×12,
  Sun the hardest of any kind; a picture rests 180 days; puzzles with a 0 corner go last.
  `boxPlotReserveByWeekday` + `boxPlotInventoryLevel` rate the reserve by its thinnest weekday, in weeks.

## Doodle

Doodle's answer never reaches the browser before the player submits, so the host passes `doodleApi`
(`load(date)` → today's `DoodlePuzzle` and any saved result; `submit(date, puzzleId, strokes)` → the
server-scored `DoodleResult`). Everything the host needs on the server comes from
`@stoutalligator/engine/server`:

- `buildDoodlePuzzle(source, variant)` / `doodleReference(source, variant)`: what the player sees, and the hidden answer.
- `parseStrokes` + `scoreDoodle(reference, strokes, region, width, height)`: the authoritative score.
  Both drawings are rasterized on a 4-unit grid in the shared 1000-wide canvas; precision (ink near the
  answer) and coverage (answer near the ink) use full credit within 20 units fading to 0 at 55, and the
  score is their harmonic mean. Difficulty never changes the tolerance.
- `validateDoodleSource`, `pickDoodleVariants`, `validateDoodleVariant`: the content pipeline (20–50%
  visible, phone-sized region, anchored gaps, no slivers or fine detail, provenance, not too similar).
- `planDoodleSchedule`, `doodleInventoryLevel`: weekday difficulty (Mon/Tue easy → Sun hard), no repeated
  variant, 120-day source cooldown, category/type spread, reserve health.
- `trendSource(...)`: builds a trend chart source from its numbers.

The board is one SVG with Pointer Events (mouse, touch, stylus), `touch-action: none` on the board only,
strokes clipped to the drawing region as they're drawn, and a built-in practice round (a circle, scored
in the browser, never saved).

The games inherit the host's font. Colours follow the ATLAS Tailwind palette (slate, violet, emerald, cyan,
amber), and the components draw no outer panel, so the host wraps them in its own.

`readDailyStatus(game, date)` and `readStreak(game, date)` from `/catalog` power "✓ Solved" and 🔥 badges on
dashboards.

## Outlier (id `black-swan`)

Plays as **Outlier**: a deep-space theme where the day's score is a distance travelled
out from Earth (log scale: one Mode answer reaches the Moon, a perfect 700 reaches
Andromeda). Each answer warps a live starfield (farther for rarer tiers), then a centred
"jump" shows the tier, points, new distance and any real landmark reached
(`games/black-swan/journey.ts`: Moon, planets, Voyager 1, nearby stars, nebulae,
galaxies, each with a checked distance and one fact). The crowd chart is one tap away.
The id, the exports (`BlackSwan`, `BlackSwanApi`, ...) and the server API keep their
`black-swan` names, so hosts need no changes beyond upgrading. Styles are scoped to
`.ag-root[data-game="black-swan"]`. Wrap the game in `.ag-bs-frameless` to drop the card and let the
starfield fill the whole viewport (the host then themes the page itself).

The host keeps the questions and the guesses on its server and passes the component four
calls, plus an optional fifth for the day's score distribution:

```tsx
import { BlackSwan, type BlackSwanApi } from "@stoutalligator/engine";

const api: BlackSwanApi = { load, open, check, lock, distribution }; // e.g. server actions
<BlackSwan api={api} onComplete={…} />   // or <AtlasGame game="black-swan" blackSwanApi={api} />
```

Every accepted answer carries a fixed tier, set from real-world familiarity when the
question is built: Mode 10 · Expected 30 · Within σ 60 · Tail 85, and exactly one Outlier
(tier key `swan`; 100, with an optional `fact`) per prompt. What players pick never changes the score; it
only fills in "N players chose this". Seven prompts a day, 700 points max.

The pure logic for the server is in `@stoutalligator/engine/server`:

| Function | |
|---|---|
| `assignTiers(items, { cuts, swan })` | Familiarity scores → tiers: cumulative-familiarity cuts at 50 / 75 / 90%, one Black Swan |
| `parseBlackSwanQuestions(raw)` | Validates a pool (tier on every answer, exactly one Black Swan, no alias matching two answers) |
| `questionsForDate(pool, schedule, date)` | The day's seven prompts (planned, or a deterministic fallback) |
| `planSchedule(pool, { start, days, cooldownDays, existing })` | One category per prompt while they last, least-recently-used questions, cooldown |
| `matchGuess(question, input)` | `exact` (lock in) / `suggest` (alias or typo: confirm first) / `null`; indexed, fine for tens of thousands of answers |
| `scoreGuess(question, label, input, counts)` | Points from the answer's tier; `counts` (picks per answer) only feeds "N players chose this" |
| `summarizeDay(results)` | Day score, mean rarity position (tie-break), Black Swan count |
| `dayDistribution(scores, mine)` | Histogram, μ, σ and players below, for the summary chart |

The playground uses an in-memory stand-in (`apps/playground/src/blackSwanMock.ts`).

## Box Plot

Each weekday has its own size and pool of pictures (`src/games/box-plot/library.ts`):
Mon 5×5, Tue 7×7, Wed 8×8, Thu/Fri 10×10, Sat/Sun 12×12. Days that share a size split it
by choppiness (runs per line): the later day gets the broken-up half. Each weekday walks
its own fixed shuffle, one picture a week, so nothing repeats for 52 weeks.

Pictures live in `src/games/box-plot/art/` as strings where `.` is empty and every other
character is a palette key, so one string is both the shape and the colours the picture
flips to (a split-flap reveal) when solved. The tests check that every picture is square,
coloured from its palette, and solvable by line logic alone. Check (10-second cooldown)
outlines wrong fills and wrong ✕ marks; checks are reported as the board's hints.

## Word Web

A daily crossword that unfolds. The puzzle (layout, unlock tree, starting letters,
alternates) is built and validated before anyone plays; play only changes what's
visible, typed, hinted and solved. Everything is in `src/games/wordweb/`, one concern
per module:

| Module | |
|---|---|
| `types.ts` | Puzzle, record (puzzle + audit report) and queue shapes |
| `normalize.ts` | One normalization for answers and guesses (A–Z only; accents fold; spaces and hyphens drop) |
| `grid.ts`, `construct.ts` | Geometry, and the deterministic seeded builder that proposes layouts: crossword-style, ranking placements and layouts by crossings (a beam search finds interlocking loops), with legality always decided by the validator |
| `validate.ts` | Every hard rule: matching crossings, one answer per direction per cell, every run of letters is an answer, connected, in bounds; unlock tree single-start, acyclic, reachable, parent crosses child, no hidden word showing early, always completable |
| `graph.ts` | Unlock tree from a layout (wide or deep), its stats, and the free letters by word length (`unfurlCount`: none up to 4 letters, 1 for 5, 2 for 6, 3 from 7): each word's unfurl letters when it appears, and the starting word's letters topped up to the same count |
| `difficulty.ts` | 15 weighted components → 0–100, weekday bands (`DIFFICULTY_WEIGHTS`, `WEEKDAY_TARGETS`) |
| `safety.ts`, `recurrence.ts` | Deny-lists, brand/proper-noun/abbreviation policy; repeat rules |
| `generator.ts` | The `WordWebGenerator` contract and the local bank generator |
| `pipeline.ts`, `queue.ts` | Generate one date (the starting word rotates longest → shortest → middle by date, across or down; `startStyle`); fill a queue idempotently; serve with fallbacks |
| `schema.ts` | Runtime parsing at every ingestion point |
| `play.ts`, `clock.ts`, `share.ts` | Player state (guesses, hints, cooldowns, restore, replay), active-play clock, share text |
| `fixture.ts` | The canonical HOUSEHOLD PETS puzzle (coordinates adjusted to be legal; see the comment) |
| `WordWeb.tsx` | The component |

The host passes puzzles through `packs`; with none, the canonical puzzle plays. The
pipeline lives in `@stoutalligator/engine/server` (`generateForDate`, `planQueue`,
`recordForDate`, validators…), and `verifyGameResult` replays a finished game's
guess/hint log. In the playground, pick Word Web and switch **Puzzle** to "Generated for
the date" to run the real pipeline against the test bank.

Typing works two ways, decided by the first letter typed into a word: type only the
blanks, or type the whole word and the given letters are stepped over (`S_U__E` +
`SQUARE` → SQUARE, not SSUQUE). If the word fills before the given letters at its end
have been typed, those keystrokes are swallowed for a few seconds so they don't land
in the next word. Keystrokes never enter the proof log, so verification is unchanged.

## Assumption Drift packs

```jsonc
{
  "schemaVersion": 1,
  "gameType": "assumption_drift",
  "gameId": "2026-02-25",
  "packId": "2026-02-25-assumption-drift-easy",
  "title": "Assumption Drift — Duration Sensitivity",
  "meta": { "difficulty": "easy", "tags": ["duration"] },
  "payload": {
    "instructions": "A single assumption changes. Predict the impact.",
    "questions": [{
      "id": "q1",
      "scenario": "…", "drift": "…", "prompt": "…",
      "choices": [{ "id": "inc", "label": "Increase" }, { "id": "dec", "label": "Decrease" }],
      "answer": "inc",
      "solution": { "text": "…" }
    }]
  }
}
```

`parseAssumptionDriftPack` validates a pack and throws a `PackError` that names the bad field. Packs rotate one per
day. Progress is keyed by date, so a pack coming back around is a fresh game.
