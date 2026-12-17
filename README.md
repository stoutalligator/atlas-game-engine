# ATLAS Game Engine

`@stoutalligator/engine` — the daily games for [ATLAS](https://www.study-atlas.com), packaged as
React components that already look like ATLAS. The site installs the package and renders one
component per game, and the games' code doesn't live in the main repo.

| Game | What it is | Content |
|---|---|---|
| **Assumption Drift** | One assumption in a pricing/reserving scenario changes. Call the impact. | Exam packs supplied by the host |
| **Risk Pool** | Group neighbouring policyholders into pools whose claims hit the target premium exactly. 5×5 Mon → 7×7 weekend. | Generated daily |
| **Box Plot** | Picture logic puzzle (nonogram) that grows through the week, 5×5 Mon → 12×12 weekend; a Check button outlines mistakes, and the solved picture flips to colour. 364 pictures, all solvable without guessing. Boards can also be shaped (joined or overlapping rectangles, see [Box Plot boards](#box-plot-boards)). | Built-in coloured library (52 per weekday), or a picture scheduled by the host |
| **Cube Rush** | Slide cubicles until the analyst can reach the exit. Easy Mon → hard weekend; scored by time, with the optimal move count shown. | Built-in verified library (240 puzzles) |
| **Word Web** | A crossword that unfolds: one category, no clues; solving a word reveals the words that cross it. Easy Mon → hardest Sun. | Validated puzzles supplied by the host (built-in canonical fallback) |
| **Seafarer** | Plot a ship's course across a hex sea chart around islands, reefs, shallows and currents. Monthly packs (November: The Shattered Isles, 30; December: The Frozen Passages, 31); one new challenge per player per day; stars against the solver's exact par. Design: [docs/seafarer.md](docs/seafarer.md). | Built-in packs, generated + reviewed (`scripts/build-seafarer-pack.ts`) |
| **Outlier** (id `black-swan`) | Seven prompts ("Name a loss reserving method."). Any accepted answer counts; the rarer it is, the more it scores and the farther from Earth it takes you. Each prompt hides one Outlier. | Question pool + guess counts supplied by the host's server |

Every player gets the same puzzle for a date. New puzzles unlock at the player's local midnight.
Progress, streaks, and stats are saved in the browser through a swappable storage adapter.

## Repo layout

```
packages/engine/            @stoutalligator/engine
  src/
    index.ts                client entry ("use client"): components + helpers
    catalog-entry.ts        server-safe entry: game metadata, icons, pack parsing
    AtlasGame.tsx           <AtlasGame game="…" /> — renders any game by id
    catalog.ts              titles, taglines, rules, accent colours
    core/                   daily calendar, seeded RNG, storage, progress hooks, share text
    ui/                     shared shell (top bar, rules, result panel), icons
    games/<game>/           logic.ts (pure, tested) + <Game>.tsx
    styles/atlas-games.css  all styles, `ag-` prefixed, ATLAS palette
  scripts/build-cube-rush-library.ts
apps/playground/            Vite page that mimics the ATLAS exam page
```

## Develop

```bash
pnpm install
pnpm dev          # playground at http://localhost:5173 (?game=risk-pool&date=2026-10-14)
                  # Doodle plays ATLAS's real bank day by day: ?game=doodle&date=2026-11-16
pnpm --filter playground sync:doodle ../atlas   # refresh that bank from an ATLAS checkout
pnpm test         # vitest: rules, generators, every Box Plot / Cube Rush puzzle verified
pnpm typecheck
pnpm lint
pnpm build        # packages/engine/dist
```

## Using it in a host (ATLAS)

```tsx
// Any client component
"use client";
import { AtlasGame } from "@stoutalligator/engine";
import "@stoutalligator/engine/styles.css";

<AtlasGame game="risk-pool" />
<AtlasGame game="assumption-drift" packs={examPacks} onComplete={(r) => console.log(r.shareText)} />
```

```ts
// Server components / admin pages: no hooks, no client bundle
import { GAME_CATALOG, GameIcon, isGameId, parseAssumptionDriftPack } from "@stoutalligator/engine/catalog";
```

`AtlasGame` props (each game component takes the same ones):

| Prop | Default | |
|---|---|---|
| `game` | — | `"assumption-drift" \| "risk-pool" \| "box-plot" \| "cube-rush" \| "black-swan" \| "wordweb" \| "doodle"` |
| `date` | player's local date | `"YYYY-MM-DD"` — pin a date for previews |
| `storage` | `localStorageAdapter` | any `{ load, save, remove }` (e.g. API-backed, for cross-device sync) |
| `onComplete` | — | fires with a `GameResult` (stats + share text) when today's puzzle is finished |
| `packs` | `[]` | Assumption Drift: raw pack JSON in rotation order. Word Web: validated puzzles for the days around today |
| `resultTags` | `[]` | Tags for today's finish from the host's records ("Personal best!", "No hints!", "🔥 5-day streak"), shown in the result panel |
| `boxPlotPicture` | — | Box Plot: the day's picture from the host's schedule, square or shaped. Without it, the built-in library's picture for the date plays |

### Box Plot boards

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

### Doodle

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

### Outlier (id `black-swan`)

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

### Box Plot

Each weekday has its own size and pool of pictures (`src/games/box-plot/library.ts`):
Mon 5×5, Tue 7×7, Wed 8×8, Thu/Fri 10×10, Sat/Sun 12×12. Days that share a size split it
by choppiness (runs per line): the later day gets the broken-up half. Each weekday walks
its own fixed shuffle, one picture a week, so nothing repeats for 52 weeks.

Pictures live in `src/games/box-plot/art/` as strings where `.` is empty and every other
character is a palette key, so one string is both the shape and the colours the picture
flips to (a split-flap reveal) when solved. The tests check that every picture is square,
coloured from its palette, and solvable by line logic alone. Check (10-second cooldown)
outlines wrong fills and wrong ✕ marks; checks are reported as the board's hints.

### Word Web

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

### Assumption Drift packs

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

## Adding a game

1. Add `games/<id>/logic.ts` (pure, deterministic from the date) with tests.
2. Add `games/<id>/<Game>.tsx` using `useDailyProgress`, `useTicker`, `useCompletion`, `GameShell`, and `ResultPanel`.
3. Add the id to `GameId`, an entry to `GAME_CATALOG`, a case to `AtlasGame`, and an icon to `GameIcon`.
4. Release. ATLAS lists the new game on its admin page (on by default).

Regenerate the Cube Rush library (several minutes) after changing its generator:

```bash
pnpm build:cube-rush
```

## Releasing

The package publishes to GitHub Packages when a GitHub release is created with a `vX.Y.Z` tag (see
`.github/workflows/publish.yml`). The tag sets the version. Then in ATLAS:

```bash
npm install @stoutalligator/engine@^X.Y.Z
```

ATLAS's `.npmrc` reads `GH_TOKEN` (a token with `read:packages`) locally and on Vercel.

## Database layer (`/db`, 3.18.0+)

Game content that needs a database (today: Putty's holes, schedule and bug reports) lives in the
engine's own Postgres schema, `games`, in the same database as the host. `@stoutalligator/engine/db`
is server-only and exports a client plus the content functions that use it:

```ts
import { createGamesDb, puttyDaysFor, puttyStatus, puttyAlert } from "@stoutalligator/engine/db";

const db = createGamesDb({ connectionString: process.env.DATABASE_URL!, max: 3 }); // no ?schema=
const days = await puttyDaysFor(db); // the game's `packs`: [{ date, variant }]
```

- The host installs `@prisma/client` (peer, `^6.19`); `pg` and the Prisma `pg` adapter come with the package.
- The engine owns the `games` tables and their migrations (`packages/engine/prisma`). Run them with a
  **direct** (non-pooler) URL ending `?schema=games`, so Prisma's history table lives in `games` and not
  beside the host's. A host never lists the `games` schema in its own Prisma schema.
- Alerts are the host's to send: `puttyAlert(status, …)` returns what to say and a dedupe key.
- Review vocabulary for browser code (`PUTTY_BUG_CATEGORIES`, …) is exported from `/catalog`.
- Content pipeline: `DATABASE_URL=… pnpm --filter @stoutalligator/engine putty:pipeline`.

Design and rationale: [docs/decoupling.md](docs/decoupling.md).
