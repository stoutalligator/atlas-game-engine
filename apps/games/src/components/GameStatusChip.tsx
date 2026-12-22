"use client";

import { isDone, nextUp, useDailyStatuses } from "@/lib/dailyStatus";
import { ArrowIcon, CheckIcon } from "./Icons";

/**
 * "Completed" or "In progress", and "Next up" on the first of `lineup` not finished today. Other games
 * have no chip. Words, not just colour.
 */
export function GameStatusChip({ game, lineup }: { game: string; lineup: string[] }) {
  const data = useDailyStatuses(lineup);
  if (!data) return null;
  const s = data.status[lineup.indexOf(game)] ?? "new";
  if (isDone(s))
    return (
      <span className="g-chip g-chip-done">
        <CheckIcon />
        Completed
      </span>
    );
  if (s === "in-progress") return <span className="g-chip g-chip-progress">In progress</span>;
  if (nextUp(lineup, data.status) === game)
    return <span className="g-chip g-chip-next">Next up</span>;
  return null;
}

/** The card's action for today's game: "Play", "Continue", or "View result" once it is finished. */
export function GameStatusAction({ game }: { game: string }) {
  const s = useDailyStatuses([game])?.status[0] ?? "new";
  if (isDone(s))
    return (
      <span className="g-card-cta">
        View result <ArrowIcon />
      </span>
    );
  return (
    <span className="g-card-cta g-card-cta-play">
      {s === "in-progress" ? "Continue" : "Play"} <ArrowIcon />
    </span>
  );
}
