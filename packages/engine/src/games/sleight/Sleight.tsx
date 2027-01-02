import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";

import { formatClock, puzzleNumber } from "../../core/daily.js";
import { useCompletion, useDailyProgress, usePuzzleDate, useTicker } from "../../core/progress.js";
import { shareText } from "../../core/share.js";
import type { DailyGameProps, GameResult } from "../../core/types.js";
import { GameLoading, GameShell, ResultPanel } from "../../ui/Shell.js";
import { PeekIcon, RoseIcon, TrickIcon } from "./icons.js";
import {
  MAX_ROSES,
  PEEKS,
  ROSES,
  TRICKS,
  TRICK_INFO,
  actForDate,
  judge,
  rabbitIn,
  rank,
  rosesFor,
} from "./logic.js";

interface Progress {
  /** Words performed so far. */
  done: number;
  /** Peeks bought per word. */
  peeks: number[];
  /** Wrong guesses per word. Each one costs a rose, once. */
  tried: string[][];
  elapsed: number;
}

/** Three roses, the spent ones faded. */
const Roses = ({ left }: { left: number }) => (
  <span className="ag-sl-roses" role="img" aria-label={`${left} of ${ROSES} roses`}>
    {Array.from({ length: ROSES }, (_, i) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: three fixed places
      <span key={i} className={i < left ? undefined : "ag-sl-spent"}>
        <RoseIcon />
      </span>
    ))}
  </span>
);

// ── letter tiles ──────────────────────────────────────────────────────────

interface Tile {
  id: number;
  ch: string;
}
let nextId = 1;

/** The new word's tiles, reusing the old ones so each letter travels to its new place. */
function retile(old: Tile[], word: string): Tile[] {
  const free = [...old];
  const out: Array<Tile | null> = [...word].map((ch, i) => {
    // A letter that stays put is matched first.
    const same = old[i];
    if (same?.ch === ch && free.includes(same)) {
      free.splice(free.indexOf(same), 1);
      return same;
    }
    return null;
  });
  return [...word].map((ch, i) => {
    if (out[i]) return out[i]!;
    const at = free.findIndex((t) => t.ch === ch);
    return at >= 0 ? free.splice(at, 1)[0]! : { id: nextId++, ch };
  });
}

function Word({ word }: { word: string }) {
  const [tiles, setTiles] = useState<Tile[]>(() => retile([], word));
  const [ghosts, setGhosts] = useState<Array<Tile & { at: number; length: number }>>([]);
  const last = useRef(tiles);

  useEffect(() => {
    const old = last.current;
    if (old.map((t) => t.ch).join("") === word) return;
    const next = retile(old, word);
    last.current = next;
    setTiles(next);
    setGhosts(old.flatMap((t, at) => (next.includes(t) ? [] : [{ ...t, at, length: old.length }])));
    const timer = setTimeout(() => setGhosts([]), 700);
    return () => clearTimeout(timer);
  }, [word]);

  const x = (i: number, length: number) => `calc(var(--step) * ${i - (length - 1) / 2})`;
  // Kept in id order so React never moves a node, which would cut its transition short.
  const ordered = [...tiles].sort((a, b) => a.id - b.id);

  return (
    <div
      className="ag-sl-word"
      style={{ "--n": Math.max(tiles.length, 6) } as React.CSSProperties}
      aria-label={word}
    >
      {ordered.map((t) => (
        <span
          key={t.id}
          className="ag-sl-tile"
          style={{ translate: x(tiles.indexOf(t), tiles.length) }}
        >
          {t.ch}
        </span>
      ))}
      {ghosts.map((g) => (
        <span
          key={`gone-${g.id}`}
          className="ag-ag-sl-tile ag-sl-gone"
          style={{ translate: x(g.at, g.length) }}
        >
          {g.ch}
        </span>
      ))}
    </div>
  );
}

// ── the day's act ─────────────────────────────────────────────────────────

