// Building and rating any sport's course, for a day's three.

import { holeAccepted, ratePar } from "./bot.js";
import { bowlingAccepted, generateBowlingLane, rateBowlingPar } from "./bowling.js";
import { generateCornholeCourse, playTossRound } from "./cornhole.js";
import { generateMiniHole } from "./course.js";
import { type Sport, courseSeed, dayLook } from "./day.js";
import { generateDiscCourse, playDiscRound, rateFieldPar } from "./disc.js";
import type { AnyHole } from "./sports.js";
import type { DayLook } from "./themes.js";

export function generateCourse(sport: Sport, seed: number, level: number, look?: DayLook): AnyHole {
  switch (sport) {
    case "mini":
      return generateMiniHole(seed, { level, look });
    case "bowling":
      return generateBowlingLane(seed, { level, look });
    case "cornhole":
      return generateCornholeCourse(seed, level, look);
    case "disc":
      return generateDiscCourse(seed, level, look);
  }
}

/** Course `index` (0–2) of a day, or a later candidate when earlier ones were rejected. All share the day's look. */
export function courseFor(
  sport: Sport,
  date: string,
  index: number,
  level: number,
  variant = 0,
): AnyHole {
  return generateCourse(sport, courseSeed(sport, date, index, variant), level, dayLook(date));
}

export interface Rating {
  par: number;
  mean: number;
  playable: boolean;
}

/** Par from noisy bot rounds. Slow (seconds): run ahead of time, never on a phone. */
export function rateCourse(sport: Sport, hole: AnyHole): Rating {
  switch (sport) {
    case "mini":
      return ratePar(hole as Parameters<typeof ratePar>[0]);
    case "bowling":
      return rateBowlingPar(hole as Parameters<typeof rateBowlingPar>[0]);
    case "cornhole":
      return rateFieldPar(hole as Parameters<typeof rateFieldPar>[0], playTossRound);
    case "disc":
      return rateFieldPar(hole as Parameters<typeof rateFieldPar>[0], playDiscRound);
  }
}

/** Whether a rated course is fit for the day (finishable, and not too hard). */
export function courseAccepted(sport: Sport, r: Rating): boolean {
  if (sport === "mini") return holeAccepted(r);
  if (sport === "bowling") return bowlingAccepted(r);
  return r.playable && r.mean <= 5;
}
