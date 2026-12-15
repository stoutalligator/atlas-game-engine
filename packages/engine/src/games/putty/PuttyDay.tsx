import { useEffect, useState } from "react";
import { addDays, formatClock, msUntilLocalMidnight } from "../../core/daily.js";
import { ItemIcon } from "./ItemIcon.js";
import { PuttyPlay, type RoundSave, freshRound, safeStore, scoreName } from "./PuttyPlay.js";
import { maxStrokes } from "./bot.js";
import { dayPlan } from "./day.js";
import { type GolfHole, featureName } from "./hole.js";
import { SPECS } from "./items.js";
import { THEMES } from "./themes.js";
import "./putty.css";

export interface PuttyDayProps {
  date: string;
  hole: GolfHole;
  /** Where the official round is kept. Practice rounds are never saved. */
  storageKey?: string;
  /** Where finished days are kept, for the streak and averages. */
  historyKey?: string;
}

/** A finished day: strokes (the cap if not holed). */
export type PuttyHistory = Record<string, { strokes: number; holed: boolean; par: number }>;

export interface PuttyStats {
  played: number;
  /** Days in a row finished, up to and including `date`. */
  streak: number;
  /** Best day against par (−1 is a birdie), and the average against par. */
  best: number | null;
  avgToPar: number | null;
}

export function puttyStats(history: PuttyHistory, date: string): PuttyStats {
  const days = Object.values(history);
  let streak = 0;
  for (let d = date; history[d]; d = addDays(d, -1)) streak++;
  return {
    played: days.length,
    streak,
    best: days.length ? Math.min(...days.map((x) => x.strokes - x.par)) : null,
    avgToPar: days.length ? days.reduce((s, x) => s + x.strokes - x.par, 0) / days.length : null,
  };
}

