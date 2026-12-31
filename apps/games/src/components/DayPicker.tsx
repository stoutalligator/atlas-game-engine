"use client";

import Link from "next/link";
import { useRef, useState } from "react";

import { addMonths, monthGrid, monthLabel, weekEnding, weekdayShort } from "@/lib/calendar";
import { type DayMark, shortDate, useDayMarks } from "@/lib/dailyStatus";
import { CalendarIcon, CheckIcon } from "./Icons";

const WORD: Record<DayMark, string> = {
  done: "played",
  replayed: "replayed",
  started: "started",
  none: "not played",
};

function Mark({ mark }: { mark: DayMark }) {
  return (
    <span className="g-mark" data-mark={mark}>
      {mark === "done" || mark === "replayed" ? <CheckIcon /> : mark === "started" ? "…" : null}
    </span>
  );
}

/**
 * This week at a glance and a month calendar, both ticked for the days played. Premium players can open
 * the last two weeks; others see their ticks and are pointed to the Games Pass.
 */
export function DayPicker({
  game,
  premium,
  replayable,
  replayDate,
}: {
  game: string;
  premium: boolean;
  /** Earlier days that can be replayed. */
  replayable: string[];
  replayDate?: string;
}) {
  const data = useDayMarks(game);
  const dialog = useRef<HTMLDialogElement>(null);
  const [month, setMonth] = useState<string | null>(null);
  if (!data) return <section className="g-panel g-week" aria-busy="true" />;

  const { today, mark } = data;
  const open = (d: string) => d < today && replayable.includes(d);
  const current = replayDate ?? today;
  const hrefFor = (d: string) =>
    d === today
      ? `/play/${game}`
      : open(d)
        ? premium
          ? `/play/${game}?date=${d}`
          : "/premium"
        : null;
  const shown = month ?? current.slice(0, 7);
  const { lead, days } = monthGrid(shown);

  const day = (d: string, className: string, content: React.ReactNode) => {
    const href = hrefFor(d);
    const label = `${shortDate(d)}: ${WORD[mark(d)]}${
      !premium && open(d) ? ", Games Premium to replay" : ""
    }`;
    return href ? (
      <Link
        href={href}
        className={className}
        aria-label={label}
        aria-current={d === current ? "page" : undefined}
        data-today={d === today || undefined}
        onClick={() => dialog.current?.close()}
      >
        {content}
      </Link>
    ) : (
      <span className={className} data-off title={label}>
        {content}
      </span>
    );
  };

  return (
    <section className="g-panel g-week" aria-labelledby="week-heading">
      <header className="g-week-head">
        <h2 id="week-heading">This week</h2>
        <button type="button" className="g-cal-open" onClick={() => dialog.current?.showModal()}>
          <CalendarIcon />
          Calendar
        </button>
      </header>
      <ol className="g-week-days">
        {weekEnding(today).map((d) => (
          <li key={d}>
            {day(
              d,
              "g-wday",
              <>
                <small>{d === today ? "Today" : weekdayShort(d)}</small>
                <b>{Number(d.slice(8))}</b>
                <Mark mark={mark(d)} />
              </>,
            )}
          </li>
        ))}
      </ol>
      {!premium && (
        <p className="g-week-note">
          <Link href="/premium">Games Premium</Link> replays the last two weeks.
        </p>
      )}

      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Escape already closes a modal dialog */}
      <dialog
        ref={dialog}
        className="g-cal"
        aria-labelledby="cal-heading"
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <div className="g-cal-body">
          <header className="g-cal-head">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => setMonth(addMonths(shown, -1))}
            >
              ‹
            </button>
            <h2 id="cal-heading">{monthLabel(shown)}</h2>
            <button
              type="button"
              aria-label="Next month"
              disabled={shown >= today.slice(0, 7)}
              onClick={() => setMonth(addMonths(shown, 1))}
            >
              ›
            </button>
          </header>
          <div className="g-cal-grid">
            {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((w) => (
              <em key={w}>{w}</em>
            ))}
            {Array.from({ length: lead }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: blank cells before the 1st
              <span key={i} />
            ))}
            {days.map((d) => (
              <div key={d}>
                {day(
                  d,
                  "g-cday",
                  <>
                    <b>{Number(d.slice(8))}</b>
                    {mark(d) !== "none" && <Mark mark={mark(d)} />}
                  </>,
                )}
              </div>
            ))}
          </div>
          <ul className="g-cal-key">
            <li>
              <Mark mark="done" /> Played on the day
            </li>
            <li>
              <Mark mark="replayed" /> Replayed later
            </li>
            <li>
              <Mark mark="started" /> Started
            </li>
          </ul>
          <button
            type="button"
            className="g-btn g-btn-outline"
            onClick={() => dialog.current?.close()}
          >
            Close
          </button>
        </div>
      </dialog>
    </section>
  );
}
