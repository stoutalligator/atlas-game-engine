import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatClock } from "../../core/daily.js";
import { useCompletion, useDailyProgress, usePuzzleDate, useTicker } from "../../core/progress.js";
import { withShareLink } from "../../core/share.js";
import { historyKey, localStorageAdapter } from "../../core/storage.js";
import type { DailyGameProps, GameResult } from "../../core/types.js";
import { GameLoading } from "../../ui/Shell.js";
import { PuttyDay, type PuttyHistory, shareText, withDay } from "./PuttyDay.js";
import { type RoundSave, freshRound, scoreName } from "./PuttyPlay.js";
import { maxStrokes } from "./bot.js";
import { dayPlan, holeFor } from "./day.js";
import { featureName } from "./hole.js";
import { puttyHoleId, puttyScheduledVariant } from "./schedule.js";
import type { PuttyProof } from "./verify.js";

export interface PuttyProps extends DailyGameProps {
  /**
   * The host's schedule around today, as `{ date, variant }` rows (raw JSON).
   * The game plays the row for its own date; days without one play variant 0.
   */
  scheduled?: readonly unknown[];
  /** Play this variant of the date's hole whatever the schedule says (an admin preview). */
  variant?: number;
  /** A line shown over the hole, e.g. "Admin preview". */
  note?: string;
}

/** The round as saved: which hole it's on, and seconds played. */
interface PuttySave extends RoundSave {
  hole: string;
  seconds: number;
}

/** Finished days by strokes, for the stats row (the shared history only knows solved or not). */
const roundsKey = () => `${historyKey("putty")}:rounds`;

/** The daily hole, saved through the host's storage like every ATLAS game. */
export function Putty({ date: dateProp, scheduled = [], variant, ...rest }: PuttyProps) {
  const date = usePuzzleDate(dateProp);
  const v = variant ?? (date ? (puttyScheduledVariant(scheduled, date) ?? 0) : 0);
  if (!date) return <GameLoading game="putty" />;
  return <PuttyGame key={puttyHoleId(date, v)} date={date} variant={v} {...rest} />;
}

function PuttyGame({
  date,
  variant,
  storage,
  onComplete,
  note,
}: Omit<PuttyProps, "date" | "scheduled"> & { date: string; variant: number }) {
  const hole = useMemo(() => holeFor(date, variant), [date, variant]);
  const id = puttyHoleId(date, variant);
  const fresh = useCallback(
    (): PuttySave => ({ ...freshRound(hole), hole: id, seconds: 0 }),
    [hole, id],
  );
  const { state, setState, recordHistory } = useDailyProgress<PuttySave>(
    "putty",
    date,
    storage,
    fresh,
  );
  // A save from another hole (the host changed the day's hole) starts over.
  const stale = !!state && state.hole !== id;
  useEffect(() => {
    if (stale) setState(fresh());
  }, [stale, setState, fresh]);
  const round = state && !stale ? state : null;

  const store = storage ?? localStorageAdapter;
  const [history, setHistory] = useState<PuttyHistory | null>(null);
  useEffect(() => {
    let live = true;
    store.load<PuttyHistory>(roundsKey()).then((h) => live && setHistory(h ?? {}));
    return () => {
      live = false;
    };
  }, [store]);

  // Seconds count only while the round is on and the tab is in view; they're
  // saved with each shot, not every tick.
  const seconds = useRef(0);
  useEffect(() => {
    if (round) seconds.current = Math.max(seconds.current, round.seconds);
  }, [round]);
  useTicker(!!round && !round.done, () => {
    seconds.current++;
  });

  const onRound = useCallback(
    (s: RoundSave) => {
      const next: PuttySave = { ...s, hole: id, seconds: seconds.current };
      setState(next);
      if (s.done)
        setHistory((h) => {
          const all = withDay(h ?? {}, date, hole.par, s);
          void store.save(roundsKey(), all);
          return all;
        });
    },
    [id, setState, date, hole.par, store],
  );

  const result = useMemo((): GameResult | null => {
    if (!round?.done) return null;
    const plan = dayPlan(date);
    const strokes = round.holed ? round.strokes : maxStrokes(hole.par);
    const proof: PuttyProof = {
      variant,
      log: round.log,
      strokes,
      holed: round.holed,
    };
    return {
      gameId: "putty",
      date,
      puzzleNumber: plan.number,
      solved: round.holed,
      durationSec: round.seconds,
      stats: [
        {
          label: "Score",
          value: scoreName(round.strokes, hole.par, round.holed).replace(/!$/, ""),
        },
        { label: "Strokes", value: String(strokes), note: `par ${hole.par}` },
        { label: "Time", value: formatClock(round.seconds), note: featureName(hole) },
      ],
      score: { moves: strokes, par: hole.par },
      proof,
      shareText: withShareLink(
        "putty",
        shareText(plan.number, hole.par, round, hole.liquid === "lava"),
      ),
    };
  }, [round, date, hole, variant]);
  useCompletion(result, onComplete, recordHistory);

  if (!round) return <GameLoading game="putty" />;
  return (
    <div className="pt-frame">
      <PuttyDay
        date={date}
        hole={hole}
        round={round}
        onRound={onRound}
        history={history}
        note={note}
      />
    </div>
  );
}
