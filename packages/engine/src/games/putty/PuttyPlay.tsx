import {
  type PointerEvent as RPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { PuttyAudio, type Sfx, buzz } from "./audio.js";
import { MAX_STROKES } from "./bot.js";
import {
  METER,
  type Played,
  type Pt,
  TOSS,
  bagSwing,
  bowSway,
  bowSwing,
  croquetSwing,
  discSwing,
  kickSwing,
  malletBack,
  malletPower,
  meterBack,
  meterDown,
  meterSwing,
  pullAim,
  softballSwing,
  spiralNeedle,
  throwSwing,
  tossHeight,
} from "./controls.js";
import {
  type GolfHole,
  LIE_NAMES,
  type Vec2,
  alongLine,
  groundZ,
  lieAt,
  pointAlong,
} from "./hole.js";
import { type ItemPose, drawHole, drawPlan } from "./holeRender.js";
import {
  CROQUET_GREEN,
  DECEL,
  type EventKind,
  ITEMS,
  type ItemId,
  type Outcome,
  SPECS,
  type ShotResult,
  carryFor,
  frameAt,
  reach,
  simulate,
  swing,
} from "./items.js";
import { type Camera, makeProjector } from "./render.js";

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
};

export interface ShotLog {
  item: ItemId;
  from: Vec2;
  to: Vec2;
  outcome: Outcome;
}

/** A round in progress (or finished), as kept between visits. */
export interface RoundSave {
  strokes: number;
  spot: Vec2;
  /** Items still in the bag. */
  bag: ItemId[];
  log: ShotLog[];
  done: boolean;
  holed: boolean;
}

export const freshRound = (h: GolfHole): RoundSave => ({
  strokes: 0,
  spot: { ...h.tee },
  bag: [...ITEMS],
  log: [],
  done: false,
  holed: false,
});

export function scoreName(strokes: number, par: number, holed: boolean): string {
  if (!holed) return "Picked up";
  if (strokes === 1) return "Hole in one!";
  const d = strokes - par;
  if (d <= -3) return "Albatross!";
  if (d === -2) return "Eagle!";
  if (d === -1) return "Birdie!";
  if (d === 0) return "Par";
  if (d === 1) return "Bogey";
  if (d === 2) return "Double bogey";
  if (d === 3) return "Triple bogey";
  return `+${d}`;
}

const HINTS: Record<ItemId, string> = {
  driver: "Tap to swing back · tap for power · tap on the line to strike",
  iron: "Tap to swing back · tap for power · tap on the line to strike",
  softball: "Tap to toss · tap again to hit it as it drops · hit low on the ball to loft it",
  frisbee: "Swipe up to throw · curve the swipe to bend it",
  football: "Pull back to aim and power · let go when the needle is centred",
  soccer: "Swipe up through the ball · curve it to bend · strike low to loft",
  bow: "Pull back to draw · let go before your aim wanders",
  cornhole: "Swipe up to toss the bag",
  croquet: "Hold to swing the mallet back · let go to strike · slide to fine-aim",
};

const LAUNCH_SFX: Record<ItemId, Sfx> = {
  driver: "strike",
  iron: "strike",
  softball: "strike",
  frisbee: "whoosh",
  football: "whoosh",
  soccer: "kick",
  bow: "twang",
  cornhole: "whoosh",
  croquet: "tap",
};
const EVENT_SFX: Partial<Record<EventKind, Sfx>> = {
  canopy: "leaves",
  trunk: "post",
  stick: "thunk",
  land: "land",
  bounce: "land",
  sand: "sand",
  splash: "splash",
  cup: "cup",
};

type Phase = "intro" | "aim" | "play" | "done";

interface Ctl {
  stage: "idle" | "back" | "down" | "up" | "drag";
  t0: number;
  t1: number;
  power: number;
  pts: Pt[];
  x0: number;
  y0: number;
  x: number;
  y: number;
  /** Bow: when the draw first got strong enough to start the clock. */
  heldFrom: number;
}

const idleCtl = (): Ctl => ({
  stage: "idle",
  t0: 0,
  t1: 0,
  power: 0,
  pts: [],
  x0: 0,
  y0: 0,
  x: 0,
  y: 0,
  heldFrom: 0,
});

