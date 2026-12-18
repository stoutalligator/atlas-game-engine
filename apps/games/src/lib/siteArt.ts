import type { GameId } from "@stoutalligator/engine/catalog";

// The games site's look for each game and pack: artwork and accent colours. Game names, descriptions and
// play times come from the engine catalog (one source of truth); this file only adds what the site shows.
// Changing anything here never touches the engine, so the study site's games look the same as before.
//
// The artwork is temporary: crops of the design mockup, to be replaced by full-size illustrations at the
// same paths (public/art/...). Without art a game falls back to its engine icon on its accent colour.

export interface GameArt {
  src: string;
  alt: string;
}

const GAME_ART: Partial<Record<GameId, GameArt>> = {
  putty: {
    src: "/art/games/putty.jpg",
    alt: "A golf ball on a green by the sea, flag in the distance",
  },
  doodle: {
    src: "/art/games/doodle.jpg",
    alt: "A pencil sketch of a lighthouse in a spiral notebook",
  },
  "black-swan": {
    src: "/art/games/black-swan.jpg",
    alt: "A stack of clue cards with a question mark",
  },
  "risk-pool": { src: "/art/games/risk-pool.jpg", alt: "Pool balls on green felt" },
  wordweb: { src: "/art/games/wordweb.jpg", alt: "A crossword grid with a pen" },
};

/** Each game's accent: the coloured rule on its card and its progress marker. */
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
};

export const gameArt = (id: GameId): GameArt | null => GAME_ART[id] ?? null;
export const gameAccent = (id: GameId): string => GAME_ACCENT[id] ?? "#8ead8b";

/** A pack's cover; packs without one show their games' icons. */
const PACK_COVER: Record<string, GameArt> = {
  "pack-1": { src: "/art/pack-1.png", alt: "Pack 1 cover: a coastline with pine trees" },
};
export const packCover = (id: string): GameArt | null => PACK_COVER[id] ?? null;

export const HERO_ART: GameArt = {
  src: "/art/hero.jpg",
  alt: "",
};

/**
 * How cards share a six-column row on wide screens: three across, and a short last row split evenly
 * (five games: three, then two wide ones).
 */
export function cardSpans(count: number): number[] {
  const spans: number[] = [];
  const fullRows = Math.floor(count / 3);
  for (let i = 0; i < fullRows * 3; i++) spans.push(2);
  const rest = count - fullRows * 3;
  for (let i = 0; i < rest; i++) spans.push(rest === 1 ? 6 : 3);
  return spans;
}
