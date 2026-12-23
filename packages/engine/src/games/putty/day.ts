// A Putty day: one hole, played with the bag. Difficulty follows the weekday:
// Monday a short, open par 3, working up through par 4s to long par 5s with
// doglegs, water carries and small greens at the weekend. The park and the
// hole's feature (an island green, a valley…) rotate through the week, never
// the same two days running. Some weekends bring a rare hole (a volcano, a
// causeway). From `THREE_HOLES_EPOCH` that hole is one of three, a par 3, a par
// 4 and a par 5 in the same park and weather: see `courseOrder`.

import { addDays, dayIndex, weekday } from "../../core/daily.js";
import { hashString, mulberry32 } from "../../core/rng.js";
import {
  FEATURES,
  type GolfHole,
  type HoleFeature,
  MORE_KINDS_EPOCH,
  RARE_V2_EPOCH,
  generateHole,
} from "./hole.js";
import { ITEMS, type ItemId, sportOf } from "./items.js";
import { type DayLook, THEMES, type ThemeId, pickWeather } from "./themes.js";

/** 0 = Monday … 6 = Sunday, from a JS weekday (0 = Sunday). */
export const levelForWeekday = (wd: number) => (wd + 6) % 7;

/** The first Monday of the park schedule; weeks before it don't look back a week. */
const SCHEDULE_EPOCH = "2026-01-05";
/** Putty #1. */
export const PUTTY_EPOCH = "2026-12-15";

const mondayOf = (date: string) => addDays(date, -levelForWeekday(weekday(date)));

// ── looks ─────────────────────────────────────────────────────────────────

/** One week's parks, Monday first: every park at least once, never the same two days running. */
export function themeWeekOrder(monday: string, before: ThemeId | null): ThemeId[] {
  const rng = mulberry32(hashString(`putty:parks:${monday}`));
  for (let k = 0; k < 4; k++) rng();
  const all = (Object.keys(THEMES) as ThemeId[]).filter((t) => !THEMES[t].special);
  for (let attempt = 0; attempt < 200; attempt++) {
    const bag = [...all];
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    // The seventh day repeats a park from early in the week.
    while (bag.length < 7) bag.push(bag[Math.floor(rng() * (bag.length - 2))]);
    if (bag[0] === before) continue;
    if (bag.every((t, i) => i === 0 || t !== bag[i - 1])) return bag;
  }
  const fallback = [...all, all[1]];
  return fallback[0] === before ? [...fallback.slice(1), all[2]] : fallback;
}

const parkWeeks = new Map<string, ThemeId[]>();

function parksFor(date: string): ThemeId[] {
  const monday = mondayOf(date);
  const hit = parkWeeks.get(monday);
  if (hit) return hit;
  const order =
    monday <= SCHEDULE_EPOCH
      ? themeWeekOrder(monday, null)
      : themeWeekOrder(monday, parksFor(addDays(monday, -7))[6]);
  parkWeeks.set(monday, order);
  return order;
}

/** The park and weather for a day: the hole is played in them (a volcano brings its own). */
export function dayLook(date: string): DayLook {
  const theme = FEATURES[featureFor(date)].theme ?? parksFor(date)[levelForWeekday(weekday(date))];
  const rng = mulberry32(hashString(`putty:weather:${date}`));
  for (let k = 0; k < 4; k++) rng();
  return { theme, weather: pickWeather(theme, rng()) };
}

// ── par and feature ───────────────────────────────────────────────────────

/** Chance of a par 3, and of a par 5, Monday first: the rest are par 4s. */
const PAR3 = [0.75, 0.45, 0.15, 0, 0, 0, 0];
const PAR5 = [0, 0, 0, 0.35, 0.7, 1, 1];

/** The day's par: 3s early in the week, 4s midweek, 5s at the weekend (a signature hole brings its own). */
export function parFor(date: string): number {
  const sig = signatureFor(date);
  return sig ? FEATURES[sig].pars[0] : weekPar(date);
}

/** The par the week's plan gives a day, before any signature hole. */
function weekPar(date: string): number {
  const level = levelForWeekday(weekday(date));
  const rng = mulberry32(hashString(`putty:par:${date}`));
  for (let k = 0; k < 4; k++) rng();
  const r = rng();
  return r < PAR3[level] ? 3 : r >= 1 - PAR5[level] ? 5 : 4;
}

