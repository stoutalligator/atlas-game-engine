// @stoutalligator/engine/catalog — hook-free metadata and helpers, safe to
// import from React Server Components (game lists, admin pages, routing).

export { GAME_CATALOG, GAME_IDS, SEAFARER_TILES, getGameInfo, isGameId } from "./catalog.js";
export type { GameAccent, GameInfo } from "./catalog.js";
export {
  GAME_PACKS,
  PACK_SIZE,
  gamesInPack,
  getLatestPack,
  getPack,
  latestLivePack,
  listPacks,
  packsForGame,
  unpackagedGames,
  visiblePacks,
} from "./packs.js";
export type { GamePack, PackStatus } from "./packs.js";
export { GameIcon } from "./ui/GameIcon.js";
export { EPOCH, formatDateLabel, localDateKey, puzzleNumber } from "./core/daily.js";
export {
  PackError,
  packForDate,
  packSubtitle,
  parseAssumptionDriftPack,
} from "./games/assumption-drift/pack.js";
export type {
  AssumptionDriftPack,
  DriftChoice,
  DriftQuestion,
} from "./games/assumption-drift/pack.js";
export type { GameId } from "./core/types.js";
export { readDailyStatus, readStreak } from "./core/storage.js";
export {
  BLACK_SWAN_MAX_SCORE,
  BLACK_SWAN_PROMPTS,
  BLACK_SWAN_SECONDS,
  BLACK_SWAN_TIER_KEYS,
  BLACK_SWAN_TIERS,
  BlackSwanPackError,
  assignTiers,
  parseBlackSwanQuestions,
} from "./games/black-swan/logic.js";
export type {
  BlackSwanQuestion,
  BlackSwanSlotResult,
  BlackSwanTierKey,
  GuessMatch,
} from "./games/black-swan/logic.js";
export type { DailyStatus } from "./core/storage.js";
export {
  WordWebPuzzleError,
  parseWordWebPuzzle,
  parseWordWebQueue,
  recordForDate,
  wordWebForDate,
} from "./games/wordweb/logic.js";
export type { WordWebPuzzle, WordWebQueue, WordWebRecord } from "./games/wordweb/logic.js";
export {
  DOODLE_INVENTORY,
  DOODLE_SCHEDULE_DAYS,
  doodleDifficultyLabel,
  doodleInventoryLevel,
} from "./games/doodle/logic.js";
export type {
  DoodleDifficulty,
  DoodleInventoryLevel,
  DoodlePath,
  DoodlePuzzle,
  DoodleRect,
  DoodleSource,
  DoodleType,
} from "./games/doodle/logic.js";

// Seafarer pack metadata (titles, sizes, badge tiers) for game lists and profiles.
export { SEAFARER_PACKS, seafarerPack } from "./games/seafarer/packs/index.js";
export type { BadgeTierKey, SeafarerPack } from "./games/seafarer/types.js";

// Putty: hole ids and the planning window, for game lists and admin pages.
export {
  PUTTY_SCHEDULE_DAYS,
  PUTTY_VARIANTS,
  parsePuttyHoleId,
  puttyHoleId,
} from "./games/putty/schedule.js";

// Putty review vocabulary (pure constants), for hosts' browser code such as the bug-report form.
export {
  PUTTY_BUG_CATEGORIES,
  PUTTY_HOLE_STATUSES,
  PUTTY_REJECT_REASONS,
  isPuttyBugCategory,
  isPuttyRejectReason,
} from "./games/putty/content/constants.js";
export type { PuttyBugCategory, PuttyRejectReason } from "./games/putty/content/constants.js";

// Box Plot review vocabulary (pure constants), for hosts' browser code.
export {
  BOX_PLOT_LIBRARY_REVIEWER,
  BOX_PLOT_REJECT_REASONS,
  isBoxPlotRejectReason,
} from "./games/box-plot/content/constants.js";
export type { BoxPlotRejectReason } from "./games/box-plot/content/constants.js";
export {
  DOODLE_REJECT_REASONS,
  DOODLE_SUBMISSION_RETENTION_DAYS,
  isDoodleRejectReason,
} from "./games/doodle/content/constants.js";
export type { DoodleRejectReason } from "./games/doodle/content/constants.js";
export {
  SEAFARER_SEASONS,
  liveChallenge,
  seasonPack,
} from "./games/seafarer/content/schedule.js";
