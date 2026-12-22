// How each park and each weather looks: the ground's colours (on the course and
// on the maps), what grows round about, and the light and sky. (The names and
// flag colours are in themes.ts.)

import type { ThemeId, WeatherId } from "../themes.js";

type V3 = [number, number, number];

export interface ParkLook {
  fair: string;
  rough: string;
  green: string;
  /** Past the boundary, and the hills beyond. */
  out: string;
  far: string;
  sand: string;
  water: string;
  deep: string;
  rock: string;
  leaves: string[];
  /** Blades of grass on the course, and whether they carry on past the boundary. */
  blades: number;
  wild: boolean;
  /** How high the hills on the horizon stand, metres. */
  hills: number;
  /** What the woods round the course are, and how thick (0 none … 1). */
  woods: "tree" | "pine" | "palm" | "cactus" | "rock" | null;
  thick: number;
}

const park = (over: Partial<ParkLook>): ParkLook => ({
  fair: "#83cf50",
  rough: "#3f9440",
  green: "#b2ec84",
  out: "#6db648",
  far: "#4f9a48",
  sand: "#f6e2ae",
  water: "#5cc4d8",
  deep: "#1f78b8",
  rock: "#9a958c",
  leaves: ["#62bd4a", "#86cc50", "#48a852"],
  blades: 1,
  wild: true,
  hills: 165,
  woods: "tree",
  thick: 1,
  ...over,
});

export const PARKS: Record<ThemeId, ParkLook> = {
  meadow: park({}),
  seaside: park({
    fair: "#7fd06a",
    rough: "#4a9c56",
    green: "#aeeb92",
    out: "#f0dcaa",
    far: "#7fb48a",
    sand: "#fff0c6",
    water: "#4fd6dc",
    deep: "#1684c4",
    rock: "#cdb48e",
    leaves: ["#4fb35c", "#6cc460", "#3da35a"],
    wild: false,
    hills: 70,
    woods: "palm",
    thick: 0.35,
  }),
  canyon: park({
    fair: "#8cc658",
    rough: "#6f9a4a",
    green: "#b4e584",
    out: "#dca36a",
    far: "#c4754a",
    sand: "#f5d49e",
    water: "#48bccb",
    deep: "#1c7da6",
    rock: "#c2693c",
    leaves: ["#8aa84c", "#a0b457"],
    wild: false,
    hills: 230,
    woods: "cactus",
    thick: 0.2,
  }),
  autumn: park({
    fair: "#9cc653",
    rough: "#7f9440",
    green: "#bfe680",
    out: "#b0a550",
    far: "#a8743a",
    sand: "#ecd7a6",
    water: "#5aa9d0",
    deep: "#2a669c",
    rock: "#9b8b78",
    leaves: ["#ee7a28", "#f6ac34", "#d64a2a", "#eccb48"],
    hills: 190,
  }),
  alpine: park({
    fair: "#79c265",
    rough: "#5c9468",
    green: "#a9e58f",
    out: "#eef4fb",
    far: "#dbe7f4",
    sand: "#ecdfc2",
    water: "#7ccbe6",
    deep: "#2c7eb6",
    rock: "#8a95a3",
    leaves: ["#3d8a60", "#4a9a6c", "#357a58"],
    wild: false,
    hills: 460,
    woods: "pine",
    thick: 0.8,
  }),
  forest: park({
    fair: "#71bd52",
    rough: "#33783c",
    green: "#a6e07e",
    out: "#4f8a42",
    far: "#33693f",
    sand: "#e3cf9f",
    water: "#4fa6b6",
    deep: "#1b5f84",
    rock: "#7f8781",
    leaves: ["#348248", "#46964e", "#2b7340"],
    hills: 260,
    woods: "pine",
  }),
  volcano: park({
    fair: "#6fb552",
    rough: "#4b7a40",
    green: "#a2dc78",
    out: "#463c38",
    far: "#3b302d",
    sand: "#4c4643",
    water: "#ff6a1f",
    deep: "#7a1204",
    rock: "#41352f",
    leaves: ["#4f8f45", "#639c48"],
    wild: false,
    hills: 260,
    woods: "rock",
    thick: 0.2,
  }),
  sky: park({ rough: "#4aa048", rock: "#96704f", hills: 0, woods: null }),
  city: park({
    fair: "#74ca66",
    rough: "#a3abb4",
    green: "#a6e58a",
    out: "#8b95a1",
    far: "#7b8794",
    sand: "#e2d5ba",
    water: "#56c8ee",
    deep: "#1c84bd",
    rock: "#8b97a8",
    blades: 0,
    wild: false,
    hills: 0,
    woods: null,
  }),
  moon: park({
    fair: "#c3c5cc",
    rough: "#8f9199",
    green: "#7fdc98",
    out: "#96989f",
    far: "#7c7e86",
    sand: "#dcdde2",
    rock: "#7c7f87",
    blades: 0,
    wild: false,
    hills: 130,
    woods: "rock",
    thick: 0.25,
  }),
  glacier: park({
    fair: "#b4e3f6",
    rough: "#e6eff7",
    green: "#9fe2a4",
    out: "#f3f8fd",
    far: "#d6e6f4",
    sand: "#ffffff",
    water: "#9adcf8",
    deep: "#0a3a66",
    rock: "#7f90a3",
    leaves: ["#3d8a60", "#4a9a6c"],
    blades: 0,
    wild: false,
    hills: 520,
    woods: "pine",
    thick: 0.2,
  }),
  dunes: park({
    fair: "#84c95c",
    rough: "#6da24c",
    green: "#b0ea86",
    out: "#efcb8a",
    far: "#e2b06c",
    sand: "#f4d597",
    water: "#48cdd6",
    deep: "#1588a6",
    rock: "#c48f56",
    leaves: ["#4cae58", "#66bd5e"],
    wild: false,
    hills: 120,
    woods: "cactus",
    thick: 0.12,
  }),
  night: park({ hills: 120, thick: 0.8 }),
  reef: park({
    fair: "#6fcda0",
    rough: "#5c9f80",
    green: "#9fe8bc",
    out: "#dcc794",
    far: "#5fa3a8",
    sand: "#f6e6b8",
    water: "#2f7fb8",
    deep: "#041c3c",
    rock: "#8d7ba6",
    leaves: ["#3aa06a", "#58b57c", "#2e8b62"],
    blades: 0.7,
    wild: false,
    hills: 90,
    woods: "rock",
    thick: 0.25,
  }),
};

