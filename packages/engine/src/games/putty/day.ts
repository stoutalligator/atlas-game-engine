// A Putty day: three courses of one sport. Each week the four sports are
// shuffled across the seven days (every sport gets one or two days, and no
// sport is played two days running, across week boundaries too). Difficulty
// follows the weekday: Monday is easiest, Sunday hardest.

import { addDays, weekday } from "../../core/daily.js";
import { hashString, mulberry32 } from "../../core/rng.js";
import { levelForWeekday } from "./course.js";
import { type DayLook, THEMES, type ThemeId, pickWeather } from "./themes.js";

export type Sport = "mini" | "bowling" | "cornhole" | "disc";
export const SPORTS: readonly Sport[] = ["mini", "bowling", "cornhole", "disc"];

export const SPORT_NAMES: Record<Sport, string> = {
  mini: "Mini golf",
  bowling: "Bowling",
  cornhole: "Cornhole",
  disc: "Disc golf",
};
export const SPORT_EMOJI: Record<Sport, string> = {
  mini: "⛳",
  bowling: "🎳",
  cornhole: "🌽",
  disc: "🥏",
};

/** Courses in a day. */
export const HOLES_PER_DAY = 3;

/** The first Monday of the schedule; weeks before it are shuffled without the cross-week rule. */
const SCHEDULE_EPOCH = "2026-01-05";

const mondayOf = (date: string) => addDays(date, -levelForWeekday(weekday(date)));

/** One week's order, Monday first, given the sport played the day before that Monday. */
export function weekOrder(monday: string, before: Sport | null): Sport[] {
  const rng = mulberry32(hashString(`putty:week:${monday}`));
  for (let k = 0; k < 4; k++) rng();
  // Three sports get two days and one gets a single day.
  const single = SPORTS[Math.floor(rng() * SPORTS.length)];
  for (let attempt = 0; attempt < 200; attempt++) {
    const bag: Sport[] = SPORTS.flatMap((s) => (s === single ? [s] : [s, s]));
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    if (bag[0] === before) continue;
    if (bag.every((s, i) => i === 0 || s !== bag[i - 1])) return bag;
  }
  // Always reachable in practice; a fixed safe order otherwise.
  const fallback: Sport[] = ["mini", "bowling", "cornhole", "disc", "mini", "bowling", "cornhole"];
  return fallback[0] === before ? [...fallback.slice(1), "disc"] : fallback;
}

const weeks = new Map<string, Sport[]>();

/** The week's order for the week holding `date`. */
export function weekFor(date: string): Sport[] {
  const monday = mondayOf(date);
  const hit = weeks.get(monday);
  if (hit) return hit;
  let order: Sport[];
  if (monday <= SCHEDULE_EPOCH) order = weekOrder(monday, null);
  else {
    const prev = weekFor(addDays(monday, -7));
    order = weekOrder(monday, prev[6]);
  }
  weeks.set(monday, order);
  return order;
}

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

/** The park and weather for a day: all three of its courses share them. */
export function dayLook(date: string): DayLook {
  const theme = parksFor(date)[levelForWeekday(weekday(date))];
  const rng = mulberry32(hashString(`putty:weather:${date}`));
  for (let k = 0; k < 4; k++) rng();
  return { theme, weather: pickWeather(theme, rng()) };
}

export interface DayPlan {
  date: string;
  sport: Sport;
  /** 0 = Monday (easiest) … 6 = Sunday (hardest). */
  level: number;
  look: DayLook;
}

export function dayPlan(date: string): DayPlan {
  const level = levelForWeekday(weekday(date));
  return { date, sport: weekFor(date)[level], level, look: dayLook(date) };
}

/** Seed for one course of a day; `variant` moves to the next candidate when one is rejected. */
export const courseSeed = (sport: Sport, date: string, index: number, variant = 0) =>
  hashString(`putty:${sport}:${date}:${index}${variant ? `:${variant}` : ""}`);
