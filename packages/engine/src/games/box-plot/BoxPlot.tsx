import {
  type CSSProperties,
  type PointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { formatClock, puzzleNumber } from "../../core/daily.js";
import { useCompletion, useDailyProgress, usePuzzleDate, useTicker } from "../../core/progress.js";
import { shareText } from "../../core/share.js";
import type { DailyGameProps, GameResult } from "../../core/types.js";
import { Button, GameLoading, GameShell, ResultPanel } from "../../ui/Shell.js";
import { type ColorPicture, pictureHeadline } from "./library.js";
import {
  type BoxPlotLine,
  type BoxPlotPuzzle,
  CHECK_COOLDOWN_SEC,
  type CellState,
  EMPTY,
  FILLED,
  MARKED,
  boxPlotForDate,
  buildPuzzle,
  findMistakes,
  isSolved,
  lineDone,
} from "./logic.js";
import { boxPlotScheduledPicture } from "./schedule.js";

interface BoxPlotState {
  /** Row-major cell states. */
  cells: CellState[];
  elapsed: number;
  done: boolean;
  /** Checks used (the board's "hints"). Absent in saves from before Check. */
  checks?: number;
  /** Seconds of play until Check is ready again. */
  checkCooldown?: number;
}

type Tool = "fill" | "mark";

export interface BoxPlotProps extends DailyGameProps {
  /**
   * The day's picture from the host's schedule (square or shaped). Without
   * one, the built-in library's picture for the date is played.
   */
  picture?: ColorPicture;
  /**
   * The host's schedule around today, as `{ date, picture }` (raw JSON). The
   * game plays the entry for its own date; days without one use the library.
   */
  scheduled?: readonly unknown[];
}

export function BoxPlot({
  date: dateProp,
  storage,
  onComplete,
  picture: fixed,
  scheduled = [],
}: BoxPlotProps) {
  const date = usePuzzleDate(dateProp);
  const picture = useMemo(
    () => fixed ?? (date ? (boxPlotScheduledPicture(scheduled, date) ?? undefined) : undefined),
    [fixed, scheduled, date],
  );
  if (!date) return <GameLoading />;
  return (
    <BoxPlotGame
      key={`${date}:${picture?.name ?? ""}`}
      date={date}
      storage={storage}
      onComplete={onComplete}
      picture={picture}
    />
  );
}

function BoxPlotGame({ date, storage, onComplete, picture }: BoxPlotProps & { date: string }) {
  const puzzle = useMemo(
    () => (picture ? buildPuzzle(picture) : boxPlotForDate(date)),
    [date, picture],
  );
  const W = puzzle.width;
  const H = puzzle.height;
  const n = W * H;
  const { state, setState, stats, recordHistory } = useDailyProgress<BoxPlotState>(
    "box-plot",
    date,
    storage,
    () => ({
      cells: new Array(n).fill(EMPTY),
      elapsed: 0,
      done: false,
      checks: 0,
      checkCooldown: CHECK_COOLDOWN_SEC,
    }),
  );
  // A save from a different board size (the schedule changed) starts over.
  useEffect(() => {
    if (state && state.cells.length !== n)
      setState({
        cells: new Array(n).fill(EMPTY),
        elapsed: 0,
        done: false,
        checks: 0,
        checkCooldown: CHECK_COOLDOWN_SEC,
      });
  }, [state, n, setState]);
  /** Cells the last check flagged, shown until the player changes them. */
  const [flagged, setFlagged] = useState<Set<number>>(new Set());
  const [checkMsg, setCheckMsg] = useState<{ text: string; n: number } | null>(null);
  const [tool, setTool] = useState<Tool>("fill");
  const [undoStack, setUndoStack] = useState<CellState[][]>([]);
  const [hover, setHover] = useState<number | null>(null);

  useTicker(!!state && !state.done, () =>
    setState((s) => ({
      ...s,
      elapsed: s.elapsed + 1,
      checkCooldown: Math.max(0, (s.checkCooldown ?? CHECK_COOLDOWN_SEC) - 1),
    })),
  );

  const result = useMemo<GameResult | null>(() => {
    if (!state?.done) return null;
    const checks = state.checks ?? 0;
    return {
      gameId: "box-plot",
      date,
      puzzleNumber: puzzleNumber(date),
      solved: true,
      durationSec: state.elapsed,
      stats: [
        { label: "Time", value: formatClock(state.elapsed) },
        { label: "Checks", value: String(checks) },
        { label: "Picture", value: puzzle.name },
      ],
      score: { hints: checks },
      proof: { cells: state.cells, hints: checks },
      shareText: shareText("box-plot", date, [
        `🟦 Solved in ${formatClock(state.elapsed)} · ${checks === 0 ? "no checks" : `${checks} check${checks === 1 ? "" : "s"}`}`,
      ]),
    };
  }, [state, date, puzzle.name]);
  useCompletion(result, onComplete, recordHistory);

  // ── Painting ───────────────────────────────────────────────────────────
  const stroke = useRef<{
    start: number;
    write: CellState;
    mode: Tool;
    axis: "row" | "col" | null;
    /** Last cell painted, to fill gaps when the pointer jumps. */
    last: number;
    before: CellState[];
  } | null>(null);

  const paint = useCallback(
    (i: number) => {
      const s = stroke.current;
      if (!s) return;
      const r0 = Math.floor(s.start / W);
      const c0 = s.start % W;
      const r = Math.floor(i / W);
      const c = i % W;
      // Lock the stroke to the row or column it first moves along; once
      // locked, project the pointer onto that line.
      if (i !== s.start && !s.axis) s.axis = r === r0 ? "row" : c === c0 ? "col" : null;
      if (!s.axis && i !== s.start) return;
      const target = s.axis === "row" ? r0 * W + c : s.axis === "col" ? r * W + c0 : i;

      // Fill every cell between the last one painted and the target, so a fast
      // drag doesn't skip any. A stroke stops where the board does.
      const onBoard = (k: number) => puzzle.inside[Math.floor(k / W)]?.[k % W] === true;
      const step = s.axis === "col" ? W : 1;
      const dir = Math.sign(target - s.last);
      const run: number[] = [];
      if (dir === 0) run.push(target);
      else
        for (let k = s.last; k !== target + dir * step; k += dir * step) {
          if (!onBoard(k)) break;
          run.push(k);
        }
      if (!run.length) return;
      s.last = run[run.length - 1];

      // A flagged cell stops being flagged once the player touches it.
      setFlagged((f) =>
        run.some((k) => f.has(k)) ? new Set([...f].filter((k) => !run.includes(k))) : f,
      );
      setState((prev) => {
        let cells: CellState[] | null = null;
        for (const k of run) {
          const cur = prev.cells[k];
          // Marks never overwrite fills, and clearing only clears this tool's state.
          if (s.mode === "mark" && cur === FILLED) continue;
          if (s.write === EMPTY && cur !== (s.mode === "fill" ? FILLED : MARKED)) continue;
          if (cur === s.write) continue;
          cells ??= [...prev.cells];
          cells[k] = s.write;
        }
        return cells ? { ...prev, cells } : prev;
      });
    },
    [W, puzzle, setState],
  );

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
    const mode: Tool = e.button === 2 ? "mark" : tool;
    const cur = state.cells[i];
    if (mode === "mark" && cur === FILLED) return;
    const target = mode === "fill" ? FILLED : MARKED;
    stroke.current = {
      start: i,
      write: cur === target ? EMPTY : target,
      mode,
      axis: null,
      last: i,
      before: state.cells,
    };
    paint(i);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const i = cellAt(e);
    if (e.pointerType === "mouse") setHover(i);
    if (stroke.current && i !== null) paint(i);
  };

  const endStroke = () => {
    const s = stroke.current;
    if (!s) return;
    stroke.current = null;
    setUndoStack((u) => [...u.slice(-49), s.before]);
    setState((prev) => {
      if (prev.done || !isSolved(puzzle, toGrid(prev.cells, W))) return prev;
      return { ...prev, done: true };
    });
  };

  if (!state || state.cells.length !== n) return <GameLoading />;

  const cooldown = state.checkCooldown ?? CHECK_COOLDOWN_SEC;
  const onCheck = () => {
    if (state.done || cooldown > 0) return;
    const mistakes = findMistakes(puzzle, state.cells);
    setFlagged(new Set(mistakes));
    setCheckMsg((m) => ({
      text: mistakes.length
        ? `${mistakes.length} mistake${mistakes.length === 1 ? "" : "s"} outlined in red.`
        : "No mistakes!",
      n: (m?.n ?? 0) + 1,
    }));
    setState((s) => ({ ...s, checks: (s.checks ?? 0) + 1, checkCooldown: CHECK_COOLDOWN_SEC }));
  };

  const done = puzzle.lines.map((l) => lineDone(l, state.cells));
  const hotLines = new Set<number>();
  if (hover !== null) puzzle.lines.forEach((l, k) => l.cells.includes(hover) && hotLines.add(k));
  const hotCells = new Set<number>();
  for (const k of hotLines) for (const i of puzzle.lines[k].cells) hotCells.add(i);
  const filled = state.cells.filter((c) => c === FILLED).length;

  return (
    <GameShell
      game="box-plot"
      date={date}
      chips={[
        { label: "Time", value: formatClock(state.elapsed) },
        { label: "Filled", value: String(filled) },
        { label: "Checks", value: String(state.checks ?? 0) },
      ]}
      actions={
        !state.done && (
          <>
            <Button
              variant="accent"
              className="ag-nono-check"
              disabled={cooldown > 0}
              aria-describedby="ag-nono-check-status"
              onClick={onCheck}
            >
              {cooldown > 0 ? `Check in ${cooldown}s` : "Check"}
            </Button>
            <Button
              disabled={undoStack.length === 0}
              onClick={() => {
                const prev = undoStack[undoStack.length - 1];
                if (!prev) return;
                setUndoStack((u) => u.slice(0, -1));
                setState((s) => ({ ...s, cells: prev }));
              }}
            >
              Undo
            </Button>
            <Button
              onClick={() => {
                if (!window.confirm("Clear the whole grid?")) return;
                setUndoStack((u) => [...u, state.cells]);
                setState((s) => ({ ...s, cells: new Array(n).fill(EMPTY) }));
              }}
            >
              Clear
            </Button>
          </>
        )
      }
    >
      {!state.done && (
        <div className="ag-tools" role="radiogroup" aria-label="Tool">
          <ToolButton active={tool === "fill"} onClick={() => setTool("fill")}>
            <span className="ag-swatch ag-swatch--fill" /> Fill
          </ToolButton>
          <ToolButton active={tool === "mark"} onClick={() => setTool("mark")}>
            <span className="ag-swatch ag-swatch--mark">✕</span> Mark empty
          </ToolButton>
        </div>
      )}

      {!state.done && (
        <output id="ag-nono-check-status" className="ag-nono-check-msg">
          {checkMsg && (
            <span key={checkMsg.n} data-ok={checkMsg.text === "No mistakes!"}>
              {checkMsg.text}
            </span>
          )}
        </output>
      )}

      <div className="ag-nono-wrap">
        <div
          className="ag-nono"
          data-done={state.done}
          data-shaped={puzzle.cellCount !== n || undefined}
          style={{
            ["--n" as string]: W + (puzzle.lines.some((l) => l.side === "end") ? 2 : 0),
            gridTemplateColumns: `auto repeat(${W}, var(--cell)) auto`,
            gridTemplateRows: `auto repeat(${H}, var(--cell)) auto`,
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endStroke}
          onPointerCancel={endStroke}
          onPointerLeave={() => setHover(null)}
          onContextMenu={(e) => e.preventDefault()}
        >
          <BoardCells
            puzzle={puzzle}
            cells={state.cells}
            done={state.done}
            hotCells={hotCells}
            flagged={state.done ? null : flagged}
          />
          <BoardClues puzzle={puzzle} done={done} hotLines={hotLines} solved={state.done} />
        </div>
      </div>

      {result && (
        <ResultPanel
          solved
          headline={pictureHeadline(puzzle.name)}
          detail="Picture revealed. A fresh grid unlocks at midnight."
          stats={result.stats}
          shareText={result.shareText}
          history={stats}
        />
      )}
    </GameShell>
  );
}

const inBoard = (p: BoxPlotPuzzle, r: number, c: number) =>
  r >= 0 && c >= 0 && r < p.height && c < p.width && p.inside[r][c];

/** The board's cells, each placed on the grid; void cells aren't drawn. */
function BoardCells({
  puzzle,
  cells,
  done,
  hotCells,
  flagged,
}: {
  puzzle: BoxPlotPuzzle;
  cells: CellState[];
  done: boolean;
  hotCells: Set<number>;
  flagged: Set<number> | null;
}) {
  const W = puzzle.width;
  const overlap = useMemo(() => {
    const count = new Map<number, number>();
    if (puzzle.panels)
      for (const l of puzzle.lines)
        if (l.dir === "row") for (const i of l.cells) count.set(i, (count.get(i) ?? 0) + 1);
    return new Set([...count].filter(([, k]) => k > 1).map(([i]) => i));
  }, [puzzle]);
  const out: React.ReactNode[] = [];
  for (let r = 0; r < puzzle.height; r++)
    for (let c = 0; c < W; c++) {
      if (!puzzle.inside[r][c]) continue;
      const i = r * W + c;
      const edge = (dr: number, dc: number, guide: boolean) =>
        !inBoard(puzzle, r + dr, c + dc) ? "end" : guide;
      out.push(
        <div
          key={i}
          data-cell={i}
          className="ag-nono__cell"
          style={{
            gridRow: r + 2,
            gridColumn: c + 2,
            ...(done ? flapStyle(r, c, puzzle.colors[r][c], puzzle.palette) : {}),
          }}
          data-state={done ? (puzzle.solution[r][c] ? "filled" : "empty") : STATE_NAMES[cells[i]]}
          data-hot={hotCells.has(i)}
          data-overlap={overlap.has(i) || undefined}
          data-wrong={flagged?.has(i) || undefined}
          data-edge-t={edge(-1, 0, false)}
          data-edge-l={edge(0, -1, false)}
          data-edge-r={edge(0, 1, c % 5 === 4)}
          data-edge-b={edge(1, 0, r % 5 === 4)}
        />,
      );
    }
  if (puzzle.panels)
    puzzle.panels.forEach((p, k) =>
      out.push(
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed panels
          key={`panel${k}`}
          className="ag-nono__panel"
          data-panel={k}
          style={{ gridRow: `${p.r + 2} / span ${p.h}`, gridColumn: `${p.c + 2} / span ${p.w}` }}
        />,
      ),
    );
  return <>{out}</>;
}

/**
 * Each line's clue, against the line's first (or, for "end" clues, last)
 * cell. A clue spans the void before its line, plus the margin when the void
 * reaches the edge, so it sits on the board's outline wherever it steps in.
 * A split corner holds two single-number clues either side of a diagonal.
 */
function BoardClues({
  puzzle,
  done,
  hotLines,
  solved,
}: {
  puzzle: BoxPlotPuzzle;
  done: boolean[];
  hotLines: Set<number>;
  solved: boolean;
}) {
  const W = puzzle.width;
  const out: React.ReactNode[] = [];
  const corners = new Map<number, { row?: number; col?: number }>();
  puzzle.lines.forEach((l, k) => {
    if (l.corner !== undefined) {
      const entry = corners.get(l.corner) ?? {};
      entry[l.dir] = k;
      corners.set(l.corner, entry);
      return;
    }
    out.push(
      <div
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed lines
        key={`l${k}`}
        className={`ag-nono__clue ag-nono__clue--${l.dir}`}
        data-side={l.side}
        data-done={done[k] || solved}
        data-hot={hotLines.has(k)}
        style={clueArea(puzzle, l)}
      >
        {(l.clue.length ? l.clue : [0]).map((v, j) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: clue digits
          <span key={j}>{v}</span>
        ))}
      </div>,
    );
  });
  for (const [cell, { row, col }] of corners) {
    const half = (k: number | undefined, dir: "row" | "col") =>
      k === undefined ? null : (
        <span
          className={`ag-nono__split--${dir}`}
          data-done={done[k] || solved}
          data-hot={hotLines.has(k)}
        >
          {puzzle.lines[k].clue[0] ?? 0}
        </span>
      );
    out.push(
      <div
        key={`corner${cell}`}
        className="ag-nono__split"
        style={{ gridRow: Math.floor(cell / W) + 2, gridColumn: (cell % W) + 2 }}
      >
        {half(row, "row")}
        {half(col, "col")}
      </div>,
    );
  }
  return <>{out}</>;
}

