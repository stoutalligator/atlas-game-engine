// The bag: nine things to get from the tee to the pin, each used once. Every
// item flies (or rolls) its own way: a carry, a height, a hang time, how much
// it rolls out, how much the wind takes it and how the lie it's played from
// changes it. A shot is simulated in fixed steps through the air (trees knock
// it down) and along the ground (the lie slows it, the green's slopes turn it)
// until it stops, sinks, splashes or runs out of bounds.

import { hashString, mulberry32 } from "../../core/rng.js";
import {
  CUP_RADIUS,
  type Deck,
  type GolfHole,
  HOLE_RADIUS,
  type Lie,
  type Vec2,
  WIDE_CUP,
  deckAt,
  deckHalf,
  groundAt,
  groundZ,
  lieAt,
  treeAt,
  treeShape,
} from "./hole.js";
import { realCarry, realReach, simulateReal } from "./physics.js";

export type ItemId =
  | "driver"
  | "softball"
  | "frisbee"
  | "football"
  | "soccer"
  | "bow"
  | "javelin"
  | "cornhole"
  | "croquet"
  | "lacrosse"
  | "boomerang"
  | "puck"
  | "plane"
  | "baseball"
  | "tennis"
  | "wedge"
  | "aeroring"
  | "flyer"
  | "vortex"
  | "volleyball"
  | "fieldgoal";

/** Every item there is, longest first (a day deals some of them: see `bagOf`). */
export const ITEMS: readonly ItemId[] = [
  "driver",
  "aeroring",
  "frisbee",
  "vortex",
  "lacrosse",
  "bow",
  "baseball",
  "javelin",
  "puck",
  "flyer",
  "boomerang",
  "wedge",
  "plane",
  "tennis",
  "softball",
  "football",
  "soccer",
  "volleyball",
  "fieldgoal",
  "cornhole",
  "croquet",
];

/**
 * Items of the same sport: never two of them in one bag (from `RULES_EPOCH`).
 * Anything not listed is a sport of its own.
 */
const SPORTS: Partial<Record<ItemId, string>> = {
  driver: "golf",
  wedge: "golf",
  frisbee: "disc",
  aeroring: "disc",
  flyer: "disc",
  football: "football",
  vortex: "football",
  fieldgoal: "football",
};
export const sportOf = (item: ItemId): string => SPORTS[item] ?? item;

/** Flying discs: thrown flat, banked to bend. */
export const isDisc = (item: ItemId) =>
  item === "frisbee" || item === "aeroring" || item === "flyer";
/** Thrown with a spiral, that wobbles if it's let go off the beat. */
export const spirals = (item: ItemId) => item === "football" || item === "vortex";
/** Kicked end over end: it lands on a point or its side, and hops any way it likes. */
export const tumbles = (item: ItemId) => item === "fieldgoal";
/** Golf balls, struck with a club. */
export const isGolf = (item: ItemId) => item === "driver" || item === "wedge";

/** Holes played with real physics (physics.ts). */
export const isReal = (h?: { kit?: number }) => (h?.kit ?? 0) >= 3;
/** Holes where dropping it in the cup itself saves a stroke, and the flagstick gives (from `RULES_EPOCH`). */
export const cupCounts = (h?: { kit?: number }) => (h?.kit ?? 0) >= 4;
/** The size of a hole's cup, metres. */
export const cupRadius = (h?: { kit?: number }) => (cupCounts(h) ? WIDE_CUP : CUP_RADIUS);

/** The score once it's in: in the ring it costs a stroke, in the cup itself that stroke is given back (never under 1). */
export const holedStrokes = (before: number, cup: boolean) =>
  Math.max(1, before + 1 - (cup ? 1 : 0));

/** The nine items every hole had before bags were dealt. */
export const CLASSIC_BAG: readonly ItemId[] = [
  "driver",
  "frisbee",
  "bow",
  "javelin",
  "softball",
  "football",
  "soccer",
  "cornhole",
  "croquet",
];

/** The items a hole is played with: its dealt bag, or the classic nine. */
export const bagOf = (h: Pick<GolfHole, "bag">): readonly ItemId[] => h.bag ?? CLASSIC_BAG;

/** Things that stick in the ground where they land (and in trees). */
export const sticks = (item: ItemId) => item === "bow" || item === "javelin";

/**
 * How the balls that skip on bounce, each its own way: the share of their
 * speed the first hop keeps, the share each later hop keeps, and how lively
 * they are (the share of the drop they bounce back up).
 */
const BOUNCE_FEEL: Partial<Record<ItemId, { first: number; after: number; lively: number }>> = {
  // Big and soft: a low thud that soaks up the speed; it soon sits down.
  softball: { first: 0.3, after: 0.5, lively: 0.28 },
  // Small and hard: low, flat skips that keep their speed; it runs on.
  baseball: { first: 0.5, after: 0.72, lively: 0.34 },
  // Hollow and pressurised: hop after high hop (the spin sets the run).
  tennis: { first: 0.45, after: 0.75, lively: 0.72 },
  // Solid rubber: lively, but heavy enough to skid on.
  lacrosse: { first: 0.4, after: 0.65, lively: 0.42 },
};

/** Power above which a puck is a slap shot, off the ground for a way. */
export const SLAP_FROM = 0.5;

/** Things that only ever roll or slide along the ground, never fly (a puck, unless slapped). */
export const groundOnly = (item: ItemId) => item === "croquet" || item === "puck";

export type Control =
  | "golf"
  | "toss"
  | "disc"
  | "throw"
  | "kick"
  | "bow"
  | "run"
  | "swipe"
  | "pendulum"
  | "rally";

export interface ItemSpec {
  id: ItemId;
  name: string;
  emoji: string;
  control: Control;
  /** Carry at full power from a clean lie, metres. */
  carry: number;
  /** Highest point and hang time at full power. */
  apex: number;
  time: number;
  /** Speed it rolls away at on landing on fairway at full power, m/s. */
  roll: number;
  /** Bounce off the ground (share of the falling speed kept). */
  bounce: number;
  /** How far the wind moves it, per m/s of wind per second in the air. */
  wind: number;
  /** Sideways bend at full curve, as a share of the carry. */
  bend: number;
  /** Radius for hitting trees. */
  radius: number;
  /** Height it leaves from, metres: thrown things from the hand, balls off the ground. */
  release: number;
  /**
   * For things struck or kicked with loft: how high and how long it flies at
   * no loft and at full loft, as shares of its usual (heights, then times).
   */
  loft?: readonly [number, number, number, number];
  /** Carry kept from each lie (missing: all of it). */
  lie: Partial<Record<Lie, number>>;
  /** What it's good at, for the bag. */
  blurb: string;
  /** Its weakness, shown when it's picked. */
  con: string;
}

