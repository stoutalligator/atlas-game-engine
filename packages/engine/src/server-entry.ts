// @stoutalligator/engine/server — re-checks a finished game on the server so
// leaderboards rank what the player actually did, not what the browser says.
// No React; safe for API routes and server actions.

import { isGameId } from "./catalog.js";
import { isDateKey } from "./core/daily.js";
import type { GameId } from "./core/types.js";
import { packForDate, parseAssumptionDriftPack } from "./games/assumption-drift/pack.js";
import type { ColorPicture } from "./games/box-plot/library.js";
import {
  type CellState,
  EMPTY,
  FILLED,
  boxPlotForDate,
  isSolved as boxPlotSolved,
  buildPuzzle as buildBoxPlotPuzzle,
} from "./games/box-plot/logic.js";
import { boxPlotScheduledPicture } from "./games/box-plot/schedule.js";
import { type CubeStep, cubeRushForDate, replayCubeRush } from "./games/cube-rush/daily.js";
import { LATE_UNTIL, THREE_HOLES_EPOCH, holeFor } from "./games/putty/day.js";
import type { KeptCourse, KeptRound } from "./games/putty/ghost.js";
import { puttyCourse, puttyScheduledVariant } from "./games/putty/schedule.js";
import { verifyPuttyCourse, verifyPuttyRound } from "./games/putty/verify.js";
import { generateRiskPool, isComplete } from "./games/risk-pool/logic.js";
import { seafarerPuzzle } from "./games/seafarer/packs/index.js";
import { scoreRoute } from "./games/seafarer/rules.js";
import { MAX_ROSES, scoreSleight } from "./games/sleight/logic.js";
import { replayLog, wordWebForDate } from "./games/wordweb/logic.js";

export interface VerifiedScore {
  solved: boolean;
  moves?: number;
  hints?: number;
  correct?: number;
  total?: number;
  /** Cube Rush and Putty par, for display. */
  par?: number;
  /** Box Plot: the board's longest side (5–12 on squares). */
  size?: number;
  /** Box Plot: board cells, which bound the fastest plausible time. */
  cells?: number;
  /** Seafarer: stars (1–3), days at sea (restarts included), cargo, returns to harbor. */
  stars?: number;
  days?: number;
  cargo?: number;
  restarts?: number;
  /** Putty: the first shot's distance in metres, if it stayed in play (the longest of a day of three). */
  firstShot?: number;
  /** Putty: the round with its swings, for others to watch once they have finished. */
  round?: KeptRound | KeptCourse;
}