const featureWeeks = new Map<string, HoleFeature[]>();

/** Share of weeks with a rare hole (a volcano, the Moon…) on one of their weekend days, never two running. */
const RARE_WEEKS = 0.25;

/**
 * One week's features, Monday first: each fits its day's par, none twice in a
 * week, two days running, or on the same weekday as the week before.
 */
function featuresFor(date: string): HoleFeature[] {
  const monday = mondayOf(date);
  const hit = featureWeeks.get(monday);
  if (hit) return hit;
  const last = monday <= SCHEDULE_EPOCH ? null : featuresFor(addDays(monday, -7));
  const rng = mulberry32(hashString(`putty:features:${monday}`));
  for (let k = 0; k < 4; k++) rng();
  const all = (Object.keys(FEATURES) as HoleFeature[]).filter(
    (f) => !FEATURES[f].rare && !FEATURES[f].signature && monday >= (FEATURES[f].since ?? ""),
  );
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  // Now and then a rare hole, on Friday, Saturday or Sunday.
  // (A later rare hole joins the draw from its first week, so weeks before stay as they were.)
  const rare = (Object.keys(FEATURES) as HoleFeature[]).filter((f) => {
    const spec = FEATURES[f];
    return spec.rare && (!spec.since || monday >= spec.since);
  });
  const rareRoll = rng();
  const drawn = rare[Math.floor(rng() * rare.length)];
  // The later rare holes make their debuts first, one rare weekend each.
  const debut = monday >= RARE_V2_EPOCH ? RARE_DEBUTS[rareWeeksBefore(monday)] : undefined;
  const rareFeature = debut ?? drawn;
  const rareDay = 4 + Math.floor(rng() * 3);
  const week: HoleFeature[] = [];
  for (let d = 0; d < 7; d++) {
    const par = weekPar(addDays(monday, d));
    if (
      d === rareDay &&
      rareRoll < RARE_WEEKS &&
      rareFeature &&
      // Never two weeks running.
      !last?.some((f) => FEATURES[f].rare) &&
      FEATURES[rareFeature].pars.includes(par)
    ) {
      week.push(rareFeature);
      continue;
    }
    const fits = (f: HoleFeature) =>
      FEATURES[f].pars.includes(par) && !week.includes(f) && !(d === 0 && f === last?.[6]);
    week.push(all.find((f) => fits(f) && f !== last?.[d]) ?? all.find(fits) ?? "classic");
  }
  featureWeeks.set(monday, week);
  return week;
}

/** The later rare holes, in the order they first come round. */
const RARE_DEBUTS: readonly HoleFeature[] = ["nightGolf", "underwater"];

const rareCounts = new Map<string, number>();
/** Weeks with a rare hole from the later rare holes' first week up to (not including) this one. */
function rareWeeksBefore(monday: string): number {
  if (monday <= RARE_V2_EPOCH) return 0;
  const hit = rareCounts.get(monday);
  if (hit !== undefined) return hit;
  const prev = addDays(monday, -7);
  const n = rareWeeksBefore(prev) + (featuresFor(prev).some((f) => FEATURES[f].rare) ? 1 : 0);
  rareCounts.set(monday, n);
  return n;
}

export const featureFor = (date: string): HoleFeature =>
  signatureFor(date) ?? featuresFor(date)[levelForWeekday(weekday(date))];

// ── signature holes ───────────────────────────────────────────────────────

/** The first signature hole: a Wednesday well past any schedule already reviewed. */
export const SIGNATURE_EPOCH = "2027-01-13";
/** Days between signature holes. */
export const SIGNATURE_EVERY = 14;
/** The signature holes, in the order they come round. */
export const SIGNATURE_ORDER: readonly HoleFeature[] = [
  "goldenBell",
  "roadHole",
  "postageStamp",
  "churchPews",
  "cliffCarry",
];

/**
 * The signature hole on a date, if it's one of theirs: every other Wednesday
 * from the epoch, round the five in turn. Everyone gets the same one.
 */
export function signatureFor(date: string): HoleFeature | null {
  if (date < SIGNATURE_EPOCH) return null;
  const days = dayIndex(date) - dayIndex(SIGNATURE_EPOCH);
  if (days % SIGNATURE_EVERY) return null;
  return SIGNATURE_ORDER[(days / SIGNATURE_EVERY) % SIGNATURE_ORDER.length];
}

