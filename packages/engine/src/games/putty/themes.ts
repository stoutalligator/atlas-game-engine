// Putty's look: a park theme, the weather and the wind for a day. All cosmetic
// except the wind, which moves things in the air (a lofted bag or disc); a
// rolling ball ignores it.

import type { Rng } from "../../core/rng.js";

export type ThemeId =
  | "meadow"
  | "seaside"
  | "canyon"
  | "autumn"
  | "alpine"
  | "forest"
  | "volcano"
  | "sky"
  | "city"
  | "moon"
  | "glacier"
  | "dunes"
  | "night"
  | "reef";
export type WeatherId =
  | "sunny"
  | "overcast"
  | "sunset"
  | "rain"
  | "snow"
  | "ash"
  | "space"
  | "night"
  | "underwater";
export type DecorKind = "tree" | "pine" | "palm" | "cactus" | "rock" | "bush" | "flowers" | "coral";

export interface Theme {
  id: ThemeId;
  name: string;
  /** Only for the hole that calls for it (a volcano): never in the weekly rotation. */
  special?: boolean;
  /** What lies past the horizon instead of the park's hills. */
  horizon?: "clouds" | "skyline" | "moon";
  /** Decorations scattered around the course, by weight. */
  decor: [DecorKind, number][];
  flag: string;
  /** The weather this park gets, by weight. */
  weathers: [WeatherId, number][];
}

export const THEMES: Record<ThemeId, Theme> = {
  meadow: {
    id: "meadow",
    name: "Meadow",
    decor: [
      ["tree", 6],
      ["bush", 3],
      ["flowers", 3],
      ["rock", 1],
    ],
    flag: "#ef4444",
    weathers: [
      ["sunny", 5],
      ["overcast", 2],
      ["sunset", 2],
      ["rain", 1],
    ],
  },
  seaside: {
    id: "seaside",
    name: "Seaside",
    decor: [
      ["palm", 6],
      ["rock", 2],
      ["bush", 2],
    ],
    flag: "#f97316",
    weathers: [
      ["sunny", 6],
      ["sunset", 3],
      ["overcast", 1],
    ],
  },
  canyon: {
    id: "canyon",
    name: "Desert Canyon",
    decor: [
      ["cactus", 6],
      ["rock", 4],
      ["bush", 1],
    ],
    flag: "#2563eb",
    weathers: [
      ["sunny", 6],
      ["sunset", 4],
    ],
  },
  autumn: {
    id: "autumn",
    name: "Autumn Woods",
    decor: [
      ["tree", 7],
      ["bush", 2],
      ["rock", 1],
    ],
    flag: "#7c3aed",
    weathers: [
      ["overcast", 3],
      ["sunny", 3],
      ["sunset", 2],
      ["rain", 2],
    ],
  },
  alpine: {
    id: "alpine",
    name: "Snowy Alpine",
    decor: [
      ["pine", 8],
      ["rock", 2],
    ],
    flag: "#dc2626",
    weathers: [
      ["snow", 5],
      ["sunny", 4],
      ["overcast", 1],
    ],
  },
  forest: {
    id: "forest",
    name: "Pine Forest",
    decor: [
      ["pine", 7],
      ["tree", 3],
      ["bush", 3],
      ["rock", 2],
    ],
    flag: "#facc15",
    weathers: [
      ["rain", 5],
      ["overcast", 3],
      ["sunny", 2],
    ],
  },
  volcano: {
    id: "volcano",
    name: "Volcano",
    special: true,
    decor: [
      ["rock", 6],
      ["palm", 2],
      ["bush", 1],
    ],
    flag: "#facc15",
    weathers: [["ash", 1]],
  },
  sky: {
    id: "sky",
    name: "Sky Islands",
    special: true,
    horizon: "clouds",
    // The islands' undersides: earth and roots.
    decor: [
      ["tree", 6],
      ["flowers", 3],
      ["bush", 2],
    ],
    flag: "#ef4444",
    weathers: [
      ["sunny", 5],
      ["sunset", 3],
    ],
  },
  city: {
    id: "city",
    name: "Downtown",
    special: true,
    horizon: "skyline",
    // The street far below.
    // The buildings' walls.
    decor: [
      ["tree", 4],
      ["bush", 3],
    ],
    flag: "#f97316",
    weathers: [
      ["sunny", 4],
      ["sunset", 4],
      ["overcast", 2],
    ],
  },
  moon: {
    id: "moon",
    name: "The Moon",
    special: true,
    horizon: "moon",
    decor: [["rock", 1]],
    flag: "#3b82f6",
    weathers: [["space", 1]],
  },
  glacier: {
    id: "glacier",
    name: "Glacier",
    special: true,
    // Crevasses: deep blue ice.
    decor: [
      ["pine", 3],
      ["rock", 4],
    ],
    flag: "#dc2626",
    weathers: [
      ["sunny", 5],
      ["snow", 3],
      ["overcast", 1],
    ],
  },
  dunes: {
    id: "dunes",
    name: "Dune Sea",
    special: true,
    decor: [
      ["cactus", 3],
      ["rock", 3],
      ["palm", 2],
    ],
    flag: "#2563eb",
    weathers: [
      ["sunny", 6],
      ["sunset", 4],
    ],
  },
  // Parks only the later rare holes play in (never in the weekly rotation).
  night: {
    id: "night",
    name: "Floodlit Park",
    special: true,
    decor: [
      ["tree", 6],
      ["bush", 3],
      ["rock", 1],
    ],
    flag: "#22d3ee",
    weathers: [["night", 1]],
  },

  reef: {
    id: "reef",
    name: "Coral Reef",
    special: true,
    // Trenches: deep blue.
    decor: [
      ["coral", 6],
      ["rock", 3],
      ["palm", 2],
    ],
    flag: "#f472b6",
    weathers: [["underwater", 1]],
  },
};

