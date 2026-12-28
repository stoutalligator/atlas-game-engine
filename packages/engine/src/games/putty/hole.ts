// Putty's daily hole: a par 3, 4 or 5 at real golf scale (about 140 m to
// 555 m), played with a bag of items. Tee at the origin, the hole running
// up +y: a mown fairway along a centre line (straight, or a dogleg), rough
// either side out to the out-of-bounds line, trees, sand and water, and a
// pitched green whose slopes roll a croquet ball or a soccer ball. Each hole
// has a feature that gives it its character: an island green, a valley, a
// green up on a plateau, the sea (or a big lake) along one side, a canyon's
// floor between rock walls, and now and then something rarer: a crater with
// lava in it, a causeway with water on both sides, islands floating in the sky,
// rooftops downtown, a sea of dunes with grass only round its oases, the Moon
// (everything flies twice as far) or a glacier with an icy fairway.

import { type Rng, mulberry32 } from "../../core/rng.js";
import type { ItemId } from "./items.js";
import {
  SPIRAL,
  fairwayShape,
  greenOutline,
  pondShape,
  route,
  sandShape,
  spiralHill,
} from "./layout.js";
import { type Rock, type RockKind, inRock, rockNormal } from "./rocks.js";
import {
  type DayLook,
  type DecorKind,
  THEMES,
  type ThemeId,
  type WeatherId,
  type Wind,
  pickLook,
  pickWeather,
} from "./themes.js";

export interface Vec2 {
  x: number;
  y: number;
}

/** Something scenic drawn around the hole: trees outside the boundary, bushes, rocks. */
export interface Decor {
  kind: DecorKind;
  x: number;
  y: number;
  /** Size multiplier. */
  s: number;
  /** Colour variant. */
  v: number;
  /** Height of the ground it stands on (set once the terrain is made). */
  z?: number;
}

/** A tree in play: it blocks anything in the air or on the ground. */
export interface Tree extends Decor {
  kind: "tree" | "pine" | "palm";
}

/**
 * What an outline is besides an ellipse: bent along its long axis (a kidney, a
 * boomerang), and swelling and pinching `n` times round (a peanut, a clover).
 */
export interface Shape {
  /** How far the ends curl to its left, as a share of its half width. */
  bend: number;
  /** How deep the lobes are, how many, and where the first one points. */
  amp: number;
  n: number;
  ph: number;
}

/** An ellipse on the ground, or a shape made from one. */
export interface Patch {
  x: number;
  y: number;
  rx: number;
  ry: number;
  rot: number;
  /** Water: the level of its surface. */
  z?: number;
  /** Water: dry land standing in it (an island). */
  isle?: Patch;
  /** Water: how wide its banks are, when not the usual (a big lake's are gentler). */
  bank?: number;
  /** Its outline, when it isn't a plain ellipse. */
  shape?: Shape;
  /** A river: points down its middle, close together, and half its width at each. (`ry` is then about half its width, `rx` its reach.) */
  course?: { x: number; y: number; half: number }[];
}

/** A bump on the green. */
export interface Bump {
  x: number;
  y: number;
  r: number;
  h: number;
}

export interface Green extends Patch {
  /** Downhill direction of the main tilt, and its grade (rise over run). */
  tiltDir: number;
  grade: number;
  /** A tier: the green steps up by `rise` across a line `at` metres along `dir` from its centre. */
  tier: { dir: number; at: number; rise: number } | null;
  bumps: Bump[];
  /** A trough right across it, `w` metres either side of a line `at` metres along `dir` (a Biarritz). */
  swale?: { dir: number; at: number; w: number; deep: number };
}

/** A fairway with a shape of its own (the plain ones only wobble a little in width). */
export interface FairwayShape {
  /** How far it wanders either side of the centre line, and over what distance. */
  sway: number;
  wave: number;
  /** How much it widens and pinches, slowly and quickly. */
  slow: number;
  fast: number;
  /** Split in two round an island of rough: where, and the island's half width. */
  split?: { from: number; to: number; half: number };
  /** Stretches with no fairway at all. */
  gaps?: [number, number][];
}

/** The lie of the land: rolling hills, a tilt from tee to green, banks along the boundary. */
export interface Terrain {
  hills: Bump[];
  /** Rise per metre in x and y (the whole hole runs up or down hill). */
  tiltX: number;
  tiltY: number;
  /** How high the ground banks up past the boundary, metres. */
  bank: number;
  /** Ground levels the tee and the green are cut at. */
  zTee: number;
  zGreen: number;
  /** How high the rough climbs either side of the fairway (a valley), metres. */
  valley: number;
  /** How far past the green's edge the ground lies dead level, metres. */
  greenFlat: number;
  /** Landforms laid on top of the levelled land: a raised tee, a plateau, a bowl's rim. */
  forms: Landform[];
  /**
   * Rock walls this high just past the boundary, closing behind the tee and
   * past the green too: the hole lies on a canyon's (or a crater's) floor.
   */
  wall: number;
}

/**
 * Open water along one side of the hole (or both): a sea or a big lake. Its shore runs
 * with the hole, `at` metres out from the centre line (wandering a little, and
 * closing in by the green), the land dropping to it over a bluff.
 */
export interface Sea {
  /** Which side: 1 left of the line looking from the tee, -1 right, 0 both (a causeway). */
  side: 1 | -1 | 0;
  at: number;
  /** Where the shore closes in round the green, and how far out it comes there. */
  greenS: number;
  greenAt: number;
  wobble: number;
  /** Level of the water. */
  z: number;
}

/**
 * A mesa: flat on top out to `r`, falling away over `w` either side of it.
 * A ring: a ridge `w` wide whose crest runs round a circle of radius `r`.
 */
export interface Landform {
  kind: "mesa" | "ring" | "spiral";
  x: number;
  y: number;
  r: number;
  w: number;
  h: number;
  /**
   * A spiral: a hill with a ramp `w` either side winding up it from a circle of radius `r` to its
   * flat top. The angle the ramp starts at, which way round it goes (1 anticlockwise), how far
   * (radians), how far out it ends, and the flat top's radius.
   */
  spiral?: { from: number; dir: 1 | -1; round: number; end: number; top: number };
}

/** Another stretch of mown fairway besides the one down the line: `half` wide either side of a to b. */
export interface Trail {
  a: Vec2;
  b: Vec2;
  half: number;
}

/**
 * A natural arch of solid rock standing across the hole. Shots go through its opening (an arch
 * `gap` either side of the middle and `high` tall), over its top, or round its ends.
 */
export interface Arch extends Vec2 {
  /** The way through it. */
  rot: number;
  /** Half its width, half the opening's, the opening's height, its own, and how thick it is. */
  half: number;
  gap: number;
  high: number;
  top: number;
  thick: number;
  /** The ground it stands on. */
  z: number;
  /** What the weather's done to it: which leg is the stout one (1 the left), and where its lumps come. */
  stout: 1 | -1;
  worn: number;
}

/** What gives a hole its character. */
export type HoleFeature =
  | "classic"
  | "island"
  | "valley"
  | "plateau"
  | "punchbowl"
  | "highTee"
  | "lakeCarry"
  | "lakeDogleg"
  | "sBend"
  | "chute"
  | "links"
  | "coast"
  | "canyon"
  | "volcano"
  | "causeway"
  | "skyIslands"
  | "rooftops"
  | "dunes"
  | "moon"
  | "glacier"
  // Signature holes, after famous real ones (see `SIGNATURE_EPOCH` in day.ts).
  | "postageStamp"
  | "goldenBell"
  | "roadHole"
  | "cliffCarry"
  | "churchPews"
  // Rare holes added later (in the weekend draw from `RARE_V2_EPOCH`).
  | "nightGolf"
  | "underwater"
  // Joined the weekly draw from `NEW_KINDS_EPOCH`.
  | "cape"
  | "horseshoe"
  | "elbow"
  | "switchback"
  | "splitFairway"
  | "steppingStones"
  | "redan"
  | "biarritz"
  // Joined from `MORE_KINDS_EPOCH`.
  | "crossroads"
  | "snakeRiver"
  | "theDare"
  | "treetopTee"
  | "spiralHill"
  | "rockArch";

export interface FeatureSpec {
  name: string;
  pars: number[];
  /** Turns up now and then, not every week, and always at the weekend. */
  rare?: boolean;
  /** Played in this park whatever the day's park would have been. */
  theme?: ThemeId;
  /** A signature hole: on its own calendar, never in the weekly draw. */
  signature?: boolean;
  /** The real hole a signature hole is modelled on, for its title card. */
  inspiredBy?: string;
  /** Its own length range, metres (otherwise by par and day). */
  length?: [number, number];
  /** First drawn in weeks from this Monday on (so earlier weeks stay as they were). */
  since?: string;
}

/** The Monday the later rare holes join the weekend draw. */
export const RARE_V2_EPOCH = "2027-01-11";

/** The Monday the newer kinds of hole join the weekly draw. */
export const NEW_KINDS_EPOCH = "2026-12-28";

/** The Monday these join it: Crossroads, Snake River, The Dare, Treetop Tee, Spiral Hill and Rock Arch. */
export const MORE_KINDS_EPOCH = "2027-01-04";

export const FEATURES: Record<HoleFeature, FeatureSpec> = {
  classic: { name: "Parkland", pars: [3, 4, 5] },
  island: { name: "Island Green", pars: [3, 4] },
  valley: { name: "The Valley", pars: [3, 4, 5] },
  plateau: { name: "Plateau Green", pars: [3, 4, 5] },
  punchbowl: { name: "Punchbowl", pars: [3, 4, 5] },
  highTee: { name: "High Tee", pars: [3, 4, 5] },
  lakeCarry: { name: "Lake Carry", pars: [3, 4] },
  lakeDogleg: { name: "Lakeside Dogleg", pars: [4, 5] },
  sBend: { name: "S-Bend", pars: [5] },
  chute: { name: "Tree Chute", pars: [3, 4, 5] },
  links: { name: "Links", pars: [3, 4, 5] },
  coast: { name: "Coastline", pars: [3, 4, 5] },
  canyon: { name: "Canyon Floor", pars: [3, 4, 5] },
  volcano: { name: "Volcano Crater", pars: [4, 5], rare: true, theme: "volcano" },
  causeway: { name: "The Causeway", pars: [4, 5], rare: true },
  skyIslands: { name: "Sky Islands", pars: [4, 5], rare: true, theme: "sky" },
  rooftops: { name: "Rooftops", pars: [4, 5], rare: true, theme: "city" },
  dunes: { name: "Dune Sea", pars: [4, 5], rare: true, theme: "dunes" },
  moon: { name: "The Moon", pars: [4, 5], rare: true, theme: "moon" },
  glacier: { name: "Glacier", pars: [4, 5], rare: true, theme: "glacier" },
  postageStamp: {
    name: "Postage Stamp",
    pars: [3],
    signature: true,
    inspiredBy: "Royal Troon's 8th",
    length: [112, 128],
  },
  goldenBell: {
    name: "Golden Bell",
    pars: [3],
    signature: true,
    inspiredBy: "Augusta National's 12th",
    length: [140, 152],
  },
  roadHole: {
    name: "Road Hole",
    pars: [4],
    signature: true,
    inspiredBy: "the Old Course's 17th",
    length: [395, 420],
  },
  cliffCarry: {
    name: "Cliffside Carry",
    pars: [3],
    signature: true,
    theme: "seaside",
    inspiredBy: "Cypress Point's 16th",
    length: [175, 192],
  },
  churchPews: {
    name: "Church Pews",
    pars: [4],
    signature: true,
    inspiredBy: "Oakmont's 3rd",
    length: [375, 405],
  },
  nightGolf: { name: "Night Golf", pars: [4, 5], rare: true, theme: "night", since: RARE_V2_EPOCH },
  underwater: {
    name: "Under the Sea",
    pars: [4, 5],
    rare: true,
    theme: "reef",
    since: RARE_V2_EPOCH,
  },
  cape: { name: "The Cape", pars: [4, 5], since: NEW_KINDS_EPOCH },
  horseshoe: { name: "Horseshoe Lake", pars: [5], since: NEW_KINDS_EPOCH },
  elbow: { name: "The Elbow", pars: [4], since: NEW_KINDS_EPOCH },
  switchback: { name: "Switchback", pars: [5], since: NEW_KINDS_EPOCH },
  splitFairway: { name: "Split Fairway", pars: [4, 5], since: NEW_KINDS_EPOCH },
  steppingStones: { name: "Stepping Stones", pars: [4, 5], since: NEW_KINDS_EPOCH },
  redan: { name: "The Redan", pars: [3], since: NEW_KINDS_EPOCH },
  biarritz: { name: "Biarritz", pars: [3, 4], since: NEW_KINDS_EPOCH },
  crossroads: { name: "Crossroads", pars: [4, 5], since: MORE_KINDS_EPOCH },
  snakeRiver: { name: "Snake River", pars: [4, 5], since: MORE_KINDS_EPOCH },
  theDare: { name: "The Dare", pars: [4], since: MORE_KINDS_EPOCH, length: [322, 348] },
  treetopTee: { name: "Treetop Tee", pars: [3], since: MORE_KINDS_EPOCH, length: [150, 185] },
  spiralHill: { name: "Spiral Hill", pars: [4], since: MORE_KINDS_EPOCH },
  rockArch: { name: "Rock Arch", pars: [3, 4], since: MORE_KINDS_EPOCH },
};

/**
 * What a hazard holds, and so what it's called. On sky islands and rooftops it
 * is the drop off the edge; on a glacier, a crevasse. They all play the same:
 * a stroke, and the shot again from where it was played.
 */
export type Liquid = "water" | "lava" | "sky" | "street" | "crevasse" | "trench";

export const LIQUIDS: Record<
  Liquid,
  { name: string; mark: string; tile: string; banner: string; wet: boolean }
> = {
  water: { name: "Water", mark: "💦", tile: "Water +1", banner: "Splash! +1 stroke", wet: true },
  lava: {
    name: "Lava",
    mark: "🔥",
    tile: "Lava +1",
    banner: "Into the lava! +1 stroke",
    wet: true,
  },
  sky: {
    name: "Over the edge",
    mark: "☁️",
    tile: "Fell +1",
    banner: "Over the edge! +1 stroke",
    wet: false,
  },
  street: {
    name: "Off the roof",
    mark: "🏙️",
    tile: "Fell +1",
    banner: "Off the roof! +1 stroke",
    wet: false,
  },
  crevasse: {
    name: "Crevasse",
    mark: "🧊",
    tile: "Crevasse +1",
    banner: "Down a crevasse! +1 stroke",
    wet: false,
  },

  trench: {
    name: "Trench",
    mark: "🌊",
    tile: "Trench +1",
    banner: "Into the trench! +1 stroke",
    wet: true,
  },
};

/**
 * A flat top to play on, with nothing but a drop round it: a floating island or
 * a roof. Its long axis runs along the hole. Scenery decks (`play` false) are
 * only drawn.
 */
export interface Deck {
  x: number;
  y: number;
  /** Heading of the long axis. */
  rot: number;
  /** Half its length and its width. */
  hl: number;
  hw: number;
  /** Its top. */
  z: number;
  /** A roof is square-cut; an island rounds off at its ends and has a ragged edge. */
  shape: "roof" | "isle";
  wob: number;
  play: boolean;
}

/** Floating islands with rocky undersides to play across (not roofs). */
export const islesOf = (h: Pick<GolfHole, "feature">) => h.feature === "skyIslands";

/** A hole's name: a coastline in a park without a sea is on a lake. */
export function featureName(h: Pick<GolfHole, "feature" | "theme">): string {
  if (h.feature === "coast") return h.theme === "seaside" ? "Ocean Cliffs" : "Lakeshore";
  return FEATURES[h.feature].name;
}

/** What's different about a hole, for its title card: a rare one's physics, or the choice it offers. */
export function holeRule(h: Pick<GolfHole, "feature">): string | undefined {
  switch (h.feature) {
    case "moon":
      return "Low gravity · shots fly and roll twice as far";
    case "glacier":
      return "Icy fairway · the ball rolls further";
    case "underwater":
      return "Underwater · shots carry a little shorter · the current pushes like wind";
    case "crossroads":
      return "Two ways home · round the woods, or through the gap";
    case "snakeRiver":
      return "One river, three crossings · pick your side";
    case "theDare":
      return "Short, if you dare · straight at it is all water";
    case "treetopTee":
      return "Over the treetops to the clearing";
    case "spiralHill":
      return "Follow the ramp round, or fly straight up";
    case "rockArch":
      return "Solid rock · go through it, over it or round it";
    default:
      return undefined;
  }
}