/** The next signature hole on or after a date. */
export function nextSignature(date: string): { date: string; feature: HoleFeature } {
  let d = date < SIGNATURE_EPOCH ? SIGNATURE_EPOCH : date;
  for (let k = 0; k < SIGNATURE_EVERY; k++, d = addDays(d, 1)) {
    const f = signatureFor(d);
    if (f) return { date: d, feature: f };
  }
  return { date: SIGNATURE_EPOCH, feature: SIGNATURE_ORDER[0] };
}

export interface DayPlan {
  date: string;
  /** Putty #n. */
  number: number;
  /** 0 = Monday (easiest) … 6 = Sunday (hardest). */
  level: number;
  par: number;
  feature: HoleFeature;
  look: DayLook;
}

export function dayPlan(date: string): DayPlan {
  const level = levelForWeekday(weekday(date));
  return {
    date,
    number: Math.max(1, dayIndex(date) - dayIndex(PUTTY_EPOCH) + 1),
    level,
    par: parFor(date),
    feature: featureFor(date),
    look: dayLook(date),
  };
}

// ── three holes a day ─────────────────────────────────────────────────────

/** The first day that's a course of three holes. If the release slips, move this (never into a day already being played). */
export const THREE_HOLES_EPOCH = "2026-12-24";
/** Par for the three together. */
export const COURSE_PAR = 12;
/** Variants each of a day's holes can have. */
export const SLOT_VARIANTS = 12;
/**
 * Which of the day's holes a variant is for: 0 the day's own (the only one before
 * `THREE_HOLES_EPOCH`), 1 and 2 the two beside it. So variants 0–11 are what they always
 * were, 12–23 are the second hole's and 24–35 the third's.
 */
export const slotOf = (variant: number) => Math.floor(variant / SLOT_VARIANTS);
/** How many holes a day has. */
export const holesOn = (date: string) => (date >= THREE_HOLES_EPOCH ? 3 : 1);

const rngFor = (key: string) => {
  const rng = mulberry32(hashString(key));
  for (let k = 0; k < 4; k++) rng();
  return rng;
};

/** The order the day's holes are played in, by slot. A rare or signature hole is kept for last. */
export function courseOrder(date: string): number[] {
  if (holesOn(date) === 1) return [0];
  const rng = rngFor(`putty:order:${date}`);
  const spec = FEATURES[featureFor(date)];
  const at = spec.rare || spec.signature ? 2 : Math.floor(rng() * 3);
  const order = rng() < 0.5 ? [1, 2] : [2, 1];
  order.splice(at, 0, 0);
  return order;
}

/** The pars the day's own hole leaves for the other two. */
function sidePars(date: string): [number, number] {
  const left = [3, 4, 5].filter((p) => p !== parFor(date)) as [number, number];
  return rngFor(`putty:sides:${date}`)() < 0.5 ? left : [left[1], left[0]];
}

const sideWeeks = new Map<string, [HoleFeature, HoleFeature][]>();

/**
 * One week's features for the two holes beside each day's own, Monday first: never the same as
 * another that day, and as far as there are enough kinds, none twice in the week or next to a day
 * whose own hole is one.
 */
function sidesFor(date: string): [HoleFeature, HoleFeature][] {
  const monday = mondayOf(date);
  const hit = sideWeeks.get(monday);
  if (hit) return hit;
  const rng = rngFor(`putty:side-features:${monday}`);
  const all = (Object.keys(FEATURES) as HoleFeature[]).filter(
    (f) => !FEATURES[f].rare && !FEATURES[f].signature && monday >= (FEATURES[f].since ?? ""),
  );
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  const used = new Set<HoleFeature>();
  const mains = Array.from({ length: 7 }, (_, d) => featureFor(addDays(monday, d)));
  const week: [HoleFeature, HoleFeature][] = [];
  for (let d = 0; d < 7; d++) {
    const day = addDays(monday, d);
    const beside = [featureFor(addDays(day, -1)), featureFor(addDays(day, 1))];
    const today: HoleFeature[] = [];
    for (const par of sidePars(day)) {
      const fits = (f: HoleFeature) =>
        FEATURES[f].pars.includes(par) && f !== mains[d] && !today.includes(f);
      const f =
        all.find((f) => fits(f) && !used.has(f) && !mains.includes(f)) ??
        all.find((f) => fits(f) && !used.has(f) && !beside.includes(f)) ??
        all.find((f) => fits(f) && !beside.includes(f) && !week[d - 1]?.includes(f)) ??
        all.find(fits) ??
        "classic";
      used.add(f);
      today.push(f);
    }
    week.push(today as [HoleFeature, HoleFeature]);
  }
  sideWeeks.set(monday, week);
  return week;
}