export interface VerifyInput {
  game: string;
  date: string;
  proof: unknown;
  /**
   * Assumption Drift packs in rotation order, Word Web puzzles for the date,
   * Box Plot's scheduled days (`{ date, picture }`) or Putty's
   * (`{ date, variant }`; a date without a row plays variant 0).
   */
  packs?: readonly unknown[];
  /**
   * Box Plot: the picture the host scheduled for the date. Without it the
   * built-in library's picture for the date is used.
   */
  boxPlotPicture?: ColorPicture;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object";
const isInt = (v: unknown): v is number => Number.isInteger(v);
const DIRS = ["up", "down", "left", "right"];

/**
 * Replays a GameResult.proof against the puzzle for `date`. Returns the
 * recomputed score, or null if the proof is malformed or doesn't solve it.
 */
export function verifyGameResult({
  game,
  date,
  proof,
  packs = [],
  boxPlotPicture,
}: VerifyInput): VerifiedScore | null {
  if (!isGameId(game) || !isDateKey(date) || !isObj(proof)) return null;
  try {
    switch (game) {
      case "cube-rush": {
        const steps = proof.steps;
        if (!Array.isArray(steps) || steps.length > 5000) return null;
        if (
          !steps.every((s) => Array.isArray(s) && typeof s[0] === "string" && DIRS.includes(s[1]))
        )
          return null;
        const { puzzle, par } = cubeRushForDate(date);
        const moves = replayCubeRush(puzzle, steps as CubeStep[]);
        return moves === null ? null : { solved: true, moves, par };
      }
      case "sleight": {
        const score = scoreSleight(date, proof);
        return (
          score && { solved: true, correct: score.roses, total: MAX_ROSES, hints: score.peeks }
        );
      }
      case "risk-pool": {
        const pz = generateRiskPool(date);
        const n = pz.cells.length;
        const pools = proof.pools;
        if (!Array.isArray(pools)) return null;
        if (!pools.every((p) => Array.isArray(p) && p.every((i) => isInt(i) && i >= 0 && i < n)))
          return null;
        if (!isComplete(pz, pools as number[][])) return null;
        const hints = isInt(proof.hints) && proof.hints >= 0 ? proof.hints : 0;
        return { solved: true, hints };
      }
      case "box-plot": {
        const pic = boxPlotPicture ?? boxPlotScheduledPicture(packs, date);
        const pz = pic ? buildBoxPlotPuzzle(pic) : boxPlotForDate(date);
        const cells = proof.cells;
        const w = pz.width;
        if (!Array.isArray(cells) || cells.length !== w * pz.height) return null;
        const grid = Array.from({ length: pz.height }, (_, r) =>
          cells.slice(r * w, r * w + w).map((c): CellState => (c === FILLED ? FILLED : EMPTY)),
        );
        // Checks are the board's hints; like Risk Pool's, the count is the client's.
        const hints = isInt(proof.hints) && proof.hints >= 0 ? proof.hints : 0;
        return boxPlotSolved(pz, grid)
          ? { solved: true, hints, size: pz.size, cells: pz.cellCount }
          : null;
      }
      case "assumption-drift": {
        const raw = packForDate(packs, date);
        if (!raw) return null;
        const pack = parseAssumptionDriftPack(raw);
        const answers = proof.answers;
        if (proof.packId !== pack.packId || !isObj(answers)) return null;
        const questions = pack.payload.questions;
        if (!questions.every((q) => typeof answers[q.id] === "string")) return null;
        const correct = questions.filter((q) => answers[q.id] === q.answer).length;
        return { solved: correct === questions.length, correct, total: questions.length };
      }
      case "wordweb": {
        const { puzzle } = wordWebForDate(packs, date);
        if (proof.puzzleId !== puzzle.id) return null;
        const replay = replayLog(puzzle, proof.log);
        return replay ? { solved: true, hints: replay.hintsUsed, moves: replay.guessCount } : null;
      }
      case "doodle":
        // Scored on the host's server from the submitted strokes (see scoreDoodle).
        return null;
      case "seafarer": {
        // Seafarer is per player, not per date: the proof names its challenge.
        const puzzle = typeof proof.puzzleId === "string" ? seafarerPuzzle(proof.puzzleId) : null;
        const taps = proof.taps;
        if (!puzzle || !Array.isArray(taps) || taps.length > 500 || !taps.every(isInt)) return null;
        const restarts = proof.restarts ?? 0;
        if (!isInt(restarts) || restarts < 0) return null;
        const score = scoreRoute(puzzle, taps as number[], restarts);
        return score ? { solved: true, moves: taps.length, ...score } : null;
      }
      case "putty": {
        // The round must be on the holes the host scheduled for the date.
        if (date >= THREE_HOLES_EPOCH && Array.isArray(proof.holes)) {
          const day = verifyPuttyCourse(date, puttyCourse(packs, date), proof);
          if (!day) return null;
          return {
            // (Everyone who plays all three has a score, holed out or not.)
            solved: true,
            moves: day.strokes,
            par: day.par,
            correct: day.holed,
            total: day.holes,
            ...(day.firstShot === null ? {} : { firstShot: day.firstShot }),
            round: day.round,
          };
        }
        const variant = puttyScheduledVariant(packs, date) ?? 0;
        if (proof.variant !== variant) return null;
        // (A round begun before the rules changed is checked by the ones it began with.)
        const before = proof.kit === undefined && date <= LATE_UNTIL;
        // From the first day of three, one hole counts only if it was begun on an engine that had just one.
        if (date >= THREE_HOLES_EPOCH && !before) return null;
        const round = verifyPuttyRound(holeFor(date, variant, before), proof);
        if (!round) return null;
        const { holed, strokes, par, firstShot } = round;
        return {
          solved: holed,
          moves: strokes,
          par,
          ...(firstShot === null ? {} : { firstShot }),
          ...(holed && round.round && { round: round.round }),
        };
      }
      case "black-swan":
        // Scored on the host's server as each answer is locked in (see scoreGuess):
        // there is no client proof to replay.
        return null;
    }
  } catch {
    return null;
  }
}

/**
 * Fastest plausible finish in seconds, so an edited timer can't claim an
 * impossible time. Generous on purpose: real players are far slower.
 */
export function minPlausibleSeconds(game: GameId, score: VerifiedScore): number {
  switch (game) {
    case "cube-rush":
      return Math.max(3, Math.ceil((score.moves ?? 0) * 0.4));
    case "risk-pool":
      return 10;
    case "box-plot":
      // About an eighth of a second per cell: 3 s for 5×5, 18 s for 12×12.
      return Math.max(3, Math.round((score.cells ?? (score.size ?? 10) ** 2) / 8));
    case "wordweb":
      // A few seconds per answer, at the very least.
      return 8;
    case "seafarer":
      // A quarter of a second per tapped cell (dragging is fast).
      return Math.max(3, Math.ceil((score.moves ?? 0) * 0.25));
    case "putty":
      // The flyover, then a couple of seconds a shot at the very least.
      return 4 + 2 * (score.moves ?? 1);
    case "sleight":
      // Six words to type.
      return 15;
    case "assumption-drift":
    case "black-swan":
    case "doodle":
      return 1;
  }
}

/**
 * Confidence-adjusted accuracy (Wilson score lower bound, 95%), 0–1.
 * 1/1 → 0.21, 9/10 → 0.60, 27/30 → 0.74 — more days answered, more weight.
 */
export function wilsonLowerBound(correct: number, total: number, z = 1.96): number {
  if (total <= 0) return 0;
  const p = correct / total;
  const z2 = z * z;
  return (
    (p + z2 / (2 * total) - z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)) /
    (1 + z2 / total)
  );
}

