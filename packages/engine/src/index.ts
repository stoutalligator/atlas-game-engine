// @stoutalligator/engine — ATLAS daily games.
// Hosts also import the stylesheet once: import "@stoutalligator/engine/styles.css";
import "./styles/atlas-games.css";
import "./styles/seafarer.css";

export { AtlasGame, type AtlasGameProps } from "./AtlasGame.js";
export { GAME_CATALOG, GAME_IDS, getGameInfo, isGameId } from "./catalog.js";
export type { GameAccent, GameInfo } from "./catalog.js";
export {
  GAME_PACKS,
  PACK_SIZE,
  gamesInPack,
  getLatestPack,
  getPack,
  listPacks,
  packsForGame,
  unpackagedGames,
} from "./packs.js";
export type { GamePack, PackStatus } from "./packs.js";
export { GameIcon } from "./ui/GameIcon.js";

// Individual games
export {
  AssumptionDrift,
  type AssumptionDriftProps,
} from "./games/assumption-drift/AssumptionDrift.js";
export {
  BlackSwan,
  type BlackSwanApi,
  type BlackSwanDay,
  type BlackSwanPrompt,
  type BlackSwanProps,
  type BlackSwanSlotState,
} from "./games/black-swan/BlackSwan.js";
export { BLACK_SWAN_TIERS } from "./games/black-swan/logic.js";
export type {
  BlackSwanDistribution,
  BlackSwanListedAnswer,
  BlackSwanSlotResult,
  BlackSwanTierKey,
  GuessMatch,
} from "./games/black-swan/logic.js";
export {
  Doodle,
  type DoodleApi,
  type DoodleDay,
  type DoodleProps,
} from "./games/doodle/Doodle.js";
export type {
  DoodleDifficulty,
  DoodlePath,
  DoodlePoint,
  DoodlePuzzle,
  DoodleRect,
  DoodleResult,
  DoodleType,
} from "./games/doodle/types.js";
export { BoxPlot, type BoxPlotProps } from "./games/box-plot/BoxPlot.js";
export { CubeRush } from "./games/cube-rush/CubeRush.js";
export { cubeRushForDate } from "./games/cube-rush/daily.js";
export { RiskPool } from "./games/risk-pool/RiskPool.js";
export {
  Seafarer,
  type SeafarerFinish,
  type SeafarerProps,
  type SeafarerSubmission,
} from "./games/seafarer/Seafarer.js";
export {
  SEAFARER_PACKS,
  FROZEN_PASSAGES,
  LANTERN_SEA,
  SHATTERED_ISLES,
  seafarerPack,
} from "./games/seafarer/packs/index.js";
export type { SeafarerPack, SeafarerPuzzle } from "./games/seafarer/types.js";
export { WordWeb, type WordWebProps } from "./games/wordweb/WordWeb.js";
export { Putty, type PuttyProps } from "./games/putty/Putty.js";
export {
  PUTTY_SCHEDULE_DAYS,
  PUTTY_VARIANTS,
  parsePuttyHoleId,
  puttyHoleId,
  puttyScheduledVariant,
} from "./games/putty/schedule.js";
export { HOUSEHOLD_PETS, wordWebForDate, wordWebShareText } from "./games/wordweb/logic.js";
export type { WordWebPuzzle, WordWebState } from "./games/wordweb/logic.js";

// Content + puzzle helpers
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
export { boxPlotForDate, buildPuzzle as buildBoxPlotPuzzle } from "./games/box-plot/logic.js";
export type { BoxPlotPanel, ColorPicture as BoxPlotPicture } from "./games/box-plot/library.js";
export { SHAPED_SAMPLES as BOX_PLOT_SHAPED_SAMPLES } from "./games/box-plot/art/shapedSamples.js";
export type { BoxPlotScheduledDay } from "./games/box-plot/schedule.js";
export { generateRiskPool } from "./games/risk-pool/logic.js";

// Daily calendar, storage and stats
export { EPOCH, formatClock, formatDateLabel, localDateKey, puzzleNumber } from "./core/daily.js";
export {
  computeStats,
  createMemoryStorage,
  localStorageAdapter,
  readDailyStatus,
  readStreak,
} from "./core/storage.js";
export type { DailyStatus } from "./core/storage.js";
export type {
  DailyGameProps,
  GameHistory,
  GameId,
  GameResult,
  GameStat,
  GameStats,
  GameStorage,
  HistoryEntry,
} from "./core/types.js";