export const SPECS: Record<ItemId, ItemSpec> = {
  driver: {
    id: "driver",
    name: "Driver",
    emoji: "🏌️",
    control: "golf",
    carry: 230,
    apex: 30,
    time: 6.2,
    roll: 7.6,
    bounce: 0.32,
    wind: 0.32,
    bend: 0.14,
    radius: 0.03,
    release: 0.03,
    lie: { rough: 0.65, sand: 0.4, fringe: 0.9, green: 0.9 },
    blurb: "Longest of all",
    con: "Crooked swings hook or slice",
  },
  softball: {
    id: "softball",
    name: "Softball",
    emoji: "🥎",
    control: "toss",
    carry: 90,
    apex: 18,
    time: 3.9,
    roll: 6.6,
    bounce: 0.3,
    wind: 0.18,
    bend: 0.12,
    radius: 0.05,
    release: 0.03,
    loft: [0.25, 1.7, 0.55, 1.35],
    lie: {},
    blurb: "Good from any lie · loft it high or low",
    con: "Mid range · timing matters",
  },
  frisbee: {
    id: "frisbee",
    name: "Disc golf driver",
    emoji: "🥏",
    control: "disc",
    carry: 165,
    apex: 12,
    time: 5.6,
    roll: 3.4,
    bounce: 0,
    wind: 0.55,
    bend: 0.22,
    radius: 0.12,
    release: 1.1,
    lie: {},
    blurb: "Longest after the driver, and bends round trees",
    con: "Wind pushes it · weak from rough",
  },
  football: {
    id: "football",
    name: "Football",
    emoji: "🏈",
    control: "throw",
    carry: 60,
    apex: 13,
    time: 3.3,
    roll: 4.2,
    bounce: 0.45,
    wind: 0.2,
    bend: 0,
    radius: 0.12,
    release: 1.1,
    lie: {},
    blurb: "Accurate · a tight spiral runs on true",
    con: "A wobbly spiral bounces wild",
  },
  soccer: {
    id: "soccer",
    name: "Soccer ball",
    emoji: "⚽",
    control: "kick",
    carry: 55,
    apex: 11,
    time: 3.1,
    roll: 3.2,
    bounce: 0.45,
    wind: 0.25,
    bend: 0.2,
    radius: 0.11,
    release: 0.03,
    loft: [0.05, 1, 0.35, 1],
    lie: {},
    blurb: "Bends, and rolls far on the fairway",
    con: "Short in the air",
  },
  bow: {
    id: "bow",
    name: "Bow",
    emoji: "🏹",
    control: "bow",
    carry: 150,
    apex: 9,
    time: 2.7,
    roll: 0,
    bounce: 0,
    wind: 0.12,
    bend: 0,
    radius: 0.02,
    release: 1.1,
    lie: {},
    blurb: "Long and flat · sticks where it lands",
    con: "No roll · drifts in strong wind",
  },
  javelin: {
    id: "javelin",
    name: "Javelin",
    emoji: "🔱",
    control: "run",
    carry: 120,
    apex: 26,
    time: 4.8,
    roll: 0,
    bounce: 0,
    wind: 0.3,
    bend: 0,
    radius: 0.03,
    release: 1.1,
    lie: { rough: 0.8, sand: 0.55 },
    blurb: "Arcs high over trees · sticks where it lands",
    con: "The run-up needs timing",
  },
  cornhole: {
    id: "cornhole",
    name: "Cornhole bag",
    emoji: "🌽",
    control: "swipe",
    carry: 12,
    apex: 2.6,
    time: 1.4,
    roll: 0.5,
    bounce: 0,
    wind: 0.15,
    bend: 0,
    radius: 0.08,
    release: 1.1,
    lie: {},
    blurb: "Lands dead where it falls",
    con: "Very short",
  },
  croquet: {
    id: "croquet",
    name: "Croquet",
    emoji: "🔨",
    control: "pendulum",
    carry: 0,
    apex: 0,
    time: 0,
    roll: 0,
    bounce: 0,
    wind: 0,
    bend: 0,
    radius: 0.045,
    release: 0.03,
    lie: {},
    blurb: "The putter: rolls true, reads slopes",
    con: "Only rolls: short off the green",
  },
  lacrosse: {
    id: "lacrosse",
    name: "Lacrosse ball",
    emoji: "🥍",
    control: "throw",
    carry: 108,
    apex: 12,
    time: 3.5,
    roll: 8,
    bounce: 0.42,
    wind: 0.15,
    bend: 0,
    radius: 0.032,
    release: 1.1,
    lie: { rough: 0.85, sand: 0.6 },
    blurb: "Long and low · skips on · the wind barely moves it",
    con: "Skips on: hard to stop",
  },
  boomerang: {
    id: "boomerang",
    name: "Boomerang",
    emoji: "🪃",
    control: "disc",
    carry: 100,
    apex: 9,
    time: 4.4,
    roll: 4.7,
    bounce: 0.1,
    wind: 0.6,
    bend: 0.9,
    radius: 0.25,
    release: 1.1,
    lie: {},
    blurb: "Always curves: bends hard round corners",
    con: "Short · the wind takes it",
  },
  puck: {
    id: "puck",
    name: "Hockey puck",
    emoji: "🏒",
    control: "pendulum",
    carry: 0,
    apex: 0,
    time: 0,
    roll: 0,
    bounce: 0,
    wind: 0,
    bend: 0,
    radius: 0.04,
    release: 0.03,
    lie: {},
    blurb: "A full slap clears the rough, then slides far · best on snow and ice",
    con: "Rough and sand stop it (not on snow)",
  },
  plane: {
    id: "plane",
    name: "Paper airplane",
    emoji: "✈️",
    control: "swipe",
    carry: 85,
    apex: 7,
    time: 5.4,
    roll: 3.7,
    bounce: 0.05,
    wind: 0.3,
    bend: 0.1,
    radius: 0.15,
    release: 1.1,
    lie: {},
    blurb: "Rides the wind: very long with it at your back",
    con: "Very short into the wind",
  },
  baseball: {
    id: "baseball",
    name: "Baseball",
    emoji: "⚾",
    control: "toss",
    carry: 125,
    apex: 22,
    time: 4.4,
    roll: 6,
    bounce: 0.35,
    wind: 0.15,
    bend: 0.12,
    radius: 0.037,
    release: 0.9,
    loft: [0.25, 1.7, 0.55, 1.35],
    lie: { rough: 0.85, sand: 0.7 },
    blurb: "Further than a softball · loft it high or low",
    con: "Small: hard to hit",
  },
  tennis: {
    id: "tennis",
    name: "Tennis ball",
    emoji: "🎾",
    control: "toss",
    carry: 85,
    apex: 9,
    time: 3.3,
    roll: 6,
    bounce: 0.55,
    wind: 0.38,
    bend: 0.15,
    radius: 0.033,
    release: 2.3,
    loft: [0.6, 1.5, 0.8, 1.2],
    lie: { rough: 0.85, sand: 0.7 },
    blurb: "Serve it: topspin skips on a long way, slice checks up",
    con: "Wind pushes it · bouncy",
  },
  wedge: {
    id: "wedge",
    name: "Golf wedge",
    emoji: "⛳",
    control: "golf",
    carry: 50,
    apex: 16,
    time: 5,
    roll: 2,
    bounce: 0.3,
    wind: 0.32,
    bend: 0.08,
    radius: 0.03,
    release: 0.03,
    lie: { rough: 0.85, sand: 0.8 },
    blurb: "High and soft: backspin stops it dead · good from sand",
    con: "Short range only · floats in the wind",
  },
  aeroring: {
    id: "aeroring",
    name: "Aeroring",
    emoji: "⭕",
    control: "disc",
    carry: 165,
    apex: 12,
    time: 5.6,
    roll: 3.4,
    bounce: 0,
    wind: 0.55,
    bend: 0.22,
    radius: 0.12,
    release: 1.1,
    lie: { rough: 0.6, sand: 0.45 },
    blurb: "Longest after the driver, and bends round trees",
    con: "Wind pushes it · weak from rough",
  },
  flyer: {
    id: "flyer",
    name: "Frisbee",
    emoji: "🥏",
    control: "disc",
    carry: 90,
    apex: 9,
    time: 5,
    roll: 2,
    bounce: 0,
    wind: 0.6,
    bend: 0.35,
    radius: 0.14,
    release: 1.1,
    lie: { rough: 0.85, sand: 0.7 },
    blurb: "Floats, bends a lot and lands soft",
    con: "Mid range · the wind takes it",
  },
  vortex: {
    id: "vortex",
    name: "Vortex football",
    emoji: "🚀",
    control: "throw",
    carry: 170,
    apex: 20,
    time: 5,
    roll: 5,
    bounce: 0.4,
    wind: 0.2,
    bend: 0,
    radius: 0.06,
    release: 1.6,
    lie: { rough: 0.8, sand: 0.6 },
    blurb: "Long and flat like a drive · cuts through the wind",
    con: "A wobbly spiral drops short",
  },
  fieldgoal: {
    id: "fieldgoal",
    name: "Field goal kick",
    emoji: "🦵",
    control: "kick",
    carry: 45,
    apex: 14,
    time: 3.3,
    roll: 2.5,
    bounce: 0.4,
    wind: 0.3,
    bend: 0.12,
    radius: 0.12,
    release: 0.03,
    loft: [0.8, 1.2, 0.9, 1.1],
    lie: { rough: 0.85, sand: 0.6 },
    blurb: "Tap for how straight, swipe for how far",
    con: "Off the green it goes wide, and it can hop anywhere",
  },
  volleyball: {
    id: "volleyball",
    name: "Volleyball",
    emoji: "🏐",
    control: "rally",
    carry: 80,
    apex: 14,
    time: 3.6,
    roll: 4,
    bounce: 0.6,
    wind: 0.35,
    bend: 0.12,
    radius: 0.105,
    release: 2.4,
    loft: [0.5, 1.5, 0.7, 1.3],
    lie: {},
    blurb: "Bump, set, spike on the beat · good from any lie",
    con: "Off the beat it goes short and crooked",
  },
};