export function Sleight({ date: dateProp, storage, onComplete }: DailyGameProps) {
  const date = usePuzzleDate(dateProp);
  if (!date) return <GameLoading />;
  return <SleightGame key={date} date={date} storage={storage} onComplete={onComplete} />;
}

function SleightGame({ date, storage, onComplete }: DailyGameProps & { date: string }) {
  const act = actForDate(date);
  const { state, setState, stats, recordHistory } = useDailyProgress<Progress>(
    "sleight",
    date,
    storage,
    () => ({ done: 0, peeks: [], tried: [], elapsed: 0 }),
  );
  const [guess, setGuess] = useState("");
  const [message, setMessage] = useState("");
  const [shake, setShake] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const words = useMemo(() => [act.opener, ...act.steps.map(([w]) => w)], [act]);
  const tricks = useMemo(() => act.steps.map((s) => s[2]), [act]);
  // Tonight's five, in trunk order so the cards give nothing away.
  const hand = useMemo(() => TRICKS.filter((t) => tricks.includes(t)), [tricks]);

  const done = state?.done ?? 0;
  const over = done >= act.steps.length;
  const rosesAt = (i: number) => rosesFor(state?.peeks[i] ?? 0, state?.tried[i]?.length ?? 0);
  const score = Array.from({ length: done }, (_, i) => rosesAt(i)).reduce((a, b) => a + b, 0);

  useTicker(!!state && !over, () => setState((s) => ({ ...s, elapsed: s.elapsed + 1 })));

  const result = useMemo<GameResult | null>(() => {
    if (!state || state.done < act.steps.length) return null;
    const answers = act.steps.map(([w]) => w);
    const peeks = answers.map((_, i) => state.peeks[i] ?? 0);
    const misses = answers.map((_, i) => state.tried[i]?.length ?? 0);
    const left = answers.map((_, i) => rosesFor(peeks[i]!, misses[i]!));
    const roses = left.reduce((a, b) => a + b, 0);
    const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
    return {
      gameId: "sleight",
      date,
      puzzleNumber: puzzleNumber(date),
      solved: true,
      durationSec: state.elapsed,
      stats: [
        { label: "Roses", value: `${roses}/${MAX_ROSES}` },
        { label: "Peeks", value: String(sum(peeks)) },
        { label: "Wrong guesses", value: String(sum(misses)) },
        { label: "Time", value: formatClock(state.elapsed) },
      ],
      score: { correct: roses, total: MAX_ROSES, hints: sum(peeks) },
      proof: { words: answers, peeks, misses },
      shareText: shareText("sleight", date, [
        act.title,
        left.map((n) => "●".repeat(n) + "○".repeat(ROSES - n)).join(" "),
        `${roses} of ${MAX_ROSES} roses · ${rank(roses, MAX_ROSES)}`,
      ]),
    };
  }, [state, date, act]);
  useCompletion(result, onComplete, recordHistory);

  if (!state) return <GameLoading />;

  const finale = done === act.steps.length - 1;
  const current = words[done]!;
  const [answer, clue] = over ? ["", ""] : act.steps[done]!;
  const used = tricks.slice(0, done);
  const bought = state.peeks[done] ?? 0;
  const misses = state.tried[done] ?? [];
  const left = rosesAt(done);

  function perform(word: string) {
    const trick = tricks[done]!;
    setState((s) => ({ ...s, done: s.done + 1 }));
    const animal = finale ? rabbitIn(current, word) : null;
    setMessage(
      animal ? `Out of the hat: one ${animal.toUpperCase()}.` : `${TRICK_INFO[trick].name}!`,
    );
    setGuess("");
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!guess || over) return;
    const verdict = judge(current, guess, answer, hand, used, finale);
    if (verdict.ok) return perform(guess);
    const charged = guess !== current && !misses.includes(guess);
    if (charged)
      setState((s) => {
        const tried = [...s.tried];
        tried[done] = [...(tried[done] ?? []), guess];
        return { ...s, tried };
      });
    setMessage(charged && left > 0 ? `${verdict.message} You lose a rose.` : verdict.message);
    setShake((n) => n + 1);
  }

  function peek() {
    const n = bought + 1;
    setState((s) => {
      const peeks = [...s.peeks];
      peeks[done] = n;
      return { ...s, peeks };
    });
    if (n === PEEKS.length) perform(answer);
    else input.current?.focus();
  }

  const hints = [
    bought >= 1 && TRICK_INFO[tricks[done]!]?.name,
    bought >= 2 && `starts with ${answer[0]?.toUpperCase()}`,
  ].filter(Boolean);

  return (
    <GameShell game="sleight" date={date} chips={[{ label: "Roses", value: String(score) }]}>
      <div className="ag-sl">
        <h2 className="ag-sl-title">{act.title}</h2>
        <section className={`ag-sl-stage${over ? " ag-sl-bow" : ""}`}>
          <p className="ag-sl-kicker">
            {over ? "The curtain falls" : done === 0 ? "You are holding" : "Now holding"}
          </p>
          <Word word={current} />
          <p className="ag-sl-say" aria-live="polite">
            {message || (done === 0 ? "Turn it into what the audience asks for." : "\u00a0")}
          </p>
        </section>

        {over ? (
          <ol className="ag-sl-route">
            {words.map((w, i) => (
              <li key={w}>
                <b>{w}</b>
                {i > 0 && (
                  <span>
                    <TrickIcon trick={tricks[i - 1]!} />
                  </span>
                )}
              </li>
            ))}
          </ol>
        ) : (
          <section className="ag-sl-ask">
            <p className="ag-sl-kicker">
              {finale ? "The finale" : `Request ${done + 1} of ${act.steps.length}`}
            </p>
            <p className="ag-sl-clue">{clue}</p>
            <p className="ag-sl-worth">
              Worth <Roses left={left} />
            </p>
            {finale && (
              <p className="ag-sl-note">
                <TrickIcon trick="rabbit" /> Hide an animal in the middle of{" "}
                <b>{current.toUpperCase()}</b>.
              </p>
            )}
            {hints.length > 0 && (
              <p className="ag-sl-note">
                <PeekIcon /> {hints.join(" · ")}
              </p>
            )}
            <form onSubmit={submit} key={shake} className={shake ? "ag-sl-shake" : undefined}>
              <input
                ref={input}
                value={guess}
                onChange={(e) => setGuess(e.target.value.toLowerCase().replace(/[^a-z]/g, ""))}
                placeholder="your next word"
                aria-label="Your next word"
                autoCapitalize="none"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                maxLength={12}
              />
              <button type="submit" className="ag-sl-go">
                Abracadabra
              </button>
            </form>
            <button type="button" className="ag-sl-quiet" onClick={peek}>
              Peek: {PEEKS[bought]!.label}{" "}
              <small>
                {left === 0
                  ? "(no roses left to lose)"
                  : bought === PEEKS.length - 1
                    ? "(no roses)"
                    : "(costs a rose)"}
              </small>
            </button>
          </section>
        )}

        <section className="ag-sl-deck" aria-label="Your tricks">
          <p className="ag-sl-kicker">
            {finale || over ? "Your tricks" : "Tonight's five, one use each"}
          </p>
          <div className="ag-sl-cards">
            {hand.map((t) => {
              const at = used.indexOf(t);
              return (
                <div key={t} className={`ag-sl-card${at >= 0 ? " ag-sl-used" : ""}`}>
                  <TrickIcon trick={t} className="ag-sl-icon" />
                  <b>{TRICK_INFO[t].name.replace("The ", "")}</b>
                  <small>{at >= 0 ? `${words[at]} → ${words[at + 1]}` : TRICK_INFO[t].rule}</small>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {result && (
        <ResultPanel
          solved
          headline={rank(score, MAX_ROSES)}
          detail={`${score} of ${MAX_ROSES} roses`}
          stats={result.stats}
          shareText={result.shareText}
          history={stats}
        />
      )}
    </GameShell>
  );
}
