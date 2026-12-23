// A Putty day: one hole, played with the bag. Difficulty follows the weekday:
// Monday a short, open par 3, working up through par 4s to long par 5s with
// doglegs, water carries and small greens at the weekend. The park and the
// hole's feature (an island green, a valley…) rotate through the week, never
// the same two days running. Some weekends bring a rare hole (a volcano, a
// causeway).

import { addDays, dayIndex, weekday } from "../../core/daily.js";
import { hashString, mulberry32 } from "../../core/rng.js";
import { FEATURES, type GolfHole, type HoleFeature, RARE_V2_EPOCH, generateHole } from "./hole.js";
import { ITEMS, type ItemId } from "./items.js";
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

/** Seed for a day's hole; `variant` moves to the next candidate when one is rejected. */
export const holeSeed = (date: string, variant = 0) =>
  hashString(`putty:hole:${date}${variant ? `:${variant}` : ""}`);

/** The day's hole. */
export function holeFor(date: string, variant = 0): GolfHole {
  const plan = dayPlan(date);
  const hole = generateHole(holeSeed(date, variant), {
    level: plan.level,
    look: plan.look,
    par: plan.par,
    feature: plan.feature,
    ...(date >= COURSE_EPOCH && { layout: 2 }),
  });
  if (date >= BAG_EPOCH) {
    hole.bag = dealBag(date, variant, plan.par);
    hole.kit = date >= PHYSICS_EPOCH ? 3 : 2;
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
/** Items dealt for a hole. */
export const BAG_SIZE = 9;
/** Items that get a long way off the tee: every bag has one (a par 5, two). */
const LONG: readonly ItemId[] = ["driver", "frisbee", "lacrosse", "bow"];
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
  pick(ITEMS, BAG_SIZE - bag.length, bag);
  return ITEMS.filter((i) => bag.includes(i));
}
