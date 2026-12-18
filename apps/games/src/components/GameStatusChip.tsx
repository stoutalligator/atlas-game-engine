"use client";

import { useDailyStatuses } from "@/lib/dailyStatus";
import { CheckIcon } from "./Icons";

/** "Today" until the game is touched, then "In progress", "Played" or "Solved". Words, not just colour. */
export function GameStatusChip({ game }: { game: string }) {
  const data = useDailyStatuses([game]);
  const s = data?.status[0] ?? "new";
  if (s === "solved" || s === "finished")
    return (
      <span className="g-chip g-chip-done">
        <CheckIcon />
        {s === "solved" ? "Solved" : "Played"}
      </span>
    );
  if (s === "in-progress") return <span className="g-chip g-chip-progress">In progress</span>;
  return <span className="g-chip">Today</span>;
}
