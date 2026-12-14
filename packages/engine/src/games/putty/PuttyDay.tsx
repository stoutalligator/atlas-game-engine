import { useCallback, useMemo, useState } from "react";
import { formatDateLabel } from "../../core/daily.js";
import { type HoleSave, PuttyPlay, freshHole, safeStore, scoreName } from "./PuttyPlay.js";
import { SPORT_EMOJI, SPORT_NAMES, type Sport } from "./day.js";
import { type AnyHole, KITS } from "./sports.js";
import { THEMES, WEATHER } from "./themes.js";
import "./putty.css";

export interface DayCourse {
  hole: AnyHole;
  par: number;
}

export interface PuttyDayProps {
  date: string;
  sport: Sport;
  courses: DayCourse[];
  /** Where the official round is kept. Practice rounds are never saved. */
  storageKey?: string;
}

interface DaySave {
  holes: HoleSave[];
  current: number;
  /** The current course has finished and its card has been seen through. */
  finished: boolean[];
}

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const rel = (d: number) => (d === 0 ? "E" : d > 0 ? `+${d}` : `−${-d}`);

/** A square per course: blue an eagle or better, green a birdie, white par, yellow bogey, red worse. */
const square = (strokes: number, par: number, holed: boolean) => {
  if (!holed) return "🟥";
  const d = strokes - par;
  return strokes === 1 || d <= -2 ? "🟦" : d === -1 ? "🟩" : d === 0 ? "⬜" : d === 1 ? "🟨" : "🟥";
};

export function shareDay(
  date: string,
  sport: Sport,
  results: { strokes: number; par: number; holed: boolean }[],
): string {
  const strokes = results.reduce((s, r) => s + r.strokes, 0);
  const par = results.reduce((s, r) => s + r.par, 0);
  return `${SPORT_EMOJI[sport]} Putty · ${formatDateLabel(date)} · ${SPORT_NAMES[sport]} ${rel(strokes - par)}\n${results
    .map((r) => square(r.strokes, r.par, r.holed))
    .join("")} ${strokes} (par ${par})`;
}

