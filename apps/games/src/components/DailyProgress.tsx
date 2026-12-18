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
export function DailyProgress({
  games,
}: { games: { id: string; title: string; accent: string }[] }) {
  const data = useDailyStatuses(games.map((g) => g.id));
  const done = data ? data.status.filter(isDone).length : 0;
  return (
    <section className="g-progress" aria-label="Today's progress">
      <div className="g-progress-date">
        <CalendarIcon className="g-progress-cal" />
        <div>
          <div className="g-eyebrow">Today</div>
          <div className="g-progress-day">{data ? shortDate(data.today) : " "}</div>
        </div>
      </div>
      <div className="g-progress-count" aria-live="polite">
        {data ? `${done} of ${games.length} played` : " "}
      </div>
      <ol className="g-progress-track">
        {games.map((g, i) => {
          const s = data?.status[i] ?? "new";
          const label = `${g.title}: ${STATUS_WORD[s]}`;
          return (
            <li key={g.id} className="g-progress-step" data-state={s}>
              <span
                className="g-progress-dot"
                style={{ "--dot": g.accent } as React.CSSProperties}
                title={label}
              >
                {isDone(s) && <CheckIcon className="g-progress-check" />}
              </span>
              <span className="g-sr">{label}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
