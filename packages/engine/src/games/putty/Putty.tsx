import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCompletion, useDailyProgress, usePuzzleDate, useTicker } from "../../core/progress.js";
import { withShareLink } from "../../core/share.js";
import { historyKey, localStorageAdapter, progressKey } from "../../core/storage.js";
import type { DailyGameProps, GameHistory, GameResult, HistoryEntry } from "../../core/types.js";
import { GameLoading } from "../../ui/Shell.js";
import { PuttyCourse, courseScore, courseShareText, toPar, withCourse } from "./PuttyCourse.js";
import { PuttyDay, type PuttyHistory, shareText, withDay } from "./PuttyDay.js";
import { type RoundSave, freshRound, scoreName } from "./PuttyPlay.js";
import { maxStrokes } from "./bot.js";
import {
  COURSE_EPOCH,
  LATE_UNTIL,
  RULES_EPOCH,
  THREE_HOLES_EPOCH,
  dayPlan,
  holeFor,
} from "./day.js";
import type { PuttyBestRound } from "./ghost.js";
import { puttyCourse, puttyHoleId, puttyScheduledVariant } from "./schedule.js";
import type { PuttyCourseProof, PuttyProof } from "./verify.js";

export interface PuttyProps extends DailyGameProps {
  /**
   * The host's schedule around today, as `{ date, variant }` rows (raw JSON).
   * The game plays the row for its own date; days without one play variant 0. From
   * `THREE_HOLES_EPOCH` a row also has `sides`, the day's other two holes.
   */
  scheduled?: readonly unknown[];
  /** Play just this one of the date's holes whatever the schedule says (an admin preview). */
  variant?: number;
  /** A line shown over the hole, e.g. "Admin preview". */
  note?: string;
  /**
   * The day's best round, to watch as a ghost. Asked for only once the player has finished the
   * date's hole (the host should make sure of that too); null when there is none to show.
   */
  bestRound?: (date: string) => Promise<PuttyBestRound | null>;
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
      out[date] = {
        strokes: e.strokes,
        holed: e.solved,
        par: e.par,
        ...(e.holes && { holes: e.holes }),
      };
  return out;
}

/** The daily holes, saved through the host's storage like every ATLAS game. */
export function Putty({ date: dateProp, scheduled = [], variant, ...rest }: PuttyProps) {
  const date = usePuzzleDate(dateProp);
  if (date && date >= THREE_HOLES_EPOCH && variant === undefined)
    return <PuttyThree key={date} date={date} scheduled={scheduled} {...rest} />;
  const v = variant ?? (date ? (puttyScheduledVariant(scheduled, date) ?? 0) : 0);
  if (!date) return <GameLoading game="putty" />;
  return <PuttyGame key={puttyHoleId(date, v)} date={date} variant={v} {...rest} />;
}

/** A round begun on an engine from before `RULES_EPOCH`: one hole, and no kit in its save. */
const isOldRound = (s: unknown) => {
  const r = s as Partial<RoundSave> | null;
  return !!r && Array.isArray(r.log) && r.log.length > 0 && r.kit === undefined;
};

/**
 * A day of three holes. On its first days someone may have begun, or finished, the one hole an
 * older engine gave them: that round is played out and kept as it was.
 */
function PuttyThree({
  date,
  scheduled,
  ...rest
}: Omit<PuttyProps, "date" | "variant"> & { date: string; scheduled: readonly unknown[] }) {
  const store = rest.storage ?? localStorageAdapter;
  const [old, setOld] = useState<boolean | null>(date > LATE_UNTIL ? false : null);
  useEffect(() => {
    if (date > LATE_UNTIL) return;
    let on = true;
    store.load(progressKey("putty", date)).then((s) => on && setOld(isOldRound(s)));
    return () => {
      on = false;
    };
  }, [store, date]);
  const ids = puttyCourse(scheduled, date).join();
  if (old === null) return <GameLoading game="putty" />;
  if (old) {
    const v = puttyScheduledVariant(scheduled, date) ?? 0;
    return <PuttyGame key={puttyHoleId(date, v)} date={date} variant={v} {...rest} />;
  }
  return <PuttyCourseGame key={ids} date={date} ids={ids} {...rest} />;
}

/** The day as saved: its holes as variants in the order played, and the rounds begun on them. */
interface CourseSave {
  variants: number[];
  rounds: RoundSave[];
  seconds: number;
}

const isCourse = (s: CourseSave | null): s is CourseSave =>
  !!s &&
  Array.isArray(s.variants) &&
  Array.isArray(s.rounds) &&
  s.rounds.length > 0 &&
  s.rounds.length <= s.variants.length;

