// @stoutalligator/engine/db — the engine's database layer: a client for the games schema and
// the content functions that read and write it. Server only; needs `pg` and Postgres.

export { createGamesDb } from "./db/client.js";
export type { GamesDb, GamesDbOptions } from "./db/client.js";

// Putty content: pipeline, review rules, the schedule the game reads, and alerts.
export {
  puttyFeedback,
  puttyFeedbackDigest,
  refreshPuttyHoles,
  schedulePutty,
  suggestPuttyHoles,
} from "./games/putty/content/pipeline.js";
export type {
  PuttyRefreshResult,
  PuttyScheduleResult,
  PuttySuggestResult,
} from "./games/putty/content/pipeline.js";
export {
  PUTTY_BUG_CATEGORIES,
  PUTTY_HOLE_STATUSES,
  PUTTY_REJECT_REASONS,
  addDays,
  firstPlannableDay,
  holeSummary,
  isPuttyBugCategory,
  isPuttyRejectReason,
  puttyDaysFor,
  puttyNeedsAttention,
  puttyStatus,
  utcToday,
} from "./games/putty/content/rules.js";
export type {
  PuttyBugCategory,
  PuttyRejectReason,
  PuttyStatus,
} from "./games/putty/content/rules.js";
export { puttyAlert } from "./games/putty/content/alerts.js";
export type { PuttyAlert } from "./games/putty/content/alerts.js";
export { suggestionPlan } from "./games/putty/content/suggestionPlan.js";
export type { PuttyFeatureFeedback } from "./games/putty/content/suggestionPlan.js";
