import {
  AtlasGame,
  BOX_PLOT_SHAPED_SAMPLES,
  GAME_CATALOG,
  GAME_PACKS,
  GameIcon,
  type GameId,
  type GameResult,
  getGameInfo,
  isGameId,
  localDateKey,
  unpackagedGames,
} from "@stoutalligator/engine";
import { useEffect, useState } from "react";
import { SeafarerPlayground } from "./SeafarerPlayground";
import { blackSwanMock, resetBlackSwanMock } from "./blackSwanMock";
import {
  DOODLE_SANDBOX_START,
  doodleMock,
  doodleSandboxPick,
  doodleSandboxStats,
  resetDoodleMock,
} from "./doodleMock";
import pack1 from "./packs/sample_pack_1.json";
import pack2 from "./packs/sample_pack_2.json";
import pack3 from "./packs/sample_pack_3.json";
import { generatedWordWeb } from "./wordwebMock";

const PACKS = [pack1, pack2, pack3];

/** Mimics the ATLAS exam page so games can be checked in context. */
export function App() {
  const params = new URLSearchParams(window.location.search);
  // ?game=… locally; #doodle-style hashes too, for hosted copies where only a hash survives.
  const hashGame = window.location.hash.slice(1);
  const [game, setGame] = useState<GameId>(
    (params.get("game") as GameId) ?? (isGameId(hashGame) ? hashGame : "risk-pool"),
  );
  // Which pack's games the list shows: ?pack=pack-1, "all", or "none" (games in no pack yet).
  // Drafts are shown too: the playground is where a pack is tried before it goes live.
  const [packId, setPackId] = useState(params.get("pack") ?? "all");
  const shown = GAME_CATALOG.filter((g) => {
    if (packId === "all") return true;
    if (packId === "none") return unpackagedGames().includes(g.id);
    return GAME_PACKS.find((p) => p.id === packId)?.games.includes(g.id) ?? true;
  });
  const [date, setDate] = useState(params.get("date") ?? localDateKey());
  const [nonce, setNonce] = useState(0);
  const [last, setLast] = useState<GameResult | null>(null);
  const info = getGameInfo(game);
  // Word Web: the canonical HOUSEHOLD PETS fixture, a puzzle generated for the
  // date, or a sandbox file of host puzzles (public/wordweb-sandbox.json).
  const [wwSource, setWwSource] = useState(params.get("ww") ?? "canonical");
  const [wwPuzzles, setWwPuzzles] = useState<unknown[] | null>([]);
  // Box Plot: the built-in library's picture for the date, or a shaped
  // sample standing in for a host-scheduled picture.
  const [bpSample, setBpSample] = useState(params.get("bp") ?? "");
  const bpPicture = BOX_PLOT_SHAPED_SAMPLES.find((p) => p.name === bpSample);
  useEffect(() => {
    if (game !== "wordweb" || wwSource === "canonical") {
      setWwPuzzles([]);
      return;
    }
    setWwPuzzles(null);
    let live = true;
    const load =
      wwSource === "sandbox"
        ? fetch("/wordweb-sandbox.json")
            .then((r) => (r.ok ? (r.json() as Promise<unknown[]>) : []))
            .catch(() => [])
        : generatedWordWeb(date);
    load.then((p) => live && setWwPuzzles(p));
    return () => {
      live = false;
    };
  }, [game, date, wwSource]);

  const resetDay = () => {
    try {
      for (const key of Object.keys(localStorage))
        if (key.startsWith(`atlas-games:v2:${game}:`) && !key.endsWith(":help-seen"))
          localStorage.removeItem(key);
    } catch {
      // storage unavailable (e.g. a sandboxed frame)
    }
    if (game === "black-swan") resetBlackSwanMock(date);
    if (game === "doodle") resetDoodleMock(date);
    setLast(null);
    setNonce((n) => n + 1);
  };

  return (
    <main className="pg">
      <header className="pg-panel pg-panel--slate">
        <div className="pg-tab pg-tab--center">ATLAS GAMES PLAYGROUND</div>
        <div className="pg-controls">
          <label>
            Date <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <button type="button" className="pg-btn" onClick={() => setDate((d) => shiftDate(d, -1))}>
            ◀ Day
          </button>
          <button type="button" className="pg-btn" onClick={() => setDate((d) => shiftDate(d, 1))}>
            Day ▶
          </button>
          {game === "box-plot" && (
            <label>
              Board{" "}
              <select value={bpSample} onChange={(e) => setBpSample(e.target.value)}>
                <option value="">Library square for the date</option>
                {BOX_PLOT_SHAPED_SAMPLES.map((p) => (
                  <option key={p.name} value={p.name}>
                    Shaped sample: {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {game === "wordweb" && (
            <label>
              Puzzle{" "}
              <select value={wwSource} onChange={(e) => setWwSource(e.target.value)}>
                <option value="canonical">Canonical (Household pets)</option>
                <option value="generated">Generated for the date</option>
                <option value="sandbox">Sandbox file (host puzzles)</option>
              </select>
            </label>
          )}
          <button type="button" className="pg-btn" onClick={resetDay}>
            Reset {info.title} progress
          </button>
        </div>
        <div className="pg-packs" role="tablist" aria-label="Game packs">
          {[
            { id: "all", label: "All games" },
            ...GAME_PACKS.map((p) => ({
              id: p.id,
              label: `${p.title}${p.status === "draft" ? " (draft)" : ""}`,
            })),
            { id: "none", label: "No pack yet" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={t.id === packId}
              className="pg-pack"
              data-active={t.id === packId}
              onClick={() => setPackId(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <nav className="pg-games">
          {shown.map((g) => (
            <button
              key={g.id}
              type="button"
              className="pg-game"
              data-accent={g.accent}
              data-active={g.id === game}
              onClick={() => setGame(g.id)}
            >
              <GameIcon game={g.id} />
              <span>
                <strong>{g.title}</strong>
                <small>{g.tagline}</small>
              </span>
            </button>
          ))}
        </nav>
      </header>

      <section className="pg-panel" data-accent={info.accent}>
        <div className="pg-tab">{info.title.toUpperCase()}</div>
        <p className="pg-desc">{info.description}</p>
        {game === "doodle" && <DoodleSandboxNote date={date} />}
        {game === "seafarer" ? (
          <SeafarerPlayground />
        ) : game === "wordweb" && wwPuzzles === null ? (
          <p className="pg-desc">Generating…</p>
        ) : (
          <AtlasGame
            // Word Web fixes its puzzle when it mounts, so a new puzzle needs a new mount.
            key={`${game}-${date}-${nonce}-${wwSource}-${bpSample}-${(wwPuzzles ?? []).map((p) => (p as { id: string }).id).join()}`}
            game={game}
            date={date}
            // Sample host tags, so the result panel shows how ATLAS's look.
            resultTags={SAMPLE_TAGS}
            packs={game === "wordweb" ? (wwPuzzles ?? []) : PACKS}
            blackSwanApi={blackSwanMock}
            doodleApi={doodleMock}
            boxPlotPicture={bpPicture}
            onComplete={setLast}
          />
        )}
      </section>

      {last && <pre className="pg-log">{JSON.stringify(last, null, 2)}</pre>}
    </main>
  );
}

function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Stand-ins for the tags ATLAS computes from a player's saved plays. */
const SAMPLE_TAGS = ["Personal best!", "No hints!", "🔥 5-day streak"];

/** What the Doodle sandbox is playing, without naming the subject (no spoilers). */
function DoodleSandboxNote({ date }: { date: string }) {
  const { variant, source, planned } = doodleSandboxPick(date);
  const s = doodleSandboxStats;
  return (
    <p className="pg-desc">
      <strong>Sandbox bank:</strong> {s.sources} ATLAS sources → {s.variants} variants, all treated
      as approved. Scheduled with the real rules from {DOODLE_SANDBOX_START} through{" "}
      {s.plannedThrough}
      {planned
        ? ""
        : "; this date is outside the plan, so it's a stable pick of the weekday's difficulty"}
      . Today: {variant.difficulty}, {source.type}, {Math.round(variant.metrics.visibility * 100)}%
      shown.
    </p>
  );
}
