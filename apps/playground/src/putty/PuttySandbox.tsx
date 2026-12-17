import { useMemo, useState } from "react";
import { addDays, formatDateLabel, localDateKey } from "../../../../packages/engine/src/core/daily";
import { localStorageAdapter, progressKey } from "../../../../packages/engine/src/core/storage";
import { Putty } from "../../../../packages/engine/src/games/putty/Putty";
import "../../../../packages/engine/src/styles/atlas-games.css";
import { dayPlan, featureFor } from "../../../../packages/engine/src/games/putty/day";
import { FEATURES, type HoleFeature } from "../../../../packages/engine/src/games/putty/hole";
import holesJson from "./holes.json";

type Checked = { variant: number; best: number; mean: number };
const HOLES = holesJson as Record<string, Checked>;
/** The bot-checked holes as a host's schedule. */
const SCHEDULE = Object.entries(HOLES).map(([date, h]) => ({ date, variant: h.variant }));

/** The first day from `from` on (checked days first) that plays each kind of hole. */
function firstOfEach(from: string): [HoleFeature, string][] {
  const checked = Object.keys(HOLES)
    .filter((d) => d >= from)
    .sort();
  const out = new Map<HoleFeature, string>();
  for (const d of checked) if (!out.has(featureFor(d))) out.set(featureFor(d), d);
  for (let k = 0; k < 730 && out.size < Object.keys(FEATURES).length; k++) {
    const d = addDays(from, k);
    if (!out.has(featureFor(d))) out.set(featureFor(d), d);
  }
  return (Object.keys(FEATURES) as HoleFeature[])
    .filter((f) => out.has(f))
    .map((f) => [f, out.get(f) as string]);
}
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/**
 * A test page for Putty: today's hole, or any other day, on a phone. Not the
 * real site. Days checked by the bot play their checked hole; the rest play
 * the first hole the generator makes, unchecked.
 */
export function PuttySandbox() {
  const today = localDateKey();
  const [date, setDate] = useState(today);
  const [round, setRound] = useState(0);
  const plan = dayPlan(date);
  const jumps = useMemo(() => firstOfEach(today), [today]);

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
          onClick={() => setDate(addDays(date, -1))}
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
            {DAY_NAMES[plan.level]} difficulty · {HOLES[date] ? "sandbox" : "unchecked"}
          </div>
        </div>
        <button
          type="button"
          style={btn}
          onClick={() => setDate(addDays(date, 1))}
          aria-label="Next day"
        >
          ›
        </button>
        <button
          type="button"
          style={{ ...btn, width: "auto", padding: "0 10px", fontSize: 12 }}
          onClick={() => {
            void localStorageAdapter
              .remove(progressKey("putty", date))
              .then(() => setRound((r) => r + 1));
          }}
        >
          Reset
        </button>
      </div>
      <div style={{ ...bar, padding: "0 10px 8px", justifyContent: "center" }}>
        <select
          aria-label="Jump to a kind of hole"
          value=""
          onChange={(e) => e.target.value && setDate(e.target.value)}
          style={{ ...btn, width: "100%", height: 30, fontSize: 13, padding: "0 8px" }}
        >
          <option value="">Jump to a kind of hole…</option>
          {jumps.map(([f, d]) => (
            <option key={f} value={d}>
              {FEATURES[f].name}
              {FEATURES[f].rare ? " (rare)" : FEATURES[f].signature ? " (signature)" : ""} ·{" "}
              {formatDateLabel(d)}
            </option>
          ))}
        </select>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", background: "#f8fafc", padding: 10 }}>
        <Putty key={`${date}:${round}`} date={date} scheduled={SCHEDULE} />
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
