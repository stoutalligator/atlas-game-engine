// Putty on its own: every kind of hole, in every weather, with every item, on
// the new physics. Its address picks what opens (?f=links&w=rain&i=frisbee).
import { useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  PuttyPlay,
  type RoundSave,
  freshRound,
  scoreName,
} from "../../../../packages/engine/src/games/putty/PuttyPlay";
import {
  FEATURES,
  type GolfHole,
  type HoleFeature,
  generateHole,
  groundZ,
} from "../../../../packages/engine/src/games/putty/hole";
import {
  type ItemId,
  SPECS,
  simulate,
  swing,
} from "../../../../packages/engine/src/games/putty/items";
import {
  THEMES,
  type ThemeId,
  WEATHER,
  type WeatherId,
} from "../../../../packages/engine/src/games/putty/themes";
import "../../../../packages/engine/src/games/putty/putty.css";

const ask = new URLSearchParams(location.search);
const ITEMS = Object.keys(SPECS) as ItemId[];
const KINDS = Object.keys(FEATURES) as HoleFeature[];

function build(feature: HoleFeature, theme: string, weather: string, seed: number, extra: ItemId) {
  const pars = FEATURES[feature].pars;
  const h: GolfHole = generateHole(1000 + seed * 77, {
    level: 2,
    par: pars[seed % pars.length],
    feature,
    ...(theme ? { look: { theme: theme as ThemeId, weather: "sunny" as const } } : {}),
  });
  h.kit = 3;
  if (weather) h.weather = weather as WeatherId;
  const bag: ItemId[] = ["driver", extra, "frisbee", "croquet"];
  h.bag = [...new Set(bag)];
  return h;
}

function Sandbox() {
  const [kind, setKind] = useState<HoleFeature>((ask.get("f") as HoleFeature) ?? "classic");
  const [theme, setTheme] = useState(ask.get("t") ?? "");
  const [weather, setWeather] = useState(ask.get("w") ?? "");
  const [extra, setExtra] = useState<ItemId>((ask.get("i") as ItemId) ?? "boomerang");
  const [seed, setSeed] = useState(Number(ask.get("s") ?? 0));
  const [run, setRun] = useState(0);
  const hole = useMemo(
    () => build(kind, theme, weather, seed, extra),
    [kind, theme, weather, seed, extra],
  );
  const id = `${kind}|${theme}|${weather}|${seed}|${extra}|${run}`;
  return (
    <div className="lab">
      <header>
        <select
          aria-label="Hole"
          value={kind}
          onChange={(e) => setKind(e.target.value as HoleFeature)}
        >
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {FEATURES[k].name}
            </option>
          ))}
        </select>
        <select aria-label="Park" value={theme} onChange={(e) => setTheme(e.target.value)}>
          <option value="">Its own park</option>
          {(Object.keys(THEMES) as ThemeId[]).map((k) => (
            <option key={k} value={k}>
              {THEMES[k].name}
            </option>
          ))}
        </select>
        <select aria-label="Weather" value={weather} onChange={(e) => setWeather(e.target.value)}>
          <option value="">Its own weather</option>
          {(Object.keys(WEATHER) as WeatherId[]).map((k) => (
            <option key={k} value={k}>
              {WEATHER[k].name}
            </option>
          ))}
        </select>
        <select
          aria-label="Extra item"
          value={extra}
          onChange={(e) => setExtra(e.target.value as ItemId)}
        >
          {ITEMS.map((k) => (
            <option key={k} value={k}>
              {SPECS[k].name}
            </option>
          ))}
        </select>
        <button type="button" onClick={() => setSeed((s) => s + 1)}>
          New hole
        </button>
        <button type="button" onClick={() => setRun((r) => r + 1)}>
          Restart
        </button>
      </header>
      <main>
        <Round key={id} hole={hole} onAgain={() => setRun((r) => r + 1)} />
      </main>
    </div>
  );
}

function Round({ hole, onAgain }: { hole: GolfHole; onAgain: () => void }) {
  const [save, setSave] = useState<RoundSave>(() => freshRound(hole));
  const [over, setOver] = useState(false);
  return (
    <>
      <div className="pt-root">
        <PuttyPlay
          hole={hole}
          save={save}
          onSave={setSave}
          onFinished={() => setOver(true)}
          intro={!ask.has("skip")}
          title="Putty"
        />
      </div>
      {over && (
        <div className="over">
          <strong>{scoreName(save.strokes, hole.par, save.holed)}</strong>
          <span>
            {save.strokes} strokes, par {hole.par}
          </span>
          <button type="button" onClick={onAgain}>
            Play again
          </button>
        </div>
      )}
    </>
  );
}

// For taking pictures from a script: the course by itself, from any camera.
Object.assign(window, {
  putty: {
    build,
    groundZ,
    simulate,
    swing,
    scene: () => import("../../../../packages/engine/src/games/putty/scene/renderer"),
    aids: () => import("../../../../packages/engine/src/games/putty/holeRender"),
    camera: () => import("../../../../packages/engine/src/games/putty/render"),
    line: () => import("../../../../packages/engine/src/games/putty/hole"),
  },
});
if (!ask.has("shots"))
  createRoot(document.getElementById("root") as HTMLElement).render(<Sandbox />);
