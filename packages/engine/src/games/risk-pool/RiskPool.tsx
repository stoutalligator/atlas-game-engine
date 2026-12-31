import { type PointerEvent, useMemo, useRef, useState } from "react";
import { formatClock, puzzleNumber } from "../../core/daily.js";
import { useCompletion, useDailyProgress, usePuzzleDate, useTicker } from "../../core/progress.js";
import { shareText } from "../../core/share.js";
import type { DailyGameProps, GameResult } from "../../core/types.js";
import { Button, GameLoading, GameShell, ResultPanel } from "../../ui/Shell.js";
import {
  type RiskPoolPuzzle,
  type Twist,
  cellValue,
  generateRiskPool,
  isComplete,
  isConnected,
  isCorrelated,
  nextHint,
  pickPoolColor,
  poolSum,
  releasedBy,
} from "./logic.js";

/** The rule in force, shown above the board. */
const RULE_TEXT: Record<Twist, string> = {
  open: "",
  lakes: "Lakes can’t be insured. They pinch the map, so plan what goes through the narrow parts.",
  walls: "Red walls: neighbours on either side of a wall can’t join directly.",
  correlated: "Correlated risks: two squares with the same symbol can never share a pool.",
  recoveries:
    "Recoveries are negative claims, so you can go over and come back down. A pool locks when you let go on the target.",
  "walls-correlated":
    "Walls block the way, and two squares with the same symbol can never share a pool.",
  trend:
    "Claims trend: squares marked ↑ go up by 1 with every pool you lock. Breaking a pool also releases later pools holding an ↑.",
};

const PAIR_MARKS = ["▲", "●", "■", "◆", "★", "✚"];

interface PoolState {
  pools: number[][];
  /** Colour index per pool. */
  colors: number[];
  /** Pools placed by a hint. */
  hinted: boolean[];
  hints: number;
  breaks: number;
  elapsed: number;
  done: boolean;
}

export function RiskPool({ date: dateProp, storage, onComplete }: DailyGameProps) {
  const date = usePuzzleDate(dateProp);
  if (!date) return <GameLoading />;
  return <RiskPoolGame key={date} date={date} storage={storage} onComplete={onComplete} />;
}

