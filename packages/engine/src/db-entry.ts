// @stoutalligator/engine/db — the engine's database layer: a client for the games schema and
// the content functions that read and write it. Server only; needs `pg` and Postgres.

export { createGamesDb } from "./db/client.js";
export type { GamesDb, GamesDbOptions } from "./db/client.js";

// Putty content: pipeline, review rules, the schedule the game reads, and alerts.
export {
  approvePuttyHoles,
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

// Box Plot content: sources, boards, the schedule the game reads, status, pipeline and alerts.
export { boxPlotAlert } from "./games/box-plot/content/alerts.js";
export type { BoxPlotAlert } from "./games/box-plot/content/alerts.js";
export { reserveLine, thinWeekdays } from "./games/box-plot/content/alerts.js";
export {
  generateBoxPlotBoards,
  scheduleBoxPlots,
  syncBoxPlotSources,
} from "./games/box-plot/content/pipeline.js";
export type {
  BoxPlotGenerateResult,
  BoxPlotScheduleResult,
  BoxPlotSyncResult,
} from "./games/box-plot/content/pipeline.js";
export {
  BOX_PLOT_LIBRARY_REVIEWER,
  BOX_PLOT_REJECT_REASONS,
  boxPlotDaysFor,
  boxPlotHistory,
  boxPlotNeedsAttention,
  boxPlotPool,
  boxPlotStatus,
  isBoxPlotRejectReason,
} from "./games/box-plot/content/rules.js";
export type { BoxPlotRejectReason, BoxPlotStatus } from "./games/box-plot/content/rules.js";
export {
  BOX_PLOT_SOURCE_DIR,
  librarySources,
  loadBoxPlotSourceFiles,
} from "./games/box-plot/content/sourceFiles.js";
export type {
  BoxPlotSourceInput,
  LoadedBoxPlotSources,
} from "./games/box-plot/content/sourceFiles.js";
export { stable as stableJson } from "./db/content.js";
export { doodleAlert } from "./games/doodle/content/alerts.js";
export type { DoodleAlert } from "./games/doodle/content/alerts.js";
export { doodleLabelProblems, estimateLabelWidth } from "./games/doodle/content/labels.js";
export {
  generateDoodleCandidates,
  scheduleDoodles,
  scheduledLabelProblems,
  syncDoodleSources,
} from "./games/doodle/content/pipeline.js";
export type {
  GenerateResult as DoodleGenerateResult,
  ScheduleResult as DoodleScheduleResult,
  SyncResult as DoodleSyncResult,
} from "./games/doodle/content/pipeline.js";
export {
  doodleHistory,
  doodleNeedsAttention,
  doodlePool,
  doodleStatus,
  doodleVariant,
  doodleVariantIdFor,
  hasDoodleContent,
  pruneDoodleSubmissions,
} from "./games/doodle/content/rules.js";
export type { DoodleStatus } from "./games/doodle/content/rules.js";
export { DOODLE_SOURCE_DIR, loadDoodleSourceFiles } from "./games/doodle/content/sourceFiles.js";
export type { LoadedSources as LoadedDoodleSources } from "./games/doodle/content/sourceFiles.js";
export {
  BLACK_SWAN_STATUSES,
  blackSwanContentStatus,
  blackSwanQuestion,
  blackSwanQuestionIdsFor,
  blackSwanQuestionsFor,
  hasBlackSwanContent,
  isPlayableDate,
  toEngineQuestion,
} from "./games/black-swan/content/rules.js";
export type {
  BlackSwanContentStatus,
  BlackSwanStatus,
  PlayableQuestion,
} from "./games/black-swan/content/rules.js";
export { dedupeAliases, formKey } from "./games/black-swan/content/aliases.js";
export { PLAN_HISTORY_DAYS, planDay, shiftDate } from "./games/black-swan/content/plan.js";
export {
  QUESTIONS as OUTLIER_QUESTIONS,
  questionBySlug as outlierQuestionBySlug,
} from "./games/black-swan/content/outlier/questions.js";
export { DRIFT_PACK_DIR, loadDriftPacks } from "./games/assumption-drift/content/files.js";
export { loadWordWebQueue, saveWordWebQueue } from "./games/wordweb/content/db.js";
export {
  readWordWebQueue,
  WORDWEB_DIR,
  wordWebPuzzlesFor,
  wordWebQueueStatus,
} from "./games/wordweb/content/files.js";
export {
  type FinishContext,
  type FinishInput,
  type PlayContent,
  LEADERBOARD_SCOPE,
  finishTags,
  hintWord,
  packsFor,
  recordGameFinish,
  recordGameStart,
} from "./db/play.js";
export {
  DRIFT_MIN_DAYS,
  LEADERBOARD_SIZE,
  type LeaderboardAudience,
  type LeaderboardData,
  type LeaderboardSharing,
  type LeaderboardView,
  type LeaderRow,
  type TimedGame,
  blackSwanLeaderboard,
  dailyLeaderboard,
  displayName,
  doodleLeaderboard,
  driftAllTimeLeaderboard,
  puttyBestRound,
  puttyLeaderboard,
  puttyLongDriveLeaderboard,
  seafarerLeaderboard,
  sharingOf,
} from "./db/leaderboards.js";
export {
  type PlayerStats,
  competitionRanks,
  longestStreak,
  playerStats,
  playTags,
} from "./db/stats.js";

// Playing the games that need the server: saved state, Doodle's one scored drawing, Outlier's timed answers.
export {
  CURRENT_DAY_ONLY_GAMES,
  DAY_SAVE_KEEP_DAYS,
  type PlayMark,
  daySaveCutoff,
  daySaveCutoffFor,
  earliestCurrentDate,
  loadGameSave,
  parseGameSaveKey,
  playMarks,
  recordReplay,
  replayMarks,
  pruneOldGameSaves,
  removeGameSave,
  saveGameSave,
} from "./db/saves.js";
export { loadDoodleDay, submitDoodleDay } from "./db/doodlePlay.js";
export {
  checkOutlierGuess,
  loadOutlierDay,
  lockOutlierGuess,
  openOutlierSlot,
  outlierDistribution,
} from "./db/outlierPlay.js";

// A guest's one practice round of Doodle or Outlier: scored on the server, never saved.
export {
  type GuestStart,
  guestPass,
  guestRoundKey,
  guestServerRound,
  isGuestPass,
  practiceCutoff,
  practiceDoodleDay,
  practiceDoodleScore,
  practiceOutlierCheck,
  practiceOutlierLock,
  practiceOutlierOpen,
  practiceOutlierRound,
} from "./db/guestPlay.js";

// Games Premium: who may switch packs and play earlier days.
export {
  type GamesPremiumSource,
  type GamesPremiumStatus,
  gamesEntitlement,
} from "./db/entitlement.js";

// Doodle's review vocabulary, for the games site's admin area.
export { DOODLE_REJECT_REASONS, isDoodleRejectReason } from "./games/doodle/content/constants.js";

// Games Pass purchases (the games site's Stripe checkout and webhook call these).
export {
  GAMES_PASS,
  createGamesPassPurchase,
  findGamesPassPurchaseByPaymentIntent,
  formatPrice,
  fulfillGamesPassPurchase,
  revokeGamesPassPurchase,
} from "./db/gamesPass.js";
