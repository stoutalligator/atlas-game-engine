import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  PuttyPlay,
  type RoundSave,
  freshRound,
  scoreName,
} from "../../../../packages/engine/src/games/putty/PuttyPlay";
import { holeFor } from "../../../../packages/engine/src/games/putty/day";
import type { GolfHole, Vec2 } from "../../../../packages/engine/src/games/putty/hole";
import "../../../../packages/engine/src/games/putty/putty.css";
import { useCourse } from "./holeRender";
import { type Course, TIERS, createCourse } from "./renderer";

const DATE = "2026-12-27";
/** The real hole for that day, on a sunny day. */
const hole: GolfHole = { ...holeFor(DATE, 0), weather: "sunny" };
const at = (s: number, d = 0): Vec2 => ({ x: (hole.pin.x * s) / hole.length + d, y: s });
const SPOTS: Record<string, Vec2> = {
  Tee: hole.tee,
  "Under the trees": at(205, -4),
  "Bunker shot": { x: hole.sand[0].x, y: hole.sand[0].y - 1 },
  "Across the pond": at(336, 4),
  Greenside: at(hole.length - 24, 6),
};

function Sandbox() {
  const [course, setCourse] = useState<Course | null>(null);
  const [share, setShare] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [spot, setSpot] = useState("Tee");
  const [run, setRun] = useState(0);
  const [tier, setTier] = useState("auto");
  const [save, setSave] = useState<RoundSave>(() => freshRound(hole));
  const [over, setOver] = useState(false);
  const read = useRef<HTMLSpanElement>(null);

  // (Kept out of the effect's cleanup dance: one course for the life of the page.)
  const made = useMemo(() => createCourse(hole, setShare), []);
  useEffect(() => {
    made.then(
      (c) => {
        useCourse(c);
        (window as unknown as { COURSE: Course }).COURSE = c;
        setCourse(c);
      },
      (e: Error) => {
        console.error(e);
        setProblem(
          e.message === "no-webgl2"
            ? "This browser has 3D graphics (WebGL 2) turned off, and style B needs it."
            : `The course could not be drawn: ${e.message.slice(0, 200)}`,
        );
      },
    );
  }, [made]);
  useEffect(() => {
    if (!course) return;
    const t = window.setInterval(() => {
      const s = course.stats;
      if (read.current)
        read.current.textContent = `${s.fps || "–"} fps · ${TIERS[s.tier].name} quality · ready in ${(s.loadMs / 1000).toFixed(1)} s · ${Math.round(s.triangles / 1000)}k triangles`;
    }, 500);
    return () => window.clearInterval(t);
  }, [course]);

  const go = (name: string) => {
    setSpot(name);
    setSave({ ...freshRound(hole), spot: { ...SPOTS[name] } });
    setOver(false);
    setRun((r) => r + 1);
  };

  return (
    <div className="lab">
      <header>
        <select id="spot" aria-label="Play from" value={spot} onChange={(e) => go(e.target.value)}>
          {Object.keys(SPOTS).map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select
          id="quality"
          aria-label="Quality"
          value={tier}
          onChange={(e) => {
            setTier(e.target.value);
            course?.setTier(e.target.value === "auto" ? null : Number(e.target.value));
          }}
        >
          <option value="auto">Auto quality</option>
          {TIERS.map((t, i) => (
            <option key={t.name} value={i}>
              {t.name}
            </option>
          ))}
        </select>
        <button type="button" onClick={() => go(spot)}>
          Restart
        </button>
      </header>
      <main>
        {course && (
          <div className="pt-root">
            <PuttyPlay
              key={run}
              hole={hole}
              save={save}
              onSave={setSave}
              onFinished={() => setOver(true)}
              intro={run === 0}
              title="Putty · Parkland, par 5"
            />
          </div>
        )}
        {over && (
          <div className="over">
            <strong>{scoreName(save.strokes, hole.par, save.holed)}</strong>
            <span>
              {save.strokes} strokes, par {hole.par}
            </span>
            <button type="button" onClick={() => go("Tee")}>
              Play again
            </button>
          </div>
        )}
        <div className={`card${course ? " gone" : ""}`}>
          <h1>Putty in 3D</h1>
          <p>Parkland · par 5 · {Math.round(hole.length)} m</p>
          {problem ? (
            <p role="alert">{problem}</p>
          ) : (
            <progress max={1} value={share} aria-label="Getting the course ready" />
          )}
        </div>
      </main>
      <footer>
        <span ref={read}>Getting the course ready</span>
      </footer>
    </div>
  );
}
createRoot(document.getElementById("root") as HTMLElement).render(<Sandbox />);