/** What a variant's hole is: the day's own plan, or that of the hole beside it. */
export function holePlan(date: string, variant: number): DayPlan {
  const plan = dayPlan(date);
  const slot = slotOf(variant);
  if (!slot) return plan;
  let look = plan.look;
  if (THEMES[look.theme].special) {
    // (The Moon or a volcano is for the day's own hole: the others are in the park of the day.)
    const theme = parksFor(date)[plan.level];
    look = { theme, weather: pickWeather(theme, rngFor(`putty:weather:${date}`)()) };
  }
  return {
    ...plan,
    par: sidePars(date)[slot - 1],
    feature: sidesFor(date)[plan.level][slot - 1],
    look,
  };
}

/** Seed for a day's hole; `variant` moves to the next candidate when one is rejected. */
export const holeSeed = (date: string, variant = 0) =>
  hashString(`putty:hole:${date}${variant ? `:${variant}` : ""}`);

/**
 * The day's hole. `before`: as it was dealt and played before `RULES_EPOCH`,
 * for a round begun on an engine without those rules (see `LATE_UNTIL`).
 */
export function holeFor(date: string, variant = 0, before = false): GolfHole {
  const plan = holePlan(date, variant);
  const hole = generateHole(holeSeed(date, variant), {
    level: plan.level,
    look: plan.look,
    par: plan.par,
    feature: plan.feature,
    ...(date >= COURSE_EPOCH && { layout: 2 }),
    ...(date >= MORE_KINDS_EPOCH && { mixed: true }),
  });
  if (date >= BAG_EPOCH) {
    const rules = date >= RULES_EPOCH && !before;
    hole.bag = rules ? dealSports(date, variant, plan.par) : dealBag(date, variant, plan.par);
    hole.kit = rules ? 4 : date >= PHYSICS_EPOCH ? 3 : 2;
  }
  return hole;
}

// ── the dealt bag ─────────────────────────────────────────────────────────

/**
 * The first day a bag is dealt (earlier days keep the classic nine, so rounds
 * already played on them still check out). The hole's ground is the same
 * either way; only what's in the bag differs.
 */
export const BAG_EPOCH = "2026-12-18";
/**
 * The first day shots fly by real physics (see physics.ts). Rounds on earlier
 * days keep the shots they were played with, so they still check out. The kit
 * is part of a hole's fingerprint, so a host's pipeline has the bot look again
 * at every hole already reviewed from here on.
 */
export const PHYSICS_EPOCH = "2026-12-22";
/**
 * The first day holes are laid out with bends, greens and hazards of every
 * shape (see layout.ts). The newer kinds of hole follow from the next Monday,
 * `NEW_KINDS_EPOCH`, so the week they start in keeps the kinds it had.
 */
export const COURSE_EPOCH = PHYSICS_EPOCH;
/**
 * The first day the cup itself saves a stroke, the flagstick gives, and bags
 * have the wedge, Aeroring, new frisbee, Vortex, volleyball and field goal in, never two
 * of one sport.
 */
export const RULES_EPOCH = "2026-12-24";
/**
 * Until this day, a round begun before the engine was updated (in a time zone
 * ahead, or a tab left open) is still finished and checked by the rules it began with.
 */
export const LATE_UNTIL = "2026-12-26";
/** From this day bags are dealt afresh from every sport. Until then (the Long Drive event) no long item is taken out of one. */
export const FULL_DEAL_EPOCH = "2026-12-30";
/** Items dealt for a hole. */
export const BAG_SIZE = 9;
/** Items that get a long way off the tee: every bag has one (a par 5, two). */
const LONG: readonly ItemId[] = ["driver", "frisbee", "lacrosse", "bow"];
/** The same, once the later items are in. */
export const LONG_NOW: readonly ItemId[] = ["driver", "aeroring", "vortex", "lacrosse", "bow"];
/** Items that finish at the cup: every bag has one. */
const FINISH: readonly ItemId[] = ["croquet", "cornhole"];

