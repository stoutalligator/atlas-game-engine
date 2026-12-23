// Putty as it will be played on any day: pick a date, play that day's hole.
// Each day's hole is the first the bot can finish in about par (days.json).
import { useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import type { GameStorage } from "../../../../packages/engine/src/core/types";
import { Putty } from "../../../../packages/engine/src/games/putty/Putty";
import { dayPlan, holeFor } from "../../../../packages/engine/src/games/putty/day";
import {
  FEATURES,
  type GolfHole,
  type HoleFeature,
  featureName,
  generateHole,
  groundZ,
} from "../../../../packages/engine/src/games/putty/hole";
import { type ItemId, simulate, swing } from "../../../../packages/engine/src/games/putty/items";
import type { ThemeId, WeatherId } from "../../../../packages/engine/src/games/putty/themes";
import "../../../../packages/engine/src/styles/atlas-games.css";
import "../../../../packages/engine/src/games/putty/putty.css";
import DAYS from "./days.json";

const ask = new URLSearchParams(location.search);
const PICKS = DAYS as Record<string, number>;
const DATES = Object.keys(PICKS).sort();

/** Rounds are kept only while the page is open. */
function memory(): GameStorage {
  const kept = new Map<string, unknown>();
  return {
    load: async <T,>(k: string) => (kept.get(k) as T) ?? null,
    save: async (k, v) => void kept.set(k, v),
    remove: async (k) => void kept.delete(k),
  };
}

const today = () => {
  const d = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};
const label = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

function Sandbox() {
  const [date, setDate] = useState(() => {
    const want = ask.get("d") ?? today();
    return want in PICKS ? want : DATES[0];
  });
  const [run, setRun] = useState(0);
  const variant = PICKS[date];
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new round starts from an empty store
  const storage = useMemo(memory, [date, run]);
  const at = DATES.indexOf(date);
  const now = today();
  return (
    <div className="lab">
      <header>
        <button
          type="button"
          aria-label="Day before"
          disabled={at <= 0}
          onClick={() => setDate(DATES[at - 1])}
        >
          ‹
        </button>
        <select aria-label="Day" value={date} onChange={(e) => setDate(e.target.value)}>
          {DATES.map((d) => {
            const plan = dayPlan(d);
            const name = featureName({ feature: plan.feature, theme: plan.look.theme });
            return (
              <option key={d} value={d}>
                {d === now ? "Today" : label(d)} · {name} · par {plan.par}
              </option>
            );
          })}
        </select>
        <button
          type="button"
          aria-label="Day after"
          disabled={at >= DATES.length - 1}
          onClick={() => setDate(DATES[at + 1])}
        >
          ›
        </button>
        <button type="button" onClick={() => setRun((r) => r + 1)}>
          Restart
        </button>
      </header>
      <main>
        <Putty key={`${date}|${run}`} date={date} variant={variant} storage={storage} />
      </main>
    </div>
  );
}

/** Any kind of hole, for taking pictures from a script. */
function build(
  feature: HoleFeature,
  theme: string,
  weather: string,
  seed: number,
  extra: ItemId,
  level = 3,
) {
  if (/^\d{4}-/.test(feature)) return holeFor(feature, seed || (PICKS[feature] ?? 0));
  const pars = FEATURES[feature].pars;
  const h: GolfHole = generateHole(1000 + seed * 77, {
    level,
    par: pars[seed % pars.length],
    feature,
    layout: 2,
    ...(theme ? { look: { theme: theme as ThemeId, weather: "sunny" as const } } : {}),
  });
  h.kit = 3;
  if (weather) h.weather = weather as WeatherId;
  h.bag = [...new Set<ItemId>(["driver", extra, "frisbee", "croquet"])];
  return h;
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