interface Confetti {
  x: number;
  y: number;
  vx: number;
  vy: number;
  c: string;
  r: number;
  a: number;
}

export interface PuttyPlayProps {
  hole: GolfHole;
  save: RoundSave;
  onSave: (s: RoundSave) => void;
  /** Called once the hole is over and its moment has played. */
  onFinished?: () => void;
  /** Fly over the hole first. */
  intro?: boolean;
}

const INTRO_TIME = 5.2;
const PLAY_RATE = 1.35;

export function PuttyPlay({ hole, save, onSave, onFinished, intro = true }: PuttyPlayProps) {
  const fresh = save.strokes === 0 && !save.done;
  const [phase, setPhase] = useState<Phase>(() =>
    save.done ? "done" : intro && fresh ? "intro" : "aim",
  );
  const [item, setItem] = useState<ItemId | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [showMap, setShowMap] = useState(false);
  const [muted, setMuted] = useState(() => safeStore.get("putty:muted") === "1");
  const [busy, setBusy] = useState(false);
  /** The item's control is in use (hides its hint). */
  const [engaged, setEngaged] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const audio = useMemo(() => new PuttyAudio(), []);
  const size = useRef({ w: 360, h: 640, dpr: 1 });

  const saveRef = useRef(save);
  saveRef.current = save;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const itemRef = useRef(item);
  itemRef.current = item;

  /** Default aim from a spot: the pin when it's in range, else down the fairway. */
  const toPin = (p: Vec2) => {
    const d = Math.hypot(hole.pin.x - p.x, hole.pin.y - p.y);
    if (d < 250) return Math.atan2(hole.pin.y - p.y, hole.pin.x - p.x);
    const ahead = pointAlong(hole, Math.min(hole.length, alongLine(hole, p.x, p.y).s + 220)).p;
    return Math.atan2(ahead.y - p.y, ahead.x - p.x);
  };
  const live = useRef({
    start: performance.now() / 1000,
    cam: { x: 0, y: -7, z: 2, yaw: Math.PI / 2, pitch: 0.06 } as Camera,
    yawTarget: toPin(save.spot),
    yawNudge: 0,
    camPlaced: false,
    shot: null as null | {
      res: ShotResult;
      item: ItemId;
      start: number;
      played: number;
      rate: number;
    },
    pose: null as ItemPose | null,
    ctl: idleCtl(),
    confetti: [] as Confetti[],
  });

  useEffect(() => {
    audio.setMuted(muted);
    safeStore.set("putty:muted", muted ? "1" : "0");
  }, [muted, audio]);
  useEffect(() => () => audio.dispose(), [audio]);

  // Face the pin from each new spot.
  // biome-ignore lint/correctness/useExhaustiveDependencies: toPin reads the hole
  useEffect(() => {
    const L = live.current;
    L.yawTarget = toPin(save.spot);
    L.yawNudge = 0;
  }, [save.spot, hole]);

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

  /** After a shot has played: score it and set up the next one. */
  const settle = useCallback(
    (res: ShotResult, used: ItemId) => {
      const s = saveRef.current;
      const bag = s.bag.filter((b) => b !== used);
      const log = [...s.log, { item: used, from: s.spot, to: res.stop, outcome: res.outcome }];
      setItem(null);
      setBusy(false);
      if (res.outcome === "holed") {
        const strokes = s.strokes + 1;
        const d = strokes - hole.par;
        setBanner(scoreName(strokes, hole.par, true));
        if (strokes === 1 || d <= -2) {
          audio.play("ace");
          celebrate(true);
          buzz([30, 60, 30, 60, 80]);
        } else if (d < 0) {
          audio.play("cheer");
          celebrate(false);
          buzz([20, 40, 40]);
        } else buzz(25);
        const next = { ...s, strokes, bag, log, spot: res.stop, done: true, holed: true };
        onSave(next);
        setPhase("done");
        window.setTimeout(() => onFinished?.(), 1800);
        return;
      }
      const penalty = res.outcome === "water" || res.outcome === "oob";
      const strokes = Math.min(MAX_STROKES, s.strokes + 1 + (penalty ? 1 : 0));
      const spot = penalty ? s.spot : res.end;
      if (strokes >= MAX_STROKES || bag.length === 0) {
        setBanner(bag.length === 0 ? "Out of items" : "Picked up");
        const next = { ...s, strokes: MAX_STROKES, bag, log, spot, done: true, holed: false };
        onSave(next);
        setPhase("done");
        window.setTimeout(() => onFinished?.(), 1500);
        return;
      }
      onSave({ ...s, strokes, bag, log, spot });
      if (penalty) {
        setBanner(res.outcome === "water" ? "Splash! +1 stroke" : "Out of bounds! +1 stroke");
        buzz(60);
        window.setTimeout(() => setBanner(null), 1800);
      } else setBanner(null);
      setPhase("aim");
    },
    [audio, celebrate, hole.par, onFinished, onSave],
  );

  const shoot = (used: ItemId, p: Played) => {
    const L = live.current;
    const S = saveRef.current;
    const aim = L.yawTarget + L.yawNudge + p.aimOff;
    const sw = swing(aim, p.power, {
      curve: p.curve,
      loft: p.loft,
      spiral: p.spiral,
      bendsBack: p.bendsBack,
    });
    const res = simulate(hole, S.spot, used, sw);
    audio.play(LAUNCH_SFX[used], Math.min(1, p.power));
    buzz(12);
    L.ctl = idleCtl();
    setEngaged(false);
    L.shot = {
      res,
      item: used,
      start: performance.now(),
      played: 0,
      rate: used === "croquet" ? 1 : PLAY_RATE,
    };
    setBanner(null);
    setBusy(true);
    setPhase("play");
  };

  // ── drawing ─────────────────────────────────────────────────────────────

  /** Where the selected item would come down if played now, roughly. */
  const aimRing = (): { to: Vec2; r: number; strong: boolean } | null => {
    const it = itemRef.current;
    if (!it || phaseRef.current !== "aim") return null;
    const L = live.current;
    const S = saveRef.current;
    const c = L.ctl;
    const lie = lieAt(hole, S.spot.x, S.spot.y);
    const { h } = size.current;
    let power = 1;
    let off = 0;
    let strong = false;
    const now = performance.now() / 1000;
    if (it === "driver" || it === "iron") {
      if (c.stage === "back") power = meterBack(now - c.t0);
      else if (c.stage === "down") power = c.power;
      strong = c.stage !== "idle";
    } else if ((it === "football" || it === "bow") && c.stage === "drag") {
      const p = pullAim(c.x - c.x0, c.y - c.y0, h);
      if (!p) return null;
      power = p.power;
      off = p.aimOff;
      if (it === "bow" && c.heldFrom) off += bowSway(now - c.heldFrom, now);
      strong = true;
    } else if (it === "croquet") return null;
    const d = carryFor(it, lie, { power, loft: it === "soccer" ? 1 : 0.5, spiral: 1 });
    const a = L.yawTarget + L.yawNudge + off;
    return {
      to: { x: S.spot.x + Math.cos(a) * d, y: S.spot.y + Math.sin(a) * d },
      r: Math.max(1.2, d * 0.035),
      strong,
    };
  };

  /** Croquet's line along the ground, as long as the putt would roll on the flat. */
  const guide = () => {
    if (itemRef.current !== "croquet" || phaseRef.current !== "aim") return null;
    const L = live.current;
    const S = saveRef.current;
    const c = L.ctl;
    const lie = lieAt(hole, S.spot.x, S.spot.y);
    const back = c.stage === "drag" ? malletBack(performance.now() / 1000 - c.t0) : 0;
    const p = c.stage === "drag" ? croquetSwing(back, c.x - c.x0, size.current.w) : null;
    const roll = (CROQUET_GREEN * DECEL.green) / DECEL[lie];
    return {
      from: S.spot,
      angle: L.yawTarget + L.yawNudge + (p?.aimOff ?? 0),
      length: Math.max(1.5, roll * (p ? malletPower(back) : 0.25)),
    };
  };

  /** The selected item's own little game, drawn over the bottom of the view. */
  const drawControl = (ctx: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const it = itemRef.current;
    if (!it || phaseRef.current !== "aim") return;
    const c = live.current.ctl;
    ctx.save();
    const spec = SPECS[it];
    if (spec.control === "meter") {
      // Bar: the strike line near the left, full power near the right.
      const x0 = w * 0.08;
      const x1 = w * 0.92;
      const y = h - 46;
      const zero = x0 + (x1 - x0) * 0.16;
      const X = (m: number) => zero + (m / METER.over) * (x1 - zero) * 0.97;
      ctx.fillStyle = "rgba(15,23,42,0.55)";
      ctx.beginPath();
      ctx.roundRect(x0 - 6, y - 14, x1 - x0 + 12, 28, 14);
      ctx.fill();
      const g = ctx.createLinearGradient(zero, 0, X(1), 0);
      g.addColorStop(0, "#22c55e");
      g.addColorStop(0.7, "#facc15");
      g.addColorStop(1, "#ef4444");
      ctx.fillStyle = g;
      ctx.fillRect(zero, y - 6, X(1) - zero, 12);
      ctx.fillStyle = "#dc2626";
      ctx.fillRect(X(1), y - 6, X(METER.over) - X(1), 12);
      ctx.fillStyle = "#fff";
      ctx.fillRect(zero - 1.5, y - 12, 3, 24);
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.fillRect(X(-METER.sweet), y - 9, X(METER.sweet) - X(-METER.sweet), 18);
      let m = 0;
      if (c.stage === "back") m = meterBack(now - c.t0);
      else if (c.stage === "down") {
        m = meterDown(c.power, now - c.t1);
        ctx.fillStyle = "#fff";
        ctx.fillRect(X(c.power) - 1, y - 12, 2, 24);
      }
      ctx.fillStyle = "#0f172a";
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(X(m), y + 13);
      ctx.lineTo(X(m) - 6, y + 22);
      ctx.lineTo(X(m) + 6, y + 22);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillRect(X(m) - 1.5, y - 12, 3, 24);
    } else if (spec.control === "toss") {
      const bx = w * 0.5;
      const top = h * 0.3;
      const hand = h - 60;
      const r = 24;
      if (c.stage === "up") {
        const s = now - c.t0;
        const by = hand - (hand - top) * tossHeight(s);
        // The best place to hit it.
        const ideal = hand - (hand - top) * tossHeight(TOSS.ideal * TOSS.time);
        ctx.strokeStyle = "rgba(255,255,255,0.5)";
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(bx - 70, ideal);
        ctx.lineTo(bx + 70, ideal);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "#e6f24a";
        ctx.beginPath();
        ctx.arc(bx, by, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#ef4444";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(bx - r * 0.9, by, r * 0.7, -0.9, 0.9);
        ctx.arc(bx + r * 0.9, by, r * 0.7, Math.PI - 0.9, Math.PI + 0.9);
        ctx.stroke();
      } else {
        ctx.fillStyle = "#e6f24a";
        ctx.beginPath();
        ctx.arc(bx, hand, r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (spec.control === "kick") {
      const b = kickBall();
      ctx.fillStyle = "#fff";
      ctx.strokeStyle = "#111827";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#111827";
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 - Math.PI / 2;
        ctx.beginPath();
        ctx.arc(
          b.x + Math.cos(a) * b.r * 0.62,
          b.y + Math.sin(a) * b.r * 0.62,
          b.r * 0.16,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * 0.22, 0, Math.PI * 2);
      ctx.fill();
    } else if (spec.control === "throw" && c.stage === "drag") {
      const n = spiralNeedle(now - c.t0);
      const cx = w / 2;
      const cy = h - 40;
      ctx.fillStyle = "rgba(15,23,42,0.55)";
      ctx.beginPath();
      ctx.roundRect(cx - 110, cy - 16, 220, 32, 16);
      ctx.fill();
      ctx.fillStyle = "rgba(34,197,94,0.85)";
      ctx.fillRect(cx - 14, cy - 8, 28, 16);
      ctx.fillStyle = "#fff";
      ctx.fillRect(cx + n * 96 - 2, cy - 12, 4, 24);
      ctx.font = "700 11px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Spiral", cx, cy - 20);
    } else if (spec.control === "bow" && c.stage === "drag" && c.heldFrom) {
      const held = now - c.heldFrom;
      const cx = w / 2;
      const cy = h - 40;
      const left = Math.max(0, 1 - held / 1.1);
      ctx.fillStyle = "rgba(15,23,42,0.55)";
      ctx.beginPath();
      ctx.roundRect(cx - 80, cy - 10, 160, 20, 10);
      ctx.fill();
      ctx.fillStyle = left > 0 ? "#22c55e" : "#ef4444";
      ctx.fillRect(cx - 74, cy - 5, 148 * Math.max(0.03, left), 10);
      ctx.font = "700 11px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "#fff";
      ctx.fillText(left > 0 ? "Steady" : "Wobbling", cx, cy - 14);
    } else if (spec.control === "pendulum") {
      const back = c.stage === "drag" ? malletBack(now - c.t0) : 0;
      const px = w - 70;
      const py = h - 170;
      const a = back * 1.25;
      const L = 110;
      const hx = px - Math.sin(a) * L;
      const hy = py + Math.cos(a) * L;
      ctx.strokeStyle = "#7a5230";
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(hx, hy);
      ctx.stroke();
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(a);
      ctx.fillStyle = "#b45309";
      ctx.fillRect(-20, -9, 40, 18);
      ctx.restore();
      if (c.stage === "drag") {
        ctx.font = "800 13px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillStyle = "#fff";
        ctx.fillText(`${Math.round(malletPower(back) * 100)}%`, px, py - 12);
      }
    }
    // Swipes leave a trail.
    if (
      (spec.control === "disc" || spec.control === "swipe" || spec.control === "kick") &&
      c.pts.length > 1
    ) {
      ctx.strokeStyle = "rgba(255,255,255,0.8)";
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      c.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
    }
    if ((spec.control === "throw" || spec.control === "bow") && c.stage === "drag") {
      ctx.strokeStyle = "rgba(255,255,255,0.75)";
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(c.x0, c.y0);
      ctx.lineTo(c.x, c.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.beginPath();
      ctx.arc(c.x0, c.y0, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  const kickBall = () => {
    const { w, h } = size.current;
    return { x: w / 2, y: h - 80, r: 36 };
  };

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
      const nowS = performance.now() / 1000;
      const S = saveRef.current;
      const ph = phaseRef.current;
      const it = itemRef.current;

      // Mini-game timeouts.
      const c = L.ctl;
      if (ph === "aim" && it) {
        if (SPECS[it].control === "meter") {
          if (c.stage === "back" && meterBack(nowS - c.t0) >= METER.over) {
            c.power = METER.over;
            c.stage = "down";
            c.t1 = nowS;
          } else if (c.stage === "down" && meterDown(c.power, nowS - c.t1) <= METER.end)
            shoot(it, meterSwing(c.power, METER.end));
        }
        if (SPECS[it].control === "toss" && c.stage === "up" && nowS - c.t0 > TOSS.time * 1.15) {
          L.ctl = idleCtl();
          setEngaged(false);
          setBanner("Too late · toss again");
          window.setTimeout(() => setBanner(null), 1100);
        }
      }

      let pose: ItemPose | null = null;
      if (L.shot) {
        const { res, start, rate } = L.shot;
        const el = ((performance.now() - start) / 1000) * rate;
        while (L.shot.played < res.events.length && res.events[L.shot.played].t <= el) {
          const ev = res.events[L.shot.played];
          const sfx = EVENT_SFX[ev.kind];
          if (sfx) audio.play(sfx, Math.min(1, ev.speed / 12));
          if (ev.kind === "trunk" || ev.kind === "stick") buzz(14);
          L.shot.played++;
        }
        const f = frameAt(res, Math.min(el, res.duration));
        const f0 = frameAt(res, Math.max(0, Math.min(el, res.duration) - 0.05));
        const dist = Math.hypot(f.x - f0.x, f.y - f0.y);
        pose = {
          item: L.shot.item,
          x: f.x,
          y: f.y,
          z: f.z,
          h: f.h,
          pitch: Math.atan2(f.z - f0.z, Math.max(1e-3, dist)),
          spin: el * 6,
          stuck: res.pose.stuck && el >= res.duration,
        };
        if (el >= res.duration + 0.5) {
          const used = L.shot.item;
          L.shot = null;
          settle(res, used);
        }
      } else if (it && it !== "soccer" && it !== "softball") {
        pose = {
          item: it,
          x: S.spot.x,
          y: S.spot.y,
          z: groundZ(hole, S.spot.x, S.spot.y) + (it === "driver" ? 0.04 : 0),
          h: L.yawTarget + L.yawNudge,
          pitch: 0,
          spin: 0,
          stuck: false,
        };
      } else if (S.done && S.log.length) {
        const last = S.log[S.log.length - 1];
        pose = {
          item: last.item,
          x: last.to.x,
          y: last.to.y,
          z: groundZ(hole, last.to.x, last.to.y),
          h: 0,
          pitch: 0,
          spin: 0,
          stuck: last.item === "bow",
        };
      }
      L.pose = pose;

      // Camera.
      const cam = L.cam;
      if (ph === "intro") {
        const u = Math.min(1, (nowS - L.start) / INTRO_TIME);
        const e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
        const s = -30 + (hole.length - 20) * e;
        const { p, a } = pointAlong(hole, Math.max(0, s));
        const ahead = pointAlong(hole, Math.min(hole.length, Math.max(0, s) + 40)).p;
        cam.x = p.x - Math.cos(a) * 25 * (1 - e);
        cam.y = p.y - Math.sin(a) * 25 * (1 - e);
        cam.z = 38 - 18 * e;
        cam.yaw = Math.atan2(ahead.y - cam.y, ahead.x - cam.x) || a;
        cam.pitch = 0.42 + 0.25 * e;
        if (u >= 1 && nowS - L.start > INTRO_TIME + 0.6) {
          L.camPlaced = false;
          setPhase("aim");
        }
      } else if (pose && L.shot) {
        // Chase the item.
        const close = pose.item === "croquet" || pose.item === "cornhole";
        const back = close ? 4 : 11;
        const up = close ? 1.4 : 3;
        const gz = groundZ(hole, pose.x, pose.y);
        let dy = pose.h - cam.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        cam.yaw += dy * 0.06;
        const tx = pose.x - Math.cos(cam.yaw) * back;
        const ty = pose.y - Math.sin(cam.yaw) * back;
        const tz = Math.max(gz + up, pose.z * 0.75 + up);
        cam.x += (tx - cam.x) * 0.1;
        cam.y += (ty - cam.y) * 0.1;
        cam.z += (tz - cam.z) * 0.1;
        const want = Math.atan2(
          cam.z - pose.z,
          Math.max(2, Math.hypot(pose.x - cam.x, pose.y - cam.y)),
        );
        cam.pitch += (Math.max(-0.1, Math.min(0.5, want)) - cam.pitch) * 0.1;
      } else {
        // Behind the spot and above it, looking down the shot.
        const close = it === "croquet" || it === "cornhole";
        const pinD = Math.hypot(hole.pin.x - S.spot.x, hole.pin.y - S.spot.y);
        const near = close || pinD < 30;
        const back = near ? 3.4 : 9;
        const up = near ? 1.6 : 4.2;
        const yaw = L.yawTarget + L.yawNudge;
        let dy = yaw - cam.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        const k = L.camPlaced ? 0.1 : 1;
        cam.yaw += dy * (L.camPlaced ? 0.12 : 1);
        const gz = groundZ(hole, S.spot.x, S.spot.y);
        cam.x += (S.spot.x - Math.cos(cam.yaw) * back - cam.x) * k;
        cam.y += (S.spot.y - Math.sin(cam.yaw) * back - cam.y) * k;
        cam.z += (gz + up - cam.z) * k;
        // Look at a point down the shot: the pin if it's close, else well ahead.
        const look = Math.min(pinD, near ? 14 : 110) + back;
        const want = Math.atan2(up, look);
        cam.pitch += (want - cam.pitch) * k;
        L.camPlaced = true;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const P = makeProjector(cam, { w, h, focal: h * 1.05, cx: w / 2, cy: h * 0.44 });
      drawHole(ctx, hole, P, {
        now: nowS,
        obj: pose,
        spot: S.spot,
        aim: aimRing(),
        guide: guide(),
        trail: S.log.map((l) => l.from),
      });
      drawControl(ctx, w, h, nowS);

      if (L.confetti.length) {
        const dt = 1 / 60;
        for (const cf of L.confetti) {
          cf.vy += 900 * dt;
          cf.vx *= 0.99;
          cf.x += cf.vx * dt;
          cf.y += cf.vy * dt;
          cf.a += 0.2;
          ctx.save();
          ctx.translate(cf.x, cf.y);
          ctx.rotate(cf.a);
          ctx.fillStyle = cf.c;
          ctx.fillRect(-cf.r, -cf.r / 2, cf.r * 2, cf.r);
          ctx.restore();
        }
        L.confetti = L.confetti.filter((cf) => cf.y < h + 20);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [hole, settle]);

  // Map, live while open.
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
      const S = saveRef.current;
      const L = live.current;
      const a = L.yawTarget + L.yawNudge;
      const it = itemRef.current;
      const lie = lieAt(hole, S.spot.x, S.spot.y);
      const d = it ? reach(it, lie) : 0;
      drawPlan(ctx, hole, w, h, {
        ball: L.pose ? { x: L.pose.x, y: L.pose.y } : S.spot,
        trail: S.log.map((l) => l.from),
        aim:
          it && !L.shot ? { x: S.spot.x + Math.cos(a) * d, y: S.spot.y + Math.sin(a) * d } : null,
      });
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [showMap, hole]);

  // ── input ───────────────────────────────────────────────────────────────

  const local = (e: RPointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, t: performance.now() };
  };

  const onDown = (e: RPointerEvent<HTMLCanvasElement>) => {
    audio.unlock();
    const L = live.current;
    if (phase === "intro") {
      L.start = performance.now() / 1000 - INTRO_TIME - 1;
      return;
    }
    if (phase === "play") {
      // Hurry the shot along.
      const s = L.shot;
      if (s) s.rate = Math.max(s.rate, 4);
      return;
    }
    if (phase !== "aim" || !item) return;
    setEngaged(true);
    const p = local(e);
    const now = p.t / 1000;
    const c = L.ctl;
    const ctl = SPECS[item].control;
    if (ctl === "meter") {
      if (c.stage === "idle") {
        c.stage = "back";
        c.t0 = now;
        audio.play("tap", 0.2);
      } else if (c.stage === "back") {
        c.power = meterBack(now - c.t0);
        c.stage = "down";
        c.t1 = now;
      } else if (c.stage === "down")
        shoot(item, meterSwing(c.power, meterDown(c.power, now - c.t1)));
      return;
    }
    if (ctl === "toss") {
      if (c.stage === "idle") {
        c.stage = "up";
        c.t0 = now;
        audio.play("whoosh", 0.2);
        return;
      }
      if (c.stage === "up") {
        const { h } = size.current;
        const s = now - c.t0;
        const top = h * 0.3;
        const hand = h - 60;
        const by = hand - (hand - top) * tossHeight(s);
        const res = softballSwing(s - TOSS.ideal * TOSS.time, (p.y - by) / 24);
        if (!res) {
          L.ctl = idleCtl();
          setEngaged(false);
          setBanner("Swing and a miss · toss again");
          window.setTimeout(() => setBanner(null), 1100);
          return;
        }
        shoot(item, res);
      }
      return;
    }
    L.ctl = { ...idleCtl(), stage: "drag", t0: now, x0: p.x, y0: p.y, x: p.x, y: p.y, pts: [p] };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onMove = (e: RPointerEvent<HTMLCanvasElement>) => {
    const L = live.current;
    const c = L.ctl;
    if (c.stage !== "drag" || !item) return;
    const p = local(e);
    c.x = p.x;
    c.y = p.y;
    c.pts.push(p);
    if (item === "bow" && !c.heldFrom) {
      const pa = pullAim(c.x - c.x0, c.y - c.y0, size.current.h);
      if (pa && pa.power > 0.3) c.heldFrom = p.t / 1000;
    }
  };

  const onUp = (e: RPointerEvent<HTMLCanvasElement>) => {
    const L = live.current;
    const c = L.ctl;
    if (c.stage !== "drag" || !item || phase !== "aim") return;
    const p = local(e);
    c.pts.push(p);
    const now = p.t / 1000;
    const { w, h } = size.current;
    const dx = p.x - c.x0;
    const dy = p.y - c.y0;
    let res: Played | null = null;
    let miss = "";
    switch (SPECS[item].control) {
      case "disc":
        res = discSwing(c.pts, h);
        miss = "Swipe up to throw";
        break;
      case "swipe":
        res = bagSwing(c.pts, h);
        miss = "Swipe up to toss";
        break;
      case "kick":
        res = kickSwing(c.pts, kickBall(), h);
        miss = "Swipe up through the ball";
        break;
      case "throw":
        res = throwSwing(dx, dy, spiralNeedle(now - c.t0), h);
        miss = "Pull back, then let go";
        break;
      case "bow":
        res = bowSwing(dx, dy, c.heldFrom ? bowSway(now - c.heldFrom, now) : 0, h);
        miss = "Pull back to draw";
        break;
      case "pendulum":
        res = croquetSwing(malletBack(now - c.t0), dx, w);
        miss = "Hold longer to swing back";
        break;
      default:
        break;
    }
    L.ctl = idleCtl();
    setEngaged(false);
    if (!res) {
      setBanner(miss);
      window.setTimeout(() => setBanner((b) => (b === miss ? null : b)), 1200);
      return;
    }
    shoot(item, res);
  };

  const cancel = () => {
    live.current.ctl = idleCtl();
    setEngaged(false);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") live.current.yawNudge += 0.03;
      else if (e.key === "ArrowRight") live.current.yawNudge -= 0.03;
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

  // Holding a turn button keeps turning.
  const turning = useRef(0);
  const turn = (dir: number) => {
    window.clearInterval(turning.current);
    if (!dir) return;
    live.current.yawNudge += dir * 0.02;
    turning.current = window.setInterval(() => {
      live.current.yawNudge += dir * 0.012;
    }, 40);
  };
  useEffect(() => () => window.clearInterval(turning.current), []);

  const lie = lieAt(hole, save.spot.x, save.spot.y);
  const pinDist = Math.hypot(hole.pin.x - save.spot.x, hole.pin.y - save.spot.y);
  const aiming = phase === "aim" && !save.done;
  const pick = (id: ItemId) => {
    if (!aiming || live.current.ctl.stage !== "idle") return;
    audio.unlock();
    setItem((cur) => (cur === id ? null : id));
  };
  const yawShown = live.current.cam.yaw;

  return (
    <div className="pt-play">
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
          onPointerCancel={cancel}
          aria-label="Putty hole. Pick an item from the bag, then play it."
        />
        {phase !== "intro" && (
          <div className="pt-info">
            <b>{Math.round(pinDist)} m</b> to the pin · {LIE_NAMES[lie]}
          </div>
        )}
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
        {aiming && (
          <div className="pt-turn">
            {[1, -1].map((dir) => (
              <button
                key={dir}
                type="button"
                className="pt-tool"
                onPointerDown={() => turn(dir)}
                onPointerUp={() => turn(0)}
                onPointerLeave={() => turn(0)}
                onPointerCancel={() => turn(0)}
                aria-label={dir > 0 ? "Aim left" : "Aim right"}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d={dir > 0 ? "M15 5 8 12l7 7" : "m9 5 7 7-7 7"}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            ))}
          </div>
        )}
        {hole.wind.speed > 0 && phase !== "intro" && (
          <div className="pt-wind" aria-label={`Wind ${hole.wind.speed} metres per second`}>
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              style={{
                transform: `rotate(${180 - ((hole.wind.angle - yawShown) * 180) / Math.PI}deg)`,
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
        {phase === "intro" && <div className="pt-hint">Tap to skip the flyover</div>}
        {aiming && !item && <div className="pt-hint">Pick something from the bag</div>}
        {aiming && item && !engaged && <div className="pt-hint pt-hint-low">{HINTS[item]}</div>}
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
      <div className="pt-bag" aria-label="Bag">
        {ITEMS.map((id) => {
          const left = save.bag.includes(id);
          const spec = SPECS[id];
          return (
            <button
              key={id}
              type="button"
              className={`pt-item${item === id ? " on" : ""}${left ? "" : " used"}`}
              disabled={!left || !aiming || busy}
              onClick={() => pick(id)}
              aria-pressed={item === id}
              aria-label={`${spec.name}, about ${reach(id, lie)} metres${left ? "" : ", used"}`}
              title={`${spec.name}: ${spec.blurb}`}
            >
              <span className="pt-item-emoji" aria-hidden="true">
                {spec.emoji}
              </span>
              <span className="pt-item-name">{spec.name.split(" ")[0]}</span>
              <span className="pt-item-range">{reach(id, lie)}m</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