/**
 * The items as played on a hole with a dealt bag (from `BAG_EPOCH`): the
 * driver and frisbee suffer far more from a bad lie, the bow drifts in the
 * wind, the softball carries a little further, a good spiral runs on. Holes
 * before that play the items exactly as they always did.
 */
const KIT2: Partial<Record<ItemId, Partial<ItemSpec>>> = {
  driver: { lie: { rough: 0.45, sand: 0.25, fringe: 0.9, green: 0.9 } },
  frisbee: { lie: { rough: 0.6, sand: 0.45 } },
  bow: { wind: 0.3 },
  softball: { carry: 100 },
  football: { roll: 6.5 },
};

/** With real physics (kit 3) distances come from each item's own flight (physics.ts); only the lies' toll is set here. */
const KIT3: Partial<Record<ItemId, Partial<ItemSpec>>> = {
  driver: KIT2.driver,
  frisbee: KIT2.frisbee,
};

/** An item's numbers on a hole. */
export function specOf(item: ItemId, h?: Pick<GolfHole, "kit">): ItemSpec {
  const tuned = isReal(h) ? KIT3[item] : h?.kit === 2 ? KIT2[item] : undefined;
  return tuned ? { ...SPECS[item], ...tuned } : SPECS[item];
}

/** Grass and sand grip a flat thing skidding along them hard. */
const SKID: Partial<Record<Lie, number>> = {
  green: 4,
  fringe: 3.5,
  fairway: 3,
  tee: 3,
  rough: 2,
  sand: 1,
};

/**
 * Along the ground: how hard a rolling or sliding thing is slowed on each lie
 * (a share of a ball's), how much slopes turn it, and how fast it starts.
 */
const GROUND: Partial<
  Record<ItemId, { grip: Partial<Record<Lie, number>>; slope: number; speed: number }>
> = {
  // Flat things that land and skid (a paper airplane, a boomerang): grass
  // grips them hard and they don't roll away down a slope.
  plane: { grip: SKID, slope: 0.1, speed: 0 },
  boomerang: { grip: SKID, slope: 0.1, speed: 0 },
  // Slides on the short grass (~110 m on fairway); stopped dead by rough and sand.
  puck: {
    grip: { fairway: 0.67, tee: 0.67, fringe: 0.8, rough: 2, sand: 2 },
    slope: 0.5,
    speed: Math.sqrt(2 * 1.0 * 110),
  },
};

