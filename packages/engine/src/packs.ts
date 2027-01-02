// Game packs: versioned bundles of games that a host serves, like a party pack. A host that follows
// "latest" (the ATLAS study site) shows only the newest LIVE pack; a host that shows everything
// (the games site) lists every pack. Packs only name games: each game's rules, UI and content stay
// where they are, so one game can appear in more than one pack if we ever want that.

import { GAME_IDS, type GameInfo, getGameInfo } from "./catalog.js";
import type { GameId } from "./core/types.js";

/** Only live packs are served to hosts that follow the latest pack. Drafts are for staff preview. */
export type PackStatus = "draft" | "live";

export interface GamePack {
  /** Stable, URL-safe id: "archive", "pack-1". */
  id: string;
  title: string;
  /** One line for a pack card. */
  tagline: string;
  /** Increases with each pack. "Latest" is the highest order among the live packs. */
  order: number;
  status: PackStatus;
  /** 3 to 5 games, in display order. */
  games: readonly GameId[];
}

/**
 * Every pack, oldest first.
 *
 * A draft pack is unreleased: hosts show it to admins only, and it may still be short of games.
 * Seafarer is in no pack yet, so no host that serves packs shows it.
 */
export const GAME_PACKS: readonly GamePack[] = [
  {
    id: "archive",
    title: "Archive Pack",
    tagline: "The puzzles that started it all.",
    order: 0,
    status: "live",
    games: ["box-plot", "cube-rush", "assumption-drift"],
  },
  {
    id: "pack-1",
    title: "Pack 1",
    tagline: "Five daily games: golf, doodles, outliers, risk and words.",
    order: 1,
    status: "live",
    games: ["putty", "doodle", "black-swan", "risk-pool", "wordweb"],
  },
  {
    id: "pack-2",
    title: "Pack 2",
    tagline: "Still backstage.",
    order: 2,
    status: "draft",
    games: ["sleight"],
  },
];

/** Smallest and largest number of games in a released pack. */
export const PACK_SIZE = { min: 3, max: 5 } as const;

/** Packs oldest first, drafts left out unless asked for. Pure, so tests can pass their own packs. */
export function visiblePacks(
  packs: readonly GamePack[],
  includeDraft = false,
): readonly GamePack[] {
  return packs
    .filter((p) => includeDraft || p.status === "live")
    .slice()
    .sort((a, b) => a.order - b.order);
}

/** The newest live pack among `packs`, or undefined if none is live. */
export function latestLivePack(packs: readonly GamePack[]): GamePack | undefined {
  const live = visiblePacks(packs);
  return live[live.length - 1];
}

/** Packs oldest first. Drafts are left out unless asked for (a staff preview). */
export function listPacks(opts: { includeDraft?: boolean } = {}): readonly GamePack[] {
  return visiblePacks(GAME_PACKS, opts.includeDraft);
}

/** A pack by id. A draft pack is only found when `includeDraft` is set. */
export function getPack(id: string, opts: { includeDraft?: boolean } = {}): GamePack | undefined {
  return listPacks(opts).find((p) => p.id === id);
}

/** The newest live pack: what a host that follows "latest" serves. */
export function getLatestPack(): GamePack {
  const latest = latestLivePack(GAME_PACKS);
  if (!latest) throw new Error("No live game pack");
  return latest;
}

/** A pack's games, as catalog entries, in the pack's order. */
export function gamesInPack(
  id: string,
  opts: { includeDraft?: boolean } = {},
): readonly GameInfo[] {
  const pack = getPack(id, opts);
  return pack ? pack.games.map(getGameInfo) : [];
}

/** The live packs that include a game (empty for a game in no pack, such as Seafarer for now). */
export function packsForGame(game: GameId): readonly GamePack[] {
  return listPacks().filter((p) => p.games.includes(game));
}

/** Games in the catalog that no pack includes (draft packs count: a game in a draft pack is not unpackaged). */
export function unpackagedGames(): readonly GameId[] {
  return GAME_IDS.filter((id) => !GAME_PACKS.some((p) => p.games.includes(id)));
}
