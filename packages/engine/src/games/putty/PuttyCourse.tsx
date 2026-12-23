// A day of three holes: each played like any hole, with a card between them and
// one scorecard at the end, where any of the three can be watched or practised.

import { useEffect, useRef, useState } from "react";
import { withShareLink } from "../../core/share.js";
import { Button, GameShell, ResultPanel } from "../../ui/Shell.js";
import {
  DAY_NAMES,
  NO_STATS,
  type PuttyDayProps,
  type PuttyHistory,
  historyCells,
  itemTrail,
  puttyStats,
} from "./PuttyDay.js";
import { PuttyPlay, type Race, type RoundSave, freshRound, scoreName } from "./PuttyPlay.js";
import { ShotReplay } from "./ShotReplay.js";
import { maxStrokes } from "./bot.js";
import { dayPlan } from "./day.js";
import { type PuttyBestRound, playAgain } from "./ghost.js";
import { type GolfHole, featureName } from "./hole.js";
import { THEMES } from "./themes.js";
import "./putty.css";

/** What a finished hole costs: its strokes, or the cap if it wasn't holed. */
export const holeStrokes = (hole: Pick<GolfHole, "par">, r: RoundSave) =>
  r.holed ? r.strokes : maxStrokes(hole.par);

/** "E", "+2", "−1". */
export const toPar = (d: number) => (d === 0 ? "E" : d > 0 ? `+${d}` : `−${-d}`);

const plain = (hole: GolfHole, r: RoundSave) =>
  scoreName(r.strokes, hole.par, r.holed, r.log.length).replace(/!$/, "");

/** Strokes and par over the holes finished so far. */
export function courseScore(holes: readonly GolfHole[], rounds: readonly RoundSave[]) {
  let strokes = 0;
  let par = 0;
  rounds.forEach((r, i) => {
    if (!r.done) return;
    strokes += holeStrokes(holes[i], r);
    par += holes[i].par;
  });
  return { strokes, par };
}

/** The day added to a player's history. */
export function withCourse(
  history: PuttyHistory,
  date: string,
  holes: readonly GolfHole[],
  rounds: readonly RoundSave[],
): PuttyHistory {
  const holed = rounds.every((r) => r.holed);
  return { ...history, [date]: { ...courseScore(holes, rounds), holed, holes: holes.length } };
}

/** The total against par, then a line for each hole (the game link goes under it). */
export function courseShareText(
  number: number,
  holes: readonly GolfHole[],
  rounds: readonly RoundSave[],
): string {
  const { strokes, par } = courseScore(holes, rounds);
  return [
    `ATLAS Putty #${number} · ${strokes} strokes (${toPar(strokes - par)})`,
    ...holes.map(
      (h, i) =>
        `${i + 1}. ${plain(h, rounds[i])} (${holeStrokes(h, rounds[i])}) ${itemTrail(rounds[i], h.liquid)}`,
    ),
  ].join("\n");
}

export interface PuttyCourseProps
  extends Pick<PuttyDayProps, "date" | "history" | "note" | "bestRound"> {
  /** The day's holes, in the order they're played. */
  holes: readonly GolfHole[];
  /** The rounds begun so far, as last saved: every one but the last is over. */
  rounds: readonly RoundSave[];
  /** Saves the hole being played after every shot. */
  onRound: (s: RoundSave) => void;
  /** Tee off on the next hole. */
  onNext: () => void;
}