/** How fast an item rolling or sliding on a lie slows down on this hole. */
export function rollDecel(
  h: Partial<Pick<GolfHole, "gravity" | "ice" | "murk" | "theme" | "weather" | "kit">> | undefined,
  lie: Lie,
  item: ItemId,
): number {
  // On a winter course the puck is on ice and packed snow: in its element.
  if (item === "puck" && wintry(h)) return decelOn({ ...h, ice: false }, lie) * PUCK_ON_ICE[lie];
  // From `RULES_EPOCH` it only slides like that on ice: grass takes hold of it.
  if (item === "puck" && cupCounts(h)) return decelOn(h, lie) * PUCK_ON_GRASS[lie];
  return decelOn(h, lie) * (GROUND[item]?.grip[lie] ?? 1);
}

/** A winter course: snowy alpine or glacier ground, or snow falling. */
export const wintry = (h: Partial<Pick<GolfHole, "theme" | "weather">> | undefined) =>
  !!h && (h.theme === "alpine" || h.theme === "glacier" || h.weather === "snow");

/** The puck's grip on grass from `RULES_EPOCH`, as a share of a ball's. */
const PUCK_ON_GRASS: Record<Lie, number> = {
  tee: 1.5,
  fairway: 1.5,
  fringe: 1.5,
  green: 1.4,
  rough: 2.4,
  sand: 2.4,
  water: 1,
  oob: 2.4,
};

/**
 * The puck's grip on a winter course, as a share of a ball's: it skims over
 * frozen ground (a full slap shot runs ~180 m, against ~105 on grass), and snowy rough slows it rather than stopping it dead.
 */
const PUCK_ON_ICE: Record<Lie, number> = {
  tee: 0.32,
  fairway: 0.32,
  fringe: 0.4,
  green: 0.5,
  rough: 0.3,
  sand: 1.4,
  water: 1,
  oob: 1,
};

/**
 * A paper airplane's carry with the wind behind it (far more) or against it
 * (far less): about 2.4× with a strong wind at its back, 0.4× into one.
 */
function windCarry(h: Partial<Pick<GolfHole, "wind">> | undefined, aim: number): number {
  if (!h?.wind) return 1;
  const along = h.wind.speed * Math.cos(h.wind.angle - aim);
  return Math.exp(0.11 * along);
}

/** The most a paper airplane's carry can grow with this hole's wind dead behind it. */
export const planeTailwind = (h: Partial<Pick<GolfHole, "wind">> | undefined) =>
  Math.exp(0.11 * (h?.wind?.speed ?? 0));

/** How fast each lie slows something rolling on it, m/s². */
export const DECEL: Record<Lie, number> = {
  green: 0.6,
  fringe: 1.1,
  fairway: 1.5,
  tee: 1.5,
  rough: 5,
  sand: 9,
  water: 20,
  oob: 5,
};
/** Share of the roll kept when landing on each lie (soft ground and sand take it). */
const LANDING: Record<Lie, number> = {
  green: 0.55,
  fringe: 0.8,
  fairway: 1,
  tee: 1,
  rough: 0.4,
  sand: 0.04,
  water: 0,
  oob: 0.4,
};
/** Bounce kept on each lie. */
const SPRING: Record<Lie, number> = {
  green: 0.7,
  fringe: 0.8,
  fairway: 1,
  tee: 1,
  rough: 0.4,
  sand: 0,
  water: 0,
  oob: 0.5,
};
/** How much further things run on an icy fairway (a glacier's). */
export const ICE_RUN = 1.5;
/** The lies that are ice on a glacier. */
const ICY: ReadonlySet<Lie> = new Set(["fairway", "tee"]);

/** How fast something rolling on a lie slows down on this hole (gravity and ice change it). */
export function decelOn(
  h: Partial<Pick<GolfHole, "gravity" | "ice" | "murk">> | undefined,
  lie: Lie,
): number {
  const g = h?.gravity ?? 1;
  // Under the sea the water holds a rolling ball back a little.
  return (DECEL[lie] * g) / (h?.ice && ICY.has(lie) ? ICE_RUN : 1) / (h?.murk ?? 1);
}

/**
 * How much further everything flies on this hole than on Earth: twice as far
 * on the Moon; under the sea a little shorter, and quicker to come down (never slow).
 */
export const flightScale = (h: Partial<Pick<GolfHole, "gravity" | "murk">> | undefined) =>
  (h?.murk ?? 1) / (h?.gravity ?? 1);

/** Croquet: full power rolls this far on the green (10 m on fairway, 3 m in the rough). */
export const CROQUET_GREEN = 25;
const CROQUET_SPEED = Math.sqrt(2 * DECEL.green * CROQUET_GREEN);
/** Rolling gravity on a slope (a ball rolling without slipping). */
const ROLL_G = (9.81 * 5) / 7;
/** 10 mph, in m/s: below this the wind barely moves anything. */
export const BREEZE = 4.47;

/**
 * How hard the wind pushes for its speed: half its old strength, and much
 * less again for a light breeze (it grows with the square of the speed up to
 * 10 mph, then in proportion).
 */
export const windPush = (speed: number) => 0.5 * speed * Math.min(1, (speed / BREEZE) ** 2);

/** Most power a swing can carry (golf overswing). */
export const MAX_POWER = 1.08;

/** What the player did, already turned into numbers by the item's control. */
export interface Swing {
  /** Direction, world radians. */
  aim: number;
  /** 0 … 1 (a little over on an overswing). */
  power: number;
  /** −1 … 1: positive bends right, negative left. */
  curve: number;
  /** Softball and soccer: 0 low and running … 1 high and soft. */
  loft: number;
  /** Football: how tight the spiral is, 0 … 1. */
  spiral: number;
  /**
   * When a bend is chosen (frisbee, soccer) the item starts out to the side
   * and bends back to the aim line; a mistimed golf swing just curves away.
   */
  bendsBack: boolean;
}

export const swing = (aim: number, power: number, more: Partial<Swing> = {}): Swing => ({
  aim,
  power,
  curve: 0,
  loft: 0.5,
  spiral: 1,
  bendsBack: false,
  ...more,
});

