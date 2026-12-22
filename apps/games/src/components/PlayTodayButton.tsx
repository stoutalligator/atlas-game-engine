"use client";

import Link from "next/link";

import { nextUp, useDailyStatuses } from "@/lib/dailyStatus";
import { ArrowIcon } from "./Icons";

/** The hero's main button: straight to the first game not finished today, or to the results when all are. */
export function PlayTodayButton({ games }: { games: string[] }) {
  const data = useDailyStatuses(games);
  const next = data ? nextUp(games, data.status) : games[0];
  return (
    <Link href={next ? `/play/${next}` : "#today"} className="g-btn g-btn-primary g-btn-large">
      {next ? "Play today’s puzzles" : "See today’s results"} <ArrowIcon />
    </Link>
  );
}