/** Fewest possible moves for the Cube Rush puzzle on `date`. */
export function cubeRushPar(date: string): number {
  return cubeRushForDate(date).par;
}

export { isGameId };

// Black Swan: tiers from familiarity, matching, scoring, the day's
// distribution and scheduling.
export {
  BLACK_SWAN_LIST_LIMIT,
  BLACK_SWAN_MAX_SCORE,
  BLACK_SWAN_PROMPTS,
  BLACK_SWAN_SECONDS,
  BLACK_SWAN_TIER_CUTS,
  BLACK_SWAN_TIER_KEYS,
  BLACK_SWAN_TIERS,
  BlackSwanPackError,
  assignTiers,
  blackSwanShareLine,
  dayDistribution,
  matchGuess,
  normalizeGuess,
  parseBlackSwanQuestions,
  planSchedule,
  questionsForDate,
  scoreGuess,
  summarizeDay,
  tierFor,
} from "./games/black-swan/logic.js";
export type {
  AssignTiersOptions,
  BlackSwanAnswer,
  BlackSwanDayScore,
  BlackSwanDistribution,
  BlackSwanListedAnswer,
  BlackSwanQuestion,
  BlackSwanSchedule,
  BlackSwanSlotResult,
  BlackSwanTier,
  BlackSwanTierKey,
  GuessMatch,
  PlanOptions,
} from "./games/black-swan/logic.js";
export type { GameId };