export interface SkyLook {
  top: string;
  low: string;
  /** Sunlight, and the light from the sky above and off the ground below. */
  sun: V3;
  up: V3;
  down: V3;
  /** The sun's height (radians) and how far round from the line of play it is. */
  el: number;
  az: number;
  /** Air thickness: one over the distance things fade at, metres. */
  haze: number;
  /** Share of the sky that's cloud in an overcast sky; `puffs` for fair-weather clouds. */
  cloud: number;
  puffs: number;
  mode: "day" | "night" | "space" | "sea";
}

const sky = (over: Partial<SkyLook>): SkyLook => ({
  top: "#2378e4",
  low: "#c4e8ff",
  sun: [1.2, 1.06, 0.78],
  up: [0.26, 0.36, 0.52],
  down: [0.14, 0.17, 0.13],
  el: 0.68,
  az: 1.95,
  haze: 1 / 1500,
  cloud: 0,
  puffs: 7,
  mode: "day",
  ...over,
});

export const SKIES: Record<WeatherId, SkyLook> = {
  sunny: sky({}),
  overcast: sky({
    top: "#7f9bb8",
    low: "#dbe4ec",
    sun: [0.62, 0.62, 0.6],
    up: [0.42, 0.47, 0.55],
    down: [0.17, 0.18, 0.17],
    haze: 1 / 1000,
    cloud: 0.75,
    puffs: 0,
  }),
  sunset: sky({
    top: "#5a57ae",
    low: "#ffb888",
    sun: [1.35, 0.78, 0.42],
    up: [0.34, 0.31, 0.46],
    down: [0.18, 0.14, 0.12],
    el: 0.3,
    az: 1.15,
    haze: 1 / 1200,
    puffs: 5,
  }),
  rain: sky({
    top: "#66798d",
    low: "#b9c6d1",
    sun: [0.42, 0.45, 0.48],
    up: [0.36, 0.42, 0.5],
    down: [0.15, 0.17, 0.17],
    haze: 1 / 620,
    cloud: 0.95,
    puffs: 0,
  }),
  snow: sky({
    top: "#9db2c8",
    low: "#e8eff6",
    sun: [0.58, 0.6, 0.64],
    up: [0.42, 0.48, 0.58],
    down: [0.22, 0.24, 0.27],
    haze: 1 / 520,
    cloud: 0.9,
    puffs: 0,
  }),
  ash: sky({
    top: "#33262e",
    low: "#c9683c",
    sun: [1.2, 0.74, 0.46],
    up: [0.42, 0.34, 0.33],
    down: [0.26, 0.13, 0.08],
    el: 0.5,
    haze: 1 / 1100,
    cloud: 0.7,
    puffs: 0,
  }),
  space: sky({
    top: "#010208",
    low: "#05070f",
    sun: [1.5, 1.46, 1.38],
    up: [0.1, 0.11, 0.14],
    down: [0.09, 0.09, 0.1],
    el: 0.52,
    haze: 1 / 90000,
    puffs: 0,
    mode: "space",
  }),
  night: sky({
    top: "#050a1e",
    low: "#1c2c55",
    sun: [0.17, 0.22, 0.36],
    up: [0.05, 0.075, 0.16],
    down: [0.03, 0.04, 0.06],
    el: 0.95,
    haze: 1 / 1100,
    puffs: 0,
    mode: "night",
  }),
  underwater: sky({
    top: "#1c8fb0",
    low: "#2a8fa6",
    sun: [0.62, 0.86, 0.86],
    up: [0.18, 0.4, 0.46],
    down: [0.08, 0.2, 0.22],
    el: 1.15,
    haze: 1 / 170,
    puffs: 0,
    mode: "sea",
  }),
};