export function PuttyDay({ date, sport, courses, storageKey }: PuttyDayProps) {
  const kit = KITS[sport];
  const fresh = useCallback(
    (): DaySave => ({
      holes: courses.map((c) => freshHole(kit, c.hole)),
      current: 0,
      finished: courses.map(() => false),
    }),
    [courses, kit],
  );
  const [day, setDay] = useState<DaySave>(() => {
    if (storageKey) {
      try {
        const raw = safeStore.get(storageKey);
        if (raw) {
          const d = JSON.parse(raw) as DaySave;
          if (d.holes?.length === courses.length) return d;
        }
      } catch {
        // Fall through to a fresh day.
      }
    }
    return fresh();
  });
  /** Practice: one course replayed, never saved. */
  const [practice, setPractice] = useState<{ index: number; save: HoleSave; round: number } | null>(
    null,
  );
  const [copied, setCopied] = useState(false);

  const store = (d: DaySave) => {
    setDay(d);
    if (storageKey) safeStore.set(storageKey, JSON.stringify(d));
  };

  const idx = practice ? practice.index : day.current;
  const course = courses[idx];
  const save = practice ? practice.save : day.holes[idx];
  const theme = THEMES[course.hole.theme];
  const weather = WEATHER[course.hole.weather];
  const allDone = day.finished.every(Boolean);
  const showCard = !practice && day.finished[day.current];

  const results = useMemo(
    () =>
      courses.map((c, i) => ({
        key: c.hole.seed,
        strokes: day.holes[i].strokes,
        par: c.par,
        holed: day.holes[i].holed,
        done: day.holes[i].done,
      })),
    [courses, day],
  );
  const doneResults = results.filter((r) => r.done);
  const total = doneResults.reduce((s, r) => s + r.strokes - r.par, 0);
  const share = allDone ? shareDay(date, sport, results) : null;
  const level = course.hole.level;

  const onSave = (s: HoleSave) => {
    if (practice) setPractice((p) => (p ? { ...p, save: s } : p));
    else store({ ...day, holes: day.holes.map((h, i) => (i === day.current ? s : h)) });
  };
  const onFinished = () => {
    if (practice) return;
    setDay((d) => {
      const next = { ...d, finished: d.finished.map((f, i) => (i === d.current ? true : f)) };
      if (storageKey) safeStore.set(storageKey, JSON.stringify(next));
      return next;
    });
  };
  const nextCourse = () =>
    store({ ...day, current: Math.min(courses.length - 1, day.current + 1) });

  return (
    <div className="pt-root">
      <div className="pt-hud">
        <div className="pt-title">
          <span className="pt-brand">
            Putty <span aria-hidden="true">{SPORT_EMOJI[sport]}</span>
          </span>
          <span className="pt-sub">
            {SPORT_NAMES[sport]} · {DAY_NAMES[level]} · {theme.name} · {weather.name}
            {practice ? " · practice" : ""}
          </span>
        </div>
        <div className="pt-chips">
          <span className="pt-chip">
            Par <b>{course.par}</b>
          </span>
          <span className="pt-chip">
            {kit.sport === "bowling" ? "Balls" : "Strokes"} <b>{save.strokes}</b>
          </span>
        </div>
      </div>
      <div className="pt-card">
        {results.map((r, i) => (
          <div key={r.key} className={`pt-hole${i === idx ? " now" : ""}`}>
            <span>{i + 1}</span>
            <b
              className={
                r.done
                  ? r.strokes < r.par && r.holed
                    ? "good"
                    : r.strokes > r.par || !r.holed
                      ? "bad"
                      : ""
                  : ""
              }
            >
              {r.done
                ? r.strokes
                : i === day.current && !practice && day.holes[i].strokes
                  ? day.holes[i].strokes
                  : "–"}
            </b>
            <span>par {r.par}</span>
          </div>
        ))}
        <div className="pt-hole" style={{ flex: 0.8 }}>
          <span>Tot</span>
          <b>{doneResults.length ? rel(total) : "–"}</b>
        </div>
      </div>
      <div
        style={{
          position: "relative",
          flex: 1,
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <PuttyPlay
          key={practice ? `p${practice.index}:${practice.round}` : `o${day.current}`}
          kit={kit}
          hole={course.hole}
          par={course.par}
          save={save}
          onSave={onSave}
          onFinished={onFinished}
        />
        {showCard && (
          <div className="pt-result">
            <div className="pt-result-card">
              {!allDone ? (
                <>
                  <div className="pt-result-name">
                    {scoreName(save.strokes, course.par, save.holed, kit.ace)}
                  </div>
                  <div className="pt-result-line">
                    Course {idx + 1} of {courses.length} · {save.strokes}{" "}
                    {kit.sport === "bowling" ? "ball" : "stroke"}
                    {save.strokes === 1 ? "" : "s"} · par {course.par}
                  </div>
                  <div className="pt-result-actions">
                    <button type="button" className="pt-btn pt-btn-primary" onClick={nextCourse}>
                      Next course →
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="pt-result-name">{rel(total)}</div>
                  <div className="pt-result-line">
                    {SPORT_NAMES[sport]} · {results.reduce((s, r) => s + r.strokes, 0)} over three
                    courses
                  </div>
                  <div className="pt-rows">
                    {results.map((r, i) => (
                      <div key={r.key}>
                        <span>Course {i + 1}</span>
                        <span>
                          {scoreName(r.strokes, r.par, r.holed, kit.ace)} · {r.strokes}/{r.par}
                        </span>
                      </div>
                    ))}
                  </div>
                  {share && <pre className="pt-share">{share}</pre>}
                  <div className="pt-result-actions">
                    {share && (
                      <button
                        type="button"
                        className="pt-btn pt-btn-primary"
                        onClick={() => {
                          void navigator.clipboard?.writeText(share).then(() => {
                            setCopied(true);
                            window.setTimeout(() => setCopied(false), 1500);
                          });
                        }}
                      >
                        {copied ? "Copied" : "Copy result"}
                      </button>
                    )}
                    <div style={{ display: "flex", gap: 6 }}>
                      {courses.map((c, i) => (
                        <button
                          key={c.hole.seed}
                          type="button"
                          className="pt-btn"
                          style={{ flex: 1, padding: "9px 6px", fontSize: 13 }}
                          onClick={() =>
                            setPractice({
                              index: i,
                              save: freshHole(kit, c.hole),
                              round: Date.now(),
                            })
                          }
                        >
                          Practice {i + 1}
                        </button>
                      ))}
                    </div>
                  </div>
                  <p className="pt-note">Practice rounds don't count; your official score stays.</p>
                </>
              )}
            </div>
          </div>
        )}
        {practice?.save.done && (
          <div className="pt-result">
            <div className="pt-result-card">
              <div className="pt-result-name">
                {scoreName(practice.save.strokes, course.par, practice.save.holed, kit.ace)}
              </div>
              <div className="pt-result-line">Practice · course {practice.index + 1}</div>
              <div className="pt-result-actions">
                <button
                  type="button"
                  className="pt-btn pt-btn-primary"
                  onClick={() =>
                    setPractice({
                      ...practice,
                      save: freshHole(kit, course.hole),
                      round: Date.now(),
                    })
                  }
                >
                  Again
                </button>
                <button type="button" className="pt-btn" onClick={() => setPractice(null)}>
                  Back to my round
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
