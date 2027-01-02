import { dayIndex } from "../../core/daily.js";
import { ACTS, type Act } from "./acts.js";

// Sleight: every word becomes the next by one "trick". Each night uses five from the trunk. Pure rules, no React.

export const TRICKS = [
  "vanish",
  "conjure",
  "switch",
  "mirror",
  "shuffle",
  "echo",
  "twins",
  "double",
  "escape",
] as const;
export type Trick = (typeof TRICKS)[number] | "rabbit";

export const TRICK_INFO: Record<Trick, { name: string; rule: string; example: string }> = {
  vanish: { name: "The Vanish", rule: "One letter disappears.", example: "BOAT → BAT" },
  conjure: { name: "The Conjure", rule: "One letter appears.", example: "BAT → BEAT" },
  switch: { name: "The Switch", rule: "One letter becomes another.", example: "CAT → COT" },
  mirror: { name: "The Mirror", rule: "Read it backwards.", example: "DOG → GOD" },
  shuffle: {
    name: "The Shuffle",
    rule: "Same letters, mixed up (not just backwards).",
    example: "SILENT → LISTEN",
  },
  echo: { name: "The Echo", rule: "Sounds the same, spelled differently.", example: "SEA → SEE" },
  twins: { name: "The Twins", rule: "Every copy of one letter changes.", example: "TOT → POP" },
  double: {
    name: "The Double Act",
    rule: "A word (3+ letters) joins one end.",
    example: "CAR → CARPET",
  },
  escape: {
    name: "The Escape",
    rule: "A word (3+ letters) leaves one end.",
    example: "CARPET → PET",
  },
  rabbit: {
    name: "The Rabbit",
    rule: "An animal burrows into the middle of the word.",
    example: "SOT → SPIGOT",
  },
};

export const ANIMALS = (
  "ant ape asp ass bat bear bee boa boar bull carp cat clam cod colt cow crab crow cub deer doe dog dove eel elk emu ewe fawn flea foal fox frog gnat gnu goat hare " +
  "hawk hen hog ibex jay kid kite lamb lark lion lynx mink mole moth mule newt orca oryx owl pig pup puma ram rat seal slug sow stag swan toad wasp wolf worm wren yak"
).split(" ");

const sorted = (w: string) => [...w].sort().join("");
const reversed = (w: string) => [...w].reverse().join("");
const oneShorter = (a: string, b: string) =>
  a.length === b.length + 1 && [...a].some((_, i) => a.slice(0, i) + a.slice(i + 1) === b);

// Words that sound alike. Only needs the pairs a player is likely to try.
const ECHOES = (
  "see/sea son/sun for/four/fore one/won ate/eight too/two/to new/knew no/know not/knot " +
  "night/knight right/write/rite pear/pair/pare bear/bare deer/dear tea/tee bee/be ewe/you " +
  "hare/hair sail/sale tail/tale maid/made mane/main meat/meet week/weak road/rode/rowed " +
  "sew/so/sow read/red/reed in/inn by/buy/bye die/dye toe/tow hear/here where/wear " +
  "flee/flea flour/flower steel/steal pail/pale pain/pane plain/plane rain/rein/reign " +
  "peace/piece heal/heel beet/beat leak/leek air/heir ant/aunt hole/whole wait/weight " +
  "way/weigh need/knead nit/knit rap/wrap tide/tied maze/maize rays/raise lone/loan " +
  "seen/scene cent/scent/sent ail/ale horse/hoarse ring/wring mail/male sole/soul tire/tyre " +
  "prey/pray rose/rows stair/stare fair/fare break/brake great/grate mown/moan groan/grown " +
  "bored/board oar/or/ore sum/some blue/blew threw/through hi/high sight/site/cite " +
  "feat/feet dew/due bow/bough beech/beach real/reel seam/seem peek/peak him/hymn lead/led " +
  "hour/our knot/not earn/urn root/route suite/sweet brews/bruise clause/claws paws/pause " +
  "tacks/tax guest/guessed mist/missed passed/past banned/band whine/wine wail/whale " +
  "which/witch weather/whether role/roll pole/poll sore/soar vein/vain veil/vale ware/wear " +
  "hay/hey key/quay gait/gate bait/bate boar/bore cell/sell cereal/serial dual/duel " +
  "gild/guild hall/haul idle/idol knows/nose lane/lain loot/lute moose/mousse nay/neigh " +
  "none/nun pact/packed pier/peer place/plaice pore/pour profit/prophet quartz/quarts " +
  "sew/sow slay/sleigh stake/steak their/there tier/tear time/thyme toad/towed troop/troupe " +
  "wade/weighed waste/waist wood/would yoke/yolk"
)
  .split(" ")
  .map((g) => g.split("/"));

const echoes = (a: string, b: string) =>
  a !== b && ECHOES.some((g) => g.includes(a) && g.includes(b));

