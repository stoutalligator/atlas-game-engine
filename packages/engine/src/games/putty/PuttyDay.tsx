import { useEffect, useRef, useState } from "react";
import { addDays } from "../../core/daily.js";
import { withShareLink } from "../../core/share.js";
import type { GameStats } from "../../core/types.js";
import { Button, GameShell, ResultPanel } from "../../ui/Shell.js";
import { PuttyPlay, type Race, type RoundSave, freshRound, scoreName } from "./PuttyPlay.js";
import { ShotReplay } from "./ShotReplay.js";
import { maxStrokes } from "./bot.js";
import { dayPlan } from "./day.js";
import { type PuttyBestRound, playAgain } from "./ghost.js";
import { type GolfHole, LIQUIDS, type Liquid, featureName } from "./hole.js";
import { SPECS } from "./items.js";
import { THEMES } from "./themes.js";
import "./putty.css";

export interface PuttyDayProps {
  date: string;
  hole: GolfHole;
  /** The official round, as last saved. Practice rounds are never saved. */
  round: RoundSave;
  /** Saves the official round after every shot. */
  onRound: (s: RoundSave) => void;
  /** Finished days, for the streak and averages (left out: no stats row). */
  history?: PuttyHistory | null;
  /** A line over the hole, e.g. an admin preview's. */
  note?: string;
  /** The day's best round, asked for once this one is over. */
  bestRound?: (date: string) => Promise<PuttyBestRound | null>;
}

/** A finished day: strokes (the cap if not holed). */
export type PuttyHistory = Record<
  string,
  {
    strokes: number;
    holed: boolean;
    par: number /** Holes played (one if not given). */;
    holes?: number;
  }
>;

export interface PuttyStats {
  played: number;
  /** Days in a row finished, up to and including `date`. */
  streak: number;
  /** Best day against par (−1 is a birdie), and the average against par a hole. */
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
    avgToPar: days.length
      ? days.reduce((s, x) => s + x.strokes - x.par, 0) /
        days.reduce((s, x) => s + (x.holes ?? 1), 0)
      : null,
  };
}

/** The history with `date`'s finished round added. */
export function withDay(
  history: PuttyHistory,
  date: string,
  par: number,
  s: RoundSave,
): PuttyHistory {
  return {
    ...history,
    [date]: { strokes: s.holed ? s.strokes : maxStrokes(par), holed: s.holed, par },
  };
}

export const DAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

/** The items played, in order, with a mark after any that went in the water (or lava, or over an edge), out, or in the cup itself. */
export function itemTrail(save: RoundSave, liquid: Liquid = "water"): string {
  const wet = LIQUIDS[liquid].mark;
  return save.log
    .map(
      (l) =>
        `${SPECS[l.item].emoji}${l.outcome === "water" ? wet : l.outcome === "oob" ? "🚫" : l.cup ? "🕳️" : ""}`,
    )
    .join("");
}

/** e.g. "ATLAS Putty #12 · Birdie (4) 🏌️🥏🏈🌽" (the game link goes under it). */
export function shareText(
  number: number,
  par: number,
  save: RoundSave,
  liquid: Liquid = "water",
): string {
  const name = scoreName(save.strokes, par, save.holed, save.log.length).replace(/!$/, "");
  return `ATLAS Putty #${number} · ${name} (${save.holed ? save.strokes : maxStrokes(par)}) ${itemTrail(save, liquid)}`;
}

