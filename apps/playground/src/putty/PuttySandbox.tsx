import { useMemo, useState } from "react";
import { formatDateLabel, localDateKey } from "../../../../packages/engine/src/core/daily";
import { PuttyDay } from "../../../../packages/engine/src/games/putty/PuttyDay";
import { safeStore } from "../../../../packages/engine/src/games/putty/PuttyPlay";
import { courseFor } from "../../../../packages/engine/src/games/putty/courses";
import {
  HOLES_PER_DAY,
  SPORT_EMOJI,
  SPORT_NAMES,
  dayPlan,
} from "../../../../packages/engine/src/games/putty/day";
import parsJson from "./pars.json";

type Rated = { sport: string; courses: { par: number; mean: number; variant: number }[] };
const PARS = parsJson as unknown as Record<string, Rated>;
const DATES = Object.keys(PARS).sort();
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** A test page for Putty: today's hole, or any rated day, on a phone. Not the real site. */
export function PuttySandbox() {
  const today = localDateKey();
  const [date, setDate] = useState(() => (PARS[today] ? today : DATES[DATES.length - 1]));
  const [round, setRound] = useState(0);
  const plan = dayPlan(date);
  const level = plan.level;
  const courses = useMemo(() => {
    const rated = PARS[date]?.sport === plan.sport ? PARS[date].courses : [];
    return Array.from({ length: HOLES_PER_DAY }, (_, k) => {
      const r = rated[k] ?? { par: 3, variant: 0 };
      const hole = courseFor(plan.sport, date, k, level, r.variant);
      hole.par = r.par;
      return { hole, par: r.par };
    });
  }, [date, plan.sport, level]);
  const i = DATES.indexOf(date);
  const key = `putty:sandbox2:${date}`;

  return (
    <div
      style={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        maxWidth: 520,
        margin: "0 auto",
      }}
    >
      <div style={bar}>
        <button
          type="button"
          style={btn}
          disabled={i <= 0}
          onClick={() => setDate(DATES[i - 1])}
          aria-label="Previous day"
        >
          ‹
        </button>
        <div style={{ textAlign: "center", lineHeight: 1.15 }}>
          <div style={{ fontWeight: 800, fontSize: 14 }}>
            {formatDateLabel(date)}
            {date === today ? " · today" : ""}
          </div>
          <div style={{ fontSize: 11, opacity: 0.75 }}>
            {SPORT_EMOJI[plan.sport]} {SPORT_NAMES[plan.sport]} · {DAY_NAMES[level]} difficulty ·
            sandbox
          </div>
        </div>
        <button
          type="button"
          style={btn}
          disabled={i >= DATES.length - 1}
          onClick={() => setDate(DATES[i + 1])}
          aria-label="Next day"
        >
          ›
        </button>
        <button
          type="button"
          style={{ ...btn, width: "auto", padding: "0 10px", fontSize: 12 }}
          onClick={() => {
            safeStore.remove(key);
            setRound((r) => r + 1);
          }}
        >
          Reset day
        </button>
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>
        <PuttyDay
          key={`${date}:${round}`}
          date={date}
          sport={plan.sport}
          courses={courses}
          storageKey={key}
        />
      </div>
    </div>
  );
}

const bar: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 8,
  padding: "8px 10px",
  background: "#0f172a",
  color: "#fff",
  fontFamily: "Geist, system-ui, sans-serif",
};
const btn: React.CSSProperties = {
  width: 34,
  height: 34,
  borderRadius: 10,
  border: "1px solid #334155",
  background: "#1e293b",
  color: "#fff",
  fontSize: 20,
  cursor: "pointer",
};
