import {
  type PointerEvent as RPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { PuttyAudio, buzz } from "./audio.js";
import type { Vec2 } from "./course.js";
import type { DiscId } from "./disc.js";
import { drawPreview } from "./draw3d.js";
import { type Camera, makeProjector } from "./render.js";
import {
  type AnyHole,
  BOWL_LIMITS,
  DEFAULT_OPTS,
  DISC_NAMES,
  type Gesture,
  type Kit,
  type Shot,
  type ShotOpts,
} from "./sports.js";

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

/** Strokes over par where a course is picked up. */
export const CAP_OVER = 4;
/** Pull-back for full power, as a share of the stage height. */
const FULL_PULL = 0.32;
const FULL_PULL_BOWL = 0.26;

export interface HoleSave {
  strokes: number;
  spot: Vec2;
  state: unknown;
  done: boolean;
  holed: boolean;
}

export const freshHole = (kit: Kit, hole: AnyHole): HoleSave => {
  const s = kit.start(hole);
  return { strokes: 0, spot: s.spot, state: s.state, done: false, holed: false };
};

export function scoreName(
  strokes: number,
  par: number,
  holed: boolean,
  ace = "Hole in one!",
): string {
  if (!holed) return "Picked up";
  if (strokes === 1) return ace;
  const d = strokes - par;
  if (d <= -3) return "Albatross!";
  if (d === -2) return "Eagle!";
  if (d === -1) return "Birdie!";
  if (d === 0) return "Par";
  if (d === 1) return "Bogey";
  if (d === 2) return "Double bogey";
  return `+${d}`;
}

type Phase = "aim" | "play" | "sink" | "splash" | "done";

interface Confetti {
  x: number;
  y: number;
  vx: number;
  vy: number;
  c: string;
  r: number;
  a: number;
}

interface Drag {
  x0: number;
  y0: number;
  pts: { x: number; y: number }[];
}

export interface PuttyPlayProps {
  kit: Kit;
  hole: AnyHole;
  par: number;
  save: HoleSave;
  onSave: (s: HoleSave) => void;
  /** Called once the course is finished (holed or picked up) and its moment has played. */
  onFinished?: () => void;
}

const TILTS = [-1, -0.5, 0, 0.5, 1];

export function PuttyPlay({ kit, hole, par, save, onSave, onFinished }: PuttyPlayProps) {
  const cap = par + CAP_OVER;
  const [phase, setPhase] = useState<Phase>(() => (save.done ? "done" : "aim"));
  const [banner, setBanner] = useState<string | null>(null);
  const [showMap, setShowMap] = useState(false);
  const [muted, setMuted] = useState(() => safeStore.get("putty:muted") === "1");
  const [power, setPower] = useState(0);
  const [spinShown, setSpinShown] = useState(0);
  const [opts, setOpts] = useState<ShotOpts>(() => ({ ...DEFAULT_OPTS }));

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const audio = useMemo(() => new PuttyAudio(), []);
  const size = useRef({ w: 360, h: 640, dpr: 1 });

  const saveRef = useRef(save);
  saveRef.current = save;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const live = useRef({
    holeStart: performance.now() / 1000,
    cam: { x: 0, y: 0, z: 1, yaw: Math.PI / 2, pitch: kit.cam.pitch } as Camera,
    yawTarget: Math.PI / 2,
    yawNudge: 0,
    camPlaced: false,
    shot: null as null | { shot: Shot; start: number; played: number; fast: boolean; from: Vec2 },
    pose: null as unknown,
    drag: null as Drag | null,
    gesture: null as Gesture | null,
    preview: null as ReturnType<Kit["preview"]> | null,
    sinkStart: 0,
    confetti: [] as Confetti[],
  });
  const holeTime = () => performance.now() / 1000 - live.current.holeStart;

  useEffect(() => {
    audio.setMuted(muted);
    safeStore.set("putty:muted", muted ? "1" : "0");
  }, [muted, audio]);
  useEffect(() => () => audio.dispose(), [audio]);

  // Face the target from each new spot; pick a sensible disc for the distance.
  useEffect(() => {
    const L = live.current;
    L.yawTarget = kit.facing(hole, save.spot, L.cam.yaw);
    L.yawNudge = 0;
    if (!L.camPlaced) L.cam.yaw = L.yawTarget;
    if (kit.sport === "disc" && "target" in hole) {
      const d = Math.hypot(hole.target.x - save.spot.x, hole.target.y - save.spot.y);
      setOpts((o) => ({ ...o, disc: d > 62 ? "driver" : d > 22 ? "mid" : "putter", tilt: 0 }));
    }
  }, [save.spot, hole, kit]);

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

  const celebrate = useCallback((big: boolean) => {
    const L = live.current;
    const { w, h } = size.current;
    const colors = ["#f43f5e", "#f59e0b", "#22c55e", "#3b82f6", "#a855f7", "#ffffff"];
    for (let i = 0; i < (big ? 160 : 70); i++)
      L.confetti.push({
        x: w / 2 + (Math.random() - 0.5) * w * 0.3,
        y: h * 0.45,
        vx: (Math.random() - 0.5) * 520,
        vy: -260 - Math.random() * 520,
        c: colors[i % colors.length],
        r: 3 + Math.random() * 4,
        a: Math.random() * Math.PI,
      });
  }, []);

  const finish = useCallback(
    (next: HoleSave, delay: number) => {
      onSave(next);
      window.setTimeout(() => {
        setPhase("done");
        onFinished?.();
      }, delay);
    },
    [onFinished, onSave],
  );

  /** After a shot's animation: score it and set up the next one. */
  const settle = useCallback(
    (shot: Shot) => {
      const s = saveRef.current;
      if (shot.outcome === "holed") {
        const strokes = s.strokes + 1;
        live.current.sinkStart = performance.now();
        setPhase(kit.sport === "mini" ? "sink" : "done");
        setBanner(scoreName(strokes, par, true, kit.ace));
        const d = strokes - par;
        if (strokes === 1 || d <= -2) {
          audio.play("ace");
          celebrate(true);
          buzz([30, 60, 30, 60, 80]);
        } else if (d < 0) {
          audio.play("cheer");
          celebrate(false);
          buzz([20, 40, 40]);
        } else buzz(25);
        finish({ ...s, strokes, state: shot.state, done: true, holed: true }, 1500);
        return;
      }
      if (shot.outcome === "water") {
        setPhase("splash");
        setBanner("Splash! +1 stroke");
        buzz(60);
        window.setTimeout(() => {
          const strokes = Math.min(cap, s.strokes + 1 + shot.penalty);
          if (strokes >= cap) {
            setBanner("Picked up");
            finish({ ...s, strokes, done: true }, 900);
            return;
          }
          onSave({ ...s, strokes });
          setBanner(null);
          setPhase("aim");
        }, 1100);
        return;
      }
      const strokes = s.strokes + 1;
      if (strokes >= cap) {
        setBanner("Picked up");
        finish({ ...s, strokes, spot: shot.end, state: shot.state, done: true }, 1200);
        return;
      }
      onSave({ ...s, strokes, spot: shot.end, state: shot.state });
      if (shot.banner) {
        setBanner(shot.banner);
        window.setTimeout(() => setBanner((b) => (b === shot.banner ? null : b)), 1500);
      } else setBanner(null);
      setPhase("aim");
    },
    [audio, cap, celebrate, finish, kit, onSave, par],
  );

  // The render loop.
  // biome-ignore lint/correctness/useExhaustiveDependencies: refs carry the live state
  useEffect(() => {
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const cv = canvasRef.current;
      const ctx = cv?.getContext("2d");
      if (!cv || !ctx) return;
      const L = live.current;
      const { w, h, dpr } = size.current;
      const now = performance.now() / 1000;
      const t = holeTime();
      const S = saveRef.current;

      if (L.shot) {
        const { shot, start } = L.shot;
        const el = (performance.now() - start) / 1000;
        while (L.shot.played < shot.events.length && shot.events[L.shot.played].t <= el) {
          const ev = shot.events[L.shot.played];
          const sfx = kit.sfx[ev.kind];
          if (sfx) audio.play(sfx, Math.min(1, ev.speed / 3));
          if (
            ev.kind === "wall" ||
            ev.kind === "post" ||
            ev.kind === "blade" ||
            ev.kind === "blocker" ||
            ev.kind === "board"
          )
            buzz(Math.round(8 + ev.speed * 6));
          if (ev.kind === "pin" && ev.speed > 1) buzz(18);
          L.shot.played++;
        }
        L.pose = shot.at(Math.min(el, shot.duration));
        const hold = kit.sport === "bowling" ? 0.8 : 0;
        if (el >= shot.duration + hold) {
          L.shot = null;
          settle(shot);
        }
      } else if (phaseRef.current === "aim" || !L.pose) {
        L.pose = kit.restPose(hole, S.spot, S.state, optsRef.current);
      }

      // Camera: behind the focus, easing towards its heading.
      if (!L.shot && phaseRef.current === "aim") {
        let d = L.yawTarget + L.yawNudge - L.cam.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        L.cam.yaw += d * 0.08;
      }
      const f = kit.focus(hole, L.pose);
      const cx = f.x - Math.cos(L.cam.yaw) * kit.cam.back;
      const cy = f.y - Math.sin(L.cam.yaw) * kit.cam.back;
      const follow = L.camPlaced ? (L.shot ? 0.1 : 0.12) : 1;
      L.cam.x += (cx - L.cam.x) * follow;
      L.cam.y += (cy - L.cam.y) * follow;
      L.cam.z += (kit.cam.height + f.z - L.cam.z) * (L.camPlaced ? 0.1 : 1);
      L.camPlaced = true;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const P = makeProjector(L.cam, { w, h, focal: h * kit.cam.focal, cx: w / 2, cy: h * 0.5 });
      let sinking = 0;
      if (
        kit.sport === "mini" &&
        S.holed &&
        (phaseRef.current === "sink" || phaseRef.current === "done")
      )
        sinking =
          phaseRef.current === "done" ? 1 : Math.min(1, (performance.now() - L.sinkStart) / 450);
      kit.draw(ctx, hole, P, { t, now, pose: L.pose, spot: S.spot, sinking });
      if (L.preview && phaseRef.current === "aim")
        drawPreview(ctx, P, L.preview, (L.gesture?.power ?? 0) > 0.85);

      // The finger's path while dragging.
      if (L.drag && phaseRef.current === "aim") {
        const { x0, y0, pts } = L.drag;
        ctx.save();
        ctx.strokeStyle = "rgba(255,255,255,0.75)";
        ctx.lineWidth = 3;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        if (kit.sport !== "bowling") ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        if (kit.sport === "bowling") for (const p of pts) ctx.lineTo(p.x, p.y);
        else if (pts.length) ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "rgba(255,255,255,0.9)";
        ctx.beginPath();
        ctx.arc(x0, y0, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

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
  }, [hole, kit, settle]);

  // Overview map, live while open.
  // biome-ignore lint/correctness/useExhaustiveDependencies: holeTime reads a ref
  useEffect(() => {
    if (!showMap) return;
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const cv = mapRef.current;
      const ctx = cv?.getContext("2d");
      if (!cv || !ctx) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      if (cv.width !== Math.round(w * dpr)) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      kit.plan(ctx, hole, w, h, live.current.pose, holeTime());
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [showMap, hole, kit]);

  // ── input ───────────────────────────────────────────────────────────────

  /** Mini golf, cornhole and disc golf: pull back, the shot goes the other way. */
  const pullGesture = (d: Drag): Gesture | null => {
    const last = d.pts[d.pts.length - 1] ?? { x: d.x0, y: d.y0 };
    const dx = last.x - d.x0;
    const dy = last.y - d.y0;
    const pull = Math.hypot(dx, dy);
    if (pull < 10 || dy < -pull * 0.2) return null;
    const angle = live.current.cam.yaw + Math.atan2(dx * 0.55, dy);
    const power = Math.min(1, pull / (size.current.h * FULL_PULL)) ** 1.15;
    return { angle, power, aim: 0, spin: 0 };
  };

  /**
   * Bowling: pull back for power, then swipe up. The swipe's direction aims
   * the ball; its curve sets the spin (a "C"-shaped swipe, bulging left,
   * spins the ball to hook right).
   */
  const bowlGesture = (d: Drag): Gesture | null => {
    if (!d.pts.length) return null;
    let low = 0;
    for (let i = 1; i < d.pts.length; i++) if (d.pts[i].y > d.pts[low].y) low = i;
    const bottom = d.pts[low];
    const pull = bottom.y - d.y0;
    if (pull < 12) return null;
    const power = Math.min(1, pull / (size.current.h * FULL_PULL_BOWL)) ** 1.1;
    const up = d.pts.slice(low);
    const end = up[up.length - 1];
    const cx = end.x - bottom.x;
    const cy = end.y - bottom.y;
    const chord = Math.hypot(cx, cy);
    let aim: number;
    let spin = 0;
    if (chord > 24 && cy < 0) {
      aim = Math.atan2(cx, -cy) * 0.3;
      const ux = cx / chord;
      const uy = cy / chord;
      let bulge = 0;
      for (const p of up) {
        const c = ux * (p.y - bottom.y) - uy * (p.x - bottom.x);
        if (Math.abs(c) > Math.abs(bulge)) bulge = c;
      }
      spin = Math.max(-1, Math.min(1, (-bulge / chord) * 3.2));
      if (Math.abs(spin) < 0.08) spin = 0;
    } else aim = Math.atan2(-(bottom.x - d.x0), pull) * 0.3;
    aim = Math.max(-BOWL_LIMITS.maxAngle, Math.min(BOWL_LIMITS.maxAngle, aim));
    return { angle: Math.PI / 2, power, aim, spin };
  };

  const gestureOf = (d: Drag) => (kit.sport === "bowling" ? bowlGesture(d) : pullGesture(d));

  const onDown = (e: RPointerEvent<HTMLCanvasElement>) => {
    audio.unlock();
    if (phase !== "aim") {
      const s = live.current.shot;
      if (s && !s.fast) {
        s.fast = true;
        s.start -=
          Math.max(0, s.shot.duration - ((performance.now() - s.start) / 1000 + 0.25)) * 1000;
      }
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    live.current.drag = { x0: e.clientX - r.left, y0: e.clientY - r.top, pts: [] };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onMove = (e: RPointerEvent<HTMLCanvasElement>) => {
    const L = live.current;
    if (!L.drag) return;
    const r = e.currentTarget.getBoundingClientRect();
    L.drag.pts.push({ x: e.clientX - r.left, y: e.clientY - r.top });
    const g = gestureOf(L.drag);
    L.gesture = g;
    const S = saveRef.current;
    L.preview = g ? kit.preview(hole, S.spot, S.state, g, optsRef.current) : null;
    setPower(g?.power ?? 0);
    setSpinShown(g?.spin ?? 0);
  };

  const clearDrag = () => {
    const L = live.current;
    L.drag = null;
    L.gesture = null;
    L.preview = null;
    setPower(0);
    setSpinShown(0);
  };

  const onUp = () => {
    const d = live.current.drag;
    const g = d ? gestureOf(d) : null;
    clearDrag();
    if (!g || phase !== "aim") return;
    const S = saveRef.current;
    const t0 = holeTime();
    const shot = kit.shoot(hole, S.spot, S.state, g, optsRef.current, t0);
    audio.play(kit.sport === "mini" ? "tap" : "whoosh", g.power);
    buzz(12);
    live.current.shot = { shot, start: performance.now(), played: 0, fast: false, from: S.spot };
    setBanner(null);
    setPhase("play");
  };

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

  const [ambient, setAmbient] = useState(false);
  useEffect(() => {
    if (!ambient) return;
    audio.startAmbient(hole.weather === "rain");
    return () => audio.stopAmbient();
  }, [ambient, audio, hole.weather]);

  const aiming = phase === "aim";
  const spinLabel =
    spinShown > 0.08
      ? `Hook right ${Math.round(spinShown * 100)}%`
      : spinShown < -0.08
        ? `Hook left ${Math.round(-spinShown * 100)}%`
        : "Straight";

  return (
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
        onPointerCancel={clearDrag}
        aria-label={`Putty course. ${kit.hint}.`}
      />
      <div className="pt-tools">
        <button
          type="button"
          className="pt-tool"
          onClick={() => setShowMap(true)}
          aria-label="Course map"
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
      {kit.sport !== "bowling" && (
        <div className="pt-turn">
          <button
            type="button"
            className="pt-tool"
            onClick={() => {
              live.current.yawNudge += 0.2;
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
              live.current.yawNudge -= 0.2;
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
      )}
      {hole.wind.speed > 0 && kit.sport !== "mini" && kit.sport !== "bowling" && (
        <div className="pt-wind" aria-label={`Wind ${hole.wind.speed} metres per second`}>
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            style={{
              transform: `rotate(${180 - ((hole.wind.angle - live.current.cam.yaw) * 180) / Math.PI}deg)`,
            }}
          >
            <path
              d="M12 3v15M6 12l6 7 6-7"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>{hole.wind.speed} m/s</span>
        </div>
      )}
      {aiming && kit.sport === "cornhole" && (
        <fieldset className="pt-opts" aria-label="Throw">
          {(["lob", "slider"] as const).map((a) => (
            <button
              key={a}
              type="button"
              className={`pt-opt${opts.arc === a ? " on" : ""}`}
              onClick={() => setOpts((o) => ({ ...o, arc: a }))}
            >
              {a === "lob" ? "Lob" : "Slider"}
            </button>
          ))}
        </fieldset>
      )}
      {aiming && kit.sport === "disc" && (
        <div className="pt-opts pt-opts-col">
          <fieldset className="pt-opts-row" aria-label="Disc">
            {(["driver", "mid", "putter"] as DiscId[]).map((d) => (
              <button
                key={d}
                type="button"
                className={`pt-opt${opts.disc === d ? " on" : ""}`}
                onClick={() => setOpts((o) => ({ ...o, disc: d }))}
              >
                {DISC_NAMES[d]}
              </button>
            ))}
          </fieldset>
          <fieldset className="pt-opts-row pt-tilt" aria-label="Tilt">
            <span>Hyzer</span>
            {TILTS.map((t) => (
              <button
                key={t}
                type="button"
                className={`pt-opt pt-opt-tilt${opts.tilt === t ? " on" : ""}`}
                onClick={() => setOpts((o) => ({ ...o, tilt: t }))}
                aria-label={t === 0 ? "Flat" : t < 0 ? `Hyzer ${-t * 100}%` : `Anhyzer ${t * 100}%`}
              >
                <svg viewBox="0 0 24 12" aria-hidden="true">
                  <line
                    x1="3"
                    y1="6"
                    x2="21"
                    y2="6"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinecap="round"
                    transform={`rotate(${t * 25} 12 6)`}
                  />
                </svg>
              </button>
            ))}
            <span>Anhyzer</span>
          </fieldset>
        </div>
      )}
      {aiming && kit.sport === "bowling" && (
        <div className="pt-opts">
          <label className="pt-slide">
            <span>Spot</span>
            <input
              type="range"
              min={-BOWL_LIMITS.maxX}
              max={BOWL_LIMITS.maxX}
              step={0.01}
              value={opts.laneX}
              onChange={(e) => setOpts((o) => ({ ...o, laneX: Number(e.currentTarget.value) }))}
              aria-label="Where to stand on the foul line"
            />
          </label>
        </div>
      )}
      {aiming && save.strokes === 0 && power === 0 && <div className="pt-hint">{kit.hint}</div>}
      {power > 0 && (
        <div className="pt-power" aria-hidden="true">
          <div className="pt-power-fill" style={{ width: `${Math.round(power * 100)}%` }} />
          <span>
            {Math.round(power * 100)}%{kit.sport === "bowling" ? ` · ${spinLabel}` : ""}
          </span>
        </div>
      )}
      {banner && <div className="pt-banner">{banner}</div>}
      {showMap && (
        <button
          type="button"
          className="pt-map"
          onClick={() => setShowMap(false)}
          aria-label="Close the map"
        >
          <canvas ref={mapRef} className="pt-map-canvas" />
          <span className="pt-map-close">Tap to close</span>
        </button>
      )}
    </div>
  );
}