function PuttyCourseGame({
  date,
  ids,
  storage,
  onComplete,
  note,
  bestRound,
}: Omit<PuttyProps, "date" | "scheduled" | "variant"> & { date: string; ids: string }) {
  const fresh = useCallback((): CourseSave => {
    const variants = ids.split(",").map(Number);
    return { variants, rounds: [freshRound(holeFor(date, variants[0]))], seconds: 0 };
  }, [date, ids]);
  const { state, setState, recordHistory } = useDailyProgress<CourseSave>(
    "putty",
    date,
    storage,
    fresh,
  );
  // Holes the host has since changed start over; a finished day stays finished.
  const good = isCourse(state) ? state : null;
  const over = !!good && good.rounds.length === good.variants.length && !!good.rounds.at(-1)?.done;
  const stale = !!state && !(good && (over || good.variants.join() === ids));
  useEffect(() => {
    if (stale) setState(fresh());
  }, [stale, setState, fresh]);
  const course = stale ? null : good;
  const playing = course?.variants.join();
  const holes = useMemo(
    () => (playing ? playing.split(",").map((v) => holeFor(date, Number(v))) : []),
    [playing, date],
  );

  const store = storage ?? localStorageAdapter;
  const [history, setHistory] = useState<PuttyHistory | null>(null);
  useEffect(() => {
    let live = true;
    store.load<GameHistory>(historyKey("putty")).then((h) => live && setHistory(toPuttyHistory(h)));
    return () => {
      live = false;
    };
  }, [store]);

  const seconds = useRef(0);
  useEffect(() => {
    if (course) seconds.current = Math.max(seconds.current, course.seconds);
  }, [course]);
  // (The card between two holes isn't playing time.)
  useTicker(!!course && !course.rounds.at(-1)?.done, () => {
    seconds.current++;
  });

  const onRound = useCallback(
    (s: RoundSave) => {
      if (!course) return;
      const rounds = [...course.rounds.slice(0, -1), compact(s)];
      setState({ ...course, rounds, seconds: seconds.current });
      if (s.done && rounds.length === holes.length)
        setHistory((h) => withCourse(h ?? {}, date, holes, rounds));
    },
    [course, setState, holes, date],
  );
  const onNext = useCallback(() => {
    setState((c) =>
      c.rounds.at(-1)?.done && c.rounds.length < holes.length
        ? { ...c, rounds: [...c.rounds, freshRound(holes[c.rounds.length])] }
        : c,
    );
  }, [setState, holes]);

  const result = useMemo((): GameResult | null => {
    if (!course || !over) return null;
    const plan = dayPlan(date);
    const { strokes, par } = courseScore(holes, course.rounds);
    const proof: PuttyCourseProof = {
      holes: course.rounds.map((r, i) => ({
        variant: course.variants[i],
        log: r.log,
        strokes: r.holed ? r.strokes : maxStrokes(holes[i].par),
        holed: r.holed,
        kit: r.kit,
      })),
    };
    return {
      gameId: "putty",
      date,
      puzzleNumber: plan.number,
      solved: true,
      durationSec: course.seconds,
      stats: [
        { label: "Score", value: toPar(strokes - par) },
        { label: "Strokes", value: String(strokes), note: `par ${par}` },
      ],
      score: { moves: strokes, par },
      proof,
      shareText: withShareLink("putty", courseShareText(plan.number, holes, course.rounds)),
    };
  }, [course, over, date, holes]);
  const record = useCallback(
    (e: HistoryEntry) =>
      recordHistory({
        ...e,
        strokes: result?.score.moves,
        par: result?.score.par,
        holes: holes.length,
      }),
    [recordHistory, result, holes.length],
  );
  useCompletion(result, onComplete, record);

  if (!course || !holes.length) return <GameLoading game="putty" />;
  return (
    <PuttyCourse
      date={date}
      holes={holes}
      rounds={course.rounds}
      onRound={onRound}
      onNext={onNext}
      history={history}
      note={note}
      bestRound={bestRound}
    />
  );
}

function PuttyGame({
  date,
  variant,
  storage,
  onComplete,
  note,
  bestRound,
}: Omit<PuttyProps, "date" | "scheduled"> & { date: string; variant: number }) {
  const newHole = useMemo(() => holeFor(date, variant), [date, variant]);
  // Holes laid out the newer way are marked, so a round begun on a day's older
  // layout (the engine updated while it was being played) starts over.
  const id = puttyHoleId(date, variant) + (date >= COURSE_EPOCH ? "+2" : "");
  const fresh = useCallback(
    (): PuttySave => ({ ...freshRound(newHole), hole: id, seconds: 0 }),
    [newHole, id],
  );
  const { state, setState, recordHistory } = useDailyProgress<PuttySave>(
    "putty",
    date,
    storage,
    fresh,
  );
  // A save from another hole (the host changed the day's hole) starts over.
  // (A finished one stays finished.)
  // One begun before the rules changed is played out by the ones it began with;
  // one only opened then starts over with the new bag.
  const old = !!state && date >= RULES_EPOCH && date <= LATE_UNTIL && state.kit === undefined;
  const stale =
    !!state &&
    ((state.hole !== id && !(state.done && state.hole === puttyHoleId(date, variant))) ||
      (old && state.log.length === 0));
  const hole = useMemo(
    () => (old ? holeFor(date, variant, true) : newHole),
    [old, date, variant, newHole],
  );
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
      ...(round.kit !== undefined && { kit: round.kit }),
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
          value: scoreName(round.strokes, hole.par, round.holed, round.log.length).replace(
            /!$/,
            "",
          ),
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
      bestRound={bestRound}
    />
  );
}