export type Outcome = "rest" | "holed" | "water" | "oob";
export type EventKind =
  | "launch"
  | "canopy"
  | "trunk"
  | "stick"
  | "land"
  | "bounce"
  | "sand"
  | "splash"
  | "cup"
  | "oob"
  /** Off the flagstick, and round the cup's edge and out (real physics only). */
  | "pin"
  | "lip"
  /** Into the flag's cloth. */
  | "flag";

export interface ShotEvent {
  t: number;
  kind: EventKind;
  speed: number;
  /** Off the flagstick or into the flag: how far, and which way, the top of the stick is knocked, metres. */
  knock?: [number, number];
}

export interface Frame {
  t: number;
  x: number;
  y: number;
  z: number;
  /** Heading of travel. */
  h: number;
  /** With real physics: how it's turning (rad/s, about each axis), and a flat thing's upward side. */
  w?: [number, number, number];
  n?: [number, number, number];
}

export interface ShotResult {
  item: ItemId;
  outcome: Outcome;
  /** Where it ended up (the spot played from again after water or out of bounds). */
  end: Vec2;
  /** Where it actually came to rest or went in, for drawing. */
  stop: Vec2;
  lie: Lie;
  frames: Frame[];
  events: ShotEvent[];
  duration: number;
  /** Dropped in the cup itself, not just stopped inside the ring. */
  cup?: boolean;
  /** A football let go off the centre: how loose its spiral is (0 … 1), for drawing. */
  wobble?: number;
  /** An arrow stuck in a tree, or the bag's final turn, for drawing. */
  pose: { stuck: boolean; spin: number };
}

/** Carry for an item and swing from a lie. */
export function carryFor(
  item: ItemId,
  lie: Lie,
  s: Pick<Swing, "power" | "loft" | "spiral"> & { aim?: number },
  h?: Partial<Pick<GolfHole, "gravity" | "murk" | "kit" | "wind">>,
): number {
  if (isReal(h)) return realCarry(item, lie, s, h);
  const S = specOf(item, h);
  const p = Math.max(0, s.power);
  let c = S.carry * p * (S.lie[lie] ?? 1) * flightScale(h);
  if (item === "plane" && s.aim !== undefined) c *= windCarry(h, s.aim);
  if (item === "softball" || item === "baseball") c *= 1 - 2.6 * (s.loft - 0.5) ** 2;
  // A tennis serve: topspin dips it in a little short, slice floats it a little further.
  if (item === "tennis") c *= lerp(0.85, 1.05, s.loft);
  if (item === "soccer") c = lerp(6 * p, c, s.loft);
  if (item === "football") c *= 0.72 + 0.28 * s.spiral;
  return c;
}

/**
 * Roughly how far an item goes in total on a fairway at full power (for the
 * bag and bots), on this hole if it's given (the Moon's gravity, a glacier's ice).
 */
