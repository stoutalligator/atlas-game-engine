import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCompletion, useDailyProgress, usePuzzleDate, useTicker } from "../../core/progress.js";
import { withShareLink } from "../../core/share.js";
import { historyKey, localStorageAdapter } from "../../core/storage.js";
import type { DailyGameProps, GameHistory, GameResult, HistoryEntry } from "../../core/types.js";
import { GameLoading } from "../../ui/Shell.js";
import { PuttyDay, type PuttyHistory, shareText, withDay } from "./PuttyDay.js";
import { type RoundSave, freshRound, scoreName } from "./PuttyPlay.js";
import { maxStrokes } from "./bot.js";
import { COURSE_EPOCH, dayPlan, holeFor } from "./day.js";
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

/** Shot spots to the centimetre: the saved round stays small, and replays the same. */
const cm = (v: { x: number; y: number }) => ({
  x: Math.round(v.x * 100) / 100,
  y: Math.round(v.y * 100) / 100,
});
const compact = (s: RoundSave): RoundSave => ({
  ...s,
  spot: cm(s.spot),
  log: s.log.map((l) => ({ ...l, from: cm(l.from), to: cm(l.to) })),
});

/** Putty's stats row, from the shared history (finished days carry strokes and par). */
function toPuttyHistory(h: GameHistory | null): PuttyHistory {
  const out: PuttyHistory = {};
  for (const [date, e] of Object.entries(h ?? {}))
    if (typeof e.strokes === "number" && typeof e.par === "number")
      out[date] = { strokes: e.strokes, holed: e.solved, par: e.par };
  return out;
}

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
  // Holes laid out the newer way are marked, so a round begun on a day's older
  // layout (the engine updated while it was being played) starts over.
  const id = puttyHoleId(date, variant) + (date >= COURSE_EPOCH ? "+2" : "");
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
  // (A finished one stays finished.)
  const stale =
    !!state && state.hole !== id && !(state.done && state.hole === puttyHoleId(date, variant));
  useEffect(() => {
    if (stale) setState(fresh());
  }, [stale, setState, fresh]);
  const round = state && !stale ? state : null;

  const store = storage ?? localStorageAdapter;
  const [history, setHistory] = useState<PuttyHistory | null>(null);
  useEffect(() => {
    let live = true;
    store.load<GameHistory>(historyKey("putty")).then((h) => live && setHistory(toPuttyHistory(h)));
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
      const next: PuttySave = { ...compact(s), hole: id, seconds: seconds.current };
      setState(next);
      // The shared history (saved by useCompletion below) gets this day too.
      if (s.done) setHistory((h) => withDay(h ?? {}, date, hole.par, s));
    },
    [id, setState, date, hole.par],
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
      ],
      score: { moves: strokes, par: hole.par },
      proof,
      shareText: withShareLink("putty", shareText(plan.number, hole.par, round, hole.liquid)),
    };
  }, [round, date, hole, variant]);
  // The day's history entry also keeps strokes and par, for Putty's averages.
  const record = useCallback(
    (e: HistoryEntry) =>
      recordHistory({ ...e, strokes: result?.score.moves ?? maxStrokes(hole.par), par: hole.par }),
    [recordHistory, result, hole.par],
  );
  useCompletion(result, onComplete, record);

  if (!round) return <GameLoading game="putty" />;
  return (
    <PuttyDay
      date={date}
      hole={hole}
      round={round}
      onRound={onRound}
      history={history}
      note={note}
    />
  );
}
