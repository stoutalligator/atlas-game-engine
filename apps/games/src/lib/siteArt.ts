import type { GameId } from "@stoutalligator/engine/catalog";

// The games site's look for each game and pack: artwork and accent colours. Game names, descriptions and
// play times come from the engine catalog (one source of truth); this file only adds what the site shows.
// Changing anything here never touches the engine, so the study site's games look the same as before.
//
// To replace a picture, put the new file at
// the same path (sizes in docs/games-site.md, "Look and feel"). Without art a game falls back to its
// engine icon on its accent colour.

export interface GameArt {
  src: string;
  alt: string;
}

const GAME_ART: Partial<Record<GameId, GameArt>> = {
  putty: {
    src: "/art/games/putty.jpg",
    alt: "A golf ball in the grass by the sea, flag on the green",
  },
  doodle: {
    src: "/art/games/doodle.jpg",
    alt: "A pencil sketch of a lighthouse in a spiral notebook",
  },
  "black-swan": {
    src: "/art/games/black-swan.jpg",
    alt: "A pixel-art spaceship flying towards a galaxy",
  },
  "risk-pool": { src: "/art/games/risk-pool.jpg", alt: "A number grid marked into coloured pools" },
  wordweb: { src: "/art/games/wordweb.jpg", alt: "A crossword grid spelling Word Web, with a pen" },
};

/** Each game's accent: its rule on How to Play and its icon backgrounds. */
const GAME_ACCENT: Record<GameId, string> = {
  putty: "#7fae6e",
  doodle: "#f4c95d",
  "black-swan": "#9cc3e4",
  "risk-pool": "#8fcfae",
  wordweb: "#93a8e8",
  "box-plot": "#8fd0d8",
  "cube-rush": "#f0b860",
  "assumption-drift": "#b8a3e3",
  seafarer: "#8fd0d8",
  sleight: "#e3a0b6",
};

export const gameArt = (id: GameId): GameArt | null => GAME_ART[id] ?? null;
export const gameAccent = (id: GameId): string => GAME_ACCENT[id] ?? "#8ead8b";

/** A pack's cover; packs without one show their games' icons. */
const PACK_COVER: Record<string, GameArt> = {
  "pack-1": { src: "/art/pack-1.webp", alt: "" },
};
export const packCover = (id: string): GameArt | null => PACK_COVER[id] ?? null;
