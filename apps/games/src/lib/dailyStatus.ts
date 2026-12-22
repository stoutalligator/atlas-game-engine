"use client";

import { type DailyStatus, localDateKey, readDailyStatus } from "@stoutalligator/engine/catalog";
import { useSyncExternalStore } from "react";

import { getDailyGameMarks } from "@/app/play/actions";

// Today's status for each game, from the same sources the games themselves use: this browser's saved
// games (the engine's storage), and for a signed-in player their saved plays on the server, so a game
// finished on another device or on the study site counts too. "Today" is the player's local date, the
// date the engine picks the puzzle by. Guests only ever see this browser's progress.

type PlayMark = "p" | "f" | "s";
const FROM_MARK: Record<PlayMark, DailyStatus> = { p: "in-progress", f: "finished", s: "solved" };
const RANK: Record<DailyStatus, number> = { new: 0, "in-progress": 1, finished: 2, solved: 3 };

let marks: Record<string, Record<string, PlayMark>> | null = null;
let requested = false;
const listeners = new Set<() => void>();
const notify = () => {
  for (const l of listeners) l();
};

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  window.addEventListener("focus", onChange);
  if (!requested) {
    requested = true;
    getDailyGameMarks()
      .then((m) => {
        marks = m as typeof marks;
        notify();
      })
      .catch(() => {});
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