export function PuttyCourse({
  date,
  holes,
  rounds,
  onRound,
  onNext,
  history,
  note,
  bestRound,
}: PuttyCourseProps) {
  const plan = dayPlan(date);
  const now = rounds.length - 1;
  const over = rounds.length === holes.length && rounds[now].done;
  /** Holes whose ending has been shown (all of them, for a day reopened). */
  const [shown, setShown] = useState(() => (rounds[now].done ? now : now - 1));
  /** The hole looked at once the day is over. */
  const [look, setLook] = useState(holes.length - 1);
  const [practice, setPractice] = useState<{
    save: RoundSave;
    key: number;
    finished: boolean;
  } | null>(null);
  const ended = shown >= now && rounds[now].done;
  const showResult = ended && over && !practice;
  const at = showResult || practice ? look : now;
  const hole = holes[at];
  const round = rounds[at];
  const topRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  // The day's best round, ready to race on whichever hole is looked at.
  const [best, setBest] = useState<PuttyBestRound | null>(null);
  const [watch, setWatch] = useState(0);
  const askBest = useRef(bestRound);
  askBest.current = bestRound;
  useEffect(() => {
    if (!over) return;
    let on = true;
    askBest
      .current?.(date)
      .then((b) => on && b?.holes.length === holes.length && setBest(b))
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [over, date, holes]);
  const [race, setRace] = useState<(Race & { hole: GolfHole }) | null>(null);
  const logRef = useRef(round.log);
  logRef.current = round.log;
  useEffect(() => {
    setRace(null);
    const kept = showResult ? best?.holes[at] : null;
    if (!best || kept?.kit !== hole.kit || !kept) return;
    const shots = playAgain(hole, kept.log);
    if (!shots) return;
    const rival = best.mine ? null : playAgain(hole, logRef.current);
    setRace({ name: best.mine ? "You" : best.name, shots, rival, own: best.mine, hole });
  }, [best, showResult, at, hole]);

  // Bring the card into view when the day ends (not when it is reopened). Between holes the way
  // on is over the view itself, so that stays put.
  const seen = useRef(ended);
  useEffect(() => {
    if (ended && over && !seen.current)
      cardRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    seen.current = ended;
  }, [ended, over]);
  const toTop = () => topRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });

  const save = practice ? practice.save : round;
  const score = courseScore(holes, rounds);
  const total = toPar(score.strokes - score.par);
  const newPractice = () => {
    setPractice({ save: freshRound(hole), key: Date.now(), finished: false });
    toTop();
  };
  const teeOff = () => {
    onNext();
    toTop();
  };
  const place = `Hole ${at + 1} of ${holes.length}`;
  const day = `${DAY_NAMES[plan.level]} · ${place} · ${featureName(hole)} · ${THEMES[hole.theme].name}`;

  const card = (
    <table className="pt-card">
      <thead>
        <tr>
          <th scope="col">Hole</th>
          <th scope="col">Par</th>
          <th scope="col">Score</th>
          <th scope="col">Items</th>
        </tr>
      </thead>
      <tbody>
        {holes.map((h, i) => {
          const r = rounds[i];
          const name = `${i + 1} · ${featureName(h)}`;
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: a hole is its place in the day
            <tr key={i} data-on={showResult && i === look}>
              <th scope="row">
                {showResult ? (
                  <button type="button" aria-pressed={i === look} onClick={() => setLook(i)}>
                    {name}
                  </button>
                ) : (
                  name
                )}
              </th>
              <td>{h.par}</td>
              <td>
                {r?.done ? (
                  <>
                    <b>{holeStrokes(h, r)}</b> {plain(h, r)}
                  </>
                ) : (
                  "–"
                )}
              </td>
              <td>{r?.done ? itemTrail(r, h.liquid) : ""}</td>
            </tr>
          );
        })}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row">{over ? "Total" : "So far"}</th>
          <td>{score.par}</td>
          <td>
            <b>{score.strokes}</b> ({total})
          </td>
          <td />
        </tr>
      </tfoot>
    </table>
  );

  return (
    <GameShell
      game="putty"
      date={date}
      number={plan.number}
      chips={[
        { label: "Par", value: `${hole.par} · ${Math.round(hole.length)}m` },
        { label: practice ? "Practice" : "Strokes", value: String(save.strokes) },
        ...(score.par ? [{ label: "Total", value: total }] : []),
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
              Practice · <b>{plain(hole, practice.save)}</b> in {holeStrokes(hole, practice.save)} ·{" "}
              {itemTrail(practice.save, hole.liquid)}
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
              key={practice ? `p${practice.key}` : `hole${at}`}
              hole={hole}
              save={save}
              onSave={(s) =>
                practice ? setPractice((p) => (p ? { ...p, save: s } : p)) : onRound(s)
              }
              onFinished={() =>
                practice
                  ? setPractice((p) => (p ? { ...p, finished: true } : p))
                  : setShown((n) => Math.max(n, now))
              }
              intro={!practice}
              title={`Putty #${plan.number} · ${place}`}
              date={date}
              race={!practice && race?.hole === hole ? race : null}
              watch={watch}
              next={
                ended && !over
                  ? {
                      score: scoreName(round.strokes, hole.par, round.holed, round.log.length),
                      line: `${holeStrokes(hole, round)} on a par ${hole.par} · ${total} so far`,
                      label: `Play hole ${now + 2}`,
                      go: teeOff,
                    }
                  : null
              }
            />
          </div>
        </div>
      </div>
      <div ref={cardRef}>
        {ended && !over && (
          <section className="ag-result" data-solved={rounds[now].holed} aria-live="polite">
            <div className="ag-result__tab">{place.toUpperCase()}</div>
            <div className="ag-result__head">
              <div>
                <div className="ag-result__headline">
                  {scoreName(round.strokes, hole.par, round.holed, round.log.length)}
                </div>
                <div className="ag-result__detail">
                  {holeStrokes(hole, round)} on a par {hole.par}
                  {round.holed ? "" : ", the most it scores"}. Next: a par {holes[now + 1].par},{" "}
                  {featureName(holes[now + 1])}, with a fresh bag.
                </div>
              </div>
              <div className="ag-result__actions">
                <Button variant="primary" onClick={teeOff}>
                  Play hole {now + 2}
                </Button>
              </div>
            </div>
            {card}
          </section>
        )}
        {showResult && (
          <ResultPanel
            solved
            headline={`${score.strokes} strokes, ${total === "E" ? "even par" : `${total} to par`}`}
            detail="Three new holes tee off at midnight."
            stats={[]}
            shareText={withShareLink("putty", courseShareText(plan.number, holes, rounds))}
            history={NO_STATS}
            historyCells={historyCells(puttyStats(history ?? {}, date))}
            actions={
              <Button variant="ghost" onClick={newPractice}>
                Practice hole {at + 1}
              </Button>
            }
          >
            {card}
            <ShotReplay key={at} hole={hole} log={round.log} />
            {best && race?.hole === hole && (
              <div className="pt-best">
                <span>
                  {best.mine ? (
                    <b>Yours is the round to beat</b>
                  ) : (
                    <>
                      Best round to watch: <b>{best.name}</b>, {best.strokes} in all,{" "}
                      {best.holes[at].strokes} on this hole
                    </>
                  )}
                </span>
                <Button
                  variant="accent"
                  onClick={() => {
                    setWatch((n) => n + 1);
                    toTop();
                  }}
                >
                  {best.mine ? "Watch my round" : `Race their ghost on hole ${at + 1}`}
                </Button>
              </div>
            )}
          </ResultPanel>
        )}
      </div>
    </GameShell>
  );
}