export function reach(
  item: ItemId,
  lie: Lie = "fairway",
  h?: Partial<Pick<GolfHole, "gravity" | "ice" | "murk" | "kit" | "theme" | "weather">>,
): number {
  if (isReal(h)) return realReach(item, lie, h);
  const run = decelOn(h, "fairway");
  if (groundOnly(item)) return (rollSpeedOf(item) ** 2 / (2 * rollDecel(h, lie, item))) | 0;
  const S = specOf(item, h);
  const roll = (S.roll * (LANDING[lie] ?? 1)) ** 2 / (2 * run);
  const air = flightScale(h);
  if (item === "soccer") return Math.round(6 * air + 13.6 ** 2 / (2 * run));
  return Math.round(S.carry * (S.lie[lie] ?? 1) * air + roll);
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * A paper airplane's height over its straight path from hand to landing, as
 * a share of its apex, `u` from 0 (thrown) to 1 (lands): up to the top by a
 * fifth of the way, then a long shallow glide down; past 1 it keeps sinking.
 */
const glide = (u: number) =>
  u < 0.2 ? 1 - ((0.2 - u) / 0.2) ** 2 : u <= 1 ? 1 - ((u - 0.2) / 0.8) ** 1.6 : -(u - 1) * 2;

/** A ground item's speed at full power. */
const rollSpeedOf = (item: ItemId) =>
  item === "croquet" ? CROQUET_SPEED : (GROUND[item]?.speed ?? CROQUET_SPEED);

export interface SimOptions {
  /** Keep frames for playback (60 a second). */
  record?: boolean;
  /** Step, seconds. */
  dt?: number;
}

/** Seconds rolling after which a ball is coaxed to settle. */
const SETTLE_AFTER = 8;
/**
 * A floating island's underside, as drawn: share of its outline left at each
 * depth below the top (depths scale with its size), tapering to a point.
 */
const ISLE_TAPER: [number, number][] = [
  [1, 0],
  [0.97, 2],
  [0.78, 8],
  [0.5, 16],
  [0.18, 25],
  [0, 30],
];

/** Whether a point `depth` metres under an island's top is inside its rock. */
export function inIsleRock(d: Deck, x: number, y: number, depth: number): boolean {
  const k = 0.5 + d.hw / 60;
  const c = Math.cos(d.rot);
  const sn = Math.sin(d.rot);
  const u = (x - d.x) * c + (y - d.y) * sn;
  const v = -(x - d.x) * sn + (y - d.y) * c;
  // How far out it is, 0 at the middle and 1 at the edge.
  const out = Math.max(Math.abs(u) / d.hl, Math.abs(v) / Math.max(0.4, deckHalf(d, u)));
  for (let i = 1; i < ISLE_TAPER.length; i++) {
    const [w0, z0] = ISLE_TAPER[i - 1];
    const [w1, z1] = ISLE_TAPER[i];
    if (depth <= z1 * k) {
      const f = (depth - z0 * k) / ((z1 - z0) * k);
      return out <= w0 + (w1 - w0) * Math.max(0, Math.min(1, f));
    }
  }
  return false;
}

/** Play one shot from a spot. */
export function simulate(
  h: GolfHole,
  from: Vec2,
  item: ItemId,
  sw: Swing,
  opts: SimOptions = {},
): ShotResult {
  if (isReal(h)) return simulateReal(h, from, item, sw, opts);
  const dt = opts.dt ?? 1 / 240;
  const record = opts.record ?? true;
  const S = specOf(item, h);
  const startLie = lieAt(h, from.x, from.y);
  const frames: Frame[] = [];
  const events: ShotEvent[] = [];
  let t = 0;
  let nextFrame = 0;
  const p = { x: from.x, y: from.y, z: groundZ(h, from.x, from.y) };
  const v = { x: 0, y: 0, z: 0 };
  let heading = sw.aim;
  const push = (force = false) => {
    if (!record) return;
    if (force || t >= nextFrame) {
      frames.push({ t, x: p.x, y: p.y, z: p.z, h: heading });
      nextFrame = t + 1 / 60;
    }
  };
  const ev = (kind: EventKind, speed: number) => events.push({ t, kind, speed });
  const pose = { stuck: false, spin: 0 };
  // Each shot's luck (a football's bounce) is fixed by the shot itself.
  const luck = mulberry32(
    hashString(
      `${item}:${from.x.toFixed(2)}:${from.y.toFixed(2)}:${sw.aim.toFixed(4)}:${sw.power.toFixed(4)}`,
    ),
  );
  const power = Math.max(0, Math.min(MAX_POWER, sw.power));
  /** Gravity as a share of Earth's. */
  const G = h.gravity ?? 1;
  const done = (outcome: Outcome, stop: Vec2): ShotResult => {
    push(true);
    const lie = outcome === "water" || outcome === "oob" ? startLie : lieAt(h, stop.x, stop.y);
    return {
      item,
      outcome,
      end: outcome === "water" || outcome === "oob" ? { ...from } : stop,
      stop,
      lie,
      frames,
      events,
      duration: t,
      pose,
    };
  };

  // ── air ──
  let rollSpeed = 0;
  // A puck hit harder than half is a slap shot: it lifts off, flies low for a
  // way, then lands and slides on.
  const slap = item === "puck" && power > SLAP_FROM;
  const slapU = slap ? (power - SLAP_FROM) / (1 - SLAP_FROM) : 0;
  if (!groundOnly(item) || slap) {
    const carry = slap
      ? (8 + 27 * slapU) * (startLie === "sand" ? 0.5 : 1) * flightScale(h)
      : carryFor(item, startLie, { ...sw, power }, h);
    const L = S.loft;
    const loftH = L ? lerp(L[0], L[1], sw.loft) : 1;
    const loftT = L ? lerp(L[2], L[3], sw.loft) : 1;
    const frac = Math.max(0.02, power);
    // Lower gravity: the same throw goes higher and hangs longer, as far again.
    const air = flightScale(h);
    const H = slap ? (0.4 + 1.3 * slapU) * air : Math.max(0.15, S.apex * frac * loftH) * air;
    // A slap shot's time aloft is just what its height takes.
    const T = slap
      ? Math.sqrt((8 * H) / (9.81 * G))
      : Math.max(0.25, S.time * Math.sqrt(frac) * loftT) * air;
    const gEff = (8 * H) / (T * T);
    // Sideways pull for a curve, and the wind's push. A boomerang always banks
    // round (to the left, unless it's thrown to curve right).
    const curve =
      item === "boomerang"
        ? (sw.curve > 0 ? 1 : -1) * Math.max(0.6, Math.min(1, Math.abs(sw.curve)))
        : Math.max(-1, Math.min(1, sw.curve));
    const bendM = S.bend * carry * curve;
    const latA = (2 * bendM) / (T * T);
    let aim = sw.aim;
    if ((sw.bendsBack || item === "boomerang") && carry > 1) aim += Math.atan2(bendM, carry) * 1.0;
    // A paper airplane never flies quite where it's pointed.
    if (item === "plane") aim += (luck() - 0.5) * 0.12;
    heading = aim;
    const fx = Math.cos(aim);
    const fy = Math.sin(aim);
    // Right of the aim: (fy, -fx).
    const blow = windPush(h.wind.speed);
    const ax = fy * latA + blow * Math.cos(h.wind.angle) * S.wind;
    const ay = -fx * latA + blow * Math.sin(h.wind.angle) * S.wind;
    const vh = carry / T;
    v.x = fx * vh;
    v.y = fy * vh;
    v.z = (4 * H) / T;
    p.z += S.release;
    // A paper airplane glides: a quick climb, then a long shallow run down to
    // where it lands, rather than a thrown ball's arc.
    const glideFrom = p.z;
    const glideTo = groundZ(h, from.x + fx * carry, from.y + fy * carry);
    // An arrow keeps its flight time (and so its carry) from up there: it
    // leaves a little flatter instead, so it still lands where the sight says.
    if (item === "bow") v.z -= 1.07 / T;
    ev("launch", vh);
    push(true);
    let g = gEff;
    let knocked = false;
    let airTime = 0;
    // Below this it has fallen past the decks: no need to watch it all the way down.
    const gone = h.decks ? Math.min(...h.decks.map((d) => d.z)) - 14 : Number.NEGATIVE_INFINITY;
    for (;;) {
      t += dt;
      airTime += dt;
      const was = { x: p.x, y: p.y, z: p.z };
      if (!knocked) {
        const before = Math.hypot(v.x, v.y);
        v.x += ax * dt;
        v.y += ay * dt;
        // A boomerang's curve turns it rather than speeding it up, and it
        // slows a little as it goes.
        if (item === "boomerang") {
          const k = (before * (1 - 0.05 * dt)) / Math.max(1e-6, Math.hypot(v.x, v.y));
          v.x *= k;
          v.y *= k;
        }
      }
      v.z -= g * dt;
      p.x += v.x * dt;
      p.y += v.y * dt;
      // Past its glide (blown or wobbled over lower ground than it was
      // heading for) it drops the rest of the way.
      if (item === "plane" && airTime >= T) g = 9.81 * G;
      if (item === "plane" && !knocked && airTime < T) {
        const u = airTime / T;
        const z = glideFrom + (glideTo - glideFrom) * u + H * glide(u);
        v.z = (z - p.z) / dt;
        p.z = z;
      } else p.z += v.z * dt;
      heading = Math.atan2(v.y, v.x);
      const hit = treeAt(h, p.x, p.y, p.z, S.radius);
      if (hit) {
        const sp = Math.hypot(v.x, v.y);
        if (sticks(item)) {
          // An arrow stays in the wood (or the branches) and drops at the trunk.
          ev("stick", sp);
          pose.stuck = true;
          // It comes down where it went in: against the trunk on the side it
          // hit, or straight down out of the branches (never inside the trunk).
          const r = Math.max(
            treeShape(hit.tree).trunk + 0.3,
            Math.hypot(p.x - hit.tree.x, p.y - hit.tree.y),
          );
          const stop = { x: hit.tree.x + hit.nx * r, y: hit.tree.y + hit.ny * r };
          if (hit.kind === "trunk") {
            push(true);
            // A moment stuck in the trunk, then it drops.
            const z0 = p.z;
            const zg = groundZ(h, stop.x, stop.y);
            for (let k = 0; k < 40; k++) {
              t += 1 / 60;
              p.z = Math.max(zg, z0 - (k / 40) ** 2 * (z0 - zg));
              p.x = stop.x;
              p.y = stop.y;
              push(true);
            }
          }
          if (hit.kind === "canopy") {
            p.x = stop.x;
            p.y = stop.y;
            while (p.z > groundZ(h, p.x, p.y)) {
              t += 1 / 60;
              p.z -= 6 / 60;
              push(true);
            }
          }
          p.z = groundZ(h, stop.x, stop.y);
          return done(outcomeAt(h, stop), stop);
        }
        if (hit.kind === "trunk") {
          ev("trunk", sp);
          const dot = v.x * hit.nx + v.y * hit.ny;
          v.x = (v.x - 2 * dot * hit.nx) * 0.35;
          v.y = (v.y - 2 * dot * hit.ny) * 0.35;
          p.x += hit.nx * 0.05;
          p.y += hit.ny * 0.05;
        } else if (!knocked) {
          ev("canopy", sp);
          v.x *= 0.12;
          v.y *= 0.12;
          v.z = Math.min(v.z, 0) * 0.3;
        }
        knocked = true;
        g = 9.81 * G;
      }
      const gz = groundZ(h, p.x, p.y);
      // Under a floating island, below its rocky underside, is open air.
      const deck = h.decks && p.z <= gz ? deckAt(h, p.x, p.y) : null;
      const underIsle = !!deck && deck.shape === "isle" && !inIsleRock(deck, p.x, p.y, gz - p.z);
      if (p.z <= gz && !underIsle) {
        if (h.decks && gz - was.z > 0.4) {
          // The side of an island or a building: it bounces off and drops.
          p.x = was.x;
          p.y = was.y;
          p.z = was.z;
          v.x *= -0.3;
          v.y *= -0.3;
          v.z = Math.min(v.z, 0);
          if (!knocked) ev("trunk", Math.hypot(v.x, v.y));
          knocked = true;
          g = 9.81 * G;
          if (airTime > 20) break;
          continue;
        }
        p.z = gz;
        break;
      }
      // (Recorded only once it's clear of the ground, so it's never drawn inside a wall.)
      push();
      if (p.z < gone || airTime > 20) break;
    }
    const landLie = lieAt(h, p.x, p.y);
    const landSpeed = Math.hypot(v.x, v.y);
    ev(landLie === "sand" ? "sand" : landLie === "water" ? "splash" : "land", landSpeed);
    if (landLie === "water") return done("water", { x: p.x, y: p.y });
    if (landLie === "oob") {
      ev("oob", 0);
      return done("oob", { x: p.x, y: p.y });
    }
    if (sticks(item)) {
      pose.stuck = true;
      return done(outcomeAt(h, p), { x: p.x, y: p.y });
    }
    // A bean bag lands with a thud and stays where it falls, slope or not.
    if (item === "cornhole") return done(outcomeAt(h, p), { x: p.x, y: p.y });
    // Speed it runs on with: the item's own roll, scaled by power and the ground it lands on.
    // A ball coming in skips on: each hop keeps a share of the speed it came
    // in with (never more), and its own liveliness decides how high it hops.
    // (The softball does this only on dealt-bag days, so earlier rounds replay.)
    const feel = BOUNCE_FEEL[item];
    const skips = !!feel && (item !== "softball" || h.kit === 2);
    // A tennis ball's spin decides it: topspin kicks up and on, fast; slice
    // skids low and dies.
    const spinKeep = item === "tennis" ? lerp(0.62, 0.12, sw.loft) : (feel?.first ?? 0.4);
    if (knocked) rollSpeed = Math.min(landSpeed, 2.5) * LANDING[landLie];
    else if (slap)
      // Down on the grass it slides on with most of a slide's speed (none in
      // rough or sand); on a frozen course with all of it, snowy rough included.
      rollSpeed =
        Math.min(landSpeed, rollSpeedOf("puck") * Math.sqrt(power) * (wintry(h) ? 1 : 0.8)) *
        LANDING[wintry(h) && landLie === "rough" ? "fairway" : landLie];
    else if (skips) rollSpeed = landSpeed * spinKeep * LANDING[landLie];
    else if (item === "soccer")
      rollSpeed = lerp(13.6, S.roll, sw.loft) * Math.sqrt(power) * LANDING[landLie];
    else if (item === "softball")
      rollSpeed = S.roll * lerp(1.6, 0.4, sw.loft) * Math.sqrt(power) * LANDING[landLie];
    else rollSpeed = S.roll * Math.sqrt(power) * LANDING[landLie];
    if (item === "football") {
      // A tight spiral lands nose-first and skids on true; a wobbly ball kicks off
      // sideways and runs on unpredictably.
      const wobble = 1 - sw.spiral;
      heading += (luck() - 0.5) * (0.08 + wobble * wobble * 2.6);
      rollSpeed *= Math.max(0.1, 0.55 + (luck() - 0.5) * (0.2 + wobble * 1.4));
    }
    // Hops before it settles.
    let vz =
      Math.abs(v.z) *
      (skips ? (feel?.lively ?? S.bounce) : S.bounce) *
      SPRING[landLie] *
      (item === "tennis" ? lerp(1.15, 0.55, sw.loft) : 1);
    if (knocked) vz *= 0.5;
    while (vz > 1.2) {
      let z = 0;
      let vzz = vz;
      ev("bounce", vz);
      const hx = Math.cos(heading) * rollSpeed;
      const hy = Math.sin(heading) * rollSpeed;
      do {
        t += dt;
        vzz -= 9.81 * G * dt;
        z += vzz * dt;
        p.x += hx * dt;
        p.y += hy * dt;
        p.z = groundZ(h, p.x, p.y) + Math.max(0, z);
        push();
        const hit = treeAt(h, p.x, p.y, p.z, S.radius);
        if (hit?.kind === "trunk") {
          heading = Math.atan2(hit.ny, hit.nx);
          rollSpeed *= 0.3;
          p.x += hit.nx * 0.05;
          p.y += hit.ny * 0.05;
          ev("trunk", rollSpeed);
          break;
        }
      } while (z > 0);
      const lie = lieAt(h, p.x, p.y);
      if (lie === "water") {
        ev("splash", rollSpeed);
        return done("water", { x: p.x, y: p.y });
      }
      if (lie === "oob") {
        ev("oob", 0);
        return done("oob", { x: p.x, y: p.y });
      }
      vz *= S.bounce * SPRING[lie];
      rollSpeed *= skips ? (feel?.after ?? 0.65) * LANDING[lie] : 0.85;
    }
  } else {
    rollSpeed = rollSpeedOf(item) * Math.sqrt(Math.max(0, power));
    heading = sw.aim;
    ev("launch", rollSpeed);
    push(true);
  }

  // ── ground ──
  v.x = Math.cos(heading) * rollSpeed;
  v.y = Math.sin(heading) * rollSpeed;
  // Soccer keeps bending a little as it runs.
  let spinA = item === "soccer" ? sw.curve * 1.4 : 0;
  const rollDt = Math.max(dt, 1 / 240);
  // Time spent barely moving: a ball creeping on a slope just steeper than its
  // grip would otherwise inch along for a minute. Once it has crawled for a
  // moment it settles where it is.
  let crawl = 0;
  for (let steps = 0; steps < 240 * 20; steps++) {
    const [gz, gx, gy] = groundAt(h, p.x, p.y);
    const lie = lieAt(h, p.x, p.y);
    const sp = Math.hypot(v.x, v.y);
    const pull = ROLL_G * G * (GROUND[item]?.slope ?? 1);
    const slope = Math.hypot(gx, gy) * pull;
    // A ball still rocking to and fro in a hollow (or running on and on over
    // ice) after a long while is slowed more and more, so it settles before
    // the time runs out instead of stopping dead mid-roll.
    const late = Math.max(0, steps * rollDt - SETTLE_AFTER);
    const dec = rollDecel(h, lie, item) + late * late * 0.12;
    if (sp < 0.04 && slope < dec) break;
    crawl = sp < 0.35 ? crawl + rollDt : 0;
    if (crawl > 1.5) break;
    t += rollDt;
    // Friction against the direction of travel, gravity down the slope.
    if (sp > 1e-6) {
      const f = Math.min(sp, dec * rollDt);
      v.x -= (v.x / sp) * f;
      v.y -= (v.y / sp) * f;
      if (spinA && sp > 0.5) {
        const vx = v.x;
        v.x += (v.y / sp) * spinA * rollDt;
        v.y += (-vx / sp) * spinA * rollDt;
        spinA *= 1 - 0.6 * rollDt;
      }
    }
    v.x -= gx * pull * rollDt;
    v.y -= gy * pull * rollDt;
    p.x += v.x * rollDt;
    p.y += v.y * rollDt;
    p.z = gz;
    if (Math.hypot(v.x, v.y) > 0.05) heading = Math.atan2(v.y, v.x);
    pose.spin += Math.hypot(v.x, v.y) * rollDt;
    push();
    // Over the cup slowly enough: in it goes.
    const dc = Math.hypot(p.x - h.pin.x, p.y - h.pin.y);
    if (dc < CUP_RADIUS && Math.hypot(v.x, v.y) < 1.6) {
      ev("cup", Math.hypot(v.x, v.y));
      p.x = h.pin.x;
      p.y = h.pin.y;
      for (let k = 0; k < 12; k++) {
        t += 1 / 60;
        p.z = gz - (k / 11) * 0.08;
        push(true);
      }
      return done("holed", { x: h.pin.x, y: h.pin.y });
    }
    const hit = treeAt(h, p.x, p.y, gz + 0.1, S.radius);
    if (hit?.kind === "trunk") {
      const dot = v.x * hit.nx + v.y * hit.ny;
      if (dot < 0) {
        v.x = (v.x - 2 * dot * hit.nx) * 0.4;
        v.y = (v.y - 2 * dot * hit.ny) * 0.4;
        ev("trunk", Math.abs(dot));
      }
    }
    if (lie === "water") {
      ev("splash", sp);
      if (h.decks) {
        // Over the edge: it tips off and drops out of sight.
        const z0 = p.z;
        let vz = 0;
        for (let k = 0; k < 50; k++) {
          t += 1 / 60;
          vz -= 9.81 / 60;
          // It drifts on as it drops, but not in under the next deck.
          const nx = p.x + (v.x / 60) * 0.9;
          const ny = p.y + (v.y / 60) * 0.9;
          const under = deckAt(h, nx, ny);
          if (!under || p.z > under.z) {
            p.x = nx;
            p.y = ny;
          }
          p.z = z0 + vz * (k / 60);
          push(true);
        }
      }
      return done("water", { x: p.x, y: p.y });
    }
    if (lie === "oob" && sp < 0.1) {
      ev("oob", 0);
      return done("oob", { x: p.x, y: p.y });
    }
  }
  return done(outcomeAt(h, p), { x: p.x, y: p.y });
}

function outcomeAt(h: GolfHole, p: Vec2): Outcome {
  const lie = lieAt(h, p.x, p.y);
  if (lie === "water") return "water";
  if (lie === "oob") return "oob";
  return Math.hypot(p.x - h.pin.x, p.y - h.pin.y) <= HOLE_RADIUS ? "holed" : "rest";
}

/** Where the item is at time t of a shot (frames interpolated). */
export function frameAt(r: ShotResult, t: number): Frame {
  const f = r.frames;
  if (!f.length) return { t, x: r.stop.x, y: r.stop.y, z: 0, h: 0 };
  if (t <= f[0].t) return f[0];
  if (t >= f[f.length - 1].t) return f[f.length - 1];
  let lo = 0;
  let hi = f.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (f[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = f[lo];
  const b = f[hi];
  const u = (t - a.t) / (b.t - a.t || 1);
  return {
    t,
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    z: a.z + (b.z - a.z) * u,
    h: b.h,
    ...(b.w ? { w: b.w } : null),
    ...(b.n ? { n: b.n } : null),
  };
}
