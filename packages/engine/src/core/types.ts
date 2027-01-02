export type GameId =
  | "assumption-drift"
  | "cube-rush"
  | "box-plot"
  | "risk-pool"
  | "black-swan"
  | "wordweb"
  | "doodle"
  | "seafarer"
  | "putty"
  | "sleight";

export interface GameStat {
  label: string;
  value: string;
  /** A light-grey line under the value, e.g. "14 moves" under a time. */
  note?: string;
}

/** Emitted once when a player finishes today's puzzle (and again on reload of a finished one). */
export interface GameResult {
  gameId: GameId;
  date: string;
  puzzleNumber: number;
  /** false when the player finished without solving (e.g. a wrong Assumption Drift answer). */
  solved: boolean;
  durationSec: number;
  stats: GameStat[];
  /** Numbers for ranking (leaderboards). Which fields are set depends on the game. */
  score: GameScore;
  /**
   * What the player did, so a server can re-check the result with
   * verifyGameResult (from "@stoutalligator/engine/server") instead of
   * trusting the client.
   */
  proof: unknown;
  shareText: string;
}

export interface GameScore {
  moves?: number;
  hints?: number;
  correct?: number;
  total?: number;
  /** Black Swan: points out of 1000, and mean rarity percentile (tie-break). */
  points?: number;
  rarity?: number;
  /** Doodle: 0–100 match. */
  match?: number;
  /** Seafarer: stars (1–3), days sailed and cargo delivered. */
  stars?: number;
  days?: number;
  cargo?: number;
  /** Putty: the hole's par (strokes are `moves`). */
  par?: number;
}

/**
 * Where progress and history live. Defaults to localStorage; a host can pass
 * its own (e.g. backed by an API) to sync across devices.
 */
export interface GameStorage {
  load<T>(key: string): Promise<T | null>;
  save<T>(key: string, value: T): Promise<void>;
  remove(key: string): Promise<void>;
}

/** Props every daily game accepts. */
export interface DailyGameProps {
  /** "YYYY-MM-DD". Defaults to the player's local date. */
  date?: string;
  storage?: GameStorage;
  onComplete?: (result: GameResult) => void;
}

export interface HistoryEntry {
  solved: boolean;
  durationSec: number;
  /** Putty: strokes (the cap if not holed) and the hole's par, for its averages. */
  strokes?: number;
  par?: number;
  /** Putty: holes that day, when more than one. */
  holes?: number;
}

export type GameHistory = Record<string, HistoryEntry>;

export interface GameStats {
  played: number;
  solved: number;
  solveRate: number;
  currentStreak: number;
  maxStreak: number;
}
