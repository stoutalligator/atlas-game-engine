import { useState } from "react";
import { PuttyPlay, type RoundSave, freshRound, safeStore, scoreName } from "./PuttyPlay.js";
import { MAX_STROKES } from "./bot.js";
import { dayPlan } from "./day.js";
import type { GolfHole } from "./hole.js";
import { SPECS } from "./items.js";
import { THEMES, WEATHER } from "./themes.js";
import "./putty.css";

export interface PuttyDayProps {
  date: string;
  hole: GolfHole;
  /** Where the official round is kept. Practice rounds are never saved. */
  storageKey?: string;
}

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** The items played, in order, with a mark after any that went in the water or out. */
export function itemTrail(save: RoundSave): string {
  return save.log
    .map(
      (l) =>
        `${SPECS[l.item].emoji}${l.outcome === "water" ? "💦" : l.outcome === "oob" ? "🚫" : ""}`,
    )
    .join("");
}

/** e.g. "Putty #12 · Birdie (4) 🏌️🥏🏈🌽". */
export function shareText(number: number, par: number, save: RoundSave): string {
  const name = scoreName(save.strokes, par, save.holed).replace(/!$/, "");
  return `Putty #${number} · ${name} (${save.holed ? save.strokes : MAX_STROKES}) ${itemTrail(save)}`;
}

export function PuttyDay({ date, hole, storageKey }: PuttyDayProps) {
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

  const save = practice ? practice.save : round;
  const theme = THEMES[hole.theme];
  const weather = WEATHER[hole.weather];
  const share = round.done ? shareText(plan.number, hole.par, round) : null;

  const onSave = (s: RoundSave) => {
    if (practice) setPractice((p) => (p ? { ...p, save: s } : p));
    else {
      setRound(s);
      if (storageKey) safeStore.set(storageKey, JSON.stringify(s));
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
            {DAY_NAMES[plan.level]} · {theme.name} · {weather.name}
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
      <div className="pt-trail" aria-label="Played so far">
        {save.log.length ? itemTrail(save) : <span>Nine items, each used once</span>}
      </div>
      <div className="pt-main">
        <PuttyPlay
          key={practice ? `p${practice.key}` : "official"}
          hole={hole}
          save={save}
          onSave={onSave}
          onFinished={onFinished}
          intro={!practice}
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
                  : `Scored the most: ${MAX_STROKES}`}
              </div>
              <div className="pt-rows">
                {round.log.map((l, i) => (
                  <div key={`${l.item}${i}`}>
                    <span>
                      {SPECS[l.item].emoji} {SPECS[l.item].name}
                    </span>
                    <span>
                      {l.outcome === "water"
                        ? "Water +1"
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
              <p className="pt-note">Practice rounds don't count; your score stays.</p>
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
                Practice · {practice.save.holed ? practice.save.strokes : MAX_STROKES} strokes ·{" "}
                {itemTrail(practice.save)}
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
