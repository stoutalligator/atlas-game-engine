// A Putty day: one par-5 hole, played with the bag. Difficulty follows the
// weekday (Monday wide open, Sunday doglegs, water carries and small greens);
// the park rotates through the week, never the same two days running.

import { addDays, dayIndex, weekday } from "../../core/daily.js";
import { hashString, mulberry32 } from "../../core/rng.js";
import { type GolfHole, generateHole } from "./hole.js";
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
  const all = Object.keys(THEMES) as ThemeId[];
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

/** The park and weather for a day: the hole is played in them. */
export function dayLook(date: string): DayLook {
  const theme = parksFor(date)[levelForWeekday(weekday(date))];
  const rng = mulberry32(hashString(`putty:weather:${date}`));
  for (let k = 0; k < 4; k++) rng();
  return { theme, weather: pickWeather(theme, rng()) };
}

export interface DayPlan {
  date: string;
  /** Putty #n. */
  number: number;
  /** 0 = Monday (easiest) … 6 = Sunday (hardest). */
  level: number;
  look: DayLook;
}

export function dayPlan(date: string): DayPlan {
  const level = levelForWeekday(weekday(date));
  return {
    date,
    number: Math.max(1, dayIndex(date) - dayIndex(PUTTY_EPOCH) + 1),
    level,
    look: dayLook(date),
  };
}

/** Seed for a day's hole; `variant` moves to the next candidate when one is rejected. */
export const holeSeed = (date: string, variant = 0) =>
  hashString(`putty:hole:${date}${variant ? `:${variant}` : ""}`);

/** The day's hole. */
export function holeFor(date: string, variant = 0): GolfHole {
  const plan = dayPlan(date);
  return generateHole(holeSeed(date, variant), { level: plan.level, look: plan.look });
}