function RiskPoolGame({ date, storage, onComplete }: DailyGameProps & { date: string }) {
  const pz = useMemo(() => generateRiskPool(date), [date]);
  const total = pz.cells.length;
  const board = useMemo(() => layout(pz), [pz]);
  const { state, setState, stats, recordHistory } = useDailyProgress<PoolState>(
    "risk-pool",
    date,
    storage,
    () => ({ pools: [], colors: [], hinted: [], hints: 0, breaks: 0, elapsed: 0, done: false }),
  );
  const [sel, setSelState] = useState<number[]>([]);
  // Mirror of the selection so fast pointer events see each other's changes.
  const selRef = useRef<number[]>([]);
  const setSel = (cells: number[]) => {
    selRef.current = cells;
    setSelState(cells);
  };
  const [flash, setFlash] = useState<{ kind: "bust" | "stray"; cells: number[] } | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useTicker(!!state && !state.done, () => setState((s) => ({ ...s, elapsed: s.elapsed + 1 })));

  const result = useMemo<GameResult | null>(() => {
    if (!state?.done) return null;
    return {
      gameId: "risk-pool",
      date,
      puzzleNumber: puzzleNumber(date),
      solved: true,
      durationSec: state.elapsed,
      stats: [
        { label: "Time", value: formatClock(state.elapsed) },
        { label: "Pools", value: String(state.pools.length) },
        { label: "Hints", value: String(state.hints) },
        { label: "Break-ups", value: String(state.breaks) },
      ],
      score: { hints: state.hints },
      proof: { pools: state.pools, hints: state.hints },
      shareText: shareText("risk-pool", date, [
        `${state.hints === 0 ? "🛡️" : "💡"} ${
          total === pz.cols * pz.rows ? `${pz.cols}×${pz.rows}` : `${total} policyholders`
        } · premium ${pz.target}`,
        `⏱ ${formatClock(state.elapsed)} · ${state.hints} hint${state.hints === 1 ? "" : "s"} · ${state.breaks} break-up${state.breaks === 1 ? "" : "s"}`,
      ]),
    };
  }, [state, date, pz, total]);
  useCompletion(result, onComplete, recordHistory);

  const owner = useMemo(() => {
    const m = new Array<number>(total).fill(-1);
    state?.pools.forEach((pool, idx) => {
      for (const i of pool) m[i] = idx;
    });
    return m;
  }, [state, total]);

  // ── Pool actions ───────────────────────────────────────────────────────
  const lock = (cells: number[], viaHint = false) => {
    setState((s) => {
      const color = pickPoolColor(cells, s.pools, s.colors, pz);
      const pools = [...s.pools, cells];
      return {
        ...s,
        pools,
        colors: [...s.colors, color],
        hinted: [...s.hinted, viaHint],
        hints: s.hints + (viaHint ? 1 : 0),
        done: isComplete(pz, pools),
      };
    });
    setSel([]);
  };

  const breakPool = (idx: number) => {
    if (!state) return;
    const gone = new Set(releasedBy(pz, state.pools, idx));
    const keep = <T,>(list: T[]) => list.filter((_, k) => !gone.has(k));
    setState((s) => ({
      ...s,
      pools: keep(s.pools),
      colors: keep(s.colors),
      hinted: keep(s.hinted),
      breaks: s.breaks + gone.size,
    }));
    setSel([]);
    setNote(gone.size > 1 ? `${gone.size} pools released: later ↑ squares lost value.` : null);
  };

  const showFlash = (kind: "bust" | "stray", cells: number[], ms: number) => {
    setFlash({ kind, cells });
    window.setTimeout(() => setFlash(null), ms);
  };

  /** Locks the selection if it hits the target, busts it if it overshoots. */
  const settle = (cells: number[]) => {
    const sum = poolSum(cells, pz, state?.pools.length ?? 0);
    if (cells.length >= 2 && sum === pz.target && isConnected(cells, pz.adj)) lock(cells);
    // With recoveries on the board, going over can still be brought back.
    else if (sum > pz.target && pz.twist !== "recoveries") {
      showFlash("bust", cells, 450);
      setSel([]);
    } else setSel(cells);
  };

  /** Whether `i` may join `cells`; says why if not. */
  const canJoin = (i: number, cells: number[]) => {
    if (!isCorrelated(pz, i, cells)) return true;
    showFlash("bust", [i], 450);
    setNote("Those two risks are correlated.");
    return false;
  };

  const takeHint = () => {
    if (!state) return;
    const hint = nextHint(pz, state.pools);
    if (!hint) return;
    setSel([]);
    if (hint.kind === "reveal") {
      lock(hint.cells, true);
      setNote("A pool from the published solution was added.");
    } else {
      setState((s) => ({ ...s, hints: s.hints + 1 }));
      showFlash("stray", state.pools[hint.pool], 1600);
      setNote("The flashing pool is in the way of the published solution — tap it to break it up.");
    }
  };

  // ── Pointer handling: drag a path, or tap cells one by one ─────────────
  const gesture = useRef<{ last: number; moved: boolean; toggle: number | null } | null>(null);

  const cellAt = (e: PointerEvent): number | null => {
    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const v = el?.closest<HTMLElement>("[data-cell]")?.dataset.cell;
    return v === undefined ? null : Number(v);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!state || state.done) return;
    const i = cellAt(e);
    if (i === null) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setNote(null);

    if (owner[i] >= 0) {
      breakPool(owner[i]);
      gesture.current = null;
      return;
    }
    const cur = selRef.current;
    if (cur.includes(i)) {
      gesture.current = { last: i, moved: false, toggle: i };
      return;
    }
    const joins = cur.some((s) => pz.adj[s].includes(i));
    if (joins && !canJoin(i, cur)) {
      gesture.current = null;
      return;
    }
    setSel(joins ? [...cur, i] : [i]);
    gesture.current = { last: i, moved: false, toggle: null };
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g) return;
    const j = cellAt(e);
    if (j === null || j === g.last) return;
    const cur = selRef.current;
    // Step back along the path to undo the last cell.
    if (cur.length >= 2 && cur[cur.length - 2] === j && cur[cur.length - 1] === g.last) {
      g.last = j;
      g.moved = true;
      setSel(cur.slice(0, -1));
      return;
    }
    if (owner[j] >= 0 || cur.includes(j) || !pz.adj[g.last].includes(j)) return;
    if (!canJoin(j, cur)) return;
    g.last = j;
    g.moved = true;
    setSel([...cur, j]);
  };

  const onPointerUp = () => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    let cells = selRef.current;
    if (!g.moved && g.toggle !== null) {
      // Tapping a selected cell drops it (or the whole selection if that splits it).
      cells = cells.filter((c) => c !== g.toggle);
      if (cells.length && !isConnected(cells, pz.adj)) cells = [];
    }
    settle(cells);
  };

  if (!state) return <GameLoading />;

  const selSum = poolSum(sel, pz, state.pools.length);
  const pooledCount = state.pools.reduce((n, p) => n + p.length, 0);
  const pct = Math.max(0, Math.min(100, (selSum / pz.target) * 100));
  const rule = RULE_TEXT[pz.twist];
  const flashSet = new Set(flash?.cells ?? []);
  const selSet = new Set(sel);

  return (
    <GameShell
      game="risk-pool"
      date={date}
      chips={[
        { label: "Time", value: formatClock(state.elapsed) },
        { label: "Insured", value: `${pooledCount}/${total}` },
      ]}
      actions={
        !state.done && (
          <>
            <Button onClick={takeHint}>Hint</Button>
            <Button
              disabled={state.pools.length === 0}
              onClick={() => {
                if (!window.confirm("Break up every pool and start over?")) return;
                setSel([]);
                setState((s) => ({
                  ...s,
                  pools: [],
                  colors: [],
                  hinted: [],
                  breaks: s.breaks + s.pools.length,
                }));
              }}
            >
              Reset
            </Button>
          </>
        )
      }
    >
      <div className="ag-pool-meter" data-over={selSum > pz.target}>
        <div className="ag-pool-meter__target">
          <span className="ag-pool-meter__label">Target premium</span>
          <span className="ag-pool-meter__value">{pz.target}</span>
        </div>
        <div className="ag-pool-meter__track" aria-hidden="true">
          <div className="ag-pool-meter__fill" style={{ width: `${pct}%` }} />
        </div>
        <div className="ag-pool-meter__current">
          <span className="ag-pool-meter__label">This pool</span>
          <span className="ag-pool-meter__value">
            {sel.length ? selSum : "—"}
            {sel.length > 0 && <small> / {pz.target}</small>}
          </span>
        </div>
      </div>

      {rule && <p className="ag-footnote ag-pool-rule">{rule}</p>}
      {note && <div className="ag-note">{note}</div>}

      <div className="ag-pool-wrap">
        <div
          className="ag-pool"
          data-done={state.done}
          style={{ ["--cols" as string]: pz.cols }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          {board.lakes.map(([x, y]) => (
            <div
              key={`lake-${x}-${y}`}
              className="ag-pool__lake"
              style={{ gridColumn: x + 1, gridRow: y + 1 }}
              aria-hidden="true"
            />
          ))}
          {pz.cells.map(([x, y], i) => {
            const p = owner[i];
            const inSel = selSet.has(i);
            const edge = (n: number | null) =>
              p >= 0 ? n === null || owner[n] !== p : inSel && (n === null || !selSet.has(n));
            const [up, down, left, right] = board.sides[i];
            const value = cellValue(pz, i, p >= 0 ? p : state.pools.length);
            const pair = pz.pairs.findIndex((pr) => pr.includes(i));
            const trend = pz.trend.includes(i);
            const tag = trend ? "↑" : pair >= 0 ? PAIR_MARKS[pair] : null;
            return (
              <div
                key={`${x}-${y}`}
                data-cell={i}
                className="ag-pool__cell"
                style={{ gridColumn: x + 1, gridRow: y + 1 }}
                data-pool={p >= 0 ? state.colors[p] : undefined}
                data-hinted={p >= 0 && state.hinted[p]}
                data-selected={inSel}
                data-negative={value < 0}
                data-flash={flashSet.has(i) ? flash?.kind : undefined}
                data-et={edge(up)}
                data-eb={edge(down)}
                data-el={edge(left)}
                data-er={edge(right)}
                data-ot={up === null}
                data-ob={down === null}
                data-ol={left === null}
                data-or={right === null}
                aria-label={`Claims ${value}${trend ? ", rising" : ""}${
                  pair >= 0 ? `, correlated ${PAIR_MARKS[pair]}` : ""
                }${p >= 0 ? ", pooled" : ""}`}
              >
                <span className="ag-pool__value">{value}</span>
                {tag && (
                  <span className="ag-pool__tag" aria-hidden="true">
                    {tag}
                  </span>
                )}
                {board.walls[i].map((side) => (
                  <span key={side} className="ag-pool__wall" data-side={side} />
                ))}
              </div>
            );
          })}
        </div>
      </div>

      {!state.done && (
        <p className="ag-footnote">
          Drag across neighbours or tap them one by one. Tap a coloured pool to break it up.
        </p>
      )}

      {result && (
        <ResultPanel
          solved
          headline={state.hints === 0 ? "Fully insured. No hints needed." : "Fully insured."}
          detail={`${state.pools.length} pools, each priced at exactly ${pz.target}.`}
          stats={result.stats}
          shareText={result.shareText}
          history={stats}
        />
      )}
    </GameShell>
  );
}

