"use client";

import { type DailyStatus, localDateKey, readDailyStatus } from "@stoutalligator/engine/catalog";
import { useSyncExternalStore } from "react";

import { getDailyGameMarks, getDailyReplays } from "@/app/play/actions";

// Today's status for each game, from the same sources the games themselves use: this browser's saved
// games (the engine's storage), and for a signed-in player their saved plays on the server, so a game
// finished on another device or on the study site counts too. "Today" is the player's local date, the
// date the engine picks the puzzle by. Guests only ever see this browser's progress.

type PlayMark = "p" | "f" | "s";
const FROM_MARK: Record<PlayMark, DailyStatus> = { p: "in-progress", f: "finished", s: "solved" };
const RANK: Record<DailyStatus, number> = { new: 0, "in-progress": 1, finished: 2, solved: 3 };

/** Fired after a finish is saved, so the leaderboard and checkmarks can refresh. */
export const GAME_SUBMITTED_EVENT = "games:submitted";

/** A day on the week strip and calendar. "replayed": finished after its day, so it counts for nothing. */
export type DayMark = "done" | "replayed" | "started" | "none";

let marks: Record<string, Record<string, PlayMark>> | null = null;
let replays: Record<string, string[]> | null = null;
/** Bumped whenever new marks arrive, so snapshots change. */
let version = 0;
let requested = false;
const listeners = new Set<() => void>();
const notify = () => {
  version++;
  for (const l of listeners) l();
};

function refresh() {
  getDailyGameMarks()
    .then((m) => {
      marks = m as typeof marks;
      notify();
    })
    .catch(() => {});
  getDailyReplays()
    .then((r) => {
      replays = r;
      notify();
    })
    .catch(() => {});
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  window.addEventListener("focus", onChange);
  if (!requested) {
    requested = true;
    window.addEventListener(GAME_SUBMITTED_EVENT, refresh);
    refresh();
  }
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
    window.removeEventListener("focus", onChange);
  };
}

/** A game's status today: the further along of this browser and the player's saved plays. */
export function statusOf(game: string, today: string): DailyStatus {
  const local = readDailyStatus(game as Parameters<typeof readDailyStatus>[0], today);
  const mark = marks?.[game]?.[today];
  const server = mark ? FROM_MARK[mark] : "new";
  return RANK[server] > RANK[local] ? server : local;
}

/** One game's mark for one day: the day's own result first, then a replay. */
export function dayMark(game: string, date: string): DayMark {
  const s = statusOf(game, date);
  if (s === "finished" || s === "solved") return "done";
  if (replays?.[game]?.includes(date)) return "replayed";
  return s === "in-progress" ? "started" : "none";
}

/**
 * Today (the player's local date) and a lookup for one game's days, or null before the page has loaded
 * in the browser.
 */
export function useDayMarks(
  game: string,
): { today: string; mark: (date: string) => DayMark } | null {
  const snapshot = useSyncExternalStore(
    subscribe,
    () => `${localDateKey()}|${version}|${statusOf(game, localDateKey())}`,
    () => null,
  );
  if (!snapshot) return null;
  return { today: snapshot.split("|")[0], mark: (date) => dayMark(game, date) };
}

export const isDone = (s: DailyStatus) => s === "finished" || s === "solved";

/** The first game not finished today, in the pack's order, or null when all are done. */
export const nextUp = (games: readonly string[], status: readonly DailyStatus[]): string | null =>
  games.find((_, i) => !isDone(status[i] ?? "new")) ?? null;

/**
 * Today's date and each game's status, or null before the page has loaded in the browser (the date is
 * the player's local date, unknown on the server).
 */
export function useDailyStatuses(
  games: readonly string[],
): { today: string; status: DailyStatus[] } | null {
  const key = games.join(",");
  const snapshot = useSyncExternalStore(
    subscribe,
    () => {
      const today = localDateKey();
      return `${today}|${key
        .split(",")
        .map((g) => statusOf(g, today))
        .join(",")}`;
    },
    () => null,
  );
  if (!snapshot) return null;
  const [today, list] = snapshot.split("|");
  return { today, status: list.split(",") as DailyStatus[] };
}

export { shortDate } from "./dayLabel";
