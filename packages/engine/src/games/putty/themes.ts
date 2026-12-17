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
  | "canopy"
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
  /** Ground around the course. */
  ground: string;
  groundFar: string;
  /** The green (and the base of the fairway's colour). */
  felt: string;
  sand: string;
  water: string;
  waterHi: string;
  /** Distant hills on the horizon. */
  hills: string;
  hillsFar: string;
  /** Bare rock: cliffs, canyon walls and the rocks scattered about. */
  rock: string;
  /** Only for the hole that calls for it (a volcano): never in the weekly rotation. */
  special?: boolean;
  /** The playing surface's own colours where it isn't grass (ice, regolith, roof turf). */
  turf?: { fairway: string; rough: string };
  /** What lies past the horizon instead of the park's hills. */
  horizon?: "clouds" | "skyline" | "moon" | "canopy";
  /** Decorations scattered around the course, by weight. */
  decor: [DecorKind, number][];
  /** Canopy colours for trees. */
  leaves: string[];
  flag: string;
  /** The weather this park gets, by weight. */
  weathers: [WeatherId, number][];
}

export const THEMES: Record<ThemeId, Theme> = {
  meadow: {
    id: "meadow",
    name: "Meadow",
    ground: "#7cc35f",
    groundFar: "#93cf73",
    felt: "#2f9e5a",
    sand: "#ecd9a0",
    water: "#3f9be0",
    waterHi: "#8fd0ff",
    hills: "#5fae4c",
    hillsFar: "#9bc9a0",
    rock: "#9aa3ab",
    decor: [
      ["tree", 6],
      ["bush", 3],
      ["flowers", 3],
      ["rock", 1],
    ],
    leaves: ["#3e9a43", "#4fae4a", "#2f8a3e"],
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
    ground: "#f0dca6",
    groundFar: "#f4e4b8",
    felt: "#1f9d8b",
    sand: "#fff1c4",
    water: "#2aa7d6",
    waterHi: "#a5ecff",
    hills: "#4fb3d9",
    hillsFar: "#9ad9ee",
    rock: "#c9b18c",
    decor: [
      ["palm", 6],
      ["rock", 2],
      ["bush", 2],
    ],
    leaves: ["#2e9e57", "#3bb36a"],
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
    ground: "#e2a86b",
    groundFar: "#e9b985",
    felt: "#3d8f63",
    sand: "#f3d29c",
    water: "#38a3c9",
    waterHi: "#97def0",
    hills: "#c46a3e",
    hillsFar: "#dc9a6b",
    rock: "#b5653b",
    decor: [
      ["cactus", 6],
      ["rock", 4],
      ["bush", 1],
    ],
    leaves: ["#6b8f3a"],
    flag: "#2563eb",
    weathers: [
      ["sunny", 6],
      ["sunset", 4],
    ],
  },
  autumn: {
    id: "autumn",
    name: "Autumn Woods",
    ground: "#a7b45b",
    groundFar: "#b8bf75",
    felt: "#3f8f4f",
    sand: "#e8d3a1",
    water: "#4a8fc4",
    waterHi: "#9cc8ec",
    hills: "#9a6a3c",
    hillsFar: "#c7a27a",
    rock: "#9b8b78",
    decor: [
      ["tree", 7],
      ["bush", 2],
      ["rock", 1],
    ],
    leaves: ["#e0742d", "#f2a23a", "#c8452c", "#e8c547"],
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
    ground: "#eef3f8",
    groundFar: "#f6f9fc",
    felt: "#2f8f6f",
    sand: "#e6dcc4",
    water: "#5aa8d8",
    waterHi: "#c8ecff",
    hills: "#9fb4c8",
    hillsFar: "#d4e0ec",
    rock: "#8f9aa6",
    decor: [
      ["pine", 8],
      ["rock", 2],
    ],
    leaves: ["#2f6f52", "#3a7f5e"],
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
    ground: "#5f8f4e",
    groundFar: "#76a067",
    felt: "#2f8a55",
    sand: "#dcc79a",
    water: "#3a84ad",
    waterHi: "#93cde8",
    hills: "#3d6b48",
    hillsFar: "#86a593",
    rock: "#7f8781",
    decor: [
      ["pine", 7],
      ["tree", 3],
      ["bush", 3],
      ["rock", 2],
    ],
    leaves: ["#2f6f3e", "#3d8048", "#28603a"],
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
    ground: "#4a403b",
    groundFar: "#3e322e",
    felt: "#2f8a55",
    sand: "#3b3634",
    water: "#ff5a1f",
    waterHi: "#ffd166",
    hills: "#2c2422",
    hillsFar: "#6b4436",
    rock: "#2f2725",
    decor: [
      ["rock", 6],
      ["palm", 2],
      ["bush", 1],
    ],
    leaves: ["#3f7f3a", "#4d8f40"],
    flag: "#facc15",
    weathers: [["ash", 1]],
  },
  sky: {
    id: "sky",
    name: "Sky Islands",
    special: true,
    horizon: "clouds",
    ground: "#6cc35a",
    groundFar: "#e8f3fb",
    felt: "#2f9e5a",
    sand: "#efd9a0",
    water: "#47a8e8",
    waterHi: "#a9dcff",
    hills: "#ffffff",
    hillsFar: "#e3eef7",
    // The islands' undersides: earth and roots.
    rock: "#8a6a4f",
    decor: [
      ["tree", 6],
      ["flowers", 3],
      ["bush", 2],
    ],
    leaves: ["#3e9a43", "#4fae4a", "#62b84f"],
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
    ground: "#4b5563",
    groundFar: "#6b7280",
    felt: "#2f9e5a",
    sand: "#d6cbb5",
    water: "#38bdf8",
    waterHi: "#bae6fd",
    hills: "#475569",
    hillsFar: "#94a3b8",
    // The buildings' walls.
    rock: "#7c8a9e",
    turf: { fairway: "#5fbf6a", rough: "#9aa3ad" },
    decor: [
      ["tree", 4],
      ["bush", 3],
    ],
    leaves: ["#3e9a43", "#4fae4a"],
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
    ground: "#9a9ca3",
    groundFar: "#7d8088",
    felt: "#3fae6c",
    sand: "#d9d9de",
    water: "#3f9be0",
    waterHi: "#8fd0ff",
    hills: "#55585f",
    hillsFar: "#7b7e86",
    rock: "#6b6e75",
    turf: { fairway: "#b9bbc2", rough: "#8e9098" },
    decor: [["rock", 1]],
    leaves: ["#3fae6c"],
    flag: "#3b82f6",
    weathers: [["space", 1]],
  },
  glacier: {
    id: "glacier",
    name: "Glacier",
    special: true,
    ground: "#f4f8fc",
    groundFar: "#fbfdff",
    felt: "#2f8f6f",
    sand: "#ffffff",
    // Crevasses: deep blue ice.
    water: "#1e5f8f",
    waterHi: "#7cc6f0",
    hills: "#a9bfd4",
    hillsFar: "#dbe7f2",
    rock: "#7f8fa0",
    turf: { fairway: "#bfe4f5", rough: "#e9f1f7" },
    decor: [
      ["pine", 3],
      ["rock", 4],
    ],
    leaves: ["#2f6f52", "#3a7f5e"],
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
    ground: "#ecc98a",
    groundFar: "#f2d7a2",
    felt: "#3d9a5e",
    sand: "#f0d49a",
    water: "#2fb0c9",
    waterHi: "#a7ecf5",
    hills: "#dca866",
    hillsFar: "#efcf98",
    rock: "#c08a52",
    decor: [
      ["cactus", 3],
      ["rock", 3],
      ["palm", 2],
    ],
    leaves: ["#3a9a4f", "#4caf5c"],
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
    ground: "#5f9a4e",
    groundFar: "#4f8442",
    felt: "#2f9e5a",
    sand: "#e6d39c",
    water: "#2f6fa8",
    waterHi: "#7fb8e8",
    hills: "#2f4f3a",
    hillsFar: "#3a5068",
    rock: "#8a929a",
    decor: [
      ["tree", 6],
      ["bush", 3],
      ["rock", 1],
    ],
    leaves: ["#3e9a43", "#2f8a3e"],
    flag: "#22d3ee",
    weathers: [["night", 1]],
  },
  canopy: {
    id: "canopy",
    name: "Treetops",
    special: true,
    horizon: "canopy",
    // The forest floor, far below.
    ground: "#2f5d2a",
    groundFar: "#4f7f4a",
    felt: "#2f9e5a",
    sand: "#e9d6a0",
    water: "#3f9be0",
    waterHi: "#8fd0ff",
    hills: "#2f6b34",
    hillsFar: "#7fae84",
    // The platforms' undersides: bark and branches.
    rock: "#6b4a2f",
    turf: { fairway: "#7cc35f", rough: "#3f8f3a" },
    decor: [
      ["tree", 6],
      ["bush", 3],
      ["flowers", 1],
    ],
    leaves: ["#3e9a43", "#4fae4a", "#2f8a3e"],
    flag: "#f97316",
    weathers: [
      ["sunny", 4],
      ["sunset", 2],
      ["overcast", 1],
    ],
  },
  reef: {
    id: "reef",
    name: "Coral Reef",
    special: true,
    ground: "#d8c28e",
    groundFar: "#4f9fb0",
    felt: "#2fa37f",
    sand: "#f4e3b3",
    // Trenches: deep blue.
    water: "#0d3b66",
    waterHi: "#3f8fc8",
    hills: "#2a7f96",
    hillsFar: "#5fb3c4",
    rock: "#8a7aa0",
    turf: { fairway: "#6cc49f", rough: "#8fb88a" },
    decor: [
      ["coral", 6],
      ["rock", 3],
      ["palm", 2],
    ],
    leaves: ["#2e8b57", "#3aa676", "#4fbf8a"],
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