/** Where everything on the board sits. */
function layout(pz: RiskPoolPuzzle) {
  const at = new Map(pz.cells.map(([x, y], i) => [`${x},${y}`, i]));
  /** [up, down, left, right] neighbour of each cell, null at the board's edge. */
  const sides = pz.cells.map(([x, y]) =>
    [
      [x, y - 1],
      [x, y + 1],
      [x - 1, y],
      [x + 1, y],
    ].map(([a, b]) => at.get(`${a},${b}`) ?? null),
  );
  // Each wall is drawn by the earlier of its two cells, on its right or bottom.
  const walls = pz.cells.map((_, i) =>
    pz.walls
      .filter(([a, b]) => Math.min(a, b) === i)
      .map(([a, b]) => (pz.cells[a][1] === pz.cells[b][1] ? "right" : "bottom")),
  );
  // Gaps that can't be reached from outside the board are lakes.
  const outside = new Set<string>();
  const queue: Array<[number, number]> = [[-1, -1]];
  while (queue.length) {
    const [x, y] = queue.pop() as [number, number];
    const key = `${x},${y}`;
    if (x < -1 || y < -1 || x > pz.cols || y > pz.rows || outside.has(key) || at.has(key)) continue;
    outside.add(key);
    queue.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  const lakes: Array<[number, number]> = [];
  for (let y = 0; y < pz.rows; y++)
    for (let x = 0; x < pz.cols; x++)
      if (!at.has(`${x},${y}`) && !outside.has(`${x},${y}`)) lakes.push([x, y]);
  return { sides, walls, lakes };
}
