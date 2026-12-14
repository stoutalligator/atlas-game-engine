// Putty's look: a park theme, the weather and the wind for a day. All cosmetic
// except the wind, which moves things in the air (a lofted bag or disc); a
// rolling ball ignores it.

import type { Rng } from "../../core/rng.js";

export type ThemeId = "meadow" | "seaside" | "canyon" | "autumn" | "alpine" | "forest";
export type WeatherId = "sunny" | "overcast" | "sunset" | "rain" | "snow";
export type DecorKind = "tree" | "pine" | "palm" | "cactus" | "rock" | "bush" | "flowers";

export interface Theme {
  id: ThemeId;
  name: string;
  /** Ground around the course. */
  ground: string;
  groundFar: string;
  /** Putting surface (felt) and its darker mowing stripe. */
  felt: string;
  feltStripe: string;
  /** Rails along the lanes: top and inside face. */
  railTop: string;
  railFace: string;
  sand: string;
  water: string;
  waterHi: string;
  /** Distant hills on the horizon. */
  hills: string;
  hillsFar: string;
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
    feltStripe: "#2a9152",
    railTop: "#f4efe4",
    railFace: "#c9bfa8",
    sand: "#ecd9a0",
    water: "#3f9be0",
    waterHi: "#8fd0ff",
    hills: "#5fae4c",
    hillsFar: "#9bc9a0",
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
    feltStripe: "#1a8f7e",
    railTop: "#ffffff",
    railFace: "#cfd8dc",
    sand: "#fff1c4",
    water: "#2aa7d6",
    waterHi: "#a5ecff",
    hills: "#4fb3d9",
    hillsFar: "#9ad9ee",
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
    feltStripe: "#378357",
    railTop: "#f6e7d2",
    railFace: "#c99c70",
    sand: "#f3d29c",
    water: "#38a3c9",
    waterHi: "#97def0",
    hills: "#c46a3e",
    hillsFar: "#dc9a6b",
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
    feltStripe: "#378246",
    railTop: "#f3e9dc",
    railFace: "#b08a64",
    sand: "#e8d3a1",
    water: "#4a8fc4",
    waterHi: "#9cc8ec",
    hills: "#9a6a3c",
    hillsFar: "#c7a27a",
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
    feltStripe: "#2a8264",
    railTop: "#ffffff",
    railFace: "#a9bccc",
    sand: "#e6dcc4",
    water: "#5aa8d8",
    waterHi: "#c8ecff",
    hills: "#9fb4c8",
    hillsFar: "#d4e0ec",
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
    feltStripe: "#2a7d4d",
    railTop: "#b07a4c",
    railFace: "#7d5233",
    sand: "#dcc79a",
    water: "#3a84ad",
    waterHi: "#93cde8",
    hills: "#3d6b48",
    hillsFar: "#86a593",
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
  const themes = Object.keys(THEMES) as ThemeId[];
  const theme = day?.theme ?? themes[Math.floor(rng() * themes.length)];
  if (day) rng();
  const roll = rng();
  const weather = day?.weather ?? pickWeather(theme, roll);
  // Calm some days; stronger as the week goes on (level 0 = Monday … 6 = Sunday).
  const calm = rng() < 0.2 - level * 0.02;
  const speed = calm ? 0 : Math.round((1 + level * 0.9 + rng() * 3) * 10) / 10;
  return { theme, weather, wind: { angle: rng() * Math.PI * 2, speed } };
}