export function PuttyDay({ date, hole, round, onRound, history, note, bestRound }: PuttyDayProps) {
  const plan = dayPlan(date);
  const [finished, setFinished] = useState(() => round.done);
  /** Practice: the hole again, never saved. */
  const [practice, setPractice] = useState<{
    save: RoundSave;
    key: number;
    finished: boolean;
  } | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  // The day's best round, ready to watch beside this one (its shots are played again here).
  const [best, setBest] = useState<(PuttyBestRound & { race: Race }) | null>(null);
  const [watch, setWatch] = useState(0);
  const topRef = useRef<HTMLDivElement>(null);
  const askBest = useRef(bestRound);
  askBest.current = bestRound;
  const logRef = useRef(round.log);
  logRef.current = round.log;
  useEffect(() => {
    if (!round.done) return;
    let on = true;
    askBest
      .current?.(date)
      .then((b) => {
        // (On the last day of the old rules a round may be from the other kind of hole.)
        const [kept] = b?.holes ?? [];
        const shots =
          on && b?.holes.length === 1 && kept.kit === hole.kit ? playAgain(hole, kept.log) : null;
        if (!b || !shots) return;
        const rival = b.mine ? null : playAgain(hole, logRef.current);
        setBest({ ...b, race: { name: b.mine ? "You" : b.name, shots, rival, own: b.mine } });
      })
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [round.done, date, hole]);

  const save = practice ? practice.save : round;
  const theme = THEMES[hole.theme];
  const liquid = hole.liquid;
  const showResult = !practice && finished && round.done;

  // Bring the scorecard into view when the round ends (not when a finished day is reopened).
  const ended = useRef(round.done);
  useEffect(() => {
    if (showResult && !ended.current)
      resultRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    ended.current = round.done;
  }, [showResult, round.done]);

  const onSave = (s: RoundSave) => {
    if (practice) setPractice((p) => (p ? { ...p, save: s } : p));
    else onRound(s);
  };
  const onFinished = () => {
    if (practice) setPractice((p) => (p ? { ...p, finished: true } : p));
    else setFinished(true);
  };
  const newPractice = () =>
    setPractice({ save: freshRound(hole), key: Date.now(), finished: false });

  const strokesOf = (s: RoundSave) => (s.holed ? s.strokes : maxStrokes(hole.par));
  const nameOf = (s: RoundSave) => scoreName(s.strokes, hole.par, s.holed, s.log.length);
  /** The cup gave a stroke back (a hole in one has none to give). */
  const saved = round.log.length > 1 && round.log.some((l) => l.cup);
  const day = `${DAY_NAMES[plan.level]} · ${featureName(hole)} · ${theme.name}`;

  return (
    <GameShell
      game="putty"
      date={date}
      number={plan.number}
      chips={[
        { label: "Par", value: `${hole.par} · ${Math.round(hole.length)}m` },
        { label: practice ? "Practice" : "Strokes", value: String(save.strokes) },
      ]}
      actions={
        practice && (
          <Button variant="ghost" onClick={() => setPractice(null)}>
            Back to my round
          </Button>
        )
      }
      banner={
        practice?.finished ? (
          <span className="pt-practice-line">
            <span>
              Practice · <b>{nameOf(practice.save)}</b> in {strokesOf(practice.save)} ·{" "}
              {itemTrail(practice.save, liquid)}
            </span>
            <Button variant="accent" onClick={newPractice}>
              Again
            </Button>
          </span>
        ) : (
          <>
            {day}
            {practice ? " · practice, not saved" : ""}
            {note && <span className="pt-note-line">{note}</span>}
          </>
        )
      }
    >
      <div className="pt-frame" ref={topRef}>
        <div className="pt-root">
          <div className="pt-main">
            <PuttyPlay
              key={practice ? `p${practice.key}` : "official"}
              hole={hole}
              save={save}
              onSave={onSave}
              onFinished={onFinished}
              intro={!practice}
              title={`Putty #${plan.number}`}
              date={plan.date}
              race={practice ? null : best?.race}
              watch={watch}
            />
          </div>
        </div>
      </div>
      {showResult && (
        <div ref={resultRef}>
          <ResultPanel
            solved={round.holed}
            headline={nameOf(round)}
            detail={
              round.holed
                ? `${round.strokes} stroke${round.strokes === 1 ? "" : "s"} on a par ${hole.par}${saved ? ", with one back for the cup" : ""}. A new hole tees off at midnight.`
                : `Picked up at ${maxStrokes(hole.par)}, the most a par ${hole.par} scores. A new hole tees off at midnight.`
            }
            stats={round.log.map((l, i) => ({
              label: `Shot ${i + 1}`,
              value:
                l.outcome === "water"
                  ? LIQUIDS[liquid].tile
                  : l.outcome === "oob"
                    ? "Out +1"
                    : l.outcome === "holed"
                      ? l.cup
                        ? saved
                          ? "Cup −1"
                          : "Cup!"
                        : "In!"
                      : `${Math.round(Math.hypot(l.to.x - l.from.x, l.to.y - l.from.y))} m`,
              note: `${SPECS[l.item].emoji} ${SPECS[l.item].name}`,
            }))}
            shareText={withShareLink("putty", shareText(plan.number, hole.par, round, liquid))}
            history={NO_STATS}
            historyCells={historyCells(puttyStats(history ?? {}, date))}
            actions={
              <Button variant="ghost" onClick={newPractice}>
                Practice this hole
              </Button>
            }
          >
            <ShotReplay hole={hole} log={round.log} />
            {best && (
              <div className="pt-best">
                <span>
                  {best.mine ? (
                    <b>Yours is the round to beat</b>
                  ) : (
                    <>
                      Best round to watch: <b>{best.name}</b>,{" "}
                      {scoreName(best.strokes, hole.par, true, best.holes[0].log.length).replace(
                        /!$/,
                        "",
                      )}{" "}
                      ({best.strokes})
                    </>
                  )}
                </span>
                <Button
                  variant="accent"
                  onClick={() => {
                    setWatch((n) => n + 1);
                    topRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
                  }}
                >
                  {best.mine ? "Watch my round" : "Race their ghost"}
                </Button>
              </div>
            )}
          </ResultPanel>
        </div>
      )}
    </GameShell>
  );
}

export const NO_STATS: GameStats = {
  played: 0,
  solved: 0,
  solveRate: 0,
  currentStreak: 0,
  maxStreak: 0,
};

/** Putty's history row: played, streak, and best and average against par. */
export function historyCells(stats: PuttyStats): { label: string; value: string | number }[] {
  const toPar = (v: number | null, dp: number) =>
    v === null ? "–" : Math.abs(v) < 0.05 ? "E" : `${v > 0 ? "+" : "−"}${Math.abs(v).toFixed(dp)}`;
  return [
    { label: "Played", value: stats.played },
    { label: "Streak", value: stats.streak },
    { label: "Best", value: toPar(stats.best, 0) },
    { label: "Hole avg", value: toPar(stats.avgToPar, 1) },
  ];
}