// Word Web: content pipeline (generator contract, builder, validators,
// difficulty, safety, recurrence, queue) and the player-state rules the
// server replays. Hosts run the pipeline in scripts or scheduled jobs.
export * from "./games/wordweb/logic.js";

// Doodle: geometry, scoring, variant generation and validation, scheduling.
// Hosts score submissions and run the content pipeline with these.
export * from "./games/doodle/logic.js";

// Seafarer: packs, rules (route replay and scoring), the exact solver and the
// content pipeline. Hosts verify submissions and track pack progress with these.
export * from "./games/seafarer/logic.js";

// Box Plot: puzzles from pictures (square or shaped), the line solver and the
// content validator. Hosts check candidate pictures with these before review.
export {
  BOX_PLOT_LIMITS,
  clueCells,
  validateBoxPlotSource,
} from "./games/box-plot/validate.js";
export type { BoxPlotMetrics, BoxPlotValidation } from "./games/box-plot/validate.js";
export {
  boxPlotForDate,
  buildPuzzle as buildBoxPlotPuzzle,
  solvePuzzle as solveBoxPlotPuzzle,
} from "./games/box-plot/logic.js";
export type { BoxPlotLine, BoxPlotPuzzle } from "./games/box-plot/logic.js";
export type { BoxPlotPanel, ColorPicture as BoxPlotPicture } from "./games/box-plot/library.js";
export { SHAPED_SAMPLES as BOX_PLOT_SHAPED_SAMPLES } from "./games/box-plot/art/shapedSamples.js";
export { LIBRARY as BOX_PLOT_LIBRARY } from "./games/box-plot/library.js";
export {
  BOX_PLOT_CARVE,
  BOX_PLOT_DIFFICULTIES,
  BOX_PLOT_EFFORT_BANDS,
  boxPlotCandidates,
  boxPlotDifficulty,
  boxPlotEffort,
  boxPlotKind,
  carveSilhouette as carveBoxPlotSilhouette,
} from "./games/box-plot/variants.js";
export type {
  BoxPlotCandidate,
  BoxPlotDifficulty,
  BoxPlotKind,
  BoxPlotVariantKey,
} from "./games/box-plot/variants.js";
export {
  BOX_PLOT_INVENTORY,
  BOX_PLOT_SCHEDULE_DAYS,
  BOX_PLOT_SOURCE_COOLDOWN,
  BOX_PLOT_WEEK,
  boxPlotInventoryLevel,
  boxPlotReserveByWeekday,
  boxPlotScheduledPicture,
  boxPlotSlotFor,
  fitsSlot as boxPlotFitsSlot,
  planBoxPlotSchedule,
} from "./games/box-plot/schedule.js";
export type {
  BoxPlotPlan,
  BoxPlotInventoryLevel,
  BoxPlotPlanOptions,
  BoxPlotPoolItem,
  BoxPlotScheduledDay,
  BoxPlotSlot,
} from "./games/box-plot/schedule.js";

// Putty: which hole plays on a date, hole summaries and fingerprints for a
// review queue, the bot check that suggests holes, and round verification.
export {
  PUTTY_SCHEDULE_DAYS,
  PUTTY_VARIANTS,
  parsePuttyHoleId,
  puttyCandidates,
  puttyCourse,
  puttyFingerprint,
  puttyHoleId,
  puttyHoleSummary,
  puttyScheduledVariant,
} from "./games/putty/schedule.js";
export type {
  PuttyCandidate,
  PuttyCandidateOptions,
  PuttyHoleSummary,
} from "./games/putty/schedule.js";
export { verifyPuttyCourse, verifyPuttyRound } from "./games/putty/verify.js";
export type { PuttyCourseProof, PuttyProof, PuttyVerified } from "./games/putty/verify.js";
export type { HoleCheck as PuttyHoleCheck } from "./games/putty/bot.js";
export { PUTTY_EPOCH, THREE_HOLES_EPOCH, dayPlan as puttyDayPlan } from "./games/putty/day.js";