export interface GolfHole {
  seed: number;
  /** 0 = Monday (open) … 6 = Sunday (tight). */
  level: number;
  par: number;
  feature: HoleFeature;
  tee: Vec2;
  pin: Vec2;
  /** Centre line from the tee to the pin. */
  line: Vec2[];
  /** Total length of the centre line, metres. */
  length: number;
  /** Where the mown fairway starts along the line. */
  fairwayFrom: number;
  /** Half width of the fairway (it wobbles a little either side of this). */
  fairwayHalf: number;
  /** Phase of the fairway's wobble. */
  wobble: number;
  /** The fairway's own shape (holes laid out from `COURSE_EPOCH`). */
  fairway?: FairwayShape;
  /** Half width of the playing corridor: past this from the line is out of bounds. */
  corridor: number;
  green: Green;
  terrain: Terrain;
  sand: Patch[];
  water: Patch[];
  /** What the ponds hold: water, or on a volcano, lava (see `Liquid`). It plays the same. */
  liquid: Liquid;
  sea: Sea | null;
  trees: Tree[];
  decor: Decor[];
  theme: ThemeId;
  weather: WeatherId;
  wind: Wind;
  // Only on the holes that have them (left off the rest, so their shape and
  // fingerprint stay as they were):
  /** Gravity as a share of Earth's: on the Moon everything flies and rolls further. */
  gravity?: number;
  /** An icy fairway: things run on twice as far on it. */
  ice?: boolean;
  /** Islands or roofs to play on (sky islands, rooftops); off them is a fall. */
  decks?: Deck[];
  /** How far down the drop round the decks goes (the street, or the clouds). */
  floor?: number;
  /** A sea of dunes: grass only on these oases, sand everywhere else. */
  oases?: Patch[];
  /** Under the sea: share of the usual carry and roll a shot keeps in the water. */
  murk?: number;
  /** The line winds round in on itself, so it stops at the green. */
  wound?: true;
  /** More fairway than the line's own: a second way through. */
  trails?: Trail[];
  /** Rock arches across the hole, nearest the tee first. */
  arches?: Arch[];
  /** Rocks of other shapes standing on it. */
  rocks?: Rock[];
  /** The items dealt for this hole (from `BAG_EPOCH`; before it, the classic nine). */
  bag?: ItemId[];
  /** Which tuning of the items it's played with: 2 with a dealt bag (see `specOf`). */
  kit?: number;
}

export type Lie = "tee" | "fairway" | "fringe" | "green" | "rough" | "sand" | "water" | "oob";

export const LIE_NAMES: Record<Lie, string> = {
  tee: "Tee",
  fairway: "Fairway",
  fringe: "Fringe",
  green: "Green",
  rough: "Rough",
  sand: "Sand",
  water: "Water",
  oob: "Out of bounds",
};

/** What a lie is called on this hole (its water may be lava, or a drop). */
export const lieName = (h: Pick<GolfHole, "liquid" | "oases" | "ice">, lie: Lie): string =>
  lie === "water"
    ? LIQUIDS[h.liquid].name
    : lie === "sand" && h.oases
      ? "Dunes"
      : lie === "sand" && h.ice
        ? "Snowbank"
        : lie === "fairway" && h.ice
          ? "Ice"
          : LIE_NAMES[lie];

/** Holed: at rest within this distance of the pin. */
export const HOLE_RADIUS = 1;
/** The cup itself, for a ball rolling over it slowly. */
export const CUP_RADIUS = 0.054;
/**
 * The cup from `RULES_EPOCH` (kit 4): wider than life, as the balls are drawn,
 * so one that looks like it's over the hole falls in it.
 */
export const WIDE_CUP = 0.09;
/** How far down a ball in the wide cup comes to rest. */
export const CUP_DEPTH = 0.15;
/** How big a ball (radius, metres) is drawn at the bottom of the wide cup: it has to fit beside the stick. */
export const seated = (r: number) => Math.min(r, (WIDE_CUP - 0.024) / 2);
/** Width of the fringe round the green. */
export const FRINGE = 1.8;
/** How far past the pin the hole stays in bounds. */
export const PAST_PIN = 38;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (t: number) => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};

// ── geometry ──────────────────────────────────────────────────────────────

/** Patch-local coordinates. */
function patchLocal(p: Patch, x: number, y: number): [number, number] {
  const c = Math.cos(p.rot);
  const s = Math.sin(p.rot);
  const dx = x - p.x;
  const dy = y - p.y;
  return [dx * c + dy * s, -dx * s + dy * c];
}

/** Where a shaped patch's middle line runs, `u` along it. */
const bendAt = (p: Patch, S: Shape, u: number) =>
  S.bend * p.ry * (Math.min(2.2, (u / p.rx) ** 2) - 0.4);
/** How far out a shape's edge is at an angle, against the plain ellipse's. */
const lobes = (S: Shape, t: number) =>
  1 + S.amp * (Math.cos(S.n * t + S.ph) + 0.35 * Math.cos((S.n + 1) * t + S.ph * 2.3));

/** Normalised radius: 1 on the patch's edge. */
export const patchRadius = (p: Patch, x: number, y: number, grow = 0): number => {
  if (p.course) return riverRadius(p, p.course, x, y, grow);
  const [u, v0] = patchLocal(p, x, y);
  const S = p.shape;
  const v = S ? v0 - bendAt(p, S, u) : v0;
  const k = Math.hypot(u / (p.rx + grow), v / (p.ry + grow));
  // (Far from the edge its lobes make no difference.)
  if (!S || !S.amp || k > 4) return k;
  return k / lobes(S, Math.atan2(v / (p.ry + grow), u / (p.rx + grow)));
};

export const inPatch = (p: Patch, x: number, y: number, grow = 0): boolean => {
  if (p.shape || p.course) return patchRadius(p, x, y, grow) <= 1;
  const [u, v] = patchLocal(p, x, y);
  return (u / (p.rx + grow)) ** 2 + (v / (p.ry + grow)) ** 2 <= 1;
};

/** Across a river at a point: 1 at its bank, as `patchRadius`. */
function riverRadius(
  p: Patch,
  C: NonNullable<Patch["course"]>,
  x: number,
  y: number,
  grow: number,
): number {
  const away = Math.hypot(x - p.x, y - p.y) - p.rx;
  if (away > 40) return 1 + away / p.ry;
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i + 1 < C.length; i++) {
    const a = C[i];
    const b = C[i + 1];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const u = clamp(((x - a.x) * ex + (y - a.y) * ey) / (ex * ex + ey * ey || 1), 0, 1);
    // (Out from the bank in metres, so it's as wide a slope down to a narrow stretch as a wide one.)
    const out = Math.hypot(x - a.x - ex * u, y - a.y - ey * u) - lerp(a.half, b.half, u);
    if (out < best) best = out;
  }
  return Math.max(0, 1 + (best - grow) / (p.ry + grow));
}

/** A spot on a river's bank (`side` 1 its left), `at` points down its course. */
export function riverBank(
  C: NonNullable<Patch["course"]>,
  at: number,
  side: 1 | -1,
  grow = 0,
  k = 1,
): Vec2 {
  const i = Math.min(C.length - 2, Math.max(0, Math.floor(at)));
  const u = at - i;
  const before = C[Math.max(0, i - (u < 0.5 ? 1 : 0))];
  const after = C[Math.min(C.length - 1, i + (u < 0.5 ? 1 : 2))];
  const l = Math.hypot(after.x - before.x, after.y - before.y) || 1;
  const w = (lerp(C[i].half, C[i + 1].half, u) + grow) * k * side;
  return {
    x: lerp(C[i].x, C[i + 1].x, u) - ((after.y - before.y) / l) * w,
    y: lerp(C[i].y, C[i + 1].y, u) + ((after.x - before.x) / l) * w,
  };
}

