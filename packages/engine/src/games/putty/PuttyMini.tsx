import {
  type PointerEvent as RPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { formatDateLabel } from "../../core/daily.js";
import { PuttyAudio, type Sfx, buzz } from "./audio.js";
import { type MiniHole, type Vec2, cellCenter } from "./course.js";
import { FELT_DECEL, type ShotResult, simulateShot, speedForPower } from "./physics.js";
import { type Camera, type SceneState, drawPlan, drawScene, makeProjector } from "./render.js";
import { THEMES, WEATHER } from "./themes.js";
import "./putty.css";

/** Storage that never throws (private mode, sandboxed frames). */
export const safeStore = {
  get(k: string): string | null {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string): void {
    try {
      localStorage.setItem(k, v);
    } catch {
      // Not available here: the round just isn't kept.
    }
  },
  remove(k: string): void {
    try {
      localStorage.removeItem(k);
    } catch {
      // As above.
    }
  },
};

/** Camera: this far behind the ball, this high, looking down this much. */
const BACK = 1.9;
const HEIGHT = 1.05;
const PITCH = 0.2;
/** Preview line: the first 30% of a flat-ground roll. */
const PREVIEW = 0.3;
/** Pull-back distance for full power, as a share of the canvas height. */
const FULL_PULL = 0.32;
/** Strokes over par where the hole is picked up. */
const CAP_OVER = 4;

interface Saved {
  strokes: number;
  ball: Vec2;
  done: boolean;
  holed: boolean;
  /** Each shot: angle, power, hole-time, and what happened. */
  shots: { a: number; p: number; t: number; o: ShotResult["outcome"] }[];
}

const freshSave = (hole: MiniHole): Saved => ({
  strokes: 0,
  ball: { ...hole.tee },
  done: false,
  holed: false,
  shots: [],
});

export interface PuttyMiniProps {
  hole: MiniHole;
  date: string;
  /** Where the official round is kept. Practice rounds are never saved. */
  storageKey?: string;
}

type Phase = "aim" | "roll" | "sink" | "splash" | "done";

interface Confetti {
  x: number;
  y: number;
  vx: number;
  vy: number;
  c: string;
  r: number;
  a: number;
}

export function scoreName(strokes: number, par: number, holed: boolean): string {
  if (!holed) return "Picked up";
  if (strokes === 1) return "Hole in one!";
  const d = strokes - par;
  return d <= -3
    ? "Albatross!"
    : d === -2
      ? "Eagle!"
      : d === -1
        ? "Birdie!"
        : d === 0
          ? "Par"
          : d === 1
            ? "Bogey"
            : d === 2
              ? "Double bogey"
              : `+${d}`;
}

export function shareText(date: string, strokes: number, par: number, holed: boolean): string {
  const d = strokes - par;
  const rel = d === 0 ? "E" : d > 0 ? `+${d}` : `${d}`;
  const mark = strokes === 1 ? "🎯" : d <= -2 ? "🦅" : d === -1 ? "🐦" : d === 0 ? "✅" : "";
  return `⛳ Putty · ${formatDateLabel(date)} · ${rel}\n🏌️ ${holed ? strokes : `${strokes} (picked up)`} (par ${par}) ${mark}`.trim();
}

export function PuttyMini({ hole, date, storageKey }: PuttyMiniProps) {
  const theme = THEMES[hole.theme];
  const weather = WEATHER[hole.weather];
  const cap = hole.par + CAP_OVER;

  const [save, setSave] = useState<Saved>(() => {
    if (storageKey) {
      try {
        const raw = safeStore.get(storageKey);
        if (raw) return JSON.parse(raw) as Saved;
      } catch {
        // Fall through to a fresh round.
      }
    }
    return freshSave(hole);
  });
  const [practice, setPractice] = useState(false);
  const [phase, setPhase] = useState<Phase>(() => (save.done ? "done" : "aim"));
  const [banner, setBanner] = useState<string | null>(null);
  const [showMap, setShowMap] = useState(false);
  const [muted, setMuted] = useState(() => safeStore.get("putty:muted") === "1");
  const [power, setPower] = useState(0);
  const [copied, setCopied] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const audio = useMemo(() => new PuttyAudio(), []);
  const size = useRef({ w: 360, h: 640, dpr: 1 });

  // Live animation state (kept out of React to run at 60 fps).
  const live = useRef({
    holeStart: performance.now() / 1000,
    ball: { x: save.ball.x, y: save.ball.y, z: 0 },
    cam: { x: 0, y: 0, z: HEIGHT, yaw: Math.PI / 2, pitch: PITCH } as Camera,
    yawTarget: Math.PI / 2,
    yawNudge: 0,
    shot: null as null | {
      res: ShotResult;
      start: number;
      from: Vec2;
      played: number;
      fast: boolean;
      meta: { a: number; p: number; t: number };
    },
    drag: null as null | { x0: number; y0: number; x: number; y: number },
    aim: null as SceneState["aim"],
    sinkStart: 0,
    confetti: [] as Confetti[],
    camInit: false,
    camPlaced: false,
  });

  const holeTime = () => performance.now() / 1000 - live.current.holeStart;

  // Persist the official round.
  useEffect(() => {
    if (!storageKey || practice) return;
    safeStore.set(storageKey, JSON.stringify(save));
  }, [save, storageKey, practice]);

  useEffect(() => {
    audio.setMuted(muted);
    safeStore.set("putty:muted", muted ? "1" : "0");
  }, [muted, audio]);
  useEffect(() => () => audio.dispose(), [audio]);

  /** Where the camera should face from a spot: a little way along the lane towards the cup. */
  const lookFrom = useCallback(
    (p: Vec2): number => {
      const centres = hole.path.map((c) => cellCenter(c));
      let k = 0;
      let best = Number.POSITIVE_INFINITY;
      centres.forEach((c, i) => {
        const d = Math.hypot(c.x - p.x, c.y - p.y);
        if (d < best) {
          best = d;
          k = i;
        }
      });
      const last = centres.length - 1;
      const target = k >= last - 1 ? hole.cup : centres[Math.min(last, k + 2)];
      // If the cup is straight ahead and close, look at it.
      const toCup = Math.hypot(hole.cup.x - p.x, hole.cup.y - p.y);
      const t = toCup < 2.2 ? hole.cup : target;
      // Standing on the target (the ball is in the cup): keep looking where we were.
      if (Math.hypot(t.x - p.x, t.y - p.y) < 0.3) return live.current.cam.yaw;
      return Math.atan2(t.y - p.y, t.x - p.x);
    },
    [hole],
  );

  // Initial camera.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only on a new resting spot
  useEffect(() => {
    const L = live.current;
    L.yawTarget = lookFrom(save.ball);
    if (!L.camInit) {
      L.cam.yaw = L.yawTarget;
      L.camInit = true;
    }
  }, [lookFrom, save.ball]);

  // Size the canvas to its box.
  useEffect(() => {
    const el = wrapRef.current;
    const cv = canvasRef.current;
    if (!el || !cv) return;
    const fit = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      size.current = { w, h, dpr };
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      cv.style.width = `${w}px`;
      cv.style.height = `${h}px`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const playEvent = useCallback(
    (kind: string, speed: number) => {
      const map: Record<string, Sfx> = {
        wall: "wall",
        post: "post",
        blade: "blade",
        lip: "lip",
        cup: "cup",
        splash: "splash",
        ramp: "ramp",
        land: "land",
        sand: "sand",
      };
      const s = map[kind];
      if (s) audio.play(s, Math.min(1, speed / 3));
      if (kind === "wall" || kind === "post" || kind === "blade") buzz(Math.round(8 + speed * 6));
    },
    [audio],
  );

  const celebrate = useCallback((big: boolean) => {
    const L = live.current;
    const { w } = size.current;
    const colors = ["#f43f5e", "#f59e0b", "#22c55e", "#3b82f6", "#a855f7", "#ffffff"];
    const n = big ? 160 : 70;
    for (let i = 0; i < n; i++)
      L.confetti.push({
        x: w / 2 + (Math.random() - 0.5) * w * 0.3,
        y: size.current.h * 0.45,
        vx: (Math.random() - 0.5) * 520,
        vy: -260 - Math.random() * 520,
        c: colors[i % colors.length],
        r: 3 + Math.random() * 4,
        a: Math.random() * Math.PI,
      });
  }, []);

  // Finish a shot once its animation has played.
  const settle = useCallback(
    (res: ShotResult, from: Vec2, shot: { a: number; p: number; t: number }) => {
      const L = live.current;
      if (res.outcome === "holed") {
        L.sinkStart = performance.now();
        setPhase("sink");
        setSave((s) => {
          const strokes = s.strokes + 1;
          const next = {
            ...s,
            strokes,
            ball: { ...hole.cup },
            done: true,
            holed: true,
            shots: [...s.shots, { ...shot, o: res.outcome }],
          };
          const d = strokes - hole.par;
          setBanner(scoreName(strokes, hole.par, true));
          if (strokes === 1) {
            audio.play("ace");
            celebrate(true);
            buzz([30, 60, 30, 60, 80]);
          } else if (d < 0) {
            audio.play("cheer");
            celebrate(false);
            buzz([20, 40, 40]);
          } else buzz(25);
          window.setTimeout(() => setPhase("done"), 1400);
          return next;
        });
        return;
      }
      if (res.outcome === "water") {
        setPhase("splash");
        setBanner("Splash! +1 stroke");
        buzz(60);
        window.setTimeout(() => {
          setSave((s) => {
            const strokes = s.strokes + 2;
            const done = strokes >= cap;
            const next = {
              ...s,
              strokes: Math.min(strokes, cap),
              ball: from,
              done,
              shots: [...s.shots, { ...shot, o: res.outcome }],
            };
            L.ball = { x: from.x, y: from.y, z: 0 };
            if (done) {
              setBanner("Picked up");
              setPhase("done");
            } else {
              setBanner(null);
              setPhase("aim");
            }
            return next;
          });
        }, 1100);
        return;
      }
      setSave((s) => {
        const strokes = s.strokes + 1;
        const done = strokes >= cap;
        if (done) {
          setBanner("Picked up");
          setPhase("done");
        } else setPhase("aim");
        return {
          ...s,
          strokes,
          ball: res.end,
          done,
          shots: [...s.shots, { ...shot, o: res.outcome }],
        };
      });
    },
    [audio, cap, celebrate, hole],
  );

  // The render loop.
  // biome-ignore lint/correctness/useExhaustiveDependencies: refs carry the live state
  useEffect(() => {
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const cv = canvasRef.current;
      if (!cv) return;
      const ctx = cv.getContext("2d");
      if (!ctx) return;
      const L = live.current;
      const { w, h, dpr } = size.current;
      const now = performance.now() / 1000;
      const t = holeTime();

      // Advance a shot in flight.
      if (L.shot) {
        const { res, start, from } = L.shot;
        const el = (performance.now() - start) / 1000;
        const frames = res.frames;
        let i = L.shot.played;
        while (i < res.events.length && res.events[i].t <= el) {
          playEvent(res.events[i].kind, res.events[i].speed);
          i++;
        }
        L.shot.played = i;
        if (el >= res.duration) {
          const last = frames[frames.length - 1];
          L.ball = { x: last.x, y: last.y, z: Math.max(0, last.z) };
          const shot = L.shot.meta;
          L.shot = null;
          settle(res, from, shot);
        } else {
          // Interpolate between recorded frames.
          let k = Math.min(frames.length - 2, Math.floor(el * 60));
          while (k > 0 && frames[k].t > el) k--;
          while (k < frames.length - 2 && frames[k + 1].t < el) k++;
          const a = frames[k];
          const b = frames[k + 1];
          const u = b.t > a.t ? Math.max(0, Math.min(1, (el - a.t) / (b.t - a.t))) : 0;
          L.ball = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u };
        }
      }

      // Camera: behind the ball, easing towards its target heading.
      const yawGoal = L.yawTarget + L.yawNudge;
      if (!L.shot) {
        let d = yawGoal - L.cam.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        L.cam.yaw += d * 0.08;
      }
      const cx = L.ball.x - Math.cos(L.cam.yaw) * BACK;
      const cy = L.ball.y - Math.sin(L.cam.yaw) * BACK;
      const follow = L.camPlaced ? (L.shot ? 0.12 : 0.15) : 1;
      L.cam.x += (cx - L.cam.x) * follow;
      L.cam.y += (cy - L.cam.y) * follow;
      L.camPlaced = true;
      L.cam.z = HEIGHT + Math.max(0, L.ball.z) * 0.6;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const view = { w, h, focal: h * 0.78, cx: w / 2, cy: h * 0.5 };
      const P = makeProjector(L.cam, view);
      let sinking = 0;
      if (phaseRef.current === "sink" || (phaseRef.current === "done" && saveRef.current.holed)) {
        sinking = Math.min(1, (performance.now() - L.sinkStart) / 450);
        if (phaseRef.current === "done") sinking = 1;
      }
      drawScene(ctx, hole, P, {
        t,
        now,
        ball: { ...L.ball, visible: true },
        aim: phaseRef.current === "aim" ? L.aim : null,
        sinking,
      });

      // Pull-back band.
      if (L.drag && phaseRef.current === "aim") {
        const { x0, y0, x, y } = L.drag;
        ctx.save();
        ctx.strokeStyle = "rgba(255,255,255,0.7)";
        ctx.setLineDash([6, 6]);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "rgba(255,255,255,0.85)";
        ctx.beginPath();
        ctx.arc(x0, y0, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Confetti.
      if (L.confetti.length) {
        const dt = 1 / 60;
        for (const c of L.confetti) {
          c.vy += 900 * dt;
          c.vx *= 0.99;
          c.x += c.vx * dt;
          c.y += c.vy * dt;
          c.a += 0.2;
          ctx.save();
          ctx.translate(c.x, c.y);
          ctx.rotate(c.a);
          ctx.fillStyle = c.c;
          ctx.fillRect(-c.r, -c.r / 2, c.r * 2, c.r);
          ctx.restore();
        }
        L.confetti = L.confetti.filter((c) => c.y < h + 20);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [hole, playEvent, settle]);

  // Refs mirrored from state for the render loop.
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const saveRef = useRef(save);
  saveRef.current = save;

  // Overview map, live while open.
  // biome-ignore lint/correctness/useExhaustiveDependencies: holeTime reads a ref
  useEffect(() => {
    if (!showMap) return;
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const cv = mapRef.current;
      if (!cv) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      if (cv.width !== Math.round(w * dpr)) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
      }
      const ctx = cv.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawPlan(ctx, hole, w, h, live.current.ball, holeTime());
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [showMap, hole]);

  // ── input ───────────────────────────────────────────────────────────────

  const shotFromDrag = (d: { x0: number; y0: number; x: number; y: number }) => {
    const L = live.current;
    const dx = d.x - d.x0;
    const dy = d.y - d.y0;
    const pull = Math.hypot(dx, dy);
    if (pull < 10 || dy < -pull * 0.2) return null;
    // Pulling down sends the ball forward; sideways pull aims the other way, gently.
    const forward = dy;
    const right = -dx * 0.55;
    const angle = L.cam.yaw + Math.atan2(-right, forward);
    const raw = Math.min(1, pull / (size.current.h * FULL_PULL));
    const p = raw ** 1.15;
    return { angle, power: p };
  };

  const onDown = (e: RPointerEvent<HTMLCanvasElement>) => {
    audio.unlock();
    if (phase !== "aim") {
      // Tap to hurry a rolling ball.
      const s = live.current.shot;
      if (s && !s.fast) {
        s.fast = true;
        s.start -=
          Math.max(0, s.res.duration - ((performance.now() - s.start) / 1000 + 0.25)) * 1000;
      }
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    live.current.drag = {
      x0: e.clientX - r.left,
      y0: e.clientY - r.top,
      x: e.clientX - r.left,
      y: e.clientY - r.top,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onMove = (e: RPointerEvent<HTMLCanvasElement>) => {
    const L = live.current;
    if (!L.drag) return;
    const r = e.currentTarget.getBoundingClientRect();
    L.drag.x = e.clientX - r.left;
    L.drag.y = e.clientY - r.top;
    const s = shotFromDrag(L.drag);
    if (s) {
      const v = speedForPower(s.power);
      L.aim = { angle: s.angle, length: ((v * v) / (2 * FELT_DECEL)) * PREVIEW, power: s.power };
      setPower(s.power);
    } else {
      L.aim = null;
      setPower(0);
    }
  };

  const onUp = () => {
    const L = live.current;
    const d = L.drag;
    L.drag = null;
    L.aim = null;
    setPower(0);
    if (!d || phase !== "aim") return;
    const s = shotFromDrag(d);
    if (!s) return;
    hit(s.angle, s.power);
  };

  const hit = (angle: number, p: number) => {
    const L = live.current;
    const from = { ...saveRef.current.ball };
    const t0 = holeTime();
    const res = simulateShot(hole, from, angle, speedForPower(p), t0, { record: true });
    audio.play("tap", p);
    buzz(12);
    L.shot = {
      res,
      start: performance.now(),
      from,
      played: 0,
      fast: false,
      meta: { a: angle, p, t: t0 },
    };
    setBanner(null);
    setPhase("roll");
  };

  // Keyboard: arrows turn the view, M opens the map.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") live.current.yawNudge += 0.12;
      else if (e.key === "ArrowRight") live.current.yawNudge -= 0.12;
      else if (e.key === "m" || e.key === "M") setShowMap((v) => !v);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // A new resting spot resets any view nudge.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the ball comes to rest somewhere new
  useEffect(() => {
    live.current.yawNudge = 0;
  }, [save.ball]);

  // Ambient sound once audio is unlocked.
  const [ambient, setAmbient] = useState(false);
  useEffect(() => {
    if (!ambient) return;
    audio.startAmbient(hole.weather === "rain");
    return () => audio.stopAmbient();
  }, [ambient, audio, hole.weather]);

  const startPractice = () => {
    setPractice(true);
    const f = freshSave(hole);
    setSave(f);
    live.current.ball = { ...hole.tee, z: 0 };
    live.current.holeStart = performance.now() / 1000;
    setBanner(null);
    setPhase("aim");
  };

  const official = useMemo(() => {
    if (practice || !storageKey) return null;
    return save;
  }, [practice, save, storageKey]);

  const share = official?.done ? shareText(date, official.strokes, hole.par, official.holed) : null;

  return (
    <div className="pt-root">
      <div className="pt-hud">
        <div className="pt-title">
          <span className="pt-brand">Putty</span>
          <span className="pt-sub">
            Mini golf · {theme.name} · {weather.name}
            {practice ? " · practice" : ""}
          </span>
        </div>
        <div className="pt-chips">
          <span className="pt-chip">
            Par <b>{hole.par}</b>
          </span>
          <span className="pt-chip">
            Strokes <b>{save.strokes}</b>
          </span>
        </div>
      </div>
      <div className="pt-stage" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          className="pt-canvas"
          onPointerDown={(e) => {
            if (!ambient) setAmbient(true);
            onDown(e);
          }}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={() => {
            live.current.drag = null;
            live.current.aim = null;
            setPower(0);
          }}
          aria-label="Putty mini golf hole. Drag back from anywhere and release to putt."
        />
        <div className="pt-tools">
          <button
            type="button"
            className="pt-tool"
            onClick={() => setShowMap(true)}
            aria-label="Hole map"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Z"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <path d="M9 4v14M15 6v14" stroke="currentColor" strokeWidth="2" />
            </svg>
          </button>
          <button
            type="button"
            className="pt-tool"
            onClick={() => {
              audio.unlock();
              setMuted((m) => !m);
            }}
            aria-label={muted ? "Sound on" : "Sound off"}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 9v6h4l5 4V5L8 9H4Z" fill="currentColor" />
              {muted ? (
                <path
                  d="m16 9 5 6M21 9l-5 6"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              ) : (
                <path
                  d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              )}
            </svg>
          </button>
        </div>
        <div className="pt-turn">
          <button
            type="button"
            className="pt-tool"
            onClick={() => {
              live.current.yawNudge += 0.25;
            }}
            aria-label="Look left"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M15 5 8 12l7 7"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            className="pt-tool"
            onClick={() => {
              live.current.yawNudge -= 0.25;
            }}
            aria-label="Look right"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="m9 5 7 7-7 7"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
        {phase === "aim" && save.strokes === 0 && power === 0 && !practice && (
          <div className="pt-hint">Drag back from anywhere, aim, and let go</div>
        )}
        {power > 0 && (
          <div className="pt-power" aria-hidden="true">
            <div className="pt-power-fill" style={{ width: `${Math.round(power * 100)}%` }} />
            <span>{Math.round(power * 100)}%</span>
          </div>
        )}
        {banner && phase !== "done" && <div className="pt-banner">{banner}</div>}
        {phase === "done" && (
          <div className="pt-result">
            <div className="pt-result-card">
              <div className="pt-result-name">{scoreName(save.strokes, hole.par, save.holed)}</div>
              <div className="pt-result-line">
                {save.strokes} stroke{save.strokes === 1 ? "" : "s"} · par {hole.par}
              </div>
              {share && <pre className="pt-share">{share}</pre>}
              <div className="pt-result-actions">
                {share && (
                  <button
                    type="button"
                    className="pt-btn pt-btn-primary"
                    onClick={() => {
                      void navigator.clipboard?.writeText(share).then(() => {
                        setCopied(true);
                        window.setTimeout(() => setCopied(false), 1500);
                      });
                    }}
                  >
                    {copied ? "Copied" : "Copy result"}
                  </button>
                )}
                <button type="button" className="pt-btn" onClick={startPractice}>
                  Practice this hole
                </button>
              </div>
              {practice && (
                <p className="pt-note">Practice rounds don't count; your official score stays.</p>
              )}
            </div>
          </div>
        )}
        {showMap && (
          <button
            type="button"
            className="pt-map"
            onClick={() => setShowMap(false)}
            aria-label="Hole map"
          >
            <canvas ref={mapRef} className="pt-map-canvas" />
            <span className="pt-map-close">Tap to close</span>
          </button>
        )}
      </div>
    </div>
  );
}
