// Putty as it will be played on any day: pick a date, play that day's three holes, or one of them.
// Each hole is the first of its kind the bot can finish in about par (days.json).
import { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { progressKey } from "../../../../packages/engine/src/core/storage";
import type { GameStorage } from "../../../../packages/engine/src/core/types";
import { Putty } from "../../../../packages/engine/src/games/putty/Putty";
import { PuttyDay } from "../../../../packages/engine/src/games/putty/PuttyDay";
import { type RoundSave, freshRound } from "../../../../packages/engine/src/games/putty/PuttyPlay";
import { bestShot, maxStrokes } from "../../../../packages/engine/src/games/putty/bot";
import {
  COURSE_PAR,
  RULES_EPOCH,
  dayPlan,
  holeFor,
  holePlan,
  holesOn,
} from "../../../../packages/engine/src/games/putty/day";
import type { PuttyBestRound } from "../../../../packages/engine/src/games/putty/ghost";
import {
  FEATURES,
  type GolfHole,
  type HoleFeature,
  MORE_KINDS_EPOCH,
  featureName,
  generateHole,
  groundZ,
  lieAt,
} from "../../../../packages/engine/src/games/putty/hole";
import {
  type ItemId,
  bagOf,
  holedStrokes,
  simulate,
  swing,
} from "../../../../packages/engine/src/games/putty/items";
import { puttyCourse } from "../../../../packages/engine/src/games/putty/schedule";
import {
  THEMES,
  type ThemeId,
  type WeatherId,
} from "../../../../packages/engine/src/games/putty/themes";
import "../../../../packages/engine/src/styles/atlas-games.css";
import "../../../../packages/engine/src/games/putty/putty.css";
import DAYS from "./days.json";

const ask = new URLSearchParams(location.search);
/** The day's own hole, then the two beside it (none before three holes a day). */
const PICKS = DAYS as Record<string, number[]>;
/** The day's holes, in the order they're played. */
const courseOf = (d: string) => {
  const [variant, ...sides] = PICKS[d];
  return puttyCourse([{ date: d, variant, sides }], d);
};
const DATES = Object.keys(PICKS).sort();
/** The first day each of the newest kinds of hole comes up. */
const NEWEST = (Object.keys(FEATURES) as HoleFeature[]).flatMap((f) => {
  if (FEATURES[f].since !== MORE_KINDS_EPOCH) return [];
  for (const date of DATES)
    for (const variant of courseOf(date))
      if (holePlan(date, variant).feature === f) return [{ date, variant, name: FEATURES[f].name }];
  return [];
});
const ROCK_NAMES = {
  boulder: "boulders",
  spire: "spires",
  slab: "slabs",
  perched: "a balancing rock",
};
/** And the first few of the picked holes with something extra on them: rocks, more arches, or a river. */
const MIXED = DATES.filter((d) => d >= MORE_KINDS_EPOCH)
  .flatMap((date) => courseOf(date).map((variant) => ({ date, variant })))
  .flatMap(({ date, variant }) => {
    const h = holeFor(date, variant);
    const arches = (h.arches?.length ?? 0) - (h.feature === "rockArch" ? 1 : 0);
    const river = h.feature !== "snakeRiver" && h.water.some((w) => w.course);
    const kinds = [...new Set(h.rocks?.map((o) => ROCK_NAMES[o.kind]))];
    if (arches < 1 && !river && !kinds.length) return [];
    const more = [
      arches > 0 &&
        (h.feature === "rockArch" ? `${arches + 1} arches` : arches > 1 ? "arches" : "an arch"),
      river && "a river",
      ...kinds,
    ].filter(Boolean);
    return [{ date, variant, name: `${FEATURES[h.feature].name}, ${more.join(" and ")}` }];
  })
  .slice(0, 12);
NEWEST.push(...MIXED);

type Kept = PuttyBestRound["holes"][number];

/**
 * Stands in for the day's best player: the bot's round, since no one has played here yet.
 * `off` plays each shot a little wrong, first one way and then the other.
 */
async function demoRound(h: GolfHole, off = 0): Promise<Kept | null> {
  let bag = [...bagOf(h)];
  let at = { ...h.tee };
  let strokes = 0;
  const log: Kept["log"] = [];
  while (bag.length && strokes < maxStrokes(h.par)) {
    // (A breath between shots, so the page doesn't stall while it thinks.)
    await new Promise((r) => setTimeout(r, 30));
    const plan = bestShot(h, at, bag);
    if (!plan) return null;
    const way = log.length % 2 ? off : -off;
    const { aim, power } = plan.swing;
    const sw = { ...plan.swing, aim: aim + way * 0.05, power: power * (1 - Math.abs(way) * 0.06) };
    const { outcome, stop, end, cup } = simulate(h, at, plan.item, sw);
    bag = bag.filter((b) => b !== plan.item);
    const shot = { item: plan.item, from: at, to: stop, outcome, swing: sw };
    log.push({ ...shot, ...(cup && { cup: true }) });
    if (outcome === "holed") return { strokes: holedStrokes(strokes, !!cup), kit: h.kit ?? 0, log };
    const penalty = outcome === "water" || outcome === "oob";
    strokes += penalty ? 2 : 1;
    if (!penalty) at = end;
  }
  return null;
}

async function demoBest(holes: readonly GolfHole[]): Promise<PuttyBestRound | null> {
  const kept: Kept[] = [];
  for (const h of holes) {
    const one = await demoRound(h);
    if (!one) return null;
    kept.push(one);
  }
  const strokes = kept.reduce((s, k) => s + k.strokes, 0);
  return { name: "Demo player", mine: false, strokes, holes: kept };
}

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

/** Where a round starts: metres from the pin, or 0 for the tee. */
const STARTS = [
  [0, "Tee"],
  [2, "2 m out"],
  [6, "6 m out"],
  [20, "20 m out"],
  [-1, "Finished: race a ghost"],
  [-2, "After hole 1"],
] as const;

/** The items new on Dec 24 (the field goal for the Vortex: never two footballs), and something to finish with. */
const NEW_BAG: ItemId[] = [
  "driver",
  "aeroring",
  "fieldgoal",
  "baseball",
  "puck",
  "flyer",
  "wedge",
  "volleyball",
  "croquet",
];

function Sandbox() {
  const [date, setDate] = useState(() => {
    const want = ask.get("d") ?? today();
    return want in PICKS ? want : DATES[0];
  });
  // The hole picked for the day unless another is chosen.
  const [other, setOther] = useState<number | null>(ask.has("v") ? Number(ask.get("v")) : null);
  const [start, setStart] = useState(Number(ask.get("at") ?? 0));
  const [bag, setBag] = useState(ask.get("bag") ?? "");
  const [run, setRun] = useState(0);
  const course = courseOf(date);
  // One hole by itself: chosen, or all a day has, or what the other choices need.
  const variant = other ?? (course.length === 1 || start > 0 || bag ? course[0] : null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new round starts from an empty store
  const storage = useMemo(memory, [date, variant, run]);
  const at = DATES.indexOf(date);
  const now = today();
  const go = (d: string, v: number | null = null) => {
    setDate(d);
    setOther(v);
  };
  const newRules = date >= RULES_EPOCH;
  const items = newRules ? bag : "";
  const key = [date, variant, start, items, run].join("|");
  return (
    <div className="lab">
      <header>
        <button
          type="button"
          aria-label="Day before"
          disabled={at <= 0}
          onClick={() => go(DATES[at - 1])}
        >
          ‹
        </button>
        <select aria-label="Day" value={date} onChange={(e) => go(e.target.value)}>
          {DATES.map((d) => {
            const plan = dayPlan(d);
            const { theme } = plan.look;
            const three = holesOn(d) > 1;
            return (
              <option key={d} value={d}>
                {d === now ? "Today" : label(d)} ·{" "}
                {three ? THEMES[theme].name : featureName({ feature: plan.feature, theme })} · par{" "}
                {three ? COURSE_PAR : plan.par}
              </option>
            );
          })}
        </select>
        <button
          type="button"
          aria-label="Day after"
          disabled={at >= DATES.length - 1}
          onClick={() => go(DATES[at + 1])}
        >
          ›
        </button>
        <button type="button" onClick={() => setRun((r) => r + 1)}>
          Restart
        </button>
      </header>
      <div className="try">
        <select
          aria-label="New holes"
          value={NEWEST.findIndex((n) => n.date === date && n.variant === variant)}
          onChange={(e) => {
            const n = NEWEST[Number(e.target.value)];
            if (n) go(n.date, n.variant);
          }}
        >
          <option value={-1}>New holes…</option>
          {NEWEST.map((n, i) => (
            <option key={n.name} value={i}>
              {n.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Holes"
          value={variant ?? ""}
          onChange={(e) => setOther(e.target.value ? Number(e.target.value) : null)}
        >
          {course.length > 1 && <option value="">All three holes</option>}
          {course.map((v, i) => {
            const plan = holePlan(date, v);
            const name = featureName({ feature: plan.feature, theme: plan.look.theme });
            return (
              <option key={v} value={v}>
                Just {i + 1}: {name}, par {plan.par}
              </option>
            );
          })}
          {variant !== null && !course.includes(variant) && (
            <option value={variant}>Version {variant}</option>
          )}
        </select>
        <select aria-label="Start" value={start} onChange={(e) => setStart(Number(e.target.value))}>
          {STARTS.map(([m, name]) => (
            <option key={m} value={m}>
              {name}
            </option>
          ))}
          {!STARTS.some(([m]) => m === start) && <option value={start}>{start} m out</option>}
        </select>
        <select
          aria-label="Bag"
          value={items}
          disabled={!newRules}
          onChange={(e) => setBag(e.target.value)}
        >
          <option value="">Day's bag</option>
          <option value={NEW_BAG.join()}>New items</option>
          {bag && bag !== NEW_BAG.join() && <option value={bag}>Custom bag</option>}
        </select>
      </div>
      <main>
        {variant === null && start < 0 ? (
          <Played key={key} date={date} holes={start === -2 ? 1 : 3} />
        ) : variant !== null && (start > -2 ? start || items : items) ? (
          <Trial key={key} date={date} variant={variant} at={Math.max(-1, start)} bag={items} />
        ) : (
          <Putty
            key={key}
            date={date}
            scheduled={[{ date, variant: PICKS[date][0], sides: PICKS[date].slice(1) }]}
            {...(variant !== null && { variant })}
            storage={storage}
            bestRound={(d) =>
              demoBest((variant === null ? course : [variant]).map((v) => holeFor(d, v)))
            }
          />
        )}
      </main>
    </div>
  );
}

/** The day's course with its first holes already played, by someone who's a little off. */
function Played({ date, holes }: { date: string; holes: number }) {
  const [storage, setStorage] = useState<GameStorage | null>(null);
  const course = courseOf(date);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once for each day shown
  useEffect(() => {
    const all = course.map((v) => holeFor(date, v));
    let on = true;
    (async () => {
      const rounds: RoundSave[] = [];
      for (const h of all.slice(0, holes)) {
        const mine = await demoRound(h, 1);
        if (!mine) continue;
        const { log, strokes } = mine;
        const spot = log[log.length - 1].to;
        rounds.push({ ...freshRound(h), log, strokes, spot, done: true, holed: true });
      }
      const store = memory();
      if (rounds.length === holes)
        await store.save(progressKey("putty", date), { variants: course, rounds, seconds: 300 });
      if (on) setStorage(store);
    })();
    return () => {
      on = false;
    };
  }, []);
  if (!storage) return <p className="wait">Playing {holes > 1 ? "three holes" : "a hole"}…</p>;
  const [variant, ...sides] = PICKS[date];
  return (
    <Putty
      date={date}
      scheduled={[{ date, variant, sides }]}
      storage={storage}
      bestRound={(d) => demoBest(course.map((v) => holeFor(d, v)))}
    />
  );
}

/**
 * A round begun near the pin or with another bag, to try one thing. Near the pin
 * it has two shots fewer than par behind it, so holing out next is a birdie.
 */
function Trial({
  date,
  variant,
  at,
  bag,
}: { date: string; variant: number; at: number; bag: string }) {
  const [hole] = useState(() => {
    const h = holeFor(date, variant);
    return bag ? { ...h, bag: bag.split(",") as ItemId[] } : h;
  });
  const [round, setRound] = useState<RoundSave | null>(() => {
    if (at < 0) return null;
    if (!at) return freshRound(hole);
    // Towards the tee, or as near that way as is dry ground.
    const a = Math.atan2(hole.tee.y - hole.pin.y, hole.tee.x - hole.pin.x);
    const spots = Array.from({ length: 24 }, (_, k) => {
      const b = a + Math.ceil(k / 2) * (k % 2 ? 1 : -1) * (Math.PI / 12);
      return { x: hole.pin.x + Math.cos(b) * at, y: hole.pin.y + Math.sin(b) * at };
    });
    const dry = (p: { x: number; y: number }) =>
      ["green", "fairway", "rough"].includes(lieAt(hole, p.x, p.y));
    const spot = spots.find(dry) ?? spots[0];
    const strokes = Number(ask.get("shots") ?? Math.max(1, hole.par - 2));
    // The shots that got here, so it isn't scored as a hole in one.
    const log = Array.from({ length: strokes }, () => ({
      item: "driver" as const,
      from: hole.tee,
      to: spot,
      outcome: "rest" as const,
      path: [],
      water: false,
    }));
    return { ...freshRound(hole), spot, strokes, log };
  });
  // Straight to the end: a round someone might have played, to race against the best.
  useEffect(() => {
    if (at < 0)
      demoRound(hole, 1).then((mine) => {
        if (!mine) return setRound(freshRound(hole));
        const { log, strokes } = mine;
        const spot = log[log.length - 1].to;
        setRound({ ...freshRound(hole), log, strokes, spot, done: true, holed: true });
      });
  }, [at, hole]);
  if (!round) return <p className="wait">Playing a round…</p>;
  return (
    <PuttyDay
      date={date}
      hole={hole}
      round={round}
      onRound={setRound}
      bestRound={() => demoBest([hole])}
    />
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
  if (/^\d{4}-/.test(feature)) return holeFor(feature, seed || (PICKS[feature]?.[0] ?? 0));
  const pars = FEATURES[feature].pars;
  const h: GolfHole = generateHole(1000 + seed * 77, {
    level,
    par: pars[seed % pars.length],
    feature,
    layout: 2,
    ...(theme ? { look: { theme: theme as ThemeId, weather: "sunny" as const } } : {}),
  });
  h.kit = 4;
  if (weather) h.weather = weather as WeatherId;
  h.bag = [...new Set<ItemId>(["driver", extra, "aeroring", "croquet"])];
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
if (ask.has("at") || !ask.has("shots"))
  createRoot(document.getElementById("root") as HTMLElement).render(<Sandbox />);
