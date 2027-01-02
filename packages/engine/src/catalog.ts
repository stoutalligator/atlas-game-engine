import type { GameId } from "./core/types.js";

/** Accent colours map to the ATLAS Tailwind palette. */
export type GameAccent =
  | "violet"
  | "amber"
  | "cyan"
  | "emerald"
  | "slate"
  | "rose"
  | "sky"
  | "orange"
  | "lime";

export interface GameInfo {
  id: GameId;
  title: string;
  /** One line for cards. */
  tagline: string;
  /** A sentence or two for the game page header. */
  description: string;
  howToPlay: string[];
  accent: GameAccent;
  /** Typical play time, for cards. */
  minutes: string;
  /** Needs content from the host (Assumption Drift packs, Black Swan questions). */
  needsContent: boolean;
}

export const GAME_CATALOG: readonly GameInfo[] = [
  {
    id: "assumption-drift",
    title: "Assumption Drift",
    tagline: "One assumption shifts. Call the impact.",
    description:
      "Each day a pricing or reserving scenario gets a single assumption change. Predict which way the result moves, then read why.",
    howToPlay: [
      "Read the scenario, then the drift — the one assumption that changes.",
      "Pick the outcome you expect and lock it in. You get one shot.",
      "The explanation shows the reasoning so it sticks for exam day.",
    ],
    accent: "violet",
    minutes: "1 min",
    needsContent: true,
  },
  {
    id: "risk-pool",
    title: "Risk Pool",
    tagline: "Pool policyholders to hit the premium exactly.",
    description:
      "Every policyholder shows their expected claims. Group neighbours into pools that each total exactly the target premium, and leave nobody uninsured. The territory changes shape daily and each weekday has its own rule.",
    howToPlay: [
      "Drag across neighbouring policyholders (or tap them one by one) to build a pool.",
      "A pool locks in when its claims add up to exactly the target premium.",
      "Every policyholder must end up in exactly one pool. Tap a locked pool to break it up.",
      "Greedy pools can strand a neighbour, so plan ahead. From Tuesday on, the week brings lakes, walls, correlated risks, recoveries and a claims trend.",
    ],
    accent: "emerald",
    minutes: "3–6 min",
    needsContent: false,
  },
  {
    id: "box-plot",
    title: "Box Plot",
    tagline: "Fill the grid from the clues to reveal a picture.",
    description:
      "A picture logic puzzle that grows through the week, from 5×5 on Monday to 12×12 on Sunday. The numbers on each row and column give the runs of filled boxes, in order.",
    howToPlay: [
      "Numbers list the filled runs in that row or column, in order. “3 1” means a run of 3, a gap, then 1.",
      "Fill boxes with the Fill tool. Mark boxes you know are empty with ✕ (right-click also marks).",
      "Drag to paint a whole run. A clue greys out once its line matches.",
      "Stuck? Check outlines any wrong boxes (one check every 10 seconds).",
      "Every puzzle can be solved by logic alone — no guessing needed.",
    ],
    accent: "cyan",
    minutes: "4–8 min",
    needsContent: false,
  },
  {
    id: "cube-rush",
    title: "Cube Rush",
    tagline: "Slide the cubicles. Get the analyst out by five.",
    description:
      "The office floor is gridlocked. Slide cubicles into open space until the analyst can walk out the exit.",
    howToPlay: [
      "Drag any cubicle, or select it and use the arrow keys. Cubicles slide into empty floor only.",
      "Get the analyst (the dark tile) out through the gap marked EXIT.",
      "Sliding one cubicle any distance counts as one move. Your score is your time.",
      "Optimal is the fewest moves the floor plan can be solved in. Match it for a perfect day.",
      "Monday is easy, the weekend is hard.",
    ],
    accent: "amber",
    minutes: "2–5 min",
    needsContent: false,
  },
  {
    id: "black-swan",
    title: "Outlier",
    tagline: "Name the answer nobody else will.",
    description:
      "Seven prompts a day, the same for everyone. Any accepted answer counts, but the rarer it is, the farther it takes you, from the Moon out to Andromeda. Every prompt hides exactly one Outlier.",
    howToPlay: [
      "Each prompt has a list of accepted answers. Type one before the 25-second timer runs out.",
      "Not on the list? It shakes and clears — try another while time remains. Typos and short forms are offered as a correction to accept.",
      "Every accepted answer has a fixed tier, set by how well known it is: Mode (10 points), Expected (30), Within σ (60) and Tail (85).",
      "Each prompt has exactly one Outlier (100 points). Find it and you get its story.",
      "Your score is a distance: the rarer your answers, the farther from Earth you travel, past real planets, stars and galaxies.",
    ],
    accent: "slate",
    minutes: "4 min",
    needsContent: true,
  },
  {
    id: "wordweb",
    title: "Word Web",
    tagline: "A crossword that unfolds as you solve it.",
    description:
      "One category, a handful of answers and no clues. Solve the first word to uncover the words that cross it, until the whole web is filled in.",
    howToPlay: [
      "Every answer fits today's category. The only clues are the category, each word's length and the letters already showing.",
      "Type into the highlighted word and press Enter. A correct word turns green and reveals the words that cross it.",
      "Tap or click any open word to switch to it; your letters stay put. “Close!” means the right category, but not today's answer.",
      "Stuck? Hint unlocks after 10 seconds on a word and fills its next letter. The last letter is always yours to find.",
      "Monday is easy; the weekend is hard. Your time counts only while the puzzle is open.",
    ],
    accent: "rose",
    minutes: "3–6 min",
    needsContent: true,
  },
  {
    id: "doodle",
    title: "Doodle",
    tagline: "Draw what's missing.",
    description:
      "Part of a real shape, path or chart is hidden. Draw the missing part freehand and see how close you got. Everyone gets the same puzzle, and you get one try.",
    howToPlay: [
      "Read the prompt: it says what the whole picture is.",
      "The shaded box is the hidden part. You can only draw inside it.",
      "Use the pen to draw what's missing. Eraser, Undo and Clear fix mistakes; draw as many strokes as you like.",
      "Submit when you're happy. You get one submission a day, and it's final.",
      "The real answer traces itself over your drawing, then you see your % match: right place and the whole missing part both count. Speed doesn't.",
      "Monday is easy; the weekend is hard. Harder days show less, they aren't marked more strictly.",
      "New here? Press Practice for a quick round on a circle. It never counts.",
    ],
    accent: "orange",
    minutes: "1–2 min",
    needsContent: true,
  },
  {
    id: "seafarer",
    title: "Seafarer",
    tagline: "Chart the best course through the isles.",
    description:
      "A monthly expedition of route-planning puzzles. Plot a course around islands, reefs, shallows and currents, and reach every port in as few days as you can. One new challenge a day.",
    howToPlay: [
      "Tap the glowing water next to your ship to sail there. Every move is final, so look before you sail.",
      "Each hex costs a day of provisions. Shallows cost 2. Islands and reefs block your way.",
      "Currents carry your ship along for free, but you can't sail straight against one.",
      "Storms drift a hex a day: the forecast shows the next three. Drop anchor to wait one out.",
      "Sailed into trouble? Return to harbor to start over, but the day in port counts.",
      "Match par (the fewest days possible) for three stars. Every finished voyage earns at least one.",
      "One new challenge unlocks each day. Missing a day only pauses your expedition.",
    ],
    accent: "cyan",
    minutes: "2–5 min",
    needsContent: false,
  },
  {
    id: "putty",
    title: "Putty",
    tagline: "Three holes a day. Nine things to hit. Use each once.",
    description:
      "Three golf holes a day, each played with a bag of nine sports items: a driver, a frisbee, a volleyball, a bow and more. Each one flies its own way and can be used only once a hole, so plan the hole before you play it.",
    howToPlay: [
      "Pick an item from the bag. Each plays once a hole, so save the right one for the right shot.",
      "Every item has its own gesture: a hint above the bag shows how. Drag at the top of the view to turn your aim.",
      "Wind, slopes, sand, trees and water all matter. The map at the side shows the whole hole: tap it to see it bigger.",
      "Water and out of bounds cost a stroke, and you play again from where you were.",
      "Stop inside the ring to hole out. Drop a small ball in the cup itself and you get a stroke back.",
      "Hole out in as few strokes as you can. A hole stops at par + 4 or when the bag is empty.",
      "A par 3, a par 4 and a par 5 make the day, each with a fresh bag. Your score is all three together: par is 12.",
    ],
    accent: "lime",
    minutes: "10–15 min",
    needsContent: false,
  },
  {
    id: "sleight",
    title: "Sleight",
    tagline: "One word, five tricks and a rabbit.",
    description:
      "A word magic act, a new one each day. Turn the word you hold into the one each clue asks for, using each of the day's five tricks once, then pull an animal out of the hat.",
    howToPlay: [
      "Each clue asks for a new word, made from the one you hold with a single trick.",
      "The cards show today's five tricks, dealt from a trunk of nine. Each works once, in an order you work out.",
      "The finale is always the Rabbit: an animal burrows into the middle of your word (SOT → SPIGOT).",
      "Every word is worth three roses. A peek or a wrong guess costs one.",
    ],
    accent: "rose",
    minutes: "4–8 min",
    needsContent: false,
  },
];

/**
 * How the Seafarer tile reads while a pack is running, by the pack's theme.
 * Hosts pass the theme as GameIcon's `variant` and show this tagline.
 */
export const SEAFARER_TILES: Record<string, { tagline: string }> = {
  "shattered-isles": { tagline: "Chart the best course through the isles." },
  "frozen-passages": { tagline: "Chart the best course through the ice." },
  "lantern-sea": { tagline: "Chart the best course by lantern light." },
};

export const GAME_IDS: readonly GameId[] = GAME_CATALOG.map((g) => g.id);

export function isGameId(value: string): value is GameId {
  return (GAME_IDS as readonly string[]).includes(value);
}

export function getGameInfo(id: GameId): GameInfo {
  const info = GAME_CATALOG.find((g) => g.id === id);
  if (!info) throw new Error(`Unknown game ${id}`);
  return info;
}