/** Every copy of one letter (two or more of them) becomes the same other letter. */
function twinned(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const moved = [...a].map((_, i) => i).filter((i) => a[i] !== b[i]);
  if (moved.length < 2) return false;
  const from = a[moved[0]!]!;
  const to = b[moved[0]!]!;
  return (
    moved.every((i) => a[i] === from && b[i] === to) &&
    [...a].every((c, i) => c !== from || b[i] === to)
  );
}

/** `long` is `short` with at least three letters stuck on one end. */
const extended = (short: string, long: string) =>
  long.length >= short.length + 3 && (long.startsWith(short) || long.endsWith(short));

/** The animal hidden inside `from` to make `to`: never at either end. */
export function rabbitIn(from: string, to: string): string | null {
  for (const animal of ANIMALS)
    for (let i = 1; i < from.length; i++)
      if (from.slice(0, i) + animal + from.slice(i) === to) return animal;
  return null;
}

export const RULES: Record<Trick, (a: string, b: string) => boolean> = {
  vanish: (a, b) => oneShorter(a, b),
  conjure: (a, b) => oneShorter(b, a),
  switch: (a, b) => a.length === b.length && [...a].filter((c, i) => c !== b[i]).length === 1,
  mirror: (a, b) => a !== b && reversed(a) === b,
  shuffle: (a, b) => a !== b && sorted(a) === sorted(b) && reversed(a) !== b,
  echo: echoes,
  twins: twinned,
  double: (a, b) => extended(a, b),
  escape: (a, b) => extended(b, a),
  rabbit: (a, b) => rabbitIn(a, b) !== null,
};

export type Verdict = { ok: true } | { ok: false; message: string };

/** What the magician says about a guess. `hand` is tonight's five tricks, `used` the ones already performed. */
export function judge(
  from: string,
  guess: string,
  answer: string,
  hand: readonly Trick[],
  used: readonly Trick[],
  finale: boolean,
): Verdict {
  if (guess === answer) return { ok: true };
  if (guess === from)
    return { ok: false, message: "That's the word you're holding. Do something to it." };
  if (finale)
    return rabbitIn(from, guess)
      ? { ok: false, message: "A fine animal, but not the one in this hat." }
      : {
          ok: false,
          message: `The finale hides an animal in the middle of ${from.toUpperCase()}.`,
        };
  const fits = hand.filter((t) => t !== "rabbit" && RULES[t](from, guess));
  if (!fits.length) return { ok: false, message: "No trick up your sleeve does that." };
  const free = fits.find((t) => !used.includes(t));
  if (!free)
    return { ok: false, message: `You've already performed ${TRICK_INFO[fits[0]!].name} tonight.` };
  return {
    ok: false,
    message: `A clean ${TRICK_INFO[free].name.replace("The ", "")}, but not what the clue asks for.`,
  };
}

/** Every word is worth three roses. Each peek or wrong guess takes one; seeing the word takes them all. */
export const PEEKS = [
  { label: "Which trick?", cost: 1 },
  { label: "First letter", cost: 1 },
  { label: "Show me the word", cost: 3 },
] as const;

export const ROSES = 3;
export const rosesFor = (peeks: number, misses = 0) =>
  Math.max(0, ROSES - misses - PEEKS.slice(0, peeks).reduce((n, p) => n + p.cost, 0));

/** A word's worth of roses times the six words of an act. */
export const MAX_ROSES = 6 * ROSES;

/** The day the first act plays. */
export const SLEIGHT_EPOCH = "2027-01-01";

/** The act that plays on `date`: one a day in order, starting again after the last. */
export function actForDate(date: string): Act {
  const day = dayIndex(date) - dayIndex(SLEIGHT_EPOCH);
  return ACTS[((day % ACTS.length) + ACTS.length) % ACTS.length]!;
}

/** What a finished game sends for the server to check. */
export interface SleightProof {
  words: string[];
  /** Peeks bought and wrong guesses, per word. */
  peeks: number[];
  misses: number[];
}

/** Re-scores a finished act, or null if the proof is not a finished act for `date`. */
export function scoreSleight(
  date: string,
  proof: Record<string, unknown>,
): { roses: number; peeks: number } | null {
  const { words, peeks, misses } = proof;
  const answers = actForDate(date).steps.map(([word]) => word);
  const counts = (v: unknown, most: number): v is number[] =>
    Array.isArray(v) &&
    v.length === answers.length &&
    v.every((n) => Number.isInteger(n) && n >= 0 && n <= most);
  if (!Array.isArray(words) || words.length !== answers.length) return null;
  if (!answers.every((word, i) => words[i] === word)) return null;
  if (!counts(peeks, PEEKS.length) || !counts(misses, 10_000)) return null;
  return {
    roses: answers.reduce((total, _, i) => total + rosesFor(peeks[i]!, misses[i]!), 0),
    peeks: peeks.reduce((a, b) => a + b, 0),
  };
}

export const rank = (score: number, max: number) => {
  const share = score / max;
  if (share >= 0.85) return "Standing ovation";
  if (share >= 0.72) return "Rapturous applause";
  if (share >= 0.55) return "Polite applause";
  if (share >= 0.35) return "A cough from the back row";
  return "They saw the strings";
};