/**
 * The bag for a date's hole: the same for everyone, some days without the
 * driver, some without the mallet. Nine of the fourteen items, always with something
 * long and something to finish with, longest first.
 */
export function dealBag(date: string, variant: number, par: number): ItemId[] {
  const rng = mulberry32(hashString(`bag:${date}:${variant}`));
  const pick = (from: readonly ItemId[], n: number, into: ItemId[]) => {
    const pool = from.filter((i) => !into.includes(i));
    for (let k = 0; k < n && pool.length; k++)
      into.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  };
  const bag: ItemId[] = [];
  pick(LONG, par >= 5 ? 2 : 1, bag);
  pick(FINISH, 1, bag);
  pick(FIRST_ITEMS, BAG_SIZE - bag.length, bag);
  return ITEMS.filter((i) => bag.includes(i));
}

/** The items there were before `RULES_EPOCH`, in their order then (the deal depends on it). */
const FIRST_ITEMS: readonly ItemId[] = ITEMS.filter(
  (i) => !["wedge", "aeroring", "flyer", "vortex", "volleyball", "fieldgoal"].includes(i),
);

/**
 * The first two days' holes were already reviewed and planned with their old
 * bags, and are never re-checked by the pipeline. Where the first deal of the
 * new items left the bot unable to finish one in about par, the deal that didn't.
 */
export const LAUNCH_DEALS: Record<string, number> = {
  "2026-12-24~0": 3,
  "2026-12-24~10": 2,
  "2026-12-25~0": 1,
  "2026-12-25~1": 1,
  "2026-12-25~2": 1,
  "2026-12-25~3": 2,
  "2026-12-25~6": 1,
};

/** A bag from `RULES_EPOCH`: like `dealBag`'s, from every sport and never two items of one. */
export function dealSports(date: string, variant: number, par: number): ItemId[] {
  const again = LAUNCH_DEALS[`${date}~${variant}`];
  const rng = mulberry32(hashString(`sports:${date}:${variant}${again ? `:${again}` : ""}`));
  for (let k = 0; k < 4; k++) rng();
  const one = <T>(from: readonly T[]): T => from[Math.floor(rng() * from.length)];
  const inOrder = (bag: ItemId[]) => ITEMS.filter((i) => bag.includes(i));
  if (date < FULL_DEAL_EPOCH) {
    const bag = dealBag(date, variant, par).map((i): ItemId => (i === "frisbee" ? "aeroring" : i));
    const has = (sport: string) => bag.some((i) => sportOf(i) === sport);
    /** Swap something in for a middling item (never a long one, or one to finish with). */
    const swapIn = (item: ItemId) => {
      const out = bag.filter(
        (i) => !LONG_NOW.includes(i) && !FINISH.includes(i) && i !== "baseball" && !NEW.has(i),
      );
      if (out.length) bag[bag.indexOf(one(out))] = item;
    };
    if (date === RULES_EPOCH || rng() < 0.5) swapIn("volleyball");
    // Only where there's already something longer, so it changes nobody's best drive.
    if (has("football") && (bag.includes("driver") || bag.includes("aeroring")) && rng() < 0.6)
      bag[bag.indexOf("football")] = "vortex";
    // Half of the footballs left are kicked instead (a draw of its own, so nothing else is dealt differently).
    const kick = mulberry32(hashString(`kick:${date}:${variant}`));
    for (let k = 0; k < 4; k++) kick();
    if (bag.includes("football") && kick() < 0.5) bag[bag.indexOf("football")] = "fieldgoal";
    if (!has("golf") && rng() < 0.6) swapIn("wedge");
    if (!has("disc") && rng() < 0.6) swapIn("flyer");
    return inOrder(bag);
  }
  const bag: ItemId[] = [];
  const pick = (from: readonly ItemId[], n: number) => {
    for (let k = 0; k < n; k++) {
      const pool = from.filter((i) => !bag.some((b) => sportOf(b) === sportOf(i)));
      if (pool.length) bag.push(one(pool));
    }
  };
  pick(LONG_NOW, par >= 5 ? 2 : 1);
  pick(FINISH, 1);
  pick(
    ITEMS.filter((i) => i !== "frisbee"),
    BAG_SIZE - bag.length,
  );
  return inOrder(bag);
}
const NEW: ReadonlySet<ItemId> = new Set([
  "wedge",
  "aeroring",
  "flyer",
  "vortex",
  "volleyball",
  "fieldgoal",
]);