export interface Weather {
  id: WeatherId;
  name: string;
  skyTop: string;
  skyBottom: string;
  /** Multiplied over the whole scene (light), and its strength 0–1. */
  tint: string;
  tintAlpha: number;
  sun: boolean;
  clouds: number;
}

export const WEATHER: Record<WeatherId, Weather> = {
  sunny: {
    id: "sunny",
    name: "Sunny",
    skyTop: "#4aa8f0",
    skyBottom: "#bfe6ff",
    tint: "#ffffff",
    tintAlpha: 0,
    sun: true,
    clouds: 3,
  },
  overcast: {
    id: "overcast",
    name: "Overcast",
    skyTop: "#8fa3b5",
    skyBottom: "#d3dce4",
    tint: "#5c6f82",
    tintAlpha: 0.16,
    sun: false,
    clouds: 7,
  },
  sunset: {
    id: "sunset",
    name: "Sunset",
    skyTop: "#5b4b9a",
    skyBottom: "#ffb27a",
    tint: "#ff8a4c",
    tintAlpha: 0.14,
    sun: true,
    clouds: 4,
  },
  rain: {
    id: "rain",
    name: "Light rain",
    skyTop: "#6f8193",
    skyBottom: "#b7c3cf",
    tint: "#36506b",
    tintAlpha: 0.2,
    sun: false,
    clouds: 8,
  },
  snow: {
    id: "snow",
    name: "Snowing",
    skyTop: "#9fb2c6",
    skyBottom: "#e4ebf2",
    tint: "#8aa2bd",
    tintAlpha: 0.1,
    sun: false,
    clouds: 8,
  },
  ash: {
    id: "ash",
    name: "Ash and embers",
    skyTop: "#2e2430",
    skyBottom: "#d0683a",
    tint: "#ff7a3c",
    tintAlpha: 0.12,
    sun: false,
    clouds: 7,
  },
  space: {
    id: "space",
    name: "No air, no wind",
    skyTop: "#02030a",
    skyBottom: "#141829",
    tint: "#ffffff",
    tintAlpha: 0,
    sun: true,
    clouds: 0,
  },
  night: {
    id: "night",
    name: "Under the lights",
    skyTop: "#040818",
    skyBottom: "#1b2a4e",
    tint: "#26366e",
    tintAlpha: 0.42,
    sun: false,
    clouds: 1,
  },
  underwater: {
    id: "underwater",
    name: "Underwater",
    skyTop: "#0b4f72",
    skyBottom: "#3fa6b8",
    tint: "#1d7f9a",
    tintAlpha: 0.22,
    sun: false,
    clouds: 0,
  },
};

export interface Wind {
  /** Direction the wind blows towards, radians in world space. */
  angle: number;
  /** m/s. */
  speed: number;
}

/** A theme and weather shared by a whole day. */
export interface DayLook {
  theme: ThemeId;
  weather: WeatherId;
}

/** A weather for a theme, by its weights. */
export function pickWeather(theme: ThemeId, r: number): WeatherId {
  const list = THEMES[theme].weathers;
  const total = list.reduce((s, [, w]) => s + w, 0);
  let x = r * total;
  for (const [id, w] of list) {
    x -= w;
    if (x < 0) return id;
  }
  return list[list.length - 1][0];
}

/**
 * A course's look and wind. The theme and weather come from the day when it is
 * given (every course of a day shares them); the draws are made either way, so
 * the rest of a course doesn't depend on it.
 */
export function pickLook(
  rng: Rng,
  level: number,
  day?: DayLook,
): { theme: ThemeId; weather: WeatherId; wind: Wind } {
  const themes = (Object.keys(THEMES) as ThemeId[]).filter((t) => !THEMES[t].special);
  const theme = day?.theme ?? themes[Math.floor(rng() * themes.length)];
  if (day) rng();
  const roll = rng();
  const weather = day?.weather ?? pickWeather(theme, roll);
  // Calm some days; stronger as the week goes on (level 0 = Monday … 6 = Sunday).
  const calm = rng() < 0.2 - level * 0.02;
  const speed = calm ? 0 : Math.round((1 + level * 0.9 + rng() * 3) * 10) / 10;
  return { theme, weather, wind: { angle: rng() * Math.PI * 2, speed } };
}
