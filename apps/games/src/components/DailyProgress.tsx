"use client";

import { isDone, shortDate, useDailyStatuses } from "@/lib/dailyStatus";
import { CalendarIcon, CheckIcon } from "./Icons";

const STATUS_WORD = {
  new: "not played",
  "in-progress": "in progress",
  finished: "played",
  solved: "solved",
};

/** Today's date, how many of today's games are done, and one marker per game. */
export function DailyProgress({ games }: { games: { id: string; title: string }[] }) {
  const data = useDailyStatuses(games.map((g) => g.id));
  const done = data ? data.status.filter(isDone).length : 0;
  return (
    <div className="g-progress">
      <span className="g-progress-day">
        <CalendarIcon className="g-progress-cal" />
        {data ? shortDate(data.today) : " "}
      </span>
      <span className="g-progress-count" aria-live="polite">
        {data ? `${done} of ${games.length} complete` : " "}
      </span>
      <ol className="g-progress-track" aria-label="Today's progress">
        {games.map((g, i) => {
          const s = data?.status[i] ?? "new";
          const label = `${g.title}: ${STATUS_WORD[s]}`;
          return (
            <li key={g.id} className="g-progress-step" data-state={s}>
              <span className="g-progress-dot" title={label}>
                {isDone(s) && <CheckIcon className="g-progress-check" />}
              </span>
              <span className="g-sr">{label}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