/** Time to the next hole, ticking. */
function useCountdown(): string {
  const [ms, setMs] = useState(() => msUntilLocalMidnight());
  useEffect(() => {
    const id = window.setInterval(() => setMs(msUntilLocalMidnight()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return formatClock(Math.ceil(ms / 1000));
}

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** The items played, in order, with a mark after any that went in the water (or lava) or out. */
export function itemTrail(save: RoundSave, lava = false): string {
  const wet = lava ? "🔥" : "💦";
  return save.log
    .map(
      (l) =>
        `${SPECS[l.item].emoji}${l.outcome === "water" ? wet : l.outcome === "oob" ? "🚫" : ""}`,
    )
    .join("");
}

/** e.g. "Putty #12 · Birdie (4) 🏌️🥏🏈🌽". */
export function shareText(number: number, par: number, save: RoundSave, lava = false): string {
  const name = scoreName(save.strokes, par, save.holed).replace(/!$/, "");
  return `Putty #${number} · ${name} (${save.holed ? save.strokes : maxStrokes(par)}) ${itemTrail(save, lava)}`;
}

export function PuttyDay({ date, hole, storageKey, historyKey }: PuttyDayProps) {
  const plan = dayPlan(date);
  const [round, setRound] = useState<RoundSave>(() => {
    if (storageKey) {
      try {
        const raw = safeStore.get(storageKey);
        if (raw) {
          const r = JSON.parse(raw) as RoundSave;
          if (Array.isArray(r.bag) && Array.isArray(r.log)) return r;
        }
      } catch {
        // Fall through to a fresh round.
      }
    }
    return freshRound(hole);
  });
  const [finished, setFinished] = useState(() => round.done);
  /** Practice: the hole again, never saved. */
  const [practice, setPractice] = useState<{
    save: RoundSave;
    key: number;
    finished: boolean;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [history, setHistory] = useState<PuttyHistory>(() => {
    try {
      return historyKey ? (JSON.parse(safeStore.get(historyKey) ?? "{}") as PuttyHistory) : {};
    } catch {
      return {};
    }
  });
  const countdown = useCountdown();

  const save = practice ? practice.save : round;
  const theme = THEMES[hole.theme];
  const share = round.done ? shareText(plan.number, hole.par, round, hole.liquid === "lava") : null;

  const onSave = (s: RoundSave) => {
    if (practice) setPractice((p) => (p ? { ...p, save: s } : p));
    else {
      setRound(s);
      if (storageKey) safeStore.set(storageKey, JSON.stringify(s));
      if (s.done && historyKey) {
        const next = {
          ...history,
          [date]: {
            strokes: s.holed ? s.strokes : maxStrokes(hole.par),
            holed: s.holed,
            par: hole.par,
          },
        };
        setHistory(next);
        safeStore.set(historyKey, JSON.stringify(next));
      }
    }
  };
  const onFinished = () => {
    if (practice) setPractice((p) => (p ? { ...p, finished: true } : p));
    else setFinished(true);
  };
  const newPractice = () =>
    setPractice({ save: freshRound(hole), key: Date.now(), finished: false });

  return (
    <div className="pt-root">
      <div className="pt-hud">
        <div className="pt-title">
          <span className="pt-brand">
            Putty <span className="pt-num">#{plan.number}</span>
          </span>
          <span className="pt-sub">
            {DAY_NAMES[plan.level]} · {featureName(hole)} · {theme.name}
            {practice ? " · practice" : ""}
          </span>
        </div>
        <div className="pt-chips">
          <span className="pt-chip">
            Par <b>{hole.par}</b> {Math.round(hole.length)}m
          </span>
          <span className="pt-chip">
            Strokes <b>{save.strokes}</b>
          </span>
        </div>
      </div>
      <div className="pt-main">
        <PuttyPlay
          key={practice ? `p${practice.key}` : "official"}
          hole={hole}
          save={save}
          onSave={onSave}
          onFinished={onFinished}
          intro={!practice}
          title={`Putty #${plan.number}`}
        />
        {!practice && finished && round.done && (
          <div className="pt-result">
            <div className="pt-result-card">
              <div className="pt-result-name">
                {scoreName(round.strokes, hole.par, round.holed)}
              </div>
              <div className="pt-result-line">
                {round.holed
                  ? `${round.strokes} stroke${round.strokes === 1 ? "" : "s"} · par ${hole.par}`
                  : `${maxStrokes(hole.par)} strokes · the most a par ${hole.par} scores`}
              </div>
              <div className="pt-rows">
                {round.log.map((l, i) => (
                  <div key={`${l.item}${i}`}>
                    <span>
                      <ItemIcon item={l.item} size={20} /> {SPECS[l.item].name}
                    </span>
                    <span>
                      {l.outcome === "water"
                        ? `${hole.liquid === "lava" ? "Lava" : "Water"} +1`
                        : l.outcome === "oob"
                          ? "Out +1"
                          : l.outcome === "holed"
                            ? "In!"
                            : `${Math.round(Math.hypot(l.to.x - l.from.x, l.to.y - l.from.y))} m`}
                    </span>
                  </div>
                ))}
              </div>
              {share && <pre className="pt-share">{share}</pre>}
              {historyKey && <StatsRow stats={puttyStats(history, date)} />}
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
                <button type="button" className="pt-btn" onClick={newPractice}>
                  Practice this hole
                </button>
              </div>
              <p className="pt-note">
                Next hole in <b className="pt-clock">{countdown}</b> · practice rounds don't count
              </p>
            </div>
          </div>
        )}
        {practice?.finished && (
          <div className="pt-result">
            <div className="pt-result-card">
              <div className="pt-result-name">
                {scoreName(practice.save.strokes, hole.par, practice.save.holed)}
              </div>
              <div className="pt-result-line">
                Practice · {practice.save.holed ? practice.save.strokes : maxStrokes(hole.par)}{" "}
                strokes · {itemTrail(practice.save, hole.liquid === "lava")}
              </div>
              <div className="pt-result-actions">
                <button type="button" className="pt-btn pt-btn-primary" onClick={newPractice}>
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

function StatsRow({ stats }: { stats: PuttyStats }) {
  const toPar = (v: number | null, dp: number) =>
    v === null ? "–" : Math.abs(v) < 0.05 ? "E" : `${v > 0 ? "+" : "−"}${Math.abs(v).toFixed(dp)}`;
  const cells: [string, string][] = [
    ["Played", String(stats.played)],
    ["Streak", String(stats.streak)],
    ["Best", toPar(stats.best, 0)],
    ["Average", toPar(stats.avgToPar, 1)],
  ];
  return (
    <div className="pt-stats">
      {cells.map(([label, value]) => (
        <div key={label} className="pt-stat">
          <b>{value}</b>
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}
