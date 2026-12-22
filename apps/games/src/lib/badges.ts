/**
 * Badges, worked out from the player's plays each time they're shown: nothing is stored, so there's
 * nothing to award. A medal can change if the board it came from does.
 */
import { GAME_CATALOG, getLatestPack, listPacks } from "@stoutalligator/engine/catalog";
import { longestStreak, puttyLongDriveLeaderboard } from "@stoutalligator/engine/db";

import { gamesDb } from "./db";
import { EVENTS, type GamesEvent, eventDates, eventState } from "./events";

export type BadgeIcon =
  | "drive"
  | "flag"
  | "flame"
  | "star"
  | "compass"
  | "check"
  | "trophy"
  | "crown"
  | "pencil"
  | "planet"
  | "grid"
  | "letters"
  | "calendar";
export type BadgeTone = "gold" | "silver" | "bronze" | "sage" | "coral" | "blue" | "navy";

export interface BadgeLook {
  icon: BadgeIcon;
  tone: BadgeTone;
  ribbon?: string;
  /** Dots along the bottom: the tier of a counting badge. */
  pips?: number;
}

export interface Badge extends BadgeLook {
  id: string;
  name: string;
  how: string;
  earned: boolean;
}

/** An event's one badge holder: empty until the event ends, then the best award the player earned. */
export interface EventBadge extends Badge {
  status: string;
}

export const EVENT_AWARDS = [
  { place: "1st place", name: "Long Drive Champion", icon: "drive", tone: "gold" },
  { place: "2nd place", name: "Silver Drive", icon: "drive", tone: "silver" },
  { place: "3rd place", name: "Bronze Drive", icon: "drive", tone: "bronze" },
  { place: "Any counted shot", name: "Holiday Entrant", icon: "flag", tone: "sage" },
] as const;

/** Each finished puzzle's date, by game. */
export type Finished = ReadonlyMap<string, ReadonlySet<string>>;

/** Every puzzle the player has finished. Not capped, so the counts keep going up. */
export async function finishedPlays(userId: string): Promise<Finished> {
  const rows = await gamesDb.dailyGamePlay.findMany({
    where: { userId, scope: "all", completedAt: { not: null } },
    select: { gameId: true, puzzleDate: true },
  });
  const done = new Map<string, Set<string>>();
  for (const { gameId, puzzleDate } of rows) {
    const days = done.get(gameId) ?? new Set<string>();
    done.set(gameId, days.add(puzzleDate));
  }
  return done;
}

const daysOf = (done: Finished) => new Set([...done.values()].flatMap((set) => [...set]));

export const TIERS = ["Bronze", "Silver", "Gold", "Atlas"] as const;
const TIER_TONES = ["bronze", "silver", "gold", "blue"] as const;

/** A counting badge: the highest tier reached, and how far it is to the next. */
export interface TieredBadge extends BadgeLook {
  id: string;
  name: string;
  /** Tiers reached, 0 to 4. */
  tier: number;
  earned: boolean;
  /** 0–100 of the way from this tier to the next; 100 at the top. */
  progress: number;
  label: string;
}

function tiered(
  id: string,
  name: string,
  icon: BadgeIcon,
  steps: readonly [number, number, number, number],
  count: number,
  unit: string,
): TieredBadge {
  const tier = steps.filter((step) => count >= step).length;
  const from = tier ? steps[tier - 1] : 0;
  const next: number | undefined = steps[tier];
  return {
    id,
    name,
    icon,
    tone: TIER_TONES[Math.max(tier - 1, 0)],
    pips: tier,
    tier,
    earned: tier > 0,
    progress: next ? Math.round(((count - from) / (next - from)) * 100) : 100,
    label: next ? `${count} of ${next} ${unit} to ${TIERS[tier]}` : `${count} ${unit}`,
  };
}

const GAME_ICONS: Record<string, BadgeIcon> = {
  putty: "flag",
  doodle: "pencil",
  "black-swan": "planet",
  "risk-pool": "grid",
  wordweb: "letters",
};

/** Totals across all games, then one "regular" badge for each game in the latest pack. */
export function countingBadges(done: Finished): TieredBadge[] {
  const days = daysOf(done);
  const finished = [...done.values()].reduce((n, set) => n + set.size, 0);
  return [
    tiered("finished", "Games Finished", "trophy", [10, 50, 100, 250], finished, "games"),
    tiered("streak", "Best Streak", "flame", [3, 7, 30, 100], longestStreak(days), "days"),
    tiered("days", "Days Played", "calendar", [7, 30, 100, 365], days.size, "days"),
    ...getLatestPack().games.map((game) =>
      tiered(
        `regular-${game}`,
        `${GAME_CATALOG.find((g) => g.id === game)?.title ?? game} Regular`,
        GAME_ICONS[game] ?? "star",
        [10, 25, 50, 100],
        done.get(game)?.size ?? 0,
        "rounds",
      ),
    ),
  ];
}

/** Badges earned once. */
export function playBadges(done: Finished): Badge[] {
  const days = daysOf(done);
  const packs = listPacks();
  const sweepDays = new Set(
    [...days].filter((day) => packs.some((pack) => pack.games.every((g) => done.get(g)?.has(day)))),
  );
  const explorer = packs.flatMap((p) => p.games).every((g) => done.get(g)?.size);
  const weekend = [...days].some((day) => {
    const date = new Date(`${day}T00:00:00Z`);
    if (date.getUTCDay() !== 6) return false;
    date.setUTCDate(date.getUTCDate() + 1);
    return days.has(date.toISOString().slice(0, 10));
  });
  const badge = (
    id: string,
    name: string,
    how: string,
    icon: BadgeIcon,
    tone: BadgeTone,
    earned: boolean,
  ): Badge => ({ id, name, how, icon, tone, earned });
  return [
    badge("first", "First Finish", "Finish any game", "check", "sage", days.size > 0),
    badge("weekend", "Weekender", "Play a Saturday and its Sunday", "star", "coral", weekend),
    badge(
      "full-pack",
      "Full Pack",
      "Finish a whole pack in one day",
      "star",
      "blue",
      sweepDays.size > 0,
    ),
    badge("explorer", "Explorer", "Finish every game once", "compass", "navy", explorer),
    badge(
      "sweep-week",
      "Clean Sweep",
      "A whole pack 7 days in a row",
      "crown",
      "coral",
      longestStreak(sweepDays) >= 7,
    ),
  ];
}

async function eventBadge(event: GamesEvent, userId: string): Promise<EventBadge> {
  const holder: EventBadge = {
    id: event.id,
    name: event.badgeName,
    how: eventDates(event),
    icon: "drive",
    tone: "gold",
    ribbon: event.from.slice(0, 4),
    earned: false,
    status: "",
  };
  const state = eventState(event);
  if (state === "upcoming") return { ...holder, status: `Runs ${eventDates(event)}` };
  if (state === "live") return { ...holder, status: "Awarded when it ends" };
  try {
    const board = await puttyLongDriveLeaderboard(gamesDb, event, userId, {
      view: "global",
      circle: [userId],
    });
    const mine = board.me ?? board.rows.find((r) => r.isMe);
    if (!mine) return { ...holder, status: "Not earned" };
    const award = EVENT_AWARDS[Math.min(mine.rank, EVENT_AWARDS.length) - 1];
    return { ...holder, icon: award.icon, tone: award.tone, earned: true, status: award.name };
  } catch (err) {
    console.error("event badge", err);
    return { ...holder, status: "Not available right now" };
  }
}

export const eventBadges = (userId: string): Promise<EventBadge[]> =>
  Promise.all(EVENTS.map((e) => eventBadge(e, userId)));