/** A river winding smoothly past `marks` (cutting inside each, as a spline does), about `half` wide either side. */
function river(marks: Vec2[], half: number, rng: Rng): Patch {
  const course: NonNullable<Patch["course"]> = [];
  const STEPS = 7;
  const [p1, p2] = [rng() * 6, rng() * 6];
  for (let i = 1; i + 2 < marks.length; i++)
    for (let k = 0; k < STEPS + (i + 3 === marks.length ? 1 : 0); k++) {
      const t = k / STEPS;
      const w = [
        (1 - t) ** 3 / 6,
        (3 * t ** 3 - 6 * t * t + 4) / 6,
        (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6,
        t ** 3 / 6,
      ];
      const sum = (of: (v: Vec2) => number) =>
        w.reduce((z, c, n) => z + c * of(marks[i - 1 + n]), 0);
      // Broader round one bend than the next.
      const n = course.length;
      const wide = 1 + 0.16 * Math.sin(n * 0.31 + p1) + 0.09 * Math.sin(n * 0.83 + p2);
      course.push({ x: sum((v) => v.x), y: sum((v) => v.y), half: half * wide });
    }
  const xs = course.map((c) => c.x);
  const ys = course.map((c) => c.y);
  const x = (Math.min(...xs) + Math.max(...xs)) / 2;
  const y = (Math.min(...ys) + Math.max(...ys)) / 2;
  const rx = Math.max(...course.map((c) => Math.hypot(c.x - x, c.y - y))) + half;
  return { x, y, rx, ry: half, rot: 0, bank: 8, course };
}

/** The point at angle `t` round a patch, `k` of the way out to its edge. */
export function patchEdge(p: Patch, t: number, grow = 0, k = 1): Vec2 {
  if (p.course) {
    // Up one bank and back down the other.
    const n = p.course.length - 1;
    const u = (((t / (Math.PI * 2)) % 1) + 1) % 1;
    const at = (u < 0.5 ? u * 2 : 2 - u * 2) * n;
    return riverBank(p.course, at, u < 0.5 ? 1 : -1, grow, k);
  }
  const S = p.shape;
  const f = S ? k * lobes(S, t) : k;
  const u = Math.cos(t) * (p.rx + grow) * f;
  const v = Math.sin(t) * (p.ry + grow) * f + (S ? bendAt(p, S, u) : 0);
  return {
    x: p.x + u * Math.cos(p.rot) - v * Math.sin(p.rot),
    y: p.y + u * Math.sin(p.rot) + v * Math.cos(p.rot),
  };
}

/** Each segment of a line's length, worked out once: every shot asks for them thousands of times. */
const lengths = new WeakMap<Vec2[], Float64Array>();
function segmentLengths(L: Vec2[]): Float64Array {
  let out = lengths.get(L);
  if (!out || out.length !== L.length - 1) {
    out = Float64Array.from({ length: L.length - 1 }, (_, i) =>
      Math.hypot(L[i + 1].x - L[i].x, L[i + 1].y - L[i].y),
    );
    lengths.set(L, out);
  }
  return out;
}

/** Where a point sits against the centre line: distance along it and signed offset (left positive). */
export function alongLine(
  h: Pick<GolfHole, "line" | "wound">,
  x: number,
  y: number,
): { s: number; d: number } {
  const L = h.line;
  const lens = segmentLengths(L);
  let s = 0;
  let d = Number.POSITIVE_INFINITY;
  let near = Number.POSITIVE_INFINITY;
  let s0 = 0;
  const last = L.length - 2;
  for (let i = 0; i <= last; i++) {
    const a = L[i];
    const b = L[i + 1];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const len = lens[i] || 1;
    // The first and last segments run on past their ends.
    let t = ((x - a.x) * ex + (y - a.y) * ey) / (len * len);
    if (i > 0 && t < 0) t = 0;
    // (Not where the line winds in on itself: past its end is another turn of it.)
    if ((i < last || h.wound) && t > 1) t = 1;
    const dx = x - (a.x + ex * t);
    const dy = y - (a.y + ey * t);
    const q = dx * dx + dy * dy;
    if (q < near) {
      near = q;
      s = s0 + t * len;
      d = (ex * (y - a.y) - ey * (x - a.x)) / len;
      if (h.wound) d = Math.sign(d || 1) * Math.sqrt(q);
    }
    s0 += len;
  }
  return { s, d };
}

/** A point on the centre line, and the line's heading there. */
export function pointAlong(h: Pick<GolfHole, "line">, s: number): { p: Vec2; a: number } {
  const L = h.line;
  let rest = s;
  for (let i = 0; i + 1 < L.length; i++) {
    const a = L[i];
    const b = L[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const last = i + 2 === L.length;
    if (rest <= len || last) {
      const t = rest / len;
      return {
        p: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
        a: Math.atan2(b.y - a.y, b.x - a.x),
      };
    }
    rest -= len;
  }
  return { p: L[0], a: Math.PI / 2 };
}

/** Half the width of the island of rough a split fairway goes round, at a distance along the line. */
export function splitAt(h: GolfHole, s: number): number {
  const c = h.fairway?.split;
  if (!c || s <= c.from || s >= c.to) return 0;
  return c.half * Math.sin((Math.PI * (s - c.from)) / (c.to - c.from)) ** 0.7;
}

/** The fairway's half width at a distance along the line (a split one's, out to its far edges). */
export const fairwayHalfAt = (h: GolfHole, s: number) => {
  const F = h.fairway;
  const slow = Math.sin(s / (F ? 43 : 31) + h.wobble);
  const fast = Math.sin(s / (F ? 17 : 13) + h.wobble * 2);
  return h.fairwayHalf * (1 + (F?.slow ?? 0.14) * slow + (F?.fast ?? 0.06) * fast) + splitAt(h, s);
};

/** How far left of the centre line the middle of the fairway is. */
export function fairwayMidAt(h: GolfHole, s: number): number {
  const F = h.fairway;
  if (!F?.sway) return 0;
  // Straight out from the tee, and back on line at the green.
  const ends = smooth((s - 20) / 70) * smooth((h.length - 15 - s) / 70);
  return F.sway * Math.sin(s / F.wave + h.wobble * 3) * ends;
}

/** Whether a point (s along the line, d off it) is on the fairway. */
export function onFairway(h: GolfHole, s: number, d: number): boolean {
  if (s < h.fairwayFrom || s > h.length) return false;
  const off = Math.abs(d - fairwayMidAt(h, s));
  if (off > fairwayHalfAt(h, s)) return false;
  const isle = splitAt(h, s);
  if (isle > 0 && off < isle) return false;
  return !h.fairway?.gaps?.some(([a, b]) => s > a && s < b);
}

/** How far outside a trail's edge a point is (negative on it). */
export function trailEdge(t: Trail, x: number, y: number): number {
  const dx = t.b.x - t.a.x;
  const dy = t.b.y - t.a.y;
  const u = clamp(((x - t.a.x) * dx + (y - t.a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(x - t.a.x - dx * u, y - t.a.y - dy * u) - t.half;
}
/** Whether a point is on a trail, or within `grow` of one. */
export const onTrail = (h: Pick<GolfHole, "trails">, x: number, y: number, grow = 0): boolean =>
  !!h.trails?.some((t) => trailEdge(t, x, y) <= grow);

export function inBounds(h: GolfHole, x: number, y: number): boolean {
  const { s, d } = alongLine(h, x, y);
  if (s < -18 || s > h.length + PAST_PIN) return false;
  return Math.abs(d) <= h.corridor;
}

export const inTeeBox = (h: GolfHole, x: number, y: number) =>
  Math.abs(x - h.tee.x) < 4 && y - h.tee.y > -4 && y - h.tee.y < 6;

/** In a pond (and not on an island in it). */
export const inWater = (w: Patch, x: number, y: number, grow = 0): boolean =>
  inPatch(w, x, y, grow) && !(w.isle && inPatch(w.isle, x, y, 1 - grow));

// ── decks ─────────────────────────────────────────────────────────────────

/** A point in a deck's own frame: along its long axis, and across it. */
export function deckLocal(d: Deck, x: number, y: number): [number, number] {
  const c = Math.cos(d.rot);
  const s = Math.sin(d.rot);
  const dx = x - d.x;
  const dy = y - d.y;
  return [dx * c + dy * s, -dx * s + dy * c];
}

/** A deck's half width at `u` along it (0 past its ends). */
export function deckHalf(d: Deck, u: number): number {
  const a = Math.abs(u);
  if (a > d.hl) return 0;
  if (d.shape === "roof") return d.hw;
  const t = a / d.hl;
  return d.hw * Math.sqrt(Math.max(0, 1 - t ** 4)) * (1 + 0.07 * Math.sin(u / 6 + d.wob));
}

/** Whether a point is on a deck, at least `margin` in from its edge. */
export function onDeck(d: Deck, x: number, y: number, margin = 0): boolean {
  const [u, v] = deckLocal(d, x, y);
  if (Math.abs(u) > d.hl - margin) return false;
  return Math.abs(v) <= deckHalf(d, u) - margin;
}

/** The deck in play under a point, if any. */
export function deckAt(h: Pick<GolfHole, "decks">, x: number, y: number): Deck | null {
  for (const d of h.decks ?? []) if (d.play && onDeck(d, x, y)) return d;
  return null;
}

/** What the ground is at a point. */
export function lieAt(h: GolfHole, x: number, y: number): Lie {
  for (const w of h.water) if (inWater(w, x, y)) return "water";
  // Off the islands (or the roofs) there is only the drop.
  if (h.decks && !deckAt(h, x, y)) return "water";
  // One look along the line serves both the bounds and the fairway.
  const { s, d } = alongLine(h, x, y);
  const past = pastShore(h, s, d);
  if (past > 0) return "water";
  if (s < -18 || s > h.length + PAST_PIN || Math.abs(d) > h.corridor) return "oob";
  for (const p of h.sand) if (inPatch(p, x, y)) return "sand";
  const g = patchRadius(h.green, x, y);
  if (g <= 1) return "green";
  if (inPatch(h.green, x, y, FRINGE)) return "fringe";
  if (inTeeBox(h, x, y)) return "tee";
  if (h.oases) {
    // Grass only round the oases: mown in the middle, rough at the edge.
    for (const o of h.oases) {
      const r = patchRadius(o, x, y);
      if (r <= OASIS_MOWN) return "fairway";
      if (r <= 1) return "rough";
    }
    return "sand";
  }
  if (onTrail(h, x, y)) return "fairway";
  if (onFairway(h, s, d)) {
    // The mowing stops short of the bluff above the water.
    if (past <= -BLUFF - 2) return "fairway";
  }
  return "rough";
}

/** How far out an oasis is mown, as a share of its size: rough round the rest. */
export const OASIS_MOWN = 0.72;

/** How wide the bluff is that the land falls to the sea over, metres. */
export const BLUFF = 7;

/** Whether the sea lies on this side of the line (1 left, -1 right). */
export const seaOn = (sea: Sea | null, side: 1 | -1): sea is Sea =>
  sea !== null && (sea.side === 0 || sea.side === side);

/** How far out from the centre line the shore is at a distance along it, on a side the sea is on. */
export function shoreAt(h: Pick<GolfHole, "sea">, s: number, side: 1 | -1 = 1): number {
  const sea = h.sea;
  if (!sea) return Number.POSITIVE_INFINITY;
  // Each shore of a causeway wanders on its own.
  const w = sea.wobble + (side < 0 ? 2.3 : 0);
  const wander = 1 + 0.12 * Math.sin(s / 47 + w) + 0.07 * Math.sin(s / 19 + w * 2);
  const near = 1 - smooth(Math.abs(s - sea.greenS) / 70);
  return lerp(sea.at * wander, sea.greenAt, near);
}

/**
 * How far past the shore a point is (s along the line, d off it): positive in
 * the water, negative on land; -Infinity on a side with no sea.
 */
export function pastShore(h: Pick<GolfHole, "sea">, s: number, d: number): number {
  const side = d >= 0 ? 1 : -1;
  if (!seaOn(h.sea, side)) return Number.NEGATIVE_INFINITY;
  return side * d - shoreAt(h, s, side);
}

// ── the green's surface ───────────────────────────────────────────────────

/** How far out the green's slopes blend away to flat ground, metres. */
const GREEN_BLEND = 5;

function greenRaw(g: Green, x: number, y: number): number {
  let z =
    -g.grade * ((x - g.x) * Math.cos(g.tiltDir) + (y - g.y) * Math.sin(g.tiltDir)) +
    Math.max(g.rx, g.ry) * g.grade;
  if (g.tier) {
    const along = (x - g.x) * Math.cos(g.tier.dir) + (y - g.y) * Math.sin(g.tier.dir);
    z += g.tier.rise * smooth((along - g.tier.at) / 2.6 + 0.5);
  }
  for (const b of g.bumps) {
    const d = Math.hypot(x - b.x, y - b.y);
    if (d < b.r) z += (b.h * (1 + Math.cos((Math.PI * d) / b.r))) / 2;
  }
  if (g.swale) {
    const w = g.swale;
    const off = Math.abs((x - g.x) * Math.cos(w.dir) + (y - g.y) * Math.sin(w.dir) - w.at);
    if (off < w.w) z -= (w.deep * (1 + Math.cos((Math.PI * off) / w.w))) / 2;
  }
  return z;
}

// ── the land ──────────────────────────────────────────────────────────────

/** How far out the tee and green are levelled into the hills, metres. */
const TEE_FLAT = 10;
const TEE_FADE = 26;
const GREEN_FADE = 34;

/** The rolling land before anything is cut into it, levelled at the tee and the green. */
function landRaw(h: GolfHole, x: number, y: number): number {
  const T = h.terrain;
  let z = T.tiltX * x + T.tiltY * y;
  for (const b of T.hills) {
    const d = Math.hypot(x - b.x, y - b.y);
    if (d < b.r) z += (b.h * (1 + Math.cos((Math.PI * d) / b.r))) / 2;
  }
  // Banks rising past the boundary, so the hole sits in its own valley
  // (not on the side running down to the sea).
  const { s, d } = alongLine(h, x, y);
  if (!seaOn(h.sea, d >= 0 ? 1 : -1)) z += T.bank * smooth((Math.abs(d) - h.corridor + 8) / 40);
  // A valley: the rough climbs away from the fairway on both sides.
  if (T.valley)
    z += T.valley * smooth((Math.abs(d) - h.fairwayHalf) / (h.corridor - h.fairwayHalf + 10));
  // Level the tee and the green, fading back into the hills around them.
  const dt = Math.hypot(x - h.tee.x, y - h.tee.y);
  const wt = 1 - smooth((dt - TEE_FLAT) / TEE_FADE);
  z += (T.zTee - z) * wt;
  const g = h.green;
  const rg = (patchRadius(g, x, y) - 1) * Math.min(g.rx, g.ry);
  const wg = 1 - smooth((rg - T.greenFlat) / GREEN_FADE);
  z += (T.zGreen - z) * wg;
  z += formsAt(T.forms, x, y);
  if (T.wall) {
    // Canyon walls in two steps, past the boundary and round both ends.
    const out = Math.max(Math.abs(d) - h.corridor, -s - 24, s - h.length - PAST_PIN - 6);
    z += T.wall * (0.55 * smooth((out + 1) / 7) + 0.45 * smooth((out - 12) / 8));
  }
  const sea = h.sea;
  if (sea) {
    // The land falls over a bluff to the water's edge, then the bed shelves away.
    const e = pastShore(h, s, d);
    if (e > -BLUFF) {
      const bed = sea.z + 0.1 - 2.5 * smooth(e / 18);
      z = e < 0 ? bed + (z - bed) * (1 - smooth((e + BLUFF) / BLUFF)) : bed;
    }
  }
  return z;
}

function formsAt(forms: Landform[], x: number, y: number): number {
  let z = 0;
  for (const f of forms) {
    const d = Math.hypot(x - f.x, y - f.y);
    if (f.kind === "spiral") z += spiralZ(f, x, y, d);
    else if (f.kind === "mesa") z += f.h * smooth((f.r - d) / f.w + 0.5);
    else if (Math.abs(d - f.r) < f.w) z += (f.h * (1 + Math.cos((Math.PI * (d - f.r)) / f.w))) / 2;
  }
  return z;
}

/** How steeply a spiral hill's sides fall from its ramp, metres along for each one down. */
const SPIRAL_SIDE = 1.5;

/** A spiral hill's height: its flat top, the ramp winding up to it, and the banks between them. */
function spiralZ(f: Landform, x: number, y: number, d: number): number {
  const S = f.spiral;
  if (!S || d > f.r + f.w + f.h * SPIRAL_SIDE + 12) return 0;
  const { u, r } = rampAt(f, S, Math.atan2(y - f.y, x - f.x));
  const ramp = f.h * u;
  // Down from the top to the ramp's inner edge, along the ramp, and down to the ground outside it.
  const inner = Math.max(S.top + 1, r - f.w);
  const outer = Math.max(inner, r + f.w);
  if (d <= S.top) return f.h;
  if (d < inner) return ramp + (f.h - ramp) * (1 - smooth((d - S.top) / (inner - S.top)));
  if (d <= outer) return ramp;
  return ramp * (1 - smooth((d - outer) / (ramp * SPIRAL_SIDE + 5)));
}

/** At an angle round a spiral hill: how far up the ramp is there (0 to 1), and how far out. */
function rampAt(f: Landform, S: NonNullable<Landform["spiral"]>, angle: number) {
  const full = Math.PI * 2;
  const a = ((((angle - S.from) * S.dir) % full) + full) % full;
  // Past the ramp's end it's level for the turn in to the green, then the hillside comes back
  // down to where the ramp starts.
  const over = S.round + 0.5;
  const u = a <= over ? Math.min(1, a / S.round) : 1 - smooth((a - over) / (full - over));
  return { u, r: lerp(f.r, S.end, u) };
}

/** The land sampled on a 2 m grid (it's smooth at that scale), built once per hole. */
interface LandGrid {
  x0: number;
  y0: number;
  nx: number;
  ny: number;
  data: Float32Array;
}
const LAND_STEP = 2;
const lands = new WeakMap<GolfHole, LandGrid>();

function landGrid(h: GolfHole): LandGrid {
  const hit = lands.get(h);
  if (hit) return hit;
  const pad = h.corridor + 90;
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  const end = pointAlong(h, h.length + PAST_PIN + 10).p;
  for (const p of [...h.line, end]) {
    x0 = Math.min(x0, p.x - pad);
    y0 = Math.min(y0, p.y - pad);
    x1 = Math.max(x1, p.x + pad);
    y1 = Math.max(y1, p.y + pad);
  }
  const nx = Math.ceil((x1 - x0) / LAND_STEP) + 1;
  const ny = Math.ceil((y1 - y0) / LAND_STEP) + 1;
  const data = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++)
      data[j * nx + i] = landRaw(h, x0 + i * LAND_STEP, y0 + j * LAND_STEP);
  const grid = { x0, y0, nx, ny, data };
  lands.set(h, grid);
  return grid;
}

/** The land's height at a point (smoothly interpolated from the grid). */
export function landZ(h: GolfHole, x: number, y: number): number {
  // Decks are flat and sharp-edged: no grid to soften their edges.
  if (h.decks) return deckAt(h, x, y)?.z ?? h.floor ?? -60;
  const L = landGrid(h);
  const fx = clamp((x - L.x0) / LAND_STEP, 0, L.nx - 1.001);
  const fy = clamp((y - L.y0) / LAND_STEP, 0, L.ny - 1.001);
  const i = Math.floor(fx);
  const j = Math.floor(fy);
  const u = fx - i;
  const v = fy - j;
  const k = j * L.nx + i;
  const d = L.data;
  return (
    (d[k] * (1 - u) + d[k + 1] * u) * (1 - v) + (d[k + L.nx] * (1 - u) + d[k + L.nx + 1] * u) * v
  );
}

/** How far a pond's banks slope down to the water, metres. */
const WATER_BANK = 4;
/** How far an island's bank slopes down into the water, metres. */
const ISLE_BANK = 3;

/**
 * Ground height at a point: the rolling land, the green's own tilt, tier and
 * bumps, bunkers dug a little in, and ponds sunk below their banks.
 */
export function groundZ(h: GolfHole, x: number, y: number): number {
  let z = landZ(h, x, y);
  const g = h.green;
  const r = patchRadius(g, x, y);
  const outer = 1 + GREEN_BLEND / Math.min(g.rx, g.ry);
  if (r < outer) z += greenRaw(g, x, y) * (1 - smooth((r - 1) / (outer - 1)));
  for (const s of h.sand) {
    const rs = patchRadius(s, x, y);
    if (rs < 1) z -= 0.35 * (1 - rs * rs);
  }
  for (const w of h.water) {
    if (w.z === undefined) continue;
    const rw = patchRadius(w, x, y);
    const out = 1 + (w.bank ?? WATER_BANK) / Math.min(w.rx, w.ry);
    if (rw >= out) continue;
    // The shore sits just above the surface and the bed drops away under it.
    const zw =
      rw < 1
        ? w.z - 0.2 - 0.8 * (1 - rw)
        : w.z + 0.04 + (z - w.z - 0.04) * smooth((rw - 1) / (out - 1));
    // An island rises out of it, its bank sloping down into the water.
    const dry = w.isle
      ? 1 - smooth((patchRadius(w.isle, x, y) - 1) / (ISLE_BANK / Math.min(w.isle.rx, w.isle.ry)))
      : 0;
    z = zw + (z - zw) * dry;
  }
  return z;
}

/** Ground height and its slope (dz/dx, dz/dy). */
export function groundAt(h: GolfHole, x: number, y: number): [number, number, number] {
  const e = 0.25;
  return [
    groundZ(h, x, y),
    (groundZ(h, x + e, y) - groundZ(h, x - e, y)) / (2 * e),
    (groundZ(h, x, y + e) - groundZ(h, x, y - e)) / (2 * e),
  ];
}

// ── trees ─────────────────────────────────────────────────────────────────

/** A tree's solid parts: trunk radius, and the canopy as a cylinder between two heights. */
export function treeShape(t: Tree): { trunk: number; canopy: number; low: number; top: number } {
  const s = t.s;
  if (t.kind === "pine") return { trunk: 0.07 * s, canopy: 0.5 * s, low: 0.3 * s, top: 2.1 * s };
  if (t.kind === "palm") return { trunk: 0.07 * s, canopy: 0.7 * s, low: 1.6 * s, top: 2.1 * s };
  return { trunk: 0.08 * s, canopy: 0.8 * s, low: 0.75 * s, top: 2.15 * s };
}

/** Main masses of a broadleaf tree's canopy: x, y, z, r in tree sizes, before it's turned. */
export const PUFFS: readonly (readonly [number, number, number, number])[] = [
  [0, 0, 1.42, 0.6],
  [-0.36, 0.1, 1.22, 0.42],
  [0.38, -0.06, 1.28, 0.42],
  [0.05, 0.38, 1.24, 0.42],
  [-0.06, -0.38, 1.2, 0.42],
  [0.02, 0.02, 1.78, 0.38],
  [-0.24, -0.22, 1.6, 0.34],
  [0.27, 0.22, 1.62, 0.34],
  [0.32, -0.32, 1.06, 0.27],
  [-0.34, 0.33, 1.05, 0.27],
];
/** How flat those are, top to bottom. */
export const PUFF_SQUASH = 0.88;
/** A pine's skirts of needles: how many, and for the one `u` of the way up, its reach, foot and rise. */
export const PINE_TIERS = 7;
export const pineTier = (u: number) => ({
  r: 0.56 * (1 - u) ** 0.85 + 0.09,
  z: 0.3 + 1.52 * u,
  rise: 0.52 - 0.18 * u,
});
/** Where a palm's trunk leans to at its top, in tree sizes. */
export const PALM_TOP = [0.2, 0.05, 1.86] as const;

/** Which way each tree is turned, in order: as it's drawn, and so as it's hit. */
export function treeTurns(h: Pick<GolfHole, "seed" | "trees">): { shade: number; turn: number }[] {
  const rng = mulberry32(h.seed);
  return h.trees.map(() => ({ shade: rng(), turn: rng() * 6.28 }));
}

/**
 * Whether something `r` across its middle is in a tree's leaves or against its trunk: the shapes
 * drawn, not a cylinder round them (from kit 4). `x`, `y` and `z` are from the foot of the tree.
 */
function touches(
  t: Tree,
  turn: number,
  reef: boolean,
  x: number,
  y: number,
  z: number,
  r: number,
): "trunk" | "canopy" | null {
  const s = t.s;
  const c = Math.cos(turn);
  const n = Math.sin(turn);
  const [u, v, w, q] = [(x * c + y * n) / s, (y * c - x * n) / s, z / s, r / s];
  const out = Math.hypot(u, v);
  if (w < -0.1) return null;
  if (reef) return w < 1.95 && out < 0.16 + 0.12 * w + q ? "canopy" : null;
  if (t.kind === "palm") {
    const [px, py, top] = PALM_TOP;
    const k = Math.min(1, Math.max(0, w / top)) ** 2;
    if (w < top && Math.hypot(u - px * k, v - py * k) < 0.06 + q) return "trunk";
    // The fronds arch up and over from its top, thinning towards their tips.
    const d = Math.hypot(u - px, v - py);
    return d < 0.74 + q &&
      Math.abs(w - (top + 0.12 + 0.12 * d - 0.95 * d * d)) < 0.2 * (1 - d / 1.1) + q
      ? "canopy"
      : null;
  }
  if (t.kind === "pine") {
    if (w < 1.9 && out < 0.07 * (1 - w / 2.2) + q) return "trunk";
    for (let k = 0; k < PINE_TIERS; k++) {
      const { r: reach, z: foot, rise } = pineTier(k / (PINE_TIERS - 1));
      // (Its edge is ragged: a little in from the points.)
      if (w > foot - 0.05 - q && out < reach * 0.92 * Math.min(1, (foot + rise - w) / rise) + q)
        return "canopy";
    }
    return null;
  }
  if (w < 1.25 && out < 0.08 + q) return "trunk";
  for (const [px, py, pz, pr] of PUFFS)
    if ((u - px) ** 2 + (v - py) ** 2 + ((w - pz) / PUFF_SQUASH) ** 2 < (pr + q) ** 2)
      return "canopy";
  return null;
}

export interface TreeHit {
  tree: Tree;
  kind: "canopy" | "trunk";
  /** Outward normal from the trunk. */
  nx: number;
  ny: number;
}

const GRID = 16;
type Standing = { t: Tree; turn: number };
const grids = new WeakMap<GolfHole, Map<number, Standing[]>>();
const cellKey = (i: number, j: number) => (i + 2048) * 4096 + (j + 2048);

function treeGrid(h: GolfHole): Map<number, Standing[]> {
  const hit = grids.get(h);
  if (hit) return hit;
  const m = new Map<number, Standing[]>();
  const turns = treeTurns(h);
  for (const [k, t] of h.trees.entries()) {
    const one = { t, turn: turns[k].turn };
    // (A palm's fronds reach furthest, from the top of a trunk that leans.)
    const reach = Math.max(treeShape(t).canopy, t.s) + 0.5;
    for (let i = Math.floor((t.x - reach) / GRID); i <= Math.floor((t.x + reach) / GRID); i++)
      for (let j = Math.floor((t.y - reach) / GRID); j <= Math.floor((t.y + reach) / GRID); j++) {
        const key = cellKey(i, j);
        const list = m.get(key);
        if (list) list.push(one);
        else m.set(key, [one]);
      }
  }
  grids.set(h, m);
  return m;
}

/** What a body of radius r at (x, y, z) hits among the trees, if anything. */
export function treeAt(h: GolfHole, x: number, y: number, z: number, r: number): TreeHit | null {
  const list = treeGrid(h).get(cellKey(Math.floor(x / GRID), Math.floor(y / GRID)));
  if (!list) return null;
  const real = (h.kit ?? 0) >= 4;
  for (const { t, turn } of list) {
    const dx = x - t.x;
    const dy = y - t.y;
    const d = Math.hypot(dx, dy);
    const sh = treeShape(t);
    const nx = d > 1e-6 ? dx / d : 1;
    const ny = d > 1e-6 ? dy / d : 0;
    const zt = z - (t.z ?? 0);
    if (real) {
      const kind = d < t.s + r ? touches(t, turn, h.theme === "reef", dx, dy, zt, r) : null;
      if (kind) return { tree: t, kind, nx, ny };
      continue;
    }
    if (zt < sh.top && d < sh.trunk + r) return { tree: t, kind: "trunk", nx, ny };
    if (zt > sh.low && zt < sh.top && d < sh.canopy) return { tree: t, kind: "canopy", nx, ny };
  }
  return null;
}

// ── the arch ──────────────────────────────────────────────────────────────

/**
 * An arch's outline at an angle up from the ground on its left (seen going through it): how far
 * out its opening is, how far its top or side is, how thick it is there and how far it's bowed
 * along the way through. Shots and the mesh both use this, so what's seen is what's hit.
 */
export function archAt(a: Arch, angle: number) {
  const t = clamp(angle, 0, Math.PI);
  const c = Math.cos(t) * a.stout;
  const s = Math.sin(t);
  // One leg is a broad buttress sloping to the ground, the other slim and steep.
  const k = smooth((c + 1) / 2);
  const half = a.half * lerp(0.8, 1.28, k);
  const square = lerp(3.4, 1.75, k);
  const lumps = (n: number, by: number) => Math.sin(n * t + a.worn * (n + by));
  const out =
    (1 / ((Math.abs(c) / half) ** square + (s / a.top) ** square) ** (1 / square)) *
    (1 + 0.075 * lumps(3, 0) + 0.05 * lumps(5, 1) + 0.03 * lumps(9, 2));
  // The opening leans off the middle, higher at one shoulder.
  const gap = a.gap * lerp(1.18, 0.88, k);
  const open =
    (1 / Math.hypot(c / gap, s / a.high)) *
    (1 - 0.13 * s * c + 0.045 * lumps(4, 3) + 0.03 * lumps(7, 4));
  return {
    open,
    out: Math.max(out, open + 2.2),
    thick: a.thick * (0.72 + 0.5 * (1 - s) * lerp(0.6, 1.5, k) + 0.1 * lumps(3, 5)),
    bow: a.thick * (0.2 * s * Math.sin(a.worn * 3) + 0.08 * lumps(2, 6)),
  };
}

/** A point in an arch's own frame: along the way through, to its left, and up. */
function archFrame(a: Arch, x: number, y: number, z: number): [number, number, number] {
  const c = Math.cos(a.rot);
  const s = Math.sin(a.rot);
  return [(x - a.x) * c + (y - a.y) * s, -(x - a.x) * s + (y - a.y) * c, Math.max(0, z - a.z)];
}

/** Whether a point is in an arch's rock, or within `r` of it (about). */
export function inArch(a: Arch, x: number, y: number, z: number, r = 0): boolean {
  const [v, u, up] = archFrame(a, x, y, z);
  if (Math.abs(v) > a.thick * 1.6 + r || Math.abs(u) > a.half * 1.6 + r || up > a.top * 1.4 + r)
    return false;
  const at = archAt(a, Math.atan2(up, u));
  if (Math.abs(v - at.bow) > at.thick / 2 + r) return false;
  const d = Math.hypot(u, up);
  return d > at.open - r && d < at.out + r;
}

/** Which way a point just outside an arch was pushed off it: out of the face it's nearest. */
export function archNormal(a: Arch, x: number, y: number, z: number): [number, number, number] {
  const c = Math.cos(a.rot);
  const s = Math.sin(a.rot);
  const [v, u, up] = archFrame(a, x, y, z);
  const at = archAt(a, Math.atan2(up, u));
  const side = v < at.bow ? -1 : 1;
  const d = Math.hypot(u, up);
  if (Math.abs(v - at.bow) >= at.thick / 2 && d > at.open && d < at.out)
    return [c * side, s * side, 0];
  // Straight off the outline there: into the opening, or away from the outside.
  const inside = d < (at.open + at.out) / 2;
  const past = (du: number, dz: number) => {
    const [p, q] = [u + du, Math.max(0, up + dz)];
    const o = archAt(a, Math.atan2(q, p));
    return inside ? o.open - Math.hypot(p, q) : Math.hypot(p, q) - o.out;
  };
  const e = 0.05;
  const nu = past(e, 0) - past(-e, 0);
  const nz = up < e ? 0 : past(0, e) - past(0, -e);
  const l = Math.hypot(nu, nz) || 1;
  return [(-s * nu) / l, (c * nu) / l, nz / l];
}

/** Something of solid rock that shots bounce off: an arch, or a rock of another shape. */
export type Solid = { arch: Arch; rock?: undefined } | { rock: Rock; arch?: undefined };

/** The rock a point is in, or within `r` of. */
export function solidAt(
  h: Pick<GolfHole, "arches" | "rocks">,
  x: number,
  y: number,
  z: number,
  r = 0,
): Solid | undefined {
  const arch = h.arches?.find((a) => inArch(a, x, y, z, r));
  if (arch) return { arch };
  const rock = h.rocks?.find((o) => inRock(o, x, y, z, r));
  return rock && { rock };
}

/** Which way a point just outside it was pushed off it. */
export const solidNormal = (s: Solid, x: number, y: number, z: number) =>
  s.arch ? archNormal(s.arch, x, y, z) : rockNormal(s.rock, x, y, z);

/** The way down off its top for something there, going (vx, vy): on over an arch or a slab, out from the middle of the rest. */
export function wayOff(s: Solid, x: number, y: number, vx: number, vy: number): Vec2 {
  const { rot } = s.arch ?? s.rock;
  if (s.arch || s.rock.kind === "slab") {
    const on = vx * Math.cos(rot) + vy * Math.sin(rot) < 0 ? -1 : 1;
    return { x: Math.cos(rot) * on, y: Math.sin(rot) * on };
  }
  const d = Math.hypot(x - s.rock.x, y - s.rock.y);
  const v = Math.hypot(vx, vy);
  if (d < 0.3) return v > 1e-3 ? { x: vx / v, y: vy / v } : { x: Math.cos(rot), y: Math.sin(rot) };
  return { x: (x - s.rock.x) / d, y: (y - s.rock.y) / d };
}

/** And those with other rocks standing about, up to a few, beside the fairway or on it. */
const ROCK_GUESTS: HoleFeature[] = [
  "classic",
  "valley",
  "plateau",
  "punchbowl",
  "highTee",
  "links",
  "sBend",
  "elbow",
  "switchback",
  "splitFairway",
  "lakeDogleg",
  "snakeRiver",
  "rockArch",
];

/** A rock of a kind at a spot, about facing back down the hole there. */
function makeRock(rng: Rng, kind: RockKind, p: Vec2, way: number): Rock {
  const size = () => {
    if (kind === "boulder") {
      const a = 3 + rng() * 3;
      return { a, b: a * (0.75 + rng() * 0.45), high: a * (0.85 + rng() * 0.35) };
    }
    if (kind === "spire") {
      const a = 2.4 + rng() * 1.3;
      return { a, b: a * (0.85 + rng() * 0.4), high: 11 + rng() * 7 };
    }
    if (kind === "slab")
      return { a: 1.5 + rng() * 0.8, b: 5.5 + rng() * 3.5, high: 4.5 + rng() * 3 };
    const a = 3 + rng() * 1.3;
    return { a, b: a * (0.85 + rng() * 0.3), high: 7.5 + rng() * 3.5 };
  };
  const rot = kind === "slab" ? way + (rng() - 0.5) * 0.7 : rng() * Math.PI * 2;
  return { kind, x: p.x, y: p.y, rot, ...size(), z: 0, worn: rng() * 6 };
}

/** Ordinary kinds of hole that can also have an arch or two standing on them (from `MORE_KINDS_EPOCH`). */
const ARCH_GUESTS: HoleFeature[] = [
  "classic",
  "plateau",
  "punchbowl",
  "highTee",
  "links",
  "sBend",
  "elbow",
  "switchback",
  "snakeRiver",
];
/** And those a winding river can run through instead of their usual water. */
const RIVER_GUESTS: HoleFeature[] = ["classic", "plateau", "punchbowl", "highTee", "rockArch"];

// ── generation ────────────────────────────────────────────────────────────

export interface HoleOptions {
  level: number;
  look?: DayLook;
  /** 3, 4 or 5 (5 if not given). */
  par?: number;
  feature?: HoleFeature;
  /** Whether arches, other rocks and winding rivers can turn up on other kinds of hole too, and more than one arch. */
  mixed?: boolean;
  /** 2: bends, greens and hazards of every shape (days from `COURSE_EPOCH`). Else the plainer layouts. */
  layout?: number;
}

/** Hole lengths by par: Monday's the short end, Sunday's the long end, plus up to `spread`. */
const LENGTHS: Record<number, { min: number; max: number; spread: number }> = {
  3: { min: 140, max: 165, spread: 35 },
  4: { min: 300, max: 340, spread: 55 },
  5: { min: 470, max: 505, spread: 50 },
};

export function generateHole(
  seed: number,
  { level, look: day, par: parIn, feature: featureIn, layout, mixed }: HoleOptions,
): GolfHole {
  const rng = mulberry32(seed);
  for (let k = 0; k < 4; k++) rng();
  const look0 = pickLook(rng, level, day);
  const lv = level / 6;
  const par = parIn === 3 || parIn === 4 ? parIn : 5;
  const feature: HoleFeature =
    featureIn && FEATURES[featureIn].pars.includes(par) ? featureIn : "classic";
  // A volcano is played in its own park, whatever the day's would have been.
  const special = FEATURES[feature].theme;
  const look =
    special && look0.theme !== special
      ? { ...look0, theme: special, weather: pickWeather(special, 0.5) }
      : look0;
  const is = (...fs: HoleFeature[]) => fs.includes(feature);
  /** Signature holes keep the shapes of the real ones, and decks run straight. */
  const free = layout === 2 && !FEATURES[feature].signature;
  const winding = free && !is("skyIslands", "rooftops");
  // What else turns up on this one, drawn apart so the rest of the hole is as it would have been.
  const extra = mulberry32(seed ^ 0x2f6e2b1d);
  const [riverRoll, archRoll, moreRoll] = [extra(), extra(), extra()];
  const guestRiver = !!mixed && par >= 4 && RIVER_GUESTS.includes(feature) && riverRoll < 0.2;
  /** Arches beyond a Rock Arch hole's first. */
  const moreArches = !mixed
    ? 0
    : is("rockArch")
      ? moreRoll < 0.35
        ? 0
        : par === 3 || guestRiver || moreRoll < 0.75
          ? 1
          : 2
      : ARCH_GUESTS.includes(feature) && archRoll < 0.22
        ? par === 5 && moreRoll < 0.4
          ? 2
          : 1
        : 0;

  // Length and shape: short and straight early in the week, long with doglegs later.
  const L = LENGTHS[par];
  // On the Moon everything goes twice as far, so the hole is too.
  const own = FEATURES[feature].length;
  const length = own
    ? Math.round(lerp(own[0], own[1], rng()))
    : Math.round(
        (lerp(L.min, L.max, lv) + rng() * L.spread) *
          (is("moon") ? MOON_LENGTH : is("underwater") ? UNDERWATER_LENGTH : 1) *
          // (Measured the long way round; the short cut is a good fifth less.)
          (is("crossroads") ? (par === 4 ? 1.18 : 1.05) : 1) *
          (free ? lerp(0.93, 1.08, rng()) : 1),
      );
  const laid = winding
    ? route(rng, feature, par, lv, length, (l, R) => roundCorners(l, R, 0.1))
    : null;
  let doglegs = 0;
  if (is("sBend")) doglegs = 2;
  else if (is("lakeDogleg", "roadHole")) doglegs = 1;
  else if (par === 4 && !is("island", "lakeCarry", "chute", "churchPews"))
    doglegs = level >= 1 && rng() < 0.3 + lv * 0.5 ? 1 : 0;
  else if (par === 5 && !is("lakeCarry", "chute"))
    doglegs = level >= 2 && rng() < 0.35 + lv * 0.55 ? (level >= 5 && rng() < 0.45 ? 2 : 1) : 0;
  const line: Vec2[] = laid ? laid.line : [{ x: 0, y: 0 }];
  let heading = laid ? laid.endHeading : Math.PI / 2;
  if (laid) {
    // Its line is made already.
  } else if (doglegs === 0) {
    heading += (rng() - 0.5) * 0.12;
    line.push({ x: Math.cos(heading) * length, y: Math.sin(heading) * length });
  } else {
    // Corners where a long first shot would come down.
    const at =
      doglegs === 2
        ? [0.4 + rng() * 0.06, 0.68 + rng() * 0.06]
        : par === 4
          ? [0.56 + rng() * 0.1]
          : [0.5 + rng() * 0.12];
    let s0 = 0;
    let p = line[0];
    // The Road Hole bends right, round the old sheds.
    let side = is("roadHole") ? -1 : rng() < 0.5 ? -1 : 1;
    for (const f of at) {
      const seg = f * length - s0;
      p = { x: p.x + Math.cos(heading) * seg, y: p.y + Math.sin(heading) * seg };
      line.push(p);
      s0 = f * length;
      const turn = is("lakeDogleg")
        ? 0.6 + rng() * 0.25
        : is("roadHole")
          ? 0.4 + rng() * 0.1
          : is("sBend")
            ? 0.42 + rng() * 0.12
            : 0.32 + rng() * (0.18 + lv * 0.2);
      heading += side * turn;
      if (is("sBend") || (doglegs === 2 && rng() < 0.6)) side = -side;
    }
    const seg = length - s0;
    line.push({ x: p.x + Math.cos(heading) * seg, y: p.y + Math.sin(heading) * seg });
  }
  const pin0 = line[line.length - 1];
  const endHeading = heading;
  // Dogleg corners as they were laid out (the line itself is rounded below).
  const corners =
    laid?.corners ?? line.slice(1, -1).map((c, i) => ({ c, prev: line[i], next: line[i + 2] }));
  const rounded = laid ? line : roundCorners(line, 150);

  let fairwayHalf = lerp(22, 13, lv) + rng() * 3;
  if (is("chute")) fairwayHalf *= 0.8;
  if (is("links")) fairwayHalf *= 1.15;
  // Longer shots stray further: the Moon's hole is wider to match.
  if (is("moon")) fairwayHalf *= 1.3;
  // Room for woods between two ways round, a lake inside a curve, or a ramp up a hill.
  if (is("crossroads", "theDare")) fairwayHalf = Math.min(fairwayHalf, 14);
  if (is("spiralHill")) fairwayHalf = RAMP_HALF;
  const walled = is("canyon", "volcano");
  let corridor = is("chute")
    ? fairwayHalf + 13 + rng() * 4
    : walled
      ? fairwayHalf + 15 + rng() * 6
      : (fairwayHalf + lerp(38, 22, lv) + rng() * 6) * (is("moon") ? 1.35 : 1);

  // The green: an ellipse round the end of the line, smaller later in the week.
  const gr0 = (lerp(17, 10.5, lv) + rng() * 2.5 + (is("island") ? 3 : 0)) * (is("moon") ? 1.3 : 1);
  // A postage stamp of a green; the Golden Bell's and the Road Hole's wide and shallow.
  const gr = is("postageStamp") ? 7.5 : gr0;
  const shallow = is("goldenBell", "roadHole");
  const green: Green = {
    x: pin0.x,
    y: pin0.y,
    rx: shallow ? 15 + rng() * 2 : gr * (0.85 + rng() * 0.3),
    ry: shallow ? 6.5 + rng() * 1 : gr * (0.7 + rng() * 0.25),
    rot: shallow
      ? endHeading + Math.PI / 2 + (rng() - 0.5) * 0.3
      : endHeading + (rng() - 0.5) * 0.8,
    tiltDir: rng() * Math.PI * 2,
    grade: lerp(0.008, 0.02, lv) + rng() * 0.008,
    tier: null,
    bumps: [],
  };
  if (free) {
    Object.assign(green, greenOutline(rng, feature, gr, endHeading));
    if (is("redan")) {
      // It falls away to the back, along its length.
      green.tiltDir = green.rot;
      green.grade = 0.022 + rng() * 0.008;
    }
    if (is("biarritz")) {
      green.grade = 0.004 + rng() * 0.004;
      green.swale = { dir: endHeading, at: (rng() - 0.5) * 5, w: 7.5, deep: 0.75 + rng() * 0.25 };
    }
  }
  const plainGreen = is("biarritz", "redan", "spiralHill");
  if (!plainGreen && level >= 1 && rng() < 0.3 + lv * 0.5) {
    green.tier = {
      dir: endHeading + (rng() < 0.7 ? 0 : ((rng() < 0.5 ? -1 : 1) * Math.PI) / 2),
      at: (rng() - 0.5) * gr * 0.5,
      rise: (rng() < 0.5 ? -1 : 1) * (0.22 + rng() * 0.2 + lv * 0.12),
    };
  }
  const nb = Math.floor(rng() * (1 + level * 0.5));
  for (let k = 0; k < nb; k++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * gr * 0.6;
    green.bumps.push({
      x: green.x + Math.cos(a) * r,
      y: green.y + Math.sin(a) * r,
      r: 3 + rng() * 3,
      h: (rng() < 0.65 ? 1 : -1) * (0.08 + rng() * 0.12),
    });
  }
  // The pin sits off the middle, somewhere that isn't on a slope's lip.
  let pin = pin0;
  for (let k = 0; k < 20; k++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * 0.55;
    const u = Math.cos(a) * r * green.rx;
    const v = Math.sin(a) * r * green.ry;
    const cand = green.shape
      ? patchEdge(green, a, 0, r * 1.35)
      : {
          x: green.x + u * Math.cos(green.rot) - v * Math.sin(green.rot),
          y: green.y + u * Math.sin(green.rot) + v * Math.cos(green.rot),
        };
    const flatEnough = () => {
      const e = 0.4;
      const z = (px: number, py: number) => greenRaw(green, px, py);
      const gx = (z(cand.x + e, cand.y) - z(cand.x - e, cand.y)) / (2 * e);
      const gy = (z(cand.x, cand.y + e) - z(cand.x, cand.y - e)) / (2 * e);
      return Math.hypot(gx, gy) < 0.035;
    };
    if (flatEnough()) {
      pin = cand;
      break;
    }
  }

  const hole: GolfHole = {
    seed,
    level,
    par,
    feature,
    tee: { x: 0, y: 0 },
    pin,
    line: [...rounded.slice(0, -1), pin],
    length: 0,
    // A par 3 is rough until the approach; longer holes are mown from not far off the tee.
    fairwayFrom: par === 3 ? length * 0.55 : lerp(18, 45, lv) + rng() * 10,
    fairwayHalf,
    wobble: rng() * Math.PI * 2,
    corridor,
    green,
    terrain: {
      hills: [],
      tiltX: 0,
      tiltY: 0,
      bank: 0,
      zTee: 0,
      zGreen: 0,
      valley: 0,
      greenFlat: 0,
      forms: [],
      wall: 0,
    },
    sand: [],
    water: [],
    liquid: is("volcano")
      ? "lava"
      : is("underwater")
        ? "trench"
        : is("skyIslands")
          ? "sky"
          : is("rooftops")
            ? "street"
            : is("glacier")
              ? "crevasse"
              : "water",
    sea: null,
    trees: [],
    decor: [],
    theme: look.theme,
    weather: look.weather,
    // The trees either side of a chute shelter it from most of the wind; the
    // Moon has no air to blow.
    wind: is("chute")
      ? { ...look.wind, speed: Math.min(look.wind.speed, 3) }
      : is("moon")
        ? { ...look.wind, speed: 0 }
        : look.wind,
  };
  if (is("moon")) hole.gravity = MOON_GRAVITY;
  if (is("glacier")) hole.ice = true;
  if (is("underwater")) hole.murk = UNDERWATER_MURK;
  hole.length = alongLine(hole, pin.x, pin.y).s;
  const scale = hole.length / 500;
  if (winding && !is("dunes"))
    hole.fairway = fairwayShape(
      rng,
      feature,
      hole.length,
      hole.length - Math.max(green.rx, green.ry),
    );

  if (is("crossroads")) {
    // The short cut: a narrow ride straight through the woods inside the curve.
    const a = pointAlong(hole, hole.length * 0.1).p;
    const b = pointAlong(hole, hole.length * 0.9).p;
    hole.trails = [{ a, b, half: lerp(8.5, 6, lv) + rng() }];
    const off = Math.max(
      ...[0.3, 0.4, 0.5, 0.6, 0.7].map((t) =>
        Math.abs(alongLine(hole, lerp(a.x, b.x, t), lerp(a.y, b.y, t)).d),
      ),
    );
    corridor = hole.corridor = Math.max(corridor, off + 26);
  }
  if (is("spiralHill")) {
    hole.wound = true;
    corridor = hole.corridor = 46;
    // Wide up to the foot of the hill; the ramp is the line's own fairway.
    const foot = pointAlong(hole, SPIRAL.foot - 14).p;
    hole.trails = [{ a: { x: 0, y: hole.fairwayFrom + 14 }, b: foot, half: lerp(17, 13, lv) }];
    // (The ramp's own starts well inside that, not poking out of its end.)
    hole.fairwayFrom += 40;
    hole.fairway = { sway: 0, wave: 40, slow: 0.05, fast: 0.03 };
  }
  if (is("treetopTee")) {
    // Nothing mown till the clearing.
    hole.fairwayFrom = hole.length + 1;
    const at = { x: green.x, y: green.y };
    const out = Math.max(green.rx, green.ry) + 8;
    hole.trails = [{ a: pointAlong(hole, hole.length - 14).p, b: at, half: out }];
  }

  const clearOfTeeAndGreen = (x: number, y: number, r: number) =>
    Math.hypot(x - hole.tee.x, y - hole.tee.y) > r + 12 && patchRadius(green, x, y, r + 3) > 1;
  const sideOffset = (s: number, d: number): Vec2 => {
    const { p, a } = pointAlong(hole, s);
    return { x: p.x - Math.sin(a) * d, y: p.y + Math.cos(a) * d };
  };
  const greenFront = alongLine(hole, green.x, green.y).s - Math.max(green.rx, green.ry) - FRINGE;
  // Water across the hole runs out past the boundary, or in a canyon, to the walls' feet.
  const across = walled ? corridor - 1 : corridor + 8;
  /** A pond kept clear of a canyon's walls. */
  const clearOfWalls = (w: Patch) =>
    !walled ||
    Array.from({ length: 16 }, (_, k) => (k / 16) * Math.PI * 2).every((t) => {
      const { x, y } = patchEdge(w, t);
      return Math.abs(alongLine(hole, x, y).d) < corridor - 2;
    });

  // Water. The feature's own first, then the usual: a pond off to one side
  // early in the week; later a creek across the fairway, or a pond by the green.
  let isle: Patch | null = null;
  if (is("island")) {
    const rim = FRINGE + 2.5;
    isle = { x: green.x, y: green.y, rx: green.rx + rim, ry: green.ry + rim, rot: green.rot };
    let wide = 0;
    if (green.shape) {
      isle.shape = green.shape;
      // Water all round whatever shape it is.
      for (let k = 0; k < 24; k++) {
        const c = patchEdge(isle, (k / 24) * Math.PI * 2);
        wide = Math.max(wide, Math.hypot(c.x - green.x, c.y - green.y));
      }
    }
    hole.water.push({
      x: green.x,
      y: green.y,
      rx: (wide || isle.rx) + 11 + rng() * 6,
      ry: (wide || isle.ry) + 10 + rng() * 6,
      rot: green.rot,
      isle,
    });
  } else if (laid?.sweep && is("cape", "horseshoe", "theDare")) {
    // A lake filling the inside of the curve: the more of it a shot dares to
    // carry, the shorter the hole.
    const { side, radius, centre } = laid.sweep;
    const gap = fairwayHalf + 3;
    if (is("horseshoe", "theDare")) {
      const r = radius - gap - 4;
      hole.water.push({
        ...centre,
        rx: r,
        ry: r * 0.94,
        rot: endHeading,
        bank: 16,
        shape: { bend: 0, amp: 0.025, n: 3, ph: rng() * 6 },
      });
    } else {
      const s = hole.length * (0.5 + (rng() - 0.5) * 0.06);
      const rx = hole.length * (0.27 + rng() * 0.05);
      const ry = 34 + rng() * 14;
      const bend = (side * rx * rx) / (2 * radius * ry);
      // (Its middle line passes 0.4 of the bend off its centre.)
      const c = sideOffset(s, side * (gap + ry + 0.4 * Math.abs(bend) * ry));
      hole.water.push({
        x: c.x,
        y: c.y,
        rx,
        ry,
        rot: pointAlong(hole, s).a,
        bank: 12,
        shape: { bend, amp: 0.03, n: 3, ph: rng() * 6 },
      });
    }
  } else if (is("snakeRiver") || guestRiver) {
    // In at one side, over to the far edge of the fairway, back again, and out at the other: up one
    // edge there's one crossing, up the middle three.
    const side = rng() < 0.5 ? -1 : 1;
    const leg = clamp(hole.length * (0.125 + rng() * 0.02), 42, 66);
    // (On a par 4 a good drive clears it all.)
    // (And past the arch, where there's one near the tee.)
    const first =
      hole.length *
      (is("rockArch")
        ? lerp(0.42, 0.47, rng())
        : par === 4
          ? lerp(0.17, 0.21, rng())
          : lerp(0.27, 0.34, rng()));
    // Round each bend it runs up the edge of the fairway a way before it swings back.
    const wide = () => (fairwayHalf + 3) * (1.08 + rng() * 0.22);
    const [a, b] = [wide(), wide()];
    const off = () => (rng() - 0.5) * 0.16;
    const marks: [number, number][] = [
      [-corridor - 60, -0.5 + off()],
      [-corridor - 25, -0.1 + off()],
      [-corridor * 0.5, 0.2 + off()],
      [a, 0.12 + off()],
      [a * 1.05, 0.92 + off()],
      [-b, 1.08 + off()],
      [-b * 1.05, 1.9 + off()],
      [corridor * 0.5, 1.86 + off()],
      [corridor + 25, 2.3 + off()],
      [corridor + 60, 2.7 + off()],
    ];
    hole.water.push(
      river(
        marks.map(([d, k]) => sideOffset(first + leg * k, side * d)),
        4.6 + rng(),
        rng,
      ),
    );
  } else if (is("treetopTee", "spiralHill")) {
    // Dry: the woods, or the climb, are enough.
  } else if (is("steppingStones")) {
    // A creek through every break in the fairway.
    for (const [a, b] of hole.fairway?.gaps ?? []) {
      const at = pointAlong(hole, (a + b) / 2);
      hole.water.push({
        x: at.p.x,
        y: at.p.y,
        rx: across,
        ry: 5 + rng() * 4,
        rot: at.a + Math.PI / 2 + (rng() - 0.5) * 0.3,
      });
    }
  } else if (is("splitFairway")) {
    // Water in the middle of the island, or sand and trees (below).
    const c = hole.fairway?.split;
    if (c && rng() < 0.5) {
      const at = pointAlong(hole, (c.from + c.to) / 2);
      hole.water.push({
        x: at.p.x,
        y: at.p.y,
        rx: ((c.to - c.from) / 2) * 0.62,
        ry: c.half * 0.62,
        rot: at.a,
      });
    }
  } else if (is("goldenBell")) {
    // Rae's Creek: a narrow creek right across, just short of the green.
    const s = greenFront - 9 - rng() * 3;
    const { p, a } = pointAlong(hole, s);
    hole.water.push({ x: p.x, y: p.y, rx: corridor + 8, ry: 3.5 + rng(), rot: a + Math.PI / 2 });
  } else if (is("lakeCarry", "cliffCarry")) {
    const cliff = is("cliffCarry");
    const s0 = cliff
      ? 30 + rng() * 8
      : Math.max(35, greenFront - (par === 3 ? 95 : 70) - rng() * 15);
    const s1 = greenFront - (cliff ? 3 : 5) - rng() * (cliff ? 3 : 6);
    const { p, a } = pointAlong(hole, (s0 + s1) / 2);
    hole.water.push({
      x: p.x,
      y: p.y,
      rx: corridor + 6,
      ry: (s1 - s0) / 2,
      rot: a + Math.PI / 2,
      ...(free && { shape: { bend: (rng() - 0.5) * 0.3, amp: 0.05, n: 5, ph: rng() * 6 } }),
    });
  } else if (is("coast", "causeway")) {
    // The sea (or a big lake) all along one side, closing in round the green;
    // or on both sides, the hole running out along a spit of land.
    const side = is("causeway") ? 0 : rng() < 0.5 ? -1 : 1;
    hole.sea = {
      side,
      at: is("causeway")
        ? fairwayHalf * 0.6 + BLUFF + 3 + rng() * 5
        : Math.min(corridor - 2, fairwayHalf * 0.7 + BLUFF + 4 + rng() * 10),
      greenS: alongLine(hole, green.x, green.y).s,
      greenAt: Math.max(green.rx, green.ry) + FRINGE + BLUFF + 3 + rng() * 4,
      wobble: rng() * Math.PI * 2,
      z: 0,
    };
  } else if (is("volcano")) {
    // A lava flow across the hole, and a pool bubbling beside the fairway.
    const s = lerp(0.42, 0.62, rng()) * hole.length;
    const { p, a } = pointAlong(hole, s);
    hole.water.push({
      x: p.x,
      y: p.y,
      rx: across,
      ry: 6 + rng() * 6,
      rot: a + Math.PI / 2 + (rng() - 0.5) * 0.4,
    });
    const sp = lerp(0.2, 0.85, rng()) * hole.length;
    const c = sideOffset(sp, (rng() < 0.5 ? -1 : 1) * (fairwayHalf + 4 + rng() * 6));
    const pool: Patch = {
      x: c.x,
      y: c.y,
      rx: 10 + rng() * 8,
      ry: 6 + rng() * 5,
      rot: rng() * Math.PI,
    };
    if (
      clearOfTeeAndGreen(pool.x, pool.y, Math.max(pool.rx, pool.ry)) &&
      clearOfWalls(pool) &&
      Math.abs(sp - s) > pool.rx + 20
    )
      hole.water.push(pool);
  } else if (is("glacier")) {
    // Crevasses: long, narrow cracks across the ice, one right across the
    // hole where a drive comes down and others part of the way.
    const n = 2;
    for (let k = 0; k < n; k++) {
      const s = lerp(0.3, 0.75, (k + 0.2 + rng() * 0.6) / n) * hole.length;
      const { p, a } = pointAlong(hole, s);
      const full = k === 1;
      const off = full ? 0 : (rng() < 0.5 ? -1 : 1) * fairwayHalf * (0.5 + rng() * 0.4);
      const c = sideOffset(s, off);
      const crack: Patch = {
        x: full ? p.x : c.x,
        y: full ? p.y : c.y,
        rx: full ? across : fairwayHalf * (0.7 + rng() * 0.4),
        ry: 1.8 + rng() * 1.4,
        rot: a + Math.PI / 2 + (rng() - 0.5) * 0.5,
      };
      if (clearOfTeeAndGreen(crack.x, crack.y, 8)) hole.water.push(crack);
    }
  } else if (
    is("skyIslands", "rooftops", "moon", "dunes", "postageStamp", "roadHole", "churchPews")
  ) {
    // No ponds: the drops, the dust or the sand are the trouble here (an
    // oasis gets its pool below).
  } else if (is("lakeDogleg") && corners.length) {
    const { c: corner, prev, next } = corners[0];
    const a0 = Math.atan2(corner.y - prev.y, corner.x - prev.x);
    const a1 = Math.atan2(next.y - corner.y, next.x - corner.x);
    const inside = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0)) > 0 ? 1 : -1;
    const sc = alongLine(hole, corner.x, corner.y).s;
    if (free) {
      // Tucked right into the corner, following it round.
      const ry = 17 + rng() * 6;
      const m = sideOffset(sc, inside * (fairwayHalf + 5 + ry));
      hole.water.push({
        x: m.x,
        y: m.y,
        rx: 34 + rng() * 12,
        ry,
        rot: (a0 + a1) / 2,
        shape: { bend: -inside * 0.5, amp: 0.08, n: 3, ph: rng() * 6 },
      });
    }
    const c = sideOffset(sc - 10, inside * (fairwayHalf + 24 + rng() * 8));
    if (!free)
      hole.water.push({
        x: c.x,
        y: c.y,
        rx: 34 + rng() * 12,
        ry: 22 + rng() * 8,
        rot: (a0 + a1) / 2 + Math.PI / 2,
      });
  } else {
    const waterRoll = rng();
    if (par >= 4 && level >= 3 && !(free && is("elbow")) && waterRoll < 0.3 + lv * 0.45) {
      const s = lerp(0.52, 0.72, rng()) * hole.length;
      const { p, a } = pointAlong(hole, s);
      hole.water.push({
        x: p.x,
        y: p.y,
        rx: across,
        ry: 5 + rng() * 5,
        rot: a + Math.PI / 2 + (rng() - 0.5) * 0.35,
      });
    } else if (level >= 1 && waterRoll < 0.75 && !is("chute")) {
      const s = lerp(0.35, 0.8, rng()) * hole.length;
      const side = rng() < 0.5 ? -1 : 1;
      const c = sideOffset(s, side * (fairwayHalf + 6 + rng() * 10));
      const w: Patch = {
        x: c.x,
        y: c.y,
        rx: (14 + rng() * 14) * Math.min(1, scale + 0.3),
        ry: 8 + rng() * 8,
        rot: rng() * Math.PI,
      };
      if (clearOfTeeAndGreen(w.x, w.y, Math.max(w.rx, w.ry)) && clearOfWalls(w)) hole.water.push(w);
    }
  }
  if (
    level >= 4 &&
    !guestRiver &&
    !is("island", "lakeCarry", "coast", "causeway", ...NO_GREEN_POND) &&
    rng() < 0.25 + lv * 0.3
  ) {
    // A pond tucked against the green.
    const a = endHeading + (rng() < 0.5 ? -1 : 1) * (0.9 + rng() * 0.8);
    const r = Math.max(green.rx, green.ry) + 9;
    const pond: Patch = {
      x: green.x + Math.cos(a) * r,
      y: green.y + Math.sin(a) * r,
      rx: 9 + rng() * 5,
      ry: 6 + rng() * 3,
      rot: a + Math.PI / 2,
    };
    if (free) {
      const c = aroundGreen(hole, a, FRINGE + pond.ry + 1.5);
      pond.x = c.x;
      pond.y = c.y;
    }
    if (clearOfWalls(pond)) hole.water.push(pond);
  }
  if (free)
    // Ponds of every shape (creeks and islands' lakes stay as they are).
    for (const w of hole.water)
      if (!w.isle && !w.shape && w.ry > 4.5 && w.rx < corridor * 0.8) {
        w.rx *= 0.92;
        w.ry *= 0.92;
        w.shape = pondShape(rng);
      }
  if (is("skyIslands", "rooftops")) makeDecks(hole, rng, is("skyIslands"));
  if (is("dunes")) makeOases(hole, rng);
  if (is("rockArch")) {
    // Early enough that every tee shot has it to reckon with.
    const { p, a } = pointAlong(hole, 58 + rng() * 14);
    hole.arches = [makeArch(rng, p, a, lv)];
    hole.water = hole.water.filter((w) => patchRadius(w, p.x, p.y, 26) > 1);
  }
  // More of them further on, off to one side or the other, wherever there's dry ground and room.
  for (let k = 0, tries = 0; k < moreArches && tries < 24; tries++) {
    const s = lerp(55, hole.length - 48, extra());
    const { a } = pointAlong(hole, s);
    const p = sideOffset(s, (extra() - 0.5) * 1.3 * fairwayHalf);
    const next = makeArch(extra, p, a + (extra() - 0.5) * 0.5, lv);
    const clear = next.half * 1.35 + 5;
    if (Math.hypot(p.x - green.x, p.y - green.y) < clear + Math.max(green.rx, green.ry) + 8)
      continue;
    if (hole.water.some((w) => patchRadius(w, p.x, p.y, clear) < 1)) continue;
    if (hole.arches?.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < 75)) continue;
    hole.arches = [...(hole.arches ?? []), next].sort(
      (m, n) => alongLine(hole, m.x, m.y).s - alongLine(hole, n.x, n.y).s,
    );
    k++;
  }
  makeTerrain(hole, mulberry32(seed ^ 0x5bd1e995), free);
  const sea = hole.sea;
  if (sea) {
    // The water lies a little below the lowest land along the top of the bluff.
    hole.sea = null;
    let low = Number.POSITIVE_INFINITY;
    for (let s = -30; s <= hole.length + PAST_PIN + 20; s += 6)
      for (const side of [1, -1] as const) {
        if (!seaOn(sea, side)) continue;
        const c = sideOffset(s, side * (shoreAt({ sea }, s, side) - BLUFF));
        low = Math.min(low, landRaw(hole, c.x, c.y));
      }
    // By the ocean it's cliffs; a lake has a low bank and a beach.
    sea.z = low - (look.theme === "seaside" ? 5 + rng() * 5 : 2.5);
    hole.sea = sea;
  }
  /** Within `grow` of the sea's bluff. */
  const bySea = (x: number, y: number, grow: number) => {
    if (!sea) return false;
    const { s, d } = alongLine(hole, x, y);
    return pastShore(hole, s, d) > -BLUFF - grow;
  };

  // Sand: fairway bunkers where long first shots land, and bunkers round the green.
  const wet = (b: Patch, grow: number) =>
    hole.water.some((w) => patchRadius(w, b.x, b.y, grow) < 1) ||
    bySea(b.x, b.y, Math.max(b.rx, b.ry) + 2) ||
    // A bunker on a deck stays well in from its edge.
    (!!hole.decks &&
      !hole.decks.some((d) => d.play && onDeck(d, b.x, b.y, Math.max(b.rx, b.ry) + 2)));
  // The dunes are all sand already.
  const sandy = !is("dunes", "postageStamp", "goldenBell", "roadHole", "cliffCarry", "churchPews");
  const fb =
    par === 3 || !sandy || is("spiralHill") ? 0 : 1 + Math.floor(rng() * (1 + level * 0.4));
  for (let k = 0; k < fb; k++) {
    const s = (lerp(0.42, 0.68, rng()) + (k ? 0.1 : 0)) * hole.length;
    const side = rng() < 0.5 ? -1 : 1;
    const c = sideOffset(s, side * fairwayHalfAt(hole, s) * (0.45 + rng() * 0.6));
    const b: Patch = {
      x: c.x,
      y: c.y,
      rx: 6 + rng() * 6,
      ry: 3.5 + rng() * 3,
      rot: rng() * Math.PI,
    };
    if (free) {
      b.shape = sandShape(rng);
      b.rx *= 0.9 + rng() * 0.5;
      b.ry *= 1 + rng() * 0.5;
    }
    if (!wet(b, 8)) hole.sand.push(b);
  }
  const split = hole.fairway?.split;
  if (split && !hole.water.some((w) => patchRadius(w, ...mid(hole, split)) < 1)) {
    // Sand down the island a split fairway goes round.
    const n = 2 + Math.floor(rng() * 2);
    for (let k = 0; k < n; k++) {
      const s = lerp(split.from, split.to, 0.22 + (0.56 * (k + 0.5)) / n);
      const { p, a } = pointAlong(hole, s);
      const b: Patch = { ...p, rx: 7 + rng() * 3, ry: 3.5 + rng() * 2, rot: a + rng() - 0.5 };
      b.shape = sandShape(rng);
      if (!wet(b, 6)) hole.sand.push(b);
    }
  }
  if (is("links")) {
    // Pot bunkers scattered all the way up.
    const n = Math.round((7 + rng() * 6) * Math.max(0.6, scale));
    for (let k = 0; k < n; k++) {
      const s = lerp(0.22, 0.92, rng()) * hole.length;
      const c = sideOffset(s, (rng() - 0.5) * 2.4 * fairwayHalfAt(hole, s));
      const r = 2.2 + rng() * 1.6;
      const b: Patch = { x: c.x, y: c.y, rx: r, ry: r * (0.8 + rng() * 0.2), rot: rng() * Math.PI };
      if (
        !wet(b, 6) &&
        clearOfTeeAndGreen(b.x, b.y, 4) &&
        !hole.sand.some((o) => patchRadius(o, b.x, b.y, 3) < 1)
      )
        hole.sand.push(b);
    }
  }
  if (is("moon")) moonDust(hole, rng);
  signatureSand(hole, rng, endHeading);
  if (is("redan")) {
    // The deep bunker under the near side of the green.
    const a = endHeading + Math.PI + (green.rot > endHeading ? 0.5 : -0.5);
    const b: Patch = { x: 0, y: 0, rx: 10, ry: 3.6, rot: green.rot, shape: sandShape(rng) };
    for (let out = 5; out < 16; out += 0.5) {
      Object.assign(b, aroundGreen(hole, a, out));
      if (!overGreen(green, b)) break;
    }
    hole.sand.push(b);
  }
  if (is("spiralHill")) {
    // Sand on the flat, where a drive comes down.
    for (const side of [-1, 1]) {
      const c = sideOffset(SPIRAL.foot * (0.72 + rng() * 0.12), side * (11 + rng() * 5));
      hole.sand.push({
        ...c,
        rx: 7 + rng() * 3,
        ry: 4 + rng() * 2,
        rot: rng() * 3,
        shape: sandShape(rng),
      });
    }
  } else if (free && sandy && !is("island")) greenSand(hole, rng, lv, endHeading, (b) => wet(b, 4));
  const gb = is("island") || !sandy || free ? 0 : 1 + Math.floor(rng() * (1.5 + lv * 2));
  for (let k = 0; k < gb; k++) {
    const a = endHeading + Math.PI + (rng() - 0.5) * Math.PI * 1.6;
    const ux = Math.cos(a - green.rot);
    const uy = Math.sin(a - green.rot);
    const edge = 1 / Math.hypot(ux / green.rx, uy / green.ry);
    const r = edge + FRINGE + 2.5 + rng() * 1.5;
    const b: Patch = {
      x: green.x + Math.cos(a) * r,
      y: green.y + Math.sin(a) * r,
      rx: 4 + rng() * 4,
      ry: 2.2 + rng() * 1.2,
      rot: a + Math.PI / 2,
    };
    if (!wet(b, 5) && !hole.sand.some((o) => Math.hypot(o.x - b.x, o.y - b.y) < o.rx + b.rx))
      hole.sand.push(b);
  }

  // Trees: rows along the boundary, clumps in the rough, a corner to cut on a dogleg.
  const theme = THEMES[look.theme];
  const kinds = theme.decor
    .map(([k]) => k)
    .filter((k): k is Tree["kind"] => k === "tree" || k === "pine" || k === "palm");
  const treeKinds: Tree["kind"][] = kinds.length ? kinds : ["palm"];
  // Nothing grows on the Moon.
  const bare = is("moon");
  if (mixed && ROCK_GUESTS.includes(feature)) {
    // Drawn apart, so the rest of the hole is as it would have been.
    const own = mulberry32(seed ^ 0x51c3a9d7);
    for (let k = 0; k < 3; k++) own();
    const most = own() < 0.24 ? 1 + Math.floor(own() * (par === 3 ? 2 : par === 4 ? 3 : 4)) : 0;
    const kinds: RockKind[] = ["boulder", "spire", "slab", "perched"];
    const rocks: Rock[] = [];
    for (let tries = 0; rocks.length < most && tries < 40; tries++) {
      const s = lerp(45, hole.length - 30, own());
      const d = (own() < 0.5 ? -1 : 1) * fairwayHalfAt(hole, s) * lerp(0.2, 1.25, own());
      const kind = kinds[Math.floor(own() * kinds.length)];
      const o = makeRock(own, kind, sideOffset(s, d), pointAlong(hole, s).a);
      const wide = Math.max(o.a, o.b) * 1.15;
      const near = (q: Vec2, room: number) => Math.hypot(q.x - o.x, q.y - o.y) < wide + room;
      if (
        near(hole.tee, 34) ||
        near(green, Math.max(green.rx, green.ry) + 10) ||
        Math.abs(alongLine(hole, o.x, o.y).d) > corridor - wide - 4 ||
        hole.water.some((w) => patchRadius(w, o.x, o.y, wide + 3) < 1) ||
        hole.sand.some((b) => patchRadius(b, o.x, o.y, wide + 1.5) < 1) ||
        hole.arches?.some((a) => near(a, a.half * 1.35 + 6)) ||
        // Room to go between two of them.
        rocks.some((q) => near(q, Math.max(q.a, q.b) * 1.15 + 8))
      )
        continue;
      rocks.push(o);
    }
    if (rocks.length) hole.rocks = rocks;
  }
  const plant = (x: number, y: number, s: number, lone = false) => {
    if (bare) return;
    if (free && !lone) {
      // Round a sharp bend, one side's rough can be the other's fairway.
      const q = alongLine(hole, x, y);
      for (const side of [-3, 0, 3]) if (onFairway(hole, q.s, q.d + side)) return;
    }
    if (onTrail(hole, x, y, 2.5)) return;
    // Not on the hill (a ramp needs room to roll), nor against the arch.
    const hill = hole.terrain.forms.find((q) => q.spiral);
    if (hill && Math.hypot(x - hill.x, y - hill.y) < hill.r + hill.w + 10) return;
    if (hole.arches?.some((o) => Math.hypot(x - o.x, y - o.y) < o.half * 1.35 + 6)) return;
    if (
      hole.rocks?.some((o) => Math.hypot(x - o.x, y - o.y) < Math.max(o.a, o.b) * 1.2 + s * 0.8 + 1)
    )
      return;
    if (!clearOfTeeAndGreen(x, y, s * 0.8)) return;
    if (hole.decks && !hole.decks.some((d) => d.play && onDeck(d, x, y, 3))) return;
    // In the dunes, palms only round the oases.
    if (hole.oases && !hole.oases.some((o) => inPatch(o, x, y, 4) && !inPatch(o, x, y, -3))) return;
    if (hole.water.some((w) => inPatch(w, x, y, 2))) return;
    if (bySea(x, y, s * 0.6)) return;
    if (hole.sand.some((p) => inPatch(p, x, y, 1.5))) return;
    if (hole.trees.some((t) => Math.hypot(t.x - x, t.y - y) < (t.s + s) * 0.9)) return;
    hole.trees.push({
      kind: treeKinds[Math.floor(rng() * treeKinds.length)],
      x,
      y,
      s,
      v: Math.floor(rng() * 8),
    });
  };
  // Links land is open: only now and then a tree along the boundary.
  const rowGap = is("chute")
    ? 4
    : is("links")
      ? 40
      : is("volcano")
        ? 22
        : is("glacier", "rooftops")
          ? 18
          : 7;
  const rowJitter = is("chute") ? 4 : 9;
  for (const side of [-1, 1]) {
    for (let s = -10; s < hole.length + PAST_PIN; s += rowGap + rng() * rowJitter) {
      const off = side * (corridor - 2 - rng() * (is("chute") ? 4 : 9));
      const c = sideOffset(s, off);
      plant(c.x, c.y, 4 + rng() * 2.5);
    }
  }
  /** Woods, close enough to hide what's past them: from `from` to `to` along the line, between two distances off it. */
  const woods = (from: number, to: number, at: (s: number) => [number, number]) => {
    for (let s = from; s < to; s += 8.4) {
      const [d0, d1] = at(s);
      for (let d = d0; d < d1; d += 8.4) {
        const c = sideOffset(s + (rng() - 0.5) * 4, d + (rng() - 0.5) * 4);
        plant(c.x, c.y, (3.6 + rng() * 1.3) * (is("treetopTee") && s > to - 22 ? 0.8 : 1));
      }
    }
  };
  if (is("crossroads") && hole.trails && laid?.sweep) {
    // Between the two ways, and a belt on past the short cut.
    const { side } = laid.sweep;
    const [ride] = hole.trails;
    woods(hole.length * 0.14, hole.length * 0.87, (s) => {
      const near = fairwayHalfAt(hole, s) + 7;
      let far = near;
      for (let d = near; d < corridor - 3; d += 3) {
        const c = sideOffset(s, side * d);
        if (trailEdge(ride, c.x, c.y) < 13) far = d;
      }
      return side > 0 ? [near, far] : [-far, -near];
    });
  }
  if (is("treetopTee"))
    woods(42, hole.length - Math.max(green.rx, green.ry) - 26, () => [-corridor + 4, corridor - 4]);
  const clumps = is("chute", "links", "treetopTee", "spiralHill")
    ? 0
    : Math.round(
        (lerp(3, 10, lv) + rng() * 3) *
          Math.max(0.4, scale) *
          (is("valley", "canyon") ? 0.5 : is("volcano") ? 0.3 : 1),
      );
  for (let k = 0; k < clumps; k++) {
    const s = lerp(0.15, 0.9, rng()) * hole.length;
    const side = rng() < 0.5 ? -1 : 1;
    const half = fairwayHalfAt(hole, s);
    const d = side * lerp(half + 5, corridor - 6, rng());
    const n = 1 + Math.floor(rng() * 4);
    const c = sideOffset(s, d);
    for (let t = 0; t < n; t++)
      plant(c.x + (rng() - 0.5) * 16, c.y + (rng() - 0.5) * 16, 3.5 + rng() * 2.5);
  }
  for (const { c: corner, prev, next } of is("lakeDogleg", "spiralHill") ? [] : corners) {
    // Inside of a dogleg corner: trees that stop the corner being cut.
    const a0 = Math.atan2(corner.y - prev.y, corner.x - prev.x);
    const a1 = Math.atan2(next.y - corner.y, next.x - corner.x);
    const turn = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
    const inside = turn > 0 ? 1 : -1;
    const sCorner = alongLine(hole, corner.x, corner.y).s;
    const n = Math.round(lerp(3, 8, lv)) + (is("elbow") ? 9 : free ? 3 : 0);
    for (let k = 0; k < n; k++) {
      const s = sCorner - (free ? 40 - rng() * 80 : 50 - rng() * 45);
      const d = inside * (fairwayHalfAt(hole, s) + 4 + rng() * 14);
      const c = sideOffset(s, d);
      plant(c.x, c.y, 4 + rng() * 2.5);
    }
  }
  if (level >= 4 && par >= 4 && !is("links", "spiralHill")) {
    // Now and then a lone tree standing in the fairway.
    const s = lerp(0.3, 0.75, rng()) * hole.length;
    const c = sideOffset(s, (rng() - 0.5) * fairwayHalf);
    if (rng() < 0.3 + lv * 0.3) plant(c.x, c.y, 4 + rng() * 2, true);
  }
  if (split)
    // Trees down the middle of a split fairway.
    for (let k = 0; k < 9; k++) {
      const s = lerp(split.from, split.to, 0.15 + rng() * 0.7);
      const c = sideOffset(s, fairwayMidAt(hole, s) + (rng() - 0.5) * splitAt(hole, s) * 1.2);
      plant(c.x, c.y, 3.5 + rng() * 2);
    }

  if (hole.oases) {
    // Palms round each oasis, and a pool in some.
    for (const o of hole.oases) {
      const n = 2 + Math.floor(rng() * 4);
      for (let k = 0; k < n; k++) {
        const a = rng() * Math.PI * 2;
        const c = {
          x: o.x + Math.cos(a) * o.rx * Math.cos(o.rot) - Math.sin(a) * o.ry * Math.sin(o.rot),
          y: o.y + Math.cos(a) * o.rx * Math.sin(o.rot) + Math.sin(a) * o.ry * Math.cos(o.rot),
        };
        plant(c.x, c.y, 3.5 + rng() * 2);
      }
    }
  }
  hole.decor = hole.decks
    ? deckScenery(rng, hole, treeKinds)
    : scenery(rng, hole, bare ? [] : treeKinds);
  signatureDressing(hole, rng, endHeading);
  // (As many bunkers as the course can draw.)
  if (free) hole.sand.splice(16);
  // Ponds lie level, just below the lowest point of their banks; an island
  // stands well clear of its water.
  for (const w of hole.water) {
    if (w.isle) {
      w.z = landZ(hole, green.x, green.y) - 0.7;
      continue;
    }
    let low = Number.POSITIVE_INFINITY;
    for (let k = 0; k < 24; k++) {
      const c = patchEdge(w, (k / 24) * Math.PI * 2);
      low = Math.min(low, landZ(hole, c.x, c.y));
    }
    w.z = low - 0.25;
  }
  for (const o of [...(hole.arches ?? []), ...(hole.rocks ?? [])]) o.z = groundZ(hole, o.x, o.y);
  for (const t of hole.trees) t.z = groundZ(hole, t.x, t.y);
  // (Scenery on a deck out of play already knows its height.)
  for (const d of hole.decor) d.z ??= groundZ(hole, d.x, d.y);
  return hole;
}

/** On the Moon: how much longer the hole is, and how strong gravity is. */
const MOON_LENGTH = 1.9;
export const MOON_GRAVITY = 0.5;
/** Half the width of a spiral hill's ramp. */
const RAMP_HALF = 8;
/** Rare holes with no pond tucked by the green. */
const NO_GREEN_POND: HoleFeature[] = [
  "skyIslands",
  "rooftops",
  "moon",
  "dunes",
  "glacier",
  "postageStamp",
  "goldenBell",
  "roadHole",
  "cliffCarry",
  "churchPews",
  "cape",
  "horseshoe",
  "steppingStones",
  "snakeRiver",
  "theDare",
  "treetopTee",
  "spiralHill",
];
/** Under the sea: the hole's a little shorter, and a shot keeps this share of its carry and roll. */
const UNDERWATER_LENGTH = 0.85;
export const UNDERWATER_MURK = 0.85;

/** An arch at a spot, facing along the hole there. */
const makeArch = (rng: Rng, p: Vec2, rot: number, lv: number): Arch => ({
  x: p.x,
  y: p.y,
  rot,
  half: 17 + rng() * 2.5,
  gap: lerp(7.6, 6, lv) + rng(),
  high: 7.2 + rng() * 1.2,
  top: 11.5 + rng() * 2,
  thick: 5 + rng() * 1.5,
  z: 0,
  stout: rng() < 0.5 ? 1 : -1,
  worn: 1 + rng() * 5,
});

/**
 * Islands in the sky or roofs downtown, end to end up the hole with drops
 * between them: the tee's, a few to land on, and the green's. A drive has
 * to carry each gap; short things are only good on a deck.
 */
function makeDecks(h: GolfHole, rng: Rng, isles: boolean) {
  const lv = h.level / 6;
  const g = h.green;
  const gS = alongLine(h, g.x, g.y).s;
  const gR = Math.max(g.rx, g.ry) + FRINGE;
  const greenStart = gS - gR - (isles ? 16 : 12);
  const end = h.length + PAST_PIN - 10;
  const gapMin = isles ? 10 + lv * 6 : 8 + lv * 6;
  const gapMax = gapMin + (isles ? 10 : 8);
  const span = greenStart + 16;
  const n = Math.max(1, Math.round(span / (isles ? 135 : 115)));
  const gaps = Array.from({ length: n }, () => lerp(gapMin, gapMax, rng()));
  const lens = Array.from({ length: n }, () => 0.7 + rng() * 0.6);
  const room = span - gaps.reduce((a, b) => a + b, 0);
  const tot = lens.reduce((a, b) => a + b, 0);
  const segs: [number, number][] = [];
  let s0 = -16;
  for (let k = 0; k < n; k++) {
    const len = (room * lens[k]) / tot;
    segs.push([s0, s0 + len]);
    s0 += len + gaps[k];
  }
  segs.push([s0, end]);
  const decks: Deck[] = [];
  let z = 0;
  segs.forEach(([a, b], k) => {
    const pa = pointAlong(h, a).p;
    const pb = pointAlong(h, b).p;
    const mid = pointAlong(h, (a + b) / 2).p;
    // A long deck on a bend: its middle sits between the line and the chord.
    const cx = (mid.x + (pa.x + pb.x) / 2) / 2;
    const cy = (mid.y + (pa.y + pb.y) / 2) / 2;
    if (k > 0)
      // Islands step up and down by a few metres (often down, so the drops
      // between them show from the tee); the next roof up or down a floor or two.
      z = isles
        ? clamp(z + (rng() < 0.6 ? -1 : 1) * (3 + rng() * 6), -16, 10)
        : Math.round(clamp(z + (rng() - 0.5) * 10, -4, 10) * 2) / 2;
    decks.push({
      x: cx,
      y: cy,
      rot: Math.atan2(pb.y - pa.y, pb.x - pa.x),
      hl: Math.hypot(pb.x - pa.x, pb.y - pa.y) / 2,
      hw: h.fairwayHalf + (isles ? 12 + rng() * 8 : 11 + rng() * 7),
      z,
      shape: isles ? "isle" : "roof",
      wob: rng() * Math.PI * 2,
      play: true,
    });
  });
  // The tee and the green (with room round them) are on their decks.
  const cover = (d: Deck, pts: Vec2[]) => {
    for (let k = 0; k < 40 && pts.some((p) => !onDeck(d, p.x, p.y)); k++) {
      d.hw *= 1.06;
      d.hl *= 1.03;
    }
  };
  const ring = (p: Patch, grow: number) =>
    Array.from({ length: 24 }, (_, k) => patchEdge(p, (k / 24) * Math.PI * 2, grow));
  cover(decks[0], ring({ x: h.tee.x, y: h.tee.y + 1, rx: 9, ry: 10, rot: 0 }, 0));
  cover(decks[decks.length - 1], ring(g, FRINGE + 4));
  h.decks = decks;
  h.corridor = Math.max(...decks.map((d) => d.hw)) + 12;
  h.floor = Math.min(...decks.map((d) => d.z)) - (isles ? 70 : 32);
}

/**
 * The dunes' oases: patches of grass where shots come down, one round the
 * tee and one round the green, and sand everywhere else.
 */
function makeOases(h: GolfHole, rng: Rng) {
  const g = h.green;
  const gS = alongLine(h, g.x, g.y).s;
  const oases: Patch[] = [{ x: h.tee.x, y: h.tee.y + 4, rx: 16, ry: 18, rot: 0 }];
  const along = (s: number, d: number) => {
    const { p, a } = pointAlong(h, s);
    return { x: p.x - Math.sin(a) * d, y: p.y + Math.cos(a) * d, a };
  };
  const lv = h.level / 6;
  for (let s = 85 + rng() * 40; s < gS - 70; s += 85 + rng() * 45 + lv * 15) {
    const c = along(s, (rng() - 0.5) * h.fairwayHalf * 1.1);
    oases.push({
      x: c.x,
      y: c.y,
      rx: lerp(26, 18, lv) + rng() * 8,
      ry: lerp(17, 12, lv) + rng() * 6,
      rot: c.a + (rng() - 0.5) * 0.6,
    });
  }
  oases.push({ x: g.x, y: g.y, rx: g.rx + FRINGE + 9, ry: g.ry + FRINGE + 9, rot: g.rot });
  // Now and then a pool at the edge of an oasis (not the tee's or the green's).
  for (const o of oases.slice(1, -1)) {
    if (rng() > 0.45) continue;
    const a = rng() * Math.PI * 2;
    h.water.push({
      x: o.x + Math.cos(a) * o.rx * 0.75,
      y: o.y + Math.sin(a) * o.ry * 0.75,
      rx: 5 + rng() * 4,
      ry: 4 + rng() * 2.5,
      rot: rng() * Math.PI,
    });
  }
  h.oases = oases;
}

/** Craters on the Moon, some with soft dust in the bottom that plays like sand. */
function moonDust(h: GolfHole, rng: Rng) {
  for (const f of h.terrain.forms) {
    if (f.kind !== "mesa" || f.h >= 0 || rng() < 0.4) continue;
    const r = f.r * (0.55 + rng() * 0.2);
    h.sand.push({ x: f.x, y: f.y, rx: r, ry: r * (0.85 + rng() * 0.15), rot: rng() * Math.PI });
  }
}

/**
 * Scenery round a hole of decks: more islands floating off in the distance,
 * or the towers of the city round the roofs, each with a tree or two.
 */
function deckScenery(rng: Rng, h: GolfHole, kinds: Tree["kind"][]): Decor[] {
  const isles = islesOf(h);
  const out: Decor[] = [];
  const decks = h.decks ?? [];
  const clear = (x: number, y: number, r: number) =>
    !decks.some((d) =>
      d.play
        ? onDeck(d, x, y, -(r + 10))
        : Math.hypot(d.x - x, d.y - y) < r + Math.max(d.hl, d.hw) + 4,
    );
  const tries = isles ? 140 : 600;
  const want = isles ? 16 : 70;
  let made = 0;
  for (let k = 0; k < tries && made < want; k++) {
    const s = -120 + rng() * (h.length + 260);
    const side = rng() < 0.5 ? -1 : 1;
    const d = side * (h.corridor + (isles ? 25 + rng() ** 1.3 * 230 : 2 + rng() ** 1.2 * 170));
    const { p, a } = pointAlong(h, clamp(s, 0, h.length));
    const over = s < 0 ? s : s > h.length ? s - h.length : 0;
    const x = p.x - Math.sin(a) * d + Math.cos(a) * over;
    const y = p.y + Math.cos(a) * d + Math.sin(a) * over;
    const hl = isles ? 14 + rng() * 34 : 9 + rng() * 12;
    const hw = isles ? hl * (0.55 + rng() * 0.35) : 8 + rng() * 10;
    if (!clear(x, y, Math.max(hl, hw))) continue;
    const z = isles ? (rng() - 0.45) * 70 : (h.floor ?? -30) + 18 + rng() ** 1.6 * 75;
    const deck: Deck = {
      x,
      y,
      rot: isles ? rng() * Math.PI : a,
      hl,
      hw,
      z,
      shape: isles ? "isle" : "roof",
      wob: rng() * Math.PI * 2,
      play: false,
    };
    decks.push(deck);
    made++;
    // A tree or two on top.
    const trees = isles ? 1 + Math.floor(rng() * 4) : rng() < 0.3 ? 1 : 0;
    for (let t = 0; t < trees; t++) {
      const u = (rng() - 0.5) * hl * 1.2;
      const v = (rng() - 0.5) * deckHalf(deck, u) * 1.2;
      out.push({
        kind: kinds[Math.floor(rng() * kinds.length)],
        x: x + u * Math.cos(deck.rot) - v * Math.sin(deck.rot),
        y: y + u * Math.sin(deck.rot) + v * Math.cos(deck.rot),
        z,
        s: 4 + rng() * 3,
        v: Math.floor(rng() * 8),
      });
    }
  }
  return out;
}

/** Halfway along a split fairway's island. */
function mid(h: GolfHole, c: { from: number; to: number }): [number, number] {
  const { p } = pointAlong(h, (c.from + c.to) / 2);
  return [p.x, p.y];
}

/**
 * Bunkers round a green of any outline, tucked into its hollows: a couple of
 * big ones, a ring of small ones, or one long one down a side.
 */
function greenSand(
  h: GolfHole,
  rng: Rng,
  lv: number,
  endHeading: number,
  wet: (b: Patch) => boolean,
) {
  const front = endHeading + Math.PI;
  const roll = rng();
  const [n, rx, ry] =
    roll < 0.45
      ? [1 + Math.floor(rng() * (1.6 + lv)), 5.5, 3]
      : roll < 0.75
        ? [3 + Math.floor(rng() * (1.5 + lv * 2)), 2.9, 2.4]
        : [1, 10, 2.8];
  const turn = (rng() - 0.5) * 1.2;
  for (let k = 0; k < n; k++) {
    // Spread round the front and sides, now and then behind.
    const a = front + turn + (n > 1 ? (k / (n - 1) - 0.5) * (n > 2 ? 4 : 2.2) : either(rng) * 0.8);
    const b: Patch = {
      ...aroundGreen(h, a, FRINGE + ry + 0.4 + rng() * 1.2),
      rx: rx * (0.85 + rng() * 0.4),
      ry: ry * (0.85 + rng() * 0.35),
      rot: a + Math.PI / 2 + (rng() - 0.5) * 0.4,
      shape: sandShape(rng),
    };
    if (overGreen(h.green, b)) continue;
    if (!wet(b) && !h.sand.some((o) => Math.hypot(o.x - b.x, o.y - b.y) < (o.rx + b.rx) * 0.8))
      h.sand.push(b);
  }
}
/** Whether a bunker's edge comes onto the putting surface. */
const overGreen = (g: Green, b: Patch) =>
  Array.from({ length: 24 }, (_, i) => patchEdge(b, (i / 24) * Math.PI * 2)).some((c) =>
    inPatch(g, c.x, c.y, 0.6),
  );
const either = (rng: Rng) => (rng() < 0.5 ? -1 : 1);

/**
 * A polyline with its corners turned into arcs of radius up to R, as points
 * every few metres (one every `step` radians).
 */
function roundCorners(pts: Vec2[], R: number, step = 0.05): Vec2[] {
  if (pts.length < 3) return pts;
  const out: Vec2[] = [pts[0]];
  for (let i = 1; i + 1 < pts.length; i++) {
    const a = pts[i - 1];
    const c = pts[i];
    const b = pts[i + 1];
    const a0 = Math.atan2(c.y - a.y, c.x - a.x);
    const a1 = Math.atan2(b.y - c.y, b.x - c.x);
    const turn = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
    const room =
      0.45 * Math.min(Math.hypot(c.x - a.x, c.y - a.y), Math.hypot(b.x - c.x, b.y - c.y));
    const T = Math.min(R * Math.tan(Math.abs(turn) / 2), room);
    const n = Math.max(2, Math.ceil(Math.abs(turn) / step));
    const start = { x: c.x - Math.cos(a0) * T, y: c.y - Math.sin(a0) * T };
    const r = T / Math.tan(Math.abs(turn) / 2 || 1e-6);
    // Centre of the arc, to the inside of the turn.
    const side = turn > 0 ? 1 : -1;
    const cx = start.x - Math.sin(a0) * r * side;
    const cy = start.y + Math.cos(a0) * r * side;
    const phi0 = Math.atan2(start.y - cy, start.x - cx);
    for (let k = 0; k <= n; k++) {
      const phi = phi0 + (turn * k) / n;
      out.push({ x: cx + Math.cos(phi) * r, y: cy + Math.sin(phi) * r });
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/**
 * Rolling land for the hole: a few broad mounds and hollows along it, the
 * whole thing tilted up or down hill, banks past the boundary, and the
 * feature's own landforms. Later in the week it gets lumpier. Its own random
 * stream, so the rest of the hole is unchanged by it.
 */
function makeTerrain(h: GolfHole, rng: Rng, free = false) {
  const lv = h.level / 6;
  const T = h.terrain;
  const f = h.feature;
  const links = f === "links";
  const n = Math.max(
    3,
    Math.round(
      (5 + Math.floor(rng() * 4) + lv * 5) * Math.max(0.5, h.length / 500) * (links ? 2 : 1),
    ),
  );
  for (let k = 0; k < n; k++) {
    const s = lerp(30, h.length + 20, (k + rng()) / n);
    const { p, a } = pointAlong(h, s);
    const off = (rng() - 0.5) * 2.2 * h.corridor;
    const r = links ? 22 + rng() * 22 : 40 + rng() * 50;
    const rise =
      (rng() < 0.62 ? 1 : -1) * (links ? 1.2 + rng() * 1.6 : 2 + rng() * 3.5) * lerp(0.8, 1.2, lv);
    T.hills.push({ x: p.x - Math.sin(a) * off, y: p.y + Math.cos(a) * off, r, h: rise });
  }
  // Up or down hill overall, by a few metres.
  let drop = (rng() - 0.5) * 2 * lerp(3, 8, lv) * Math.min(1, h.length / 400);
  if (f === "highTee" || f === "valley" || f === "cliffCarry") drop = -Math.abs(drop) - 2;
  const dx = h.pin.x - h.tee.x;
  const dy = h.pin.y - h.tee.y;
  const len = Math.hypot(dx, dy) || 1;
  T.tiltX = (dx / len) * (drop / len);
  T.tiltY = (dy / len) * (drop / len);
  T.bank = 4 + rng() * 4;
  const g = h.green;
  const gr = Math.max(g.rx, g.ry) + FRINGE;
  if (f === "valley") {
    T.valley = 7 + rng() * 5;
    T.bank = 9 + rng() * 5;
  }
  if (f === "island") {
    // Dead level round the green, out past the water.
    const w = h.water[0];
    T.greenFlat = Math.max(w.rx, w.ry) - Math.min(g.rx, g.ry) + 8;
  }
  if (f === "plateau")
    T.forms.push({ kind: "mesa", x: g.x, y: g.y, r: gr + 7, w: 14, h: 3.5 + rng() * 2.5 });
  if (f === "punchbowl")
    T.forms.push({ kind: "ring", x: g.x, y: g.y, r: gr + 10, w: 10, h: 2.6 + rng() * 1.6 });
  if (f === "highTee" || f === "cliffCarry")
    T.forms.push({ kind: "mesa", x: h.tee.x, y: h.tee.y, r: 26, w: 36, h: 7 + rng() * 5 });
  if (f === "canyon" || f === "volcano") {
    T.wall = f === "volcano" ? 42 + rng() * 14 : 28 + rng() * 14;
    T.bank = 0;
  }
  if (f === "dunes") {
    // Dunes: taller, rounder hills, the sand banked high past the boundary.
    for (const b of T.hills) b.h *= 1.4;
    T.bank = 10 + rng() * 6;
  }
  if (f === "moon") {
    // Craters: a bowl with a raised rim, big and small, clear of the tee and the green.
    const n = Math.round((6 + rng() * 5) * Math.max(0.6, h.length / 800));
    for (let k = 0; k < n; k++) {
      const s = lerp(0.12, 0.88, rng()) * h.length;
      const { p, a } = pointAlong(h, s);
      const off = (rng() - 0.5) * 1.6 * h.corridor;
      const x = p.x - Math.sin(a) * off;
      const y = p.y + Math.cos(a) * off;
      const r = 9 + rng() ** 1.5 * 22;
      if (Math.hypot(x - h.tee.x, y - h.tee.y) < r + 30) continue;
      if (Math.hypot(x - g.x, y - g.y) < r + gr + 14) continue;
      if (T.forms.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + r + 6)) continue;
      const deep = r * (0.12 + rng() * 0.08);
      T.forms.push({ kind: "mesa", x, y, r: r * 0.75, w: r * 0.5, h: -deep });
      T.forms.push({ kind: "ring", x, y, r: r * 1.05, w: r * 0.35, h: deep * 0.45 });
    }
  }
  if (f === "treetopTee")
    // Up on a crag, over the tops of the trees.
    T.forms.push(
      { kind: "mesa", x: h.tee.x, y: h.tee.y, r: 15, w: 44, h: 21 + rng() * 4 },
      // The green's on a rise, to be seen past the last of them.
      { kind: "mesa", x: g.x, y: g.y, r: gr + 14, w: 24, h: 5 },
    );
  if (f === "spiralHill") {
    const { x, y, from, dir } = spiralHill(h.line);
    T.greenFlat = SPIRAL.r + 16;
    T.forms.push({
      kind: "spiral",
      x,
      y,
      r: SPIRAL.r,
      w: RAMP_HALF + 1.5,
      h: 10 + rng() * 4,
      spiral: { from, dir, round: SPIRAL.round, end: SPIRAL.end, top: gr + 3.5 },
    });
  }
  if (
    ["cape", "horseshoe", "theDare", "spiralHill"].includes(f) ||
    h.arches ||
    h.water.some((w) => w.course)
  ) {
    // Gentle land round a big lake or a river, so its banks aren't cliffs, and under an arch.
    for (const b of T.hills) b.h *= 0.4;
    T.tiltX *= 0.3;
    T.tiltY *= 0.3;
  }
  const open = !T.wall && !h.sea && !h.decks && !["island", "dunes", "moon"].includes(f);
  if (
    free &&
    open &&
    T.forms.length === 0 &&
    !h.water.some((w) => patchRadius(w, g.x, g.y, 22) < 1)
  ) {
    // Many greens sit up on a shelf or down in a dip, and some tees stand high.
    const roll = rng();
    const lift = 1.1 + rng() * 1.4;
    if (roll < 0.35) T.forms.push({ kind: "mesa", x: g.x, y: g.y, r: gr + 5, w: 13, h: lift });
    else if (roll < 0.5)
      T.forms.push({ kind: "ring", x: g.x, y: g.y, r: gr + 9, w: 9, h: lift * 0.8 });
  }
  // From these tees you look down on what there is to carry.
  const view = [
    "cape",
    "horseshoe",
    "splitFairway",
    "steppingStones",
    "elbow",
    "crossroads",
    "snakeRiver",
    "theDare",
  ].includes(f);
  if (
    free &&
    (view ||
      (open &&
        T.forms.length < 2 &&
        !["highTee", "treetopTee", "rockArch"].includes(f) &&
        rng() < 0.3))
  )
    T.forms.push({
      kind: "mesa",
      x: h.tee.x,
      y: h.tee.y,
      r: 18,
      w: 34,
      h: (view ? 5 : 2.5) + rng() * 3,
    });
  // The levels the tee and green are cut at: the land as it is there.
  const at = (x: number, y: number) => {
    let z = T.tiltX * x + T.tiltY * y;
    for (const b of T.hills) {
      const d = Math.hypot(x - b.x, y - b.y);
      if (d < b.r) z += (b.h * (1 + Math.cos((Math.PI * d) / b.r))) / 2;
    }
    return z;
  };
  T.zTee = at(h.tee.x, h.tee.y);
  T.zGreen = at(h.green.x, h.green.y);
}

/** Trees and bushes beyond the boundary, for looks only. */
function scenery(rng: Rng, hole: GolfHole, kinds: Tree["kind"][]): Decor[] {
  const out: Decor[] = [];
  const theme = THEMES[hole.theme];
  const small = theme.decor
    .map(([k]) => k)
    .filter((k) => k !== "tree" && k !== "pine" && k !== "palm");
  for (let k = 0; k < 900 && out.length < 220; k++) {
    const s = -40 + rng() * (hole.length + 120);
    const side = rng() < 0.5 ? -1 : 1;
    const d = side * (hole.corridor + 4 + rng() ** 1.5 * 90);
    const c = (() => {
      const { p, a } = pointAlong(hole, Math.max(0, Math.min(hole.length, s)));
      const over = s < 0 ? s : s > hole.length ? s - hole.length : 0;
      return {
        x: p.x - Math.sin(a) * d + Math.cos(a) * over,
        y: p.y + Math.cos(a) * d + Math.sin(a) * over,
      };
    })();
    if (inBounds(hole, c.x, c.y)) continue;
    if (hole.water.some((w) => inPatch(w, c.x, c.y, 2))) continue;
    // Not on a canyon's walls, nor out in the sea.
    if (hole.terrain.wall && Math.abs(d) < hole.corridor + 26) continue;
    if (lieAt(hole, c.x, c.y) === "water") continue;
    if (hole.terrain.wall) {
      const [, gx, gy] = groundAt(hole, c.x, c.y);
      if (Math.hypot(gx, gy) > 0.8) continue;
    }
    const big = rng() < 0.6 || !small.length;
    out.push({
      kind: big ? kinds[Math.floor(rng() * kinds.length)] : small[Math.floor(rng() * small.length)],
      x: c.x,
      y: c.y,
      s: big ? 4 + rng() * 3 : 2 + rng() * 1.5,
      v: Math.floor(rng() * 8),
    });
  }
  return out;
}

/** Patches round the green at `n` angles from the approach, `out` metres past its edge. */
function aroundGreen(h: GolfHole, a: number, out: number): Vec2 {
  const g = h.green;
  const ux = Math.cos(a - g.rot);
  const uy = Math.sin(a - g.rot);
  let edge = 1 / Math.hypot(ux / g.rx, uy / g.ry);
  if (g.shape) {
    // Walk in from well outside to the outline, into any hollow in it.
    edge = 2.2 * Math.max(g.rx, g.ry);
    while (edge > 1 && !inPatch(g, g.x + Math.cos(a) * edge, g.y + Math.sin(a) * edge)) edge -= 0.4;
  }
  return { x: g.x + Math.cos(a) * (edge + out), y: g.y + Math.sin(a) * (edge + out) };
}

/** The signature holes' own bunkers. */
function signatureSand(h: GolfHole, rng: Rng, endHeading: number) {
  const back = endHeading;
  const front = endHeading + Math.PI;
  const pot = (c: Vec2, r: number) =>
    h.sand.push({ x: c.x, y: c.y, rx: r, ry: r * (0.85 + rng() * 0.15), rot: rng() * Math.PI });
  switch (h.feature) {
    case "postageStamp": {
      // Five deep pots hugging the tiny green, and the Coffin short of it.
      for (const da of [-1.25, -0.45, 0.45, 1.25, Math.PI - 0.5])
        pot(aroundGreen(h, front + da, FRINGE + 2.8), 2.6 + rng() * 0.6);
      pot(aroundGreen(h, front + 0.25, FRINGE + 14), 3.4);
      break;
    }
    case "goldenBell": {
      // One in front between the creek and the green, two behind.
      const c = aroundGreen(h, front, FRINGE + 2.2);
      h.sand.push({ x: c.x, y: c.y, rx: 6, ry: 1.8, rot: front + Math.PI / 2 });
      for (const da of [-0.55, 0.55]) {
        const b = aroundGreen(h, back + da, FRINGE + 2.6);
        h.sand.push({ x: b.x, y: b.y, rx: 4.5, ry: 2, rot: back + da + Math.PI / 2 });
      }
      break;
    }
    case "roadHole": {
      // The Road Hole bunker: a deep pot eating into the front left of the green.
      pot(aroundGreen(h, front - 0.6, FRINGE + 1.8), 3.2);
      break;
    }
    case "cliffCarry": {
      for (const da of [-1.1, 1.0, Math.PI]) {
        const b = aroundGreen(h, front + da, FRINGE + 2.6);
        h.sand.push({ x: b.x, y: b.y, rx: 4.5, ry: 2.2, rot: front + da + Math.PI / 2 });
      }
      break;
    }
    case "churchPews": {
      // Long strips of sand side by side, grass ridges (the pews) between,
      // down the left of the fairway where a drive comes down.
      const s0 = h.length * (0.42 + rng() * 0.06);
      for (let k = 0; k < 8; k++) {
        const s = s0 + (rng() - 0.5) * 4;
        const { p, a } = pointAlong(h, s);
        const d = fairwayHalfAt(h, s) + 4 + k * 5.2;
        h.sand.push({
          x: p.x - Math.sin(a) * d,
          y: p.y + Math.cos(a) * d,
          rx: 28 + rng() * 6,
          ry: 1.7,
          rot: a,
        });
      }
      pot(aroundGreen(h, front - 0.8, FRINGE + 2.6), 3);
      pot(aroundGreen(h, front + 0.9, FRINGE + 2.6), 3);
      break;
    }
    default:
  }
}

/** Looks only: the Road Hole's stone wall behind the green; azaleas behind the Golden Bell. */
function signatureDressing(h: GolfHole, rng: Rng, endHeading: number) {
  if (h.feature === "roadHole") {
    // Stones set close in a row: a low wall, the road beyond it.
    const c = aroundGreen(h, endHeading, FRINGE + 9);
    for (let k = -14; k <= 14; k++) {
      const u = k * 1.15;
      h.decor.push({
        kind: "rock",
        x: c.x - Math.sin(endHeading) * u,
        y: c.y + Math.cos(endHeading) * u,
        s: 1.9 + rng() * 0.4,
        v: 0,
      });
    }
  }
  if (h.feature === "goldenBell") {
    for (let k = 0; k < 26; k++) {
      const a = endHeading + (rng() - 0.5) * 2.4;
      const c = aroundGreen(h, a, FRINGE + 10 + rng() * 12);
      h.decor.push({
        kind: rng() < 0.6 ? "flowers" : "bush",
        x: c.x,
        y: c.y,
        s: 2 + rng() * 2,
        v: Math.floor(rng() * 8),
      });
    }
  }
}