/** The grid area a clue spans: the void between its line and the next board cell or the margin. */
function clueArea(p: BoxPlotPuzzle, l: BoxPlotLine): CSSProperties {
  const W = p.width;
  const end = l.side === "end";
  const cell = end ? l.cells[l.cells.length - 1] : l.cells[0];
  const r = Math.floor(cell / W);
  const c = cell % W;
  const row = l.dir === "row";
  const fixed = row ? r : c;
  // Walk away from the line through the void.
  let k = (row ? c : r) + (end ? 1 : -1);
  const limit = row ? W : p.height;
  while (k >= 0 && k < limit && !(row ? p.inside[r][k] : p.inside[k][c])) k += end ? 1 : -1;
  // Grid lines: board index i is track i + 2; track 1 and track limit + 2 are the margins.
  const from = end ? (row ? c : r) + 3 : k < 0 ? 1 : k + 3;
  const to = end ? (k >= limit ? limit + 3 : k + 2) : (row ? c : r) + 2;
  return row
    ? { gridRow: fixed + 2, gridColumn: `${from} / ${to}` }
    : { gridColumn: fixed + 2, gridRow: `${from} / ${to}` };
}

const STATE_NAMES = ["empty", "filled", "marked"] as const;

/**
 * The solved reveal, like a split-flap departure board: each filled cell
 * flips through three of the picture's colours and lands on its own,
 * sweeping across the rows. The flicker colours are fixed per cell.
 */
function flapStyle(r: number, c: number, color: string | null, palette: string[]): CSSProperties {
  if (!color) return {};
  const pick = (k: number) => palette[(r * 7 + c * 13 + k * 5) % palette.length] ?? color;
  return {
    ["--ag-flap-c" as string]: color,
    ["--ag-flap-1" as string]: pick(1),
    ["--ag-flap-2" as string]: pick(2),
    ["--ag-flap-3" as string]: pick(3),
    animationDelay: `${r * 55 + c * 30}ms`,
  };
}

function ToolButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: segmented control
    <button type="button" role="radio" aria-checked={active} className="ag-tool" onClick={onClick}>
      {children}
    </button>
  );
}

function toGrid(cells: CellState[], width: number): CellState[][] {
  return Array.from({ length: cells.length / width }, (_, r) =>
    cells.slice(r * width, r * width + width),
  );
}

export type { BoxPlotPuzzle };
