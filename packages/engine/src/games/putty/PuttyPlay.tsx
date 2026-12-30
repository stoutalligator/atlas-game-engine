import {
  type PointerEvent as RPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ItemIcon } from "./ItemIcon.js";
import { approachFor, assistedSwing, naturalSwing, puttPath, targetFor } from "./assist.js";
import { PuttyAudio, type Sfx, buzz } from "./audio.js";
import { maxStrokes } from "./bot.js";
import {
  FIELD_GOAL,
  MEET,
  type Played,
  type Pt,
  RALLY,
  RUN,
  SOCCER_LOFT,
  TOSS,
  TOUCHES,
  bagSwing,
  bowSway,
  bowSwing,
  croquetSwing,
  discSwing,
  fieldGoalSwing,
  golfSwing,
  javelinSwing,
  kickMarker,
  kickSwing,
  malletBack,
  malletPower,
  pullAim,
  rallyHeight,
  rallySwing,
  runPower,
  runUp,
  softballSwing,
  spiralNeedle,
  strike,
  strikeOf,
  throwSwing,
  tossHeight,
  touchName,
} from "./controls.js";
import type { Take } from "./ghost.js";
import {
  CUP_DEPTH,
  FEATURES,
  type GolfHole,
  LIQUIDS,
  type Vec2,
  alongLine,
  featureName,
  groundZ,
  holeRule,
  lieAt,
  lieName,
  pointAlong,
  seated,
} from "./hole.js";
import { type ItemPose, drawAids, drawPlan, tracerOf } from "./holeRender.js";
import { holidayFor } from "./holiday.js";
import {
  type EventKind,
  type ItemId,
  type Outcome,
  SLAP_FROM,
  SPECS,
  type ShotResult,
  type Swing,
  bagOf,
  carryFor,
  cupCounts,
  cupRadius,
  frameAt,
  groundOnly,
  holedStrokes,
  isGolf,
  reach,
  simulate,
  spirals,
  sticks,
  swing,
} from "./items.js";
import { TIGHT } from "./physics.js";
import { type Clip, planReel } from "./reel.js";
import { type Camera, type Projector, makeProjector } from "./render.js";
import type { Course } from "./scene/renderer.js";
import { TRUE_SIZE, heldRadius } from "./sizes.js";
import { IDENTITY, type Mat3, rollOn, rotate, spinInAir } from "./spin3d.js";
import {
  drawArrow,
  drawBaseball,
  drawClub,
  drawFootball3d,
  drawHockeyStick,
  drawJavelin,
  drawKickingTee,
  drawMallet,
  drawSoccerBall,
  drawSoftball,
  drawTennisBall,
  drawVolleyball,
  drawWedge,
} from "./sprites.js";

/** The tossed ball's radius on screen, in pixels (also the size of the target to hit). */
/**
 * The bow held flat at our feet, seen from behind: its limbs curving away
 * toward the target, the string across and an arrow nocked on it pointing
 * down the shot. `pull` (0 … 1) draws the string back toward us.
 */
function drawHeldBow(ctx: CanvasRenderingContext2D, x: number, y: number, pull: number, W: number) {
  const gy = y - 26;
  const tipY = gy + 22;
  const nock = tipY + pull * 58;
  ctx.save();
  ctx.lineCap = "round";
  // The string, drawn back to the nock.
  ctx.strokeStyle = "rgba(241,245,249,0.95)";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x - W / 2, tipY);
  ctx.lineTo(x, nock);
  ctx.lineTo(x + W / 2, tipY);
  ctx.stroke();
  // The limbs: a recurve, bending more as it's drawn.
  const bend = 18 + pull * 8;
  for (const s of [-1, 1]) {
    ctx.strokeStyle = "#4a2a12";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(x, gy);
    ctx.bezierCurveTo(
      x + s * W * 0.22,
      gy - bend,
      x + s * W * 0.42,
      gy - bend * 0.4,
      x + (s * W) / 2,
      tipY,
    );
    ctx.stroke();
    ctx.strokeStyle = "#8b5a2b";
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  // The grip.
  ctx.fillStyle = "#111827";
  ctx.beginPath();
  ctx.roundRect(x - 7, gy - 5, 14, 10, 3);
  ctx.fill();
  ctx.restore();
  // The arrow, nocked: about 80 cm long, its point well past the bow.
  drawArrow(ctx, x, nock, x, nock - 150, 2.4);
}

/**
 * A driver addressing the ball at (x, y) (its middle, radius r), seen from
 * behind: the head just behind the ball, the shaft up to the hands. `back`
 * (0 … 1) swings it back and up.
 */
function drawAddressedDriver(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  back: number,
  wedge = false,
) {
  const hx = x - 64;
  const hy = y - 170;
  const L = Math.hypot(64 - r - 14, 170);
  const a0 = Math.atan2(170, 64 - r - 14);
  // Taken back, the head comes away from the ball toward us: down the screen,
  // nearer (larger) and a little in toward the golfer's side.
  const cx = hx + Math.cos(a0) * L - back * 34;
  const cy = hy + Math.sin(a0) * L + back * 80;
  const near = 1 + back * 0.35;
  // A wedge's blade sits square behind the ball: between it and us, its face away.
  if (wedge)
    return drawWedge(ctx, hx, hy, x - 18 - back * 34, y + r + 13 + back * 80, 32 * near, true);
  drawClub(ctx, hx, hy, cx - 4, cy + 2, 17 * near, 9 * near, -0.12);
}

/** The ball in your hand, sized as everything else seen close up. */
const tossR = (item: ItemId) => heldRadius(item);
/**
 * How far from its middle a tap still meets the tossed ball, in pixels: as
 * before balls were sized against each other, so each is as easy to hit as it was
 * (the baseball still the hardest, being smallest).
 */
const tossReach = (item: ItemId) => (item === "baseball" ? 18 : item === "tennis" ? 16.5 : 24);
import { THEMES, WEATHER } from "./themes.js";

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
  /** Dropped in the cup itself, for a stroke back (from `RULES_EPOCH`). */
  cup?: boolean;
  /** How it was played, to play it again (rounds saved before it have none). */
  swing?: Swing;
  /** Its flight and roll, thinned for the replay: [x, y, height] in metres (rounds saved before it have none). */
  path?: [number, number, number][];
}

/** Points kept from a shot's frames for the replay. */
const PATH_POINTS = 18;

/** A shot's path, thinned to a few points evenly spaced in time and rounded to 10 cm. */
export function thinPath(res: Pick<ShotResult, "frames">, h: GolfHole): [number, number, number][] {
  const f = res.frames;
  if (!f.length) return [];
  const r = (v: number) => Math.round(v * 10) / 10;
  const out: [number, number, number][] = [];
  const n = Math.min(PATH_POINTS, f.length);
  for (let k = 0; k < n; k++) {
    const p = f[Math.round((k * (f.length - 1)) / Math.max(1, n - 1))];
    out.push([r(p.x), r(p.y), r(Math.max(0, p.z - groundZ(h, p.x, p.y)))]);
  }
  return out;
}

/** The player asked for less motion: no confetti, no animated replay. */
export const reducedMotion = () =>
  typeof window !== "undefined" &&
  !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** A round in progress (or finished), as kept between visits. */
export interface RoundSave {
  strokes: number;
  spot: Vec2;
  /** Items still in the bag. */
  bag: ItemId[];
  log: ShotLog[];
  done: boolean;
  holed: boolean;
  /** The kit of the hole it was begun on (rounds begun on older engines have none). */
  kit?: number;
}

export const freshRound = (h: GolfHole): RoundSave => ({
  strokes: 0,
  spot: { ...h.tee },
  bag: [...bagOf(h)],
  log: [],
  done: false,
  holed: false,
  ...(h.kit && { kit: h.kit }),
});

/** `shots`: how many were played (a second shot in the cup scores 1 too, but is no hole in one). */
export function scoreName(strokes: number, par: number, holed: boolean, shots = strokes): string {
  if (!holed) return "Picked up";
  if (shots === 1) return "Hole in one!";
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

/**
 * How each item plays on screen: its name on the bag button (short enough
 * for nine across a phone), the hint while it's picked, the sound it's
 * played with, how fast it turns in the air (radians a second) and rolling
 * (radians a metre), and whether a ball's markings turn in 3D (forward over
 * the turf, backspin in the air).
 */
export const PLAY: Record<
  ItemId,
  { short: string; hint: string; sfx: Sfx; air: number; roll: number; rolls3d?: true }
> = {
  driver: {
    short: "Driver",
    hint: "Pull back, then swipe up",
    sfx: "strike",
    air: 9,
    roll: 14,
    rolls3d: true,
  },
  softball: {
    short: "Softball",
    hint: "Tap to toss, tap again to hit",
    sfx: "strike",
    air: 5,
    roll: 8,
    rolls3d: true,
  },
  baseball: {
    short: "Baseball",
    hint: "Tap to toss, tap again to hit",
    sfx: "strike",
    air: 6,
    roll: 9,
    rolls3d: true,
  },
  tennis: {
    short: "Tennis",
    hint: "Tap to toss, tap to serve",
    sfx: "strike",
    air: 8,
    roll: 10,
    rolls3d: true,
  },
  frisbee: {
    short: "Frisbee",
    hint: "Swipe up · curve it to bend",
    sfx: "whoosh",
    air: 22,
    roll: 0,
  },
  football: {
    short: "Football",
    hint: "Pull back · let go on the centre",
    sfx: "whoosh",
    air: 16,
    roll: 1.2,
  },
  soccer: {
    short: "Soccer",
    hint: "Swipe up through it · further is harder, a curve bends it",
    sfx: "kick",
    air: 3,
    roll: 6,
    rolls3d: true,
  },
  bow: {
    short: "Bow",
    hint: "Pull back · let go before it wobbles",
    sfx: "twang",
    air: 0,
    roll: 0,
  },
  javelin: {
    short: "Javelin",
    hint: "Hold to run · let go before the line",
    sfx: "whoosh",
    air: 0,
    roll: 0,
  },
  cornhole: {
    short: "Bag",
    hint: "Swipe up to toss",
    sfx: "whoosh",
    air: 3.2,
    roll: 0,
  },
  croquet: {
    short: "Mallet",
    hint: "Hold to swing back · let go to strike",
    sfx: "tap",
    air: 0,
    roll: 10,
    rolls3d: true,
  },
  lacrosse: {
    short: "Lacrosse",
    hint: "Pull back · let go on the centre",
    sfx: "whoosh",
    air: 8,
    roll: 12,
    rolls3d: true,
  },
  boomerang: {
    short: "Boomerang",
    hint: "Swipe up · it curves round",
    sfx: "whoosh",
    air: 26,
    roll: 0,
  },
  puck: {
    short: "Puck",
    hint: "Hold to wind up · over half: slap shot",
    sfx: "strike",
    air: 4,
    roll: 2,
  },
  plane: {
    short: "Plane",
    hint: "Swipe up · it rides the wind",
    sfx: "whoosh",
    air: 0,
    roll: 0,
  },
  wedge: {
    short: "Wedge",
    hint: "Pull back, then swipe up · it stops dead",
    sfx: "strike",
    air: 12,
    roll: 14,
    rolls3d: true,
  },
  aeroring: {
    short: "Aero",
    hint: "Swipe up · curve it to bend",
    sfx: "whoosh",
    air: 22,
    roll: 0,
  },
  flyer: {
    short: "Frisbee",
    hint: "Swipe up · curve it to bend a lot",
    sfx: "whoosh",
    air: 18,
    roll: 0,
  },
  vortex: {
    short: "Vortex",
    hint: "Pull back · let go on the centre",
    sfx: "whoosh",
    air: 16,
    roll: 1.2,
  },
  volleyball: {
    short: "Volley",
    hint: "Tap to toss, then bump, set, spike on the beat",
    sfx: "kick",
    air: 4,
    roll: 6,
    rolls3d: true,
  },
  fieldgoal: {
    short: "Kick",
    hint: "Tap to stop the marker on green, then swipe up",
    sfx: "kick",
    air: 13,
    roll: 0,
  },
};

/** Balls hit out of the hand, not off the ground: they wait on screen, not at our feet. */
const inHand = (item: ItemId) =>
  ["toss", "kick", "rally", "run", "bow"].includes(SPECS[item].control);

export const EVENT_SFX: Partial<Record<EventKind, Sfx>> = {
  canopy: "leaves",
  trunk: "post",
  stick: "thunk",
  land: "land",
  bounce: "land",
  sand: "sand",
  splash: "splash",
  cup: "cup",
  pin: "clink",
  lip: "tap",
  flag: "leaves",
};

/** Things that fly flat and spin like a plate. */
export const FLAT: ReadonlySet<ItemId> = new Set([
  "frisbee",
  "aeroring",
  "flyer",
  "puck",
  "boomerang",
]);
/**
 * The most turn shown, radians a second. Real spin (a golf ball turns 40 times
 * a second) is a blur, or worse, looks still or backwards from frame to frame.
 */
export const MOST_SPIN = 15;

type Phase = "intro" | "aim" | "play" | "reel" | "done";

/** A shot being shown: how it has turned, and which of its sounds have played. */
export interface Showing {
  res: ShotResult;
  item: ItemId;
  rolled: number;
  played: number;
  /** A flat thing's spin now, radians a second: it winds down along the ground. */
  whirl: number;
  /** Turn so far, and where it was last frame (it turns as it moves, not after). */
  spin: number;
  /** A ball's 3D turn, for markings that roll the way it moves. */
  orient: Mat3;
  last: { el: number; x: number; y: number; v: number } | null;
}

/** From the first sound at or after `el` seconds in. */
export const showing = (res: ShotResult, item: ItemId, el = 0): Showing => {
  const next = res.events.findIndex((e) => e.t >= el);
  return {
    res,
    item,
    rolled: 0,
    played: next < 0 ? res.events.length : next,
    whirl: MOST_SPIN,
    spin: 0,
    orient: IDENTITY,
    last: null,
  };
};

interface Ctl {
  stage: "idle" | "back" | "down" | "up" | "drag" | "pan";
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
  /** Volleyball: how far off the beat each touch was, and how high the last one met the ball. */
  offs: number[];
  met: number;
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
  offs: [],
  met: 0,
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

/** A round to watch, with the player's own beside it. */
export interface Race {
  name: string;
  shots: Take[];
  rival: Take[] | null;
  /** It's the player's own round: shown as it was, not as a ghost. */
  own: boolean;
}

export interface PuttyPlayProps {
  hole: GolfHole;
  save: RoundSave;
  onSave: (s: RoundSave) => void;
  /** Called once the hole is over and its moment has played. */
  onFinished?: () => void;
  /** Fly over the hole first. */
  intro?: boolean;
  /** Shown over the flyover, e.g. "Putty #12". */
  title?: string;
  /** The day played ("YYYY-MM-DD"), for its holiday dressing. */
  date?: string;
  /** A finished round that can be watched once this one is over. */
  race?: Race | null;
  /** Counts requests from outside to watch it. */
  watch?: number;
  /** Once the hole is over: how it went, and the way on to the next. */
  next?: { score: string; line: string; label: string; go: () => void } | null;
}

/**
 * The height of what's played on at a point, for the flyover: the ground, or
 * on islands and roofs the nearest deck's top where the point is over the
 * drop (so the camera glides along the decks, not down to the floor).
 */
export function playZ(h: GolfHole, x: number, y: number): number {
  const z = groundZ(h, x, y);
  if (!h.decks || z > (h.floor ?? -40) + 10) return z;
  let best = z;
  let near = Number.POSITIVE_INFINITY;
  for (const d of h.decks) {
    if (!d.play) continue;
    const dist = Math.hypot(d.x - x, d.y - y);
    if (dist < near) {
      near = dist;
      best = d.z;
    }
  }
  return best;
}

/** The flyover takes a little longer over a long hole. */
/** Wind speed for people: whole miles per hour. */
const mph = (ms: number) => Math.round(ms * 2.237);

const introTime = (h: GolfHole) => Math.min(6.2, 4.2 + h.length / 280);
/** Flyover progress: speeds up gently, glides at an even pace, eases to a stop. */
function glide(u: number): number {
  const a = 0.22;
  const b = 0.3;
  const v = 1 / (1 - a / 2 - b / 2);
  if (u < a) return (v * u * u) / (2 * a);
  if (u > 1 - b) return 1 - (v * (1 - u) ** 2) / (2 * b);
  return v * (u - a / 2);
}
/** Presses above this fraction of the view's height turn the aim instead of playing. */
const PAN_ZONE = 0.34;
const PLAY_RATE = 1.35;
/** How long after a swing a click anywhere on the page is ignored. */
const QUIET_MS = 500;

export function PuttyPlay({
  hole,
  save,
  onSave,
  onFinished,
  intro = true,
  title,
  date,
  race = null,
  watch = 0,
  next = null,
}: PuttyPlayProps) {
  const holiday = useMemo(() => holidayFor(date), [date]);
  /** Whether a field goal kick's marker has been stopped. */
  const [steady, setSteady] = useState(false);
  const fresh = save.strokes === 0 && !save.done;
  const [phase, setPhase] = useState<Phase>(() =>
    save.done ? "done" : intro && fresh ? "intro" : "aim",
  );
  const [item, setItem] = useState<ItemId | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  /** The card after each shot: what went how far, and where it ended up. */
  const [toast, setToast] = useState<{
    id: number;
    item: ItemId;
    title: string;
    line: string;
    cheer: string | null;
  } | null>(null);
  const toastTimer = useRef(0);
  const [showMap, setShowMap] = useState(false);
  const mapOpen = useRef(false);
  mapOpen.current = showMap;
  const [muted, setMuted] = useState(() => safeStore.get("putty:muted") === "1");
  const [busy, setBusy] = useState(false);
  /** The item's control is in use (hides its hint). */
  const [engaged, setEngaged] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** The 3D course: made for this hole when it opens, on a canvas of its own under the controls. */
  const sceneRef = useRef<HTMLDivElement>(null);
  const courseRef = useRef<Course | null>(null);
  const [scene, setScene] = useState<"loading" | "ready" | "no-webgl2" | "failed">("loading");
  /** Counts fresh starts: after the browser drops the graphics, or a failed set-up is tried again. */
  const [attempt, setAttempt] = useState(0);
  const barRef = useRef<HTMLProgressElement>(null);
  const reduced = useMemo(() => reducedMotion(), []);
  const mapRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const audio = useMemo(() => new PuttyAudio(), []);
  const size = useRef({ w: 360, h: 640, dpr: 1 });

  const saveRef = useRef(save);
  saveRef.current = save;
  const distRef = useRef<HTMLElement>(null);
  const lieRef = useRef<HTMLSpanElement>(null);
  /** The wind arrow: turned every frame with the view, so it points the way the wind blows on screen. */
  const windRef = useRef<SVGSVGElement>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  /**
   * Default aim from a spot: the pin when the item can get there, else the
   * middle of the fairway as far along as the item goes, so a short club
   * isn't pointed across the corner of a dogleg into the trees.
   */
  const toPin = (p: Vec2, it: ItemId | null = itemRef.current) => {
    const d = Math.hypot(hole.pin.x - p.x, hole.pin.y - p.y);
    const range = it ? Math.max(10, reach(it, lieAt(hole, p.x, p.y), hole)) : 220;
    if (d <= (it ? range * 1.1 : 250)) return Math.atan2(hole.pin.y - p.y, hole.pin.x - p.x);
    const ahead = pointAlong(hole, Math.min(hole.length, alongLine(hole, p.x, p.y).s + range)).p;
    return Math.atan2(ahead.y - p.y, ahead.x - p.x);
  };
  const itemRef = useRef(item);
  itemRef.current = item;
  const live = useRef({
    start: performance.now() / 1000,
    cam: { x: 0, y: -7, z: 2, yaw: Math.PI / 2, pitch: 0.06 } as Camera,
    yawTarget: toPin(save.spot),
    yawNudge: 0,
    /** A field goal kick's marker once it's stopped, and the aim it was stopped at: both kept till it's kicked. */
    kick: null as null | { at: number; yaw: number },
    camPlaced: false,
    /** Where the shot is played from, on screen (the ground there), this frame. */
    spotPx: null as null | { x: number; y: number },
    introOn: false,
    lastT: 0,
    shot: null as
      | null
      | (Showing & {
          sw: Swing;
          /** Shot time played so far. */
          el: number;
          /** Playback speed now, and what it's easing towards (a tap hurries it). */
          rate: number;
          want: number;
        }),
    /** The highlight reel, while it plays. */
    reel: null as null | {
      clips: Clip[];
      k: number;
      el: number;
      held: number;
      show: Showing;
      then?: () => void;
    },
    /** A round being watched shot by shot: the one followed, and the player's own beside it. */
    race: null as null | {
      k: number;
      /** Seconds into this shot; it waits a moment (below 0) before it goes. */
      el: number;
      lead: Showing;
      rival: Showing | null;
      /** The rival has no more shots: it lies where it ended. */
      over: boolean;
      /** Start the view behind the item rather than gliding there. */
      cut: boolean;
    },
    /** The flagstick knocked: when, and how far its top went. */
    knock: null as null | { t0: number; x: number; y: number },
    /** How the last ball played was turned when it stopped, so it lies as it came to rest. */
    restOrient: IDENTITY as Mat3,
    restSpin: 0,
    /** Where the ball lies in the cup, off its middle. */
    restAt: undefined as [number, number] | undefined,
    pose: null as ItemPose | null,
    ctl: idleCtl(),
    confetti: [] as Confetti[],
    /** Splashes and sand puffs where the item came down. */
    fx: [] as {
      x: number;
      y: number;
      z: number;
      t0: number;
      kind: "splash" | "sand" | "turf";
      /** How hard it came down, 0 … 1. */
      power: number;
      /** Which way it was travelling. */
      dir: number;
    }[],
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
    L.kick = null;
    setSteady(false);
  }, [save.spot, hole]);

  // Picking an item re-aims for how far it goes (keeping any turn the player gave it).
  // biome-ignore lint/correctness/useExhaustiveDependencies: toPin reads the hole
  useEffect(() => {
    if (item) live.current.yawTarget = toPin(saveRef.current.spot, item);
  }, [item]);

  // Set the course up. The 3D code itself is only fetched here, when a hole is opened.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` starts it again
  useEffect(() => {
    const stop = new AbortController();
    setScene("loading");
    import("./scene/renderer.js")
      .then((m) =>
        m.createCourse(hole, {
          holiday,
          signal: stop.signal,
          onStep: (share) => {
            if (barRef.current) barRef.current.value = share;
          },
          onLost: () => setAttempt((n) => n + 1),
        }),
      )
      .then((made) => {
        if (stop.signal.aborted) return made.dispose();
        courseRef.current = made;
        sceneRef.current?.replaceChildren(made.canvas);
        // The flyover starts now, not while the course was still being laid.
        if (!live.current.introOn) live.current.start = performance.now() / 1000;
        setScene("ready");
      })
      .catch((e: Error) => {
        if (stop.signal.aborted) return;
        console.error("Putty: the course could not be drawn", e);
        setScene(e.message === "no-webgl2" ? "no-webgl2" : "failed");
      });
    return () => {
      stop.abort();
      courseRef.current?.dispose();
      courseRef.current = null;
    };
  }, [hole, holiday, attempt]);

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

  /** Confetti: a little for a birdie, lots for an eagle, gold from both sides for a hole in one. */
  const celebrate = useCallback((tier: 1 | 2 | 3) => {
    if (reducedMotion()) return;
    const L = live.current;
    const { w, h } = size.current;
    const colors =
      tier === 3
        ? ["#facc15", "#fde68a", "#f59e0b", "#ffffff", "#fbbf24"]
        : ["#f43f5e", "#f59e0b", "#22c55e", "#3b82f6", "#a855f7", "#ffffff"];
    const burst = (x: number, n: number, lean: number) => {
      for (let i = 0; i < n; i++)
        L.confetti.push({
          x: x + (Math.random() - 0.5) * w * 0.2,
          y: h * 0.45,
          vx: (Math.random() - 0.5) * 520 + lean,
          vy: -260 - Math.random() * 520,
          c: colors[i % colors.length],
          r: 3 + Math.random() * 4,
          a: Math.random() * Math.PI,
        });
    };
    if (tier === 3) {
      burst(w * 0.15, 140, 260);
      burst(w * 0.85, 140, -260);
      window.setTimeout(() => burst(w / 2, 120, 0), 450);
    } else burst(w / 2, tier === 2 ? 160 : 70, 0);
  }, []);

  /** The shot that finished the hole, for its replay (kept only while the page is open). */
  const lastShot = useRef<{ res: ShotResult; item: ItemId; big: boolean } | null>(null);
  const [canReplay, setCanReplay] = useState(false);
  /** The angle on show in the highlight reel. */
  const [angle, setAngle] = useState("");
  const endTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(endTimer.current), []);
  const startReel = useCallback(
    (then?: () => void) => {
      const shot = lastShot.current;
      const clips = shot && courseRef.current ? planReel(hole, shot.res, shot.big) : [];
      if (!shot || !clips.length) return then?.();
      const L = live.current;
      L.confetti = [];
      L.reel = {
        clips,
        k: 0,
        el: clips[0].from,
        held: 0,
        show: showing(shot.res, shot.item, clips[0].from),
        then,
      };
      setBanner(null);
      setCaption("");
      setAngle(clips[0].name);
      setPhase("reel");
    },
    [hole],
  );
  const endReel = useCallback(() => {
    const L = live.current;
    const then = L.reel?.then;
    L.reel = null;
    L.race = null;
    L.camPlaced = false;
    setPhase("done");
    then?.();
  }, []);

  /** Watch a round (`race`): shot by shot, the player's own alongside. */
  const [caption, setCaption] = useState("");
  const raceRef = useRef(race);
  raceRef.current = race;
  /** Sets up shot `k`; false when the round is over. */
  const raceShot = useCallback((k: number): boolean => {
    const R = raceRef.current;
    const L = live.current;
    const take = R?.shots[k];
    if (!R || !take) return false;
    const own = R.rival?.[k];
    const from = take.res.frames[0];
    L.race = {
      k,
      el: -0.8,
      lead: showing(take.res, take.item),
      rival: own ? showing(own.res, own.item) : (L.race?.rival ?? null),
      over: !own,
      cut: !L.race || Math.hypot(L.cam.x - from.x, L.cam.y - from.y) > 25,
    };
    setCaption(`${R.name} · shot ${k + 1} of ${R.shots.length} · ${SPECS[take.item].name}`);
    return true;
  }, []);
  const startRace = useCallback(() => {
    if (!courseRef.current || !raceRef.current) return;
    window.clearTimeout(endTimer.current);
    const L = live.current;
    L.confetti = [];
    L.reel = null;
    L.race = null;
    setBanner(null);
    setShowMap(false);
    if (raceShot(0)) setPhase("reel");
  }, [raceShot]);
  // The scorecard's button asks for it from outside.
  const watched = useRef(watch);
  useEffect(() => {
    if (scene !== "ready" || watch === watched.current) return;
    watched.current = watch;
    startRace();
  }, [watch, scene, startRace]);

  /** After a shot has played: score it and set up the next one. */
  const settle = useCallback(
    (res: ShotResult, used: ItemId, sw?: Swing) => {
      const s = saveRef.current;
      const bag = s.bag.filter((b) => b !== used);
      const cup = !!res.cup && cupCounts(hole);
      const log = [
        ...s.log,
        {
          item: used,
          from: s.spot,
          to: res.stop,
          outcome: res.outcome,
          ...(cup && { cup }),
          ...(sw && { swing: sw }),
          path: thinPath(res, hole),
        },
      ];
      setItem(null);
      setBusy(false);
      if (res.outcome === "holed") {
        const strokes = holedStrokes(s.strokes, cup);
        const d = strokes - hole.par;
        const ace = log.length === 1;
        const how = cup ? (s.strokes > 0 ? "In the cup! −1" : "In the cup!") : null;
        setBanner(
          [scoreName(strokes, hole.par, true, log.length), how].filter(Boolean).join(" · "),
        );
        if (ace || d <= -2) {
          audio.play("ace");
          celebrate(ace ? 3 : 2);
          buzz([30, 60, 30, 60, 80]);
        } else if (d < 0) {
          audio.play("cheer");
          celebrate(1);
          buzz([20, 40, 40]);
        } else buzz(25);
        const next = { ...s, strokes, bag, log, spot: res.stop, done: true, holed: true };
        onSave(next);
        // Nothing left open over the end of the hole.
        setShowMap(false);
        setToast(null);
        setPhase("done");
        const big = ace || d <= -2;
        lastShot.current = { res, item: used, big };
        setCanReplay(true);
        // Under par: the shot again, from a few angles, before the scorecard.
        endTimer.current = window.setTimeout(() => {
          if ((ace || d < 0) && !reducedMotion()) startReel(() => onFinished?.());
          else onFinished?.();
        }, 1800);
        return;
      }
      const penalty = res.outcome === "water" || res.outcome === "oob";
      const strokes = Math.min(maxStrokes(hole.par), s.strokes + 1 + (penalty ? 1 : 0));
      const spot = penalty ? s.spot : res.end;
      if (strokes >= maxStrokes(hole.par) || bag.length === 0) {
        const why = bag.length === 0 ? "Out of items" : `Picked up at ${maxStrokes(hole.par)}`;
        setBanner(
          penalty
            ? `${res.outcome === "oob" ? "Out of bounds!" : LIQUIDS[hole.liquid].banner.replace(/ \+1 stroke$/, "")} ${why}`
            : why,
        );
        const next = {
          ...s,
          strokes: maxStrokes(hole.par),
          bag,
          log,
          spot,
          done: true,
          holed: false,
        };
        onSave(next);
        // Nothing left open over the end of the hole.
        setShowMap(false);
        setToast(null);
        setPhase("done");
        window.setTimeout(() => onFinished?.(), 1500);
        return;
      }
      onSave({ ...s, strokes, bag, log, spot });
      if (!penalty) {
        const flown = Math.hypot(res.end.x - s.spot.x, res.end.y - s.spot.y);
        const left = Math.hypot(hole.pin.x - res.end.x, hole.pin.y - res.end.y);
        const lie = lieAt(hole, res.end.x, res.end.y);
        const where =
          lie === "green"
            ? "On the green"
            : lie === "fringe"
              ? "Just off the green"
              : lieName(hole, lie);
        const toGo = left < 5 ? `${left.toFixed(1)} m to the pin` : `${Math.round(left)} m to go`;
        const cheer = res.events.some((e) => e.kind === "pin" && e.knock)
          ? "Off the flagstick!"
          : res.events.some((e) => e.kind === "flag")
            ? "Into the flag!"
            : res.events.some((e) => e.kind === "stick")
              ? "Stuck in a tree!"
              : res.events.some((e) => e.kind === "trunk" || e.kind === "canopy")
                ? "Off the tree!"
                : left < 3
                  ? "So close!"
                  : flown > Math.max(50, reach(used, "fairway", hole) * 1.1)
                    ? "Huge!"
                    : lie === "sand" && !hole.oases
                      ? "In the bunker"
                      : null;
        window.clearTimeout(toastTimer.current);
        setToast({
          id: Date.now(),
          item: used,
          title: `${SPECS[used].name} · ${Math.round(flown)} m`,
          line: `${where} · ${toGo}`,
          cheer,
        });
        toastTimer.current = window.setTimeout(() => setToast(null), 2600);
      }
      if (penalty) {
        setBanner(res.outcome === "oob" ? "Out of bounds! +1 stroke" : LIQUIDS[hole.liquid].banner);
        buzz(60);
        window.setTimeout(() => setBanner(null), 1800);
      } else setBanner(null);
      setPhase("aim");
    },
    [audio, celebrate, hole, onFinished, onSave, startReel],
  );

  const shoot = (used: ItemId, p: Played) => {
    const L = live.current;
    const S = saveRef.current;
    // (A kick off centre goes wide of where it would have gone, near the pin too.)
    const wide = used === "fieldgoal" ? p.aimOff : 0;
    const aim = L.yawTarget + L.yawNudge + p.aimOff - wide;
    const gesture = swing(aim, p.power, {
      curve: p.curve,
      loft: p.loft,
      spiral: p.spiral,
      bendsBack: p.bendsBack,
    });
    // Near the pin the gesture's strength means "how far towards the hole".
    const sw = naturalSwing(hole, S.spot, used, assistedSwing(hole, S.spot, used, gesture));
    sw.aim += wide;
    L.kick = null;
    setSteady(false);
    const res = simulate(hole, S.spot, used, sw);
    audio.play(PLAY[used].sfx, Math.min(1, p.power));
    buzz(12);
    L.ctl = idleCtl();
    setEngaged(false);
    L.shot = {
      ...showing(res, used),
      sw,
      el: 0,
      rate: used === "croquet" ? 1 : PLAY_RATE,
      want: used === "croquet" ? 1 : PLAY_RATE,
    };
    setBanner(null);
    setToast(null);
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
    let loft = it === "soccer" ? SOCCER_LOFT : 0.5;
    let strong = false;
    const now = performance.now() / 1000;
    const ctl = SPECS[it].control;
    if ((ctl === "throw" || ctl === "bow") && c.stage === "drag") {
      const p = pullAim(c.x - c.x0, c.y - c.y0, h);
      if (!p) return null;
      power = p.power;
      off = p.aimOff;
      if (it === "bow" && c.heldFrom) off += bowSway(now - c.heldFrom, now);
      strong = true;
    } else if (ctl === "kick") {
      // Where the kick would come down if the swipe ended here.
      if (it === "fieldgoal" && L.kick) off = strike(L.kick.at).aimOff;
      const p =
        c.stage !== "drag"
          ? null
          : it === "fieldgoal"
            ? fieldGoalSwing(c.pts, kickBall().y, L.kick?.at ?? 0)
            : kickSwing(c.pts, kickBall(), h);
      if (p) {
        ({ power, loft } = p);
        off = p.aimOff;
        strong = true;
      }
    } else if (it === "javelin" && c.stage === "drag") {
      const u = runUp(now - c.t0);
      power = runPower(u);
      off = javelinSwing(Math.max(u, 0.07), c.x - c.x0, size.current.w)?.aimOff ?? 0;
      strong = u >= RUN.full && u <= 1;
    } else if (groundOnly(it)) return null;
    const a = L.yawTarget + L.yawNudge + off;
    // Near the pin: where a full gesture finishes (it's played to stop there).
    const near = approachFor(hole, S.spot, it, a, lie);
    if (near) {
      const d = targetFor(near, power);
      return {
        to: { x: S.spot.x + Math.cos(a) * d, y: S.spot.y + Math.sin(a) * d },
        r: Math.max(0.7, Math.min(2.4, d * 0.03)),
        strong: true,
      };
    }
    const d = carryFor(it, lie, { power, loft, spiral: 1 }, hole);
    return {
      to: { x: S.spot.x + Math.cos(a) * d, y: S.spot.y + Math.sin(a) * d },
      r: Math.max(1.2, d * 0.035),
      strong,
    };
  };

  /**
   * Where something that runs along the ground (croquet, the puck) would stop,
   * played over the course as it lies: rough or sand on the way stops it well
   * short of its reach. Worked out again only when the aim or power moves.
   */
  const ran = useRef({ key: "", to: { x: 0, y: 0 } as Vec2 });
  const runsTo = (it: ItemId, aim: number, power: number): Vec2 => {
    const { spot } = saveRef.current;
    const a = Math.round(aim * 200) / 200;
    const p = Math.max(0.02, Math.round(power * 40) / 40);
    const key = `${it} ${a} ${p} ${spot.x} ${spot.y}`;
    if (ran.current.key !== key)
      ran.current = {
        key,
        to: simulate(hole, spot, it, swing(a, p), { record: false, dt: 1 / 120 }).stop,
      };
    return ran.current.to;
  };
  /** The way a putt near the pin will roll, slopes and all. Worked out again only when the aim or power moves. */
  const putt = useRef({ key: "", at: 0, on: "", path: [] as Vec2[] });
  const putts = (it: ItemId, aim: number, power: number): Vec2[] => {
    const { spot } = saveRef.current;
    const a = Math.round(aim * 500) / 500;
    const p = Math.round(power * 40) / 40;
    const key = `${it} ${a} ${p} ${spot.x} ${spot.y}`;
    // (While it's being turned, a few times a second is plenty, and keeps a phone smooth.)
    const now = performance.now();
    const on = `${it} ${spot.x} ${spot.y}`;
    const was = putt.current;
    if (was.key !== key && (was.on !== on || now - was.at > 60))
      putt.current = { key, at: now, on, path: puttPath(hole, spot, it, a, p) };
    return putt.current.path;
  };
  /** How hard a swing being wound up would hit now; full before it starts. */
  const wound = (it: ItemId) => {
    const c = live.current.ctl;
    return SPECS[it].control === "pendulum" && c.stage === "drag"
      ? malletPower(malletBack(performance.now() / 1000 - c.t0))
      : 1;
  };

  /**
   * A line along the ground for things that only roll or slide (croquet, the
   * puck), as far as the shot would run: a full one, or the swing so far.
   */
  const guide = () => {
    const it = itemRef.current;
    if (!it || !groundOnly(it) || phaseRef.current !== "aim") return null;
    const L = live.current;
    const S = saveRef.current;
    const c = L.ctl;
    const lie = lieAt(hole, S.spot.x, S.spot.y);
    const swung = SPECS[it].control === "pendulum";
    const back = swung && c.stage === "drag" ? malletBack(performance.now() / 1000 - c.t0) : 0;
    const p = swung && c.stage === "drag" ? croquetSwing(back, c.x - c.x0, size.current.w) : null;
    const angle = L.yawTarget + L.yawNudge + (p?.aimOff ?? 0);
    // Near the pin it shows where the putt will stop: at the hole for a full swing.
    const near = approachFor(hole, S.spot, it, angle, lie);
    const strength = p ? malletPower(back) : 1;
    const stop = near ? null : runsTo(it, angle, strength);
    return {
      from: S.spot,
      angle,
      // On the green the line bends the way the putt will.
      ...(near && cupCounts(hole) && { path: putts(it, angle, strength) }),
      length: near
        ? Math.max(0.3, targetFor(near, p ? malletPower(back) : 1))
        : Math.max(1.5, stop ? Math.hypot(stop.x - S.spot.x, stop.y - S.spot.y) : 0),
    };
  };

  /** The field goal's diamond: a marker sweeps it till it's stopped, green in the middle, red at the points. */
  const drawDiamond = (ctx: CanvasRenderingContext2D, y: number, now: number) => {
    const stopped = live.current.kick;
    const n = stopped ? stopped.at : kickMarker(now);
    const x = size.current.w / 2;
    const [half, tall] = [112, 40];
    const shape = (grow: number) => {
      ctx.beginPath();
      ctx.moveTo(x - half - grow * 1.8, y);
      ctx.lineTo(x, y - tall - grow);
      ctx.lineTo(x + half + grow * 1.8, y);
      ctx.lineTo(x, y + tall + grow);
      ctx.closePath();
    };
    ctx.save();
    ctx.lineJoin = "round";
    ctx.fillStyle = "rgba(15,23,42,0.78)";
    shape(6);
    ctx.fill();
    ctx.save();
    shape(0);
    ctx.clip();
    for (const [to, color] of [
      [1, "#ef4444"],
      [FIELD_GOAL.yellow, "#facc15"],
      [FIELD_GOAL.green, "#22c55e"],
    ] as const) {
      ctx.fillStyle = color;
      ctx.fillRect(x - half * to, y - tall, half * 2 * to, tall * 2);
    }
    ctx.restore();
    // The marker, a little taller than the diamond is there.
    const mx = x + n * half;
    const reach = tall * (1 - Math.abs(n)) + 9;
    ctx.lineCap = "round";
    for (const [color, wide] of [
      ["#0f172a", 8],
      ["#fff", 4],
    ] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = wide;
      ctx.beginPath();
      ctx.moveTo(mx, y - reach);
      ctx.lineTo(mx, y + reach);
      ctx.stroke();
    }
    if (stopped) {
      const which = strikeOf(n);
      const side = n > 0 ? "right" : "left";
      const says =
        which === "green" ? "Dead straight" : which === "yellow" ? `A bit ${side}` : `Way ${side}`;
      ctx.font = "800 14px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const wide = ctx.measureText(says).width + 22;
      ctx.fillStyle = "rgba(15,23,42,0.78)";
      ctx.beginPath();
      ctx.roundRect(x - wide / 2, y - tall - 42, wide, 26, 13);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.fillText(says, x, y - tall - 28.5);
    }
    ctx.restore();
  };

  /** The selected item's own little game, drawn over the bottom of the view. */
  const drawControl = (ctx: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const it = itemRef.current;
    if (!it || phaseRef.current !== "aim") return;
    const c = live.current.ctl;
    ctx.save();
    const spec = SPECS[it];
    // The item waiting at our feet on screen (its ground point), for the
    // bow, stick, mallet and club to be drawn round it.
    const spot = live.current.spotPx ?? { x: w / 2, y: h - 120 };
    if (it === "bow") {
      const p = c.stage === "drag" ? pullAim(c.x - c.x0, c.y - c.y0, h) : null;
      drawHeldBow(ctx, spot.x, spot.y, p?.power ?? 0, Math.min(180, w * 0.46));
    } else if (isGolf(it)) {
      // Pulled back down the screen, the club comes back with it.
      const p0 = c.pts[0];
      const back =
        c.stage === "drag" && p0 ? Math.max(0, Math.min(1, (c.y - p0.y) / (h * 0.3))) : 0;
      drawAddressedDriver(
        ctx,
        spot.x,
        spot.y - heldRadius("driver") * 2.2,
        heldRadius("driver"),
        back,
        it === "wedge",
      );
    }
    if (spec.control === "toss") {
      const bx = w * 0.5;
      const top = h * 0.3;
      const hand = h - 60;
      const r = tossR(it);
      const ball =
        it === "baseball" ? drawBaseball : it === "tennis" ? drawTennisBall : drawSoftball;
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
        ball(ctx, bx, by, r, s * 5);
      } else {
        ball(ctx, bx, hand, r, 0.4);
      }
    } else if (spec.control === "rally") {
      const bx = w * 0.5;
      const top = h * 0.3;
      const hand = h - 74;
      const r = tossR(it);
      const yAt = (z: number) => hand - (hand - top) * z;
      const n = c.offs.length;
      const s = c.stage === "up" ? now - c.t0 : 0;
      const by = c.stage === "up" ? yAt(rallyHeight(n, s, c.met)) : hand;
      if (c.stage === "up") {
        // Where the next touch meets it: a ring that closes on the beat.
        const meet = yAt(MEET[n] ?? 0);
        const u = Math.min(1, s / RALLY.beat);
        const on = Math.abs(s - RALLY.beat) <= RALLY.good;
        ctx.strokeStyle = "rgba(255,255,255,0.55)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(bx, meet, r + 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = on ? "#4ade80" : "#fde047";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(bx, meet, r + 4 + (1 - u) * 62, 0, Math.PI * 2);
        ctx.stroke();
      }
      drawVolleyball(ctx, bx, by, r, s * 4 + n);
      // The three touches, and how each went.
      const step = Math.min(92, w * 0.24);
      ctx.font = "800 13px system-ui, sans-serif";
      ctx.textAlign = "center";
      TOUCHES.forEach((name, k) => {
        const x = bx + (k - 1) * step;
        const y = h - 18;
        const went = k < n ? touchName(c.offs[k]) : null;
        const next = c.stage === "up" && k === n;
        ctx.fillStyle = next ? "rgba(250,204,21,0.95)" : "rgba(15,23,42,0.72)";
        ctx.beginPath();
        ctx.roundRect(x - step / 2 + 3, y - 13, step - 6, 24, 12);
        ctx.fill();
        ctx.fillStyle = next
          ? "#0f172a"
          : went === "Perfect"
            ? "#4ade80"
            : went === "Good"
              ? "#bef264"
              : went
                ? "#fca5a5"
                : "#fff";
        ctx.fillText(went ?? name, x, y + 4);
      });
    } else if (spec.control === "kick") {
      const b = kickBall();
      const r = heldRadius(spec.id);
      // Its shadow on the grass, then the ball, sitting where it always sat.
      const y = b.y + b.r - r;
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      ctx.beginPath();
      ctx.ellipse(b.x + 4, y + r * 0.92, r * 0.95, r * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();
      // A football stands on its point on a tee, laces round to one side.
      if (spec.id === "fieldgoal") {
        drawDiamond(ctx, b.y - r - 66, now);
        drawKickingTee(ctx, b.x, y + r, r);
        drawFootball3d(ctx, b.x, y, r, [0.06, 1, 0.12], [1, 0, -1.3]);
      } else drawSoccerBall(ctx, b.x, y, r, 0.3);
    } else if (spec.control === "throw" && c.stage === "drag") {
      const n = spiralNeedle(now - c.t0);
      const cx = w / 2;
      const cy = h - 40;
      ctx.fillStyle = "rgba(15,23,42,0.55)";
      ctx.beginPath();
      ctx.roundRect(cx - 110, cy - 16, 220, 32, 16);
      ctx.fill();
      ctx.fillStyle = "rgba(34,197,94,0.85)";
      ctx.fillRect(cx - 96 * TIGHT, cy - 8, 192 * TIGHT, 16);
      ctx.fillStyle = "#fff";
      ctx.fillRect(cx + n * 96 - 2, cy - 12, 4, 24);
      if (spirals(spec.id)) {
        ctx.font = "700 11px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("Spiral", cx, cy - 20);
      }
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
    } else if (spec.control === "pendulum" && spec.id === "puck") {
      // A hockey stick drawn back for a slapshot: the higher, the harder.
      const back = c.stage === "drag" ? malletBack(now - c.t0) : 0;
      const L = 120;
      // Leaning at rest with its blade flat behind the puck at our feet. Wound
      // up, it comes back toward us (down the screen, nearer so larger) and
      // lifts a little, away from the line the puck will take.
      const pr = heldRadius("puck");
      const px0 = spot.x + Math.sin(0.45) * L + 46 - (13 - pr);
      const py0 = spot.y - pr * 0.2 - Math.cos(0.45) * L - 10;
      const near = 1 + back * 0.35;
      const px = px0 + back * 18;
      const py = py0 + back * 80;
      ctx.save();
      ctx.translate(px, py);
      ctx.scale(near, near);
      drawHockeyStick(ctx, 0, 0, 0.45 + back * 0.3, L, 8);
      ctx.restore();
      if (c.stage === "drag") {
        const pw = malletPower(back);
        ctx.font = "800 13px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillStyle = "#fff";
        ctx.fillText(`${Math.round(pw * 100)}%`, px, py - 12);
        if (pw > SLAP_FROM) {
          ctx.font = "900 15px system-ui, sans-serif";
          ctx.fillStyle = "#fde047";
          ctx.fillText("Slap shot!", px - 20, py - 30);
        }
      }
    } else if (spec.control === "pendulum") {
      const back = c.stage === "drag" ? malletBack(now - c.t0) : 0;
      // Hanging with its head just behind the ball at our feet. Drawn back it
      // swings toward us: its head comes down the screen and nearer (larger),
      // away from the ball and the line it will take.
      const br = heldRadius("croquet");
      const L = 120;
      const px = spot.x + br + 27;
      const py = spot.y - br * 0.9 - L;
      const near = 1 + back * 0.3;
      drawMallet(ctx, px, py, px, py + L + back * 80, 48 * near, 22 * near, 0);
      if (c.stage === "drag") {
        ctx.font = "800 13px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillStyle = "#fff";
        ctx.fillText(`${Math.round(malletPower(back) * 100)}%`, px, py - 12);
      }
    }
    if (spec.control === "run") {
      // The run-up: a track filling toward the foul line, the sweet spot just before it.
      const u = c.stage === "drag" ? runUp(now - c.t0) : 0;
      const cx = w / 2;
      const cy = h - 44;
      const W = Math.min(260, w - 60);
      const x0 = cx - W / 2;
      ctx.fillStyle = "rgba(15,23,42,0.6)";
      ctx.beginPath();
      ctx.roundRect(x0 - 10, cy - 16, W + 20, 32, 16);
      ctx.fill();
      const line = x0 + W / RUN.over;
      ctx.fillStyle = "rgba(34,197,94,0.35)";
      ctx.fillRect(
        x0 + (W * RUN.full) / RUN.over,
        cy - 8,
        line - x0 - (W * RUN.full) / RUN.over,
        16,
      );
      const fillW = (Math.min(u, RUN.over) / RUN.over) * W;
      const g = ctx.createLinearGradient(x0, 0, x0 + W, 0);
      g.addColorStop(0, "#38bdf8");
      g.addColorStop(0.7, "#22c55e");
      g.addColorStop(0.85, "#facc15");
      g.addColorStop(1, "#ef4444");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.roundRect(x0, cy - 5, Math.max(6, fillW), 10, 5);
      ctx.fill();
      // The foul line.
      ctx.fillStyle = "#fff";
      ctx.fillRect(line - 1.5, cy - 13, 3, 26);
      ctx.font = "800 10px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("LINE", line, cy - 20);
      // The javelin itself, carried along the run.
      drawJavelin(ctx, x0 + fillW - 22, cy - 1, x0 + fillW + 18, cy - 9, 2.2);
    }
    // Swipes leave a trail.
    if (
      (spec.control === "disc" ||
        spec.control === "swipe" ||
        spec.control === "kick" ||
        spec.control === "golf") &&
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

  /** Rings and droplets for a splash; a puff for sand. */
  const drawFx = (ctx: CanvasRenderingContext2D, P: Projector, now: number) => {
    const L = live.current;
    L.fx = L.fx.filter((f) => now - f.t0 < 1.4);
    const lava = hole.liquid === "lava";
    for (const f of L.fx) {
      const u = (now - f.t0) / 1.4;
      ctx.save();
      if (f.kind === "splash") {
        for (const k of [0, 0.25]) {
          const v = u - k;
          if (v <= 0) continue;
          const pts: [number, number, number][] = [];
          for (let a = 0; a <= 24; a++) {
            const t = (a / 24) * Math.PI * 2;
            pts.push([f.x + Math.cos(t) * v * 3.2, f.y + Math.sin(t) * v * 3.2, f.z + 0.01]);
          }
          ctx.strokeStyle = `rgba(${lava ? "255,170,60" : "255,255,255"},${(0.85 * (1 - v)).toFixed(3)})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          let started = false;
          for (const q of pts) {
            const s = P.project(q);
            if (!s) continue;
            if (started) ctx.lineTo(s[0], s[1]);
            else ctx.moveTo(s[0], s[1]);
            started = true;
          }
          ctx.stroke();
        }
        // Droplets thrown up and falling back.
        ctx.fillStyle = `rgba(${lava ? "255,120,40" : "235,248,255"},${(1 - u).toFixed(3)})`;
        for (let k = 0; k < 10; k++) {
          const a = k * 2.4;
          const t = u * 1.4;
          const r = 0.6 + (k % 3) * 0.35;
          const zz = f.z + Math.max(0, (3.2 + (k % 4)) * t - 4.9 * t * t);
          const s = P.project([f.x + Math.cos(a) * r * t * 2, f.y + Math.sin(a) * r * t * 2, zz]);
          if (!s) continue;
          ctx.beginPath();
          ctx.arc(s[0], s[1], Math.max(1.2, (P.view.focal / s[2]) * 0.05), 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (f.kind === "turf") {
        // Bits of grass and earth kicked up forward, and a little dust.
        const t = u * 1.4;
        const n = 5 + Math.round(f.power * 7);
        for (let k = 0; k < n; k++) {
          const a = f.dir + (((k * 0.618) % 1) - 0.5) * 1.6;
          const sp = (1.2 + (k % 3) * 0.7) * (0.5 + f.power);
          const zz = f.z + Math.max(0, (1.6 + (k % 4) * 0.5) * (0.5 + f.power) * t - 4.9 * t * t);
          const s = P.project([f.x + Math.cos(a) * sp * t, f.y + Math.sin(a) * sp * t, zz]);
          if (!s) continue;
          const r = Math.max(1, (P.view.focal / s[2]) * 0.035);
          ctx.fillStyle = k % 3 === 0 ? "rgba(110,82,52,0.9)" : "rgba(64,120,48,0.9)";
          ctx.globalAlpha = Math.max(0, 1 - u * 1.2);
          ctx.fillRect(s[0] - r, s[1] - r * 0.6, r * 2, r * 1.2);
        }
        const s = P.project([f.x, f.y, f.z + 0.1 + u * 0.3]);
        if (s) {
          const r = Math.max(2, (P.view.focal / s[2]) * (0.12 + u * 0.45) * (0.5 + f.power));
          ctx.globalAlpha = 1;
          ctx.fillStyle = `rgba(214,200,160,${(0.28 * (1 - u)).toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(s[0], s[1], r, r * 0.5, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        const s = P.project([f.x, f.y, f.z + 0.2 + u * 0.4]);
        if (s) {
          const r = Math.max(4, (P.view.focal / s[2]) * (0.4 + u * 1.2));
          ctx.fillStyle = `rgba(233,213,160,${(0.6 * (1 - u)).toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(s[0], s[1], r, r * 0.55, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  };

  const kickBall = () => {
    const { w, h } = size.current;
    // Kicked within 36 px of its middle (its reach, as before); drawn true to size.
    return { x: w / 2, y: h - 80, r: 36 };
  };

  /** A shot `el` seconds in: plays what's newly heard, and turns the item as it moves. `trail`: seconds of its tracer. */
  const show = (sh: Showing, el: number, nowS: number, trail?: number): ItemPose => {
    const L = live.current;
    const { res } = sh;
    while (sh.played < res.events.length && res.events[sh.played].t <= el) {
      const ev = res.events[sh.played++];
      const sfx =
        ev.kind === "splash" && hole.liquid !== "water"
          ? hole.liquid === "lava"
            ? "sizzle"
            : "whoosh"
          : EVENT_SFX[ev.kind];
      if (ev.knock) L.knock = { t0: nowS, x: ev.knock[0], y: ev.knock[1] };
      if (sfx) audio.play(sfx, Math.min(1, ev.speed / 12));
      if (ev.kind === "trunk" || ev.kind === "stick") buzz(14);
      // A light tap as it comes down from a proper flight.
      else if (ev.kind === "land" && ev.speed > 8) buzz(8);
      const at = frameAt(res, ev.t);
      const turf =
        (ev.kind === "land" || ev.kind === "bounce") &&
        ev.speed > 2.5 &&
        lieAt(hole, at.x, at.y) !== "green";
      // (A fall off an edge makes no splash.)
      const splash = ev.kind === "splash" && LIQUIDS[hole.liquid].wet;
      if (splash || ev.kind === "sand" || turf) {
        L.fx.push({
          x: at.x,
          y: at.y,
          z: groundZ(hole, at.x, at.y),
          t0: nowS,
          kind: turf ? "turf" : (ev.kind as "splash" | "sand"),
          power: Math.min(1, ev.speed / 18),
          dir: at.h,
        });
      }
    }
    const f = frameAt(res, Math.min(el, res.duration));
    const f0 = frameAt(res, Math.max(0, Math.min(el, res.duration) - 0.05));
    const dist = Math.hypot(f.x - f0.x, f.y - f0.y);
    // Turning: as it was struck or thrown while in the air, rolling with
    // the distance on the ground, and still once it stops.
    if (sh.last) {
      const air = f.z - groundZ(hole, f.x, f.y) > 0.15;
      const moved = Math.hypot(f.x - sh.last.x, f.y - sh.last.y);
      const dEl = Math.max(0, Math.min(el, res.duration) - sh.last.el);
      const w = f.w ? Math.hypot(...f.w) : 0;
      if (FLAT.has(sh.item)) {
        // Along the ground the grass takes the spin off, and it stops when it does.
        if (!air) sh.whirl = Math.min(sh.whirl * Math.exp(-1.6 * dEl), dist * 20 * 2.5);
        sh.spin += dEl * sh.whirl * (f.w && f.w[2] < 0 ? -1 : 1);
      } else sh.spin += air ? dEl * PLAY[sh.item].air : moved * PLAY[sh.item].roll;
      if (PLAY[sh.item].rolls3d)
        sh.orient = !air
          ? rollOn(sh.orient, hole, sh.last.x, sh.last.y, f.x, f.y, PLAY[sh.item].roll)
          : f.w && w > 0.01
            ? rotate(sh.orient, [f.w[0] / w, f.w[1] / w, f.w[2] / w], Math.min(w, MOST_SPIN) * dEl)
            : spinInAir(
                sh.orient,
                f.x - sh.last.x,
                f.y - sh.last.y,
                dEl * Math.min(MOST_SPIN, PLAY[sh.item].air),
              );
      if (!air) sh.rolled += dEl;
    }
    sh.last = { el: Math.min(el, res.duration), x: f.x, y: f.y, v: dist * 20 };
    return {
      item: sh.item,
      x: f.x,
      y: f.y,
      z: f.z,
      h: f.h,
      pitch: Math.atan2(f.z - f0.z, Math.max(1e-3, dist)),
      // (Two and a half swings a second, wider the looser it is.)
      ...(res.wobble && { wobble: [0.12 + 0.4 * res.wobble, el * 16] as [number, number] }),
      spin: sh.spin,
      orient: sh.orient,
      n: f.n,
      stuck: res.pose.stuck && el >= res.duration,
      tracer: tracerOf(hole, res, Math.min(el, res.duration), trail),
    };
  };

  // The render loop.
  // biome-ignore lint/correctness/useExhaustiveDependencies: refs carry the live state
  useEffect(() => {
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const cv = canvasRef.current;
      const ctx = cv?.getContext("2d");
      const course = courseRef.current;
      if (!cv || !ctx || !course) return;
      const L = live.current;
      const { w, h, dpr } = size.current;
      const nowS = performance.now() / 1000;
      const S = saveRef.current;
      const ph = phaseRef.current;
      const it = itemRef.current;
      const dt = Math.min(0.1, L.lastT ? nowS - L.lastT : 1 / 60);
      L.lastT = nowS;
      // With the map open over a still view, leave the last frame up rather
      // than drawing the whole course again underneath it.
      if (mapOpen.current && !L.shot && ph === "aim") return;
      /** Smoothing toward a target at `rate` per second, whatever the frame rate. */
      const ease = (rate: number) => 1 - Math.exp(-rate * dt);

      // Mini-game timeouts.
      const c = L.ctl;
      if (ph === "aim" && it) {
        if (SPECS[it].control === "toss" && c.stage === "up" && nowS - c.t0 > TOSS.time * 1.15) {
          L.ctl = idleCtl();
          setEngaged(false);
          setBanner("Too late · toss again");
          window.setTimeout(() => setBanner(null), 1100);
        }
        // The volleyball came down with nobody there.
        if (
          SPECS[it].control === "rally" &&
          c.stage === "up" &&
          nowS - c.t0 > RALLY.beat + RALLY.window
        )
          dropped();
        // Run too far past the line and the javelin goes anyway: a foul.
        if (SPECS[it].control === "run" && c.stage === "drag" && runUp(nowS - c.t0) > RUN.over) {
          const res = javelinSwing(runUp(nowS - c.t0), c.x - c.x0, w);
          if (res) {
            foul();
            shoot(it, res);
          }
        }
      }

      let pose: ItemPose | null = null;
      /** The player's own item, beside the one being watched. */
      let beside: ItemPose | null = null;
      if (L.shot) {
        const { res } = L.shot;
        // One steady speed all the way, so nothing seems to speed up by itself.
        // Only a ball creeping up to the cup is slowed a touch, for the suspense
        // (not when the player has tapped to hurry it along).
        const lastAt = L.shot.last;
        L.shot.rate += (L.shot.want - L.shot.rate) * ease(5);
        let slow = 1;
        if (lastAt && L.shot.rolled > 0 && lastAt.el < res.duration && L.shot.want <= PLAY_RATE) {
          const close = 1 - Math.hypot(lastAt.x - hole.pin.x, lastAt.y - hole.pin.y) / 2.5;
          const gentle = 1 - lastAt.v / 4;
          slow = 1 - 0.4 * Math.min(1, Math.max(0, close) * 2) * Math.max(0, gentle);
        }
        L.shot.el += dt * L.shot.rate * slow;
        const el = L.shot.el;
        pose = show(L.shot, el, nowS);
        if (el >= res.duration + 0.5) {
          const { item: used, sw } = L.shot;
          L.restOrient = L.shot.orient;
          L.restSpin = L.shot.spin;
          const end = res.cup && res.frames[res.frames.length - 1];
          L.restAt = end ? [end.x - hole.pin.x, end.y - hole.pin.y] : undefined;
          L.shot = null;
          settle(res, used, sw);
        }
      } else if (L.reel) {
        const R = L.reel;
        const clip = R.clips[R.k];
        if (R.el < clip.to) R.el = Math.min(clip.to, R.el + dt * clip.rate(R.el));
        else R.held += dt;
        pose = show(R.show, R.el, nowS, 2.4);
        if (R.held >= clip.hold) {
          const next = R.clips[R.k + 1];
          if (next) {
            R.k++;
            R.el = next.from;
            R.held = 0;
            R.show = showing(R.show.res, R.show.item, next.from);
            L.knock = null;
            setAngle(next.name);
          } else endReel();
        }
      } else if (L.race) {
        const R = L.race;
        const { res } = R.lead;
        const whole = R.k + 1 === raceRef.current?.shots.length;
        // Long ones go by a little quicker.
        const rate = R.lead.item === "croquet" ? 1 : Math.max(PLAY_RATE, res.duration / 9);
        R.el += dt * (R.el < 0 || R.el > res.duration ? 1 : rate);
        pose = show(R.lead, Math.max(0, R.el), nowS);
        const own = R.rival;
        if (own) beside = show(own, R.over ? own.res.duration : Math.max(0, R.el), nowS);
        // Until both have stopped, but never long after the one being watched.
        const until = Math.max(
          res.duration + (whole ? 2.4 : 1.1),
          own && !R.over ? Math.min(own.res.duration + 0.6, res.duration + 3) : 0,
        );
        if (R.el >= until && !raceShot(R.k + 1)) endReel();
      } else if (it && !inHand(it)) {
        pose = {
          item: it,
          x: S.spot.x,
          y: S.spot.y,
          z: groundZ(hole, S.spot.x, S.spot.y) + (isGolf(it) ? 0.04 : 0),
          h: L.yawTarget + L.yawNudge,
          pitch: 0,
          spin: 0,
          stuck: false,
          held: !sticks(it),
        };
      } else if (!S.done && S.log.length && !it) {
        // Nothing picked yet: the last item lies where it stopped, marking the spot.
        const last = S.log[S.log.length - 1];
        pose = {
          item: last.item,
          x: S.spot.x,
          y: S.spot.y,
          z: groundZ(hole, S.spot.x, S.spot.y),
          h: L.yawTarget + L.yawNudge,
          pitch: 0,
          spin: L.restSpin,
          orient: L.restOrient,
          stuck: sticks(last.item),
        };
      } else if (S.done && S.log.length) {
        const last = S.log[S.log.length - 1];
        // In the cup it lies at the bottom, beside the stick where it came to rest.
        const on = Math.atan2(last.to.y - last.from.y, last.to.x - last.from.x);
        const off = last.cup ? cupRadius(hole) - seated(TRUE_SIZE[last.item]) : 0;
        const [dx, dy] = (last.cup && L.restAt) || [Math.cos(on) * off, Math.sin(on) * off];
        pose = {
          item: last.item,
          x: last.to.x + dx,
          y: last.to.y + dy,
          z: groundZ(hole, last.to.x, last.to.y) - (last.cup ? CUP_DEPTH : 0),
          h: 0,
          pitch: 0,
          spin: L.restSpin,
          orient: L.restOrient,
          stuck: sticks(last.item),
        };
      }
      L.pose = pose;

      // Distance to the pin and the lie, following the item while it's played.
      const at = pose && L.shot ? pose : S.spot;
      const dPin = Math.hypot(hole.pin.x - at.x, hole.pin.y - at.y);
      const distText = `${dPin < 5 ? dPin.toFixed(1) : Math.round(dPin)} m`;
      const lieText =
        pose && L.shot
          ? pose.z - groundZ(hole, pose.x, pose.y) > 0.15
            ? "In the air"
            : lieName(hole, lieAt(hole, pose.x, pose.y))
          : lieName(hole, lieAt(hole, S.spot.x, S.spot.y));
      if (distRef.current && distRef.current.textContent !== distText)
        distRef.current.textContent = distText;
      if (lieRef.current && lieRef.current.textContent !== lieText)
        lieRef.current.textContent = lieText;

      // Camera.
      const cam = L.cam;
      if (ph === "intro") {
        // A flyover: a steady glide from behind the tee down the hole,
        // settling behind the green looking at the flag. Height follows the
        // lie of the land broadly, not every bump, and the view turns gently.
        const T = introTime(hole);
        const u = Math.min(1, Math.max(0, (nowS - L.start) / T));
        const e = glide(u);
        const s = Math.min(hole.length - 30, -50 + (hole.length + 5) * e);
        const { a } = pointAlong(hole, s);
        // The hole's line has corners at its doglegs: follow a rounded version
        // of it (an average along it) so the camera never swings or kinks.
        const along = (ss: number) => {
          let x = 0;
          let y = 0;
          for (const k of [-28, -14, 0, 14, 28]) {
            const q = pointAlong(hole, Math.max(-80, Math.min(hole.length, ss + k))).p;
            x += q.x;
            y += q.y;
          }
          return { x: x / 5, y: y / 5 };
        };
        const landAt = (ss: number) => {
          let z = 0;
          for (const k of [-40, -20, 0, 20, 40]) {
            const q = pointAlong(hole, Math.max(-40, Math.min(hole.length, ss + k))).p;
            z += playZ(hole, q.x, q.y);
          }
          return z / 5;
        };
        const lookS = Math.min(hole.length, s + 95);
        const ahead = along(lookS);
        const from = along(s - 12);
        const wantZ = landAt(s) + 26 - 6 * e;
        const wantYaw = Math.atan2(ahead.y - cam.y, ahead.x - cam.x) || a;
        const wantPitch = Math.atan2(
          wantZ - landAt(lookS),
          Math.hypot(ahead.x - cam.x, ahead.y - cam.y),
        );
        const first = !L.introOn;
        L.introOn = true;
        cam.x = first ? from.x : cam.x + (from.x - cam.x) * ease(7);
        cam.y = first ? from.y : cam.y + (from.y - cam.y) * ease(7);
        cam.z = first ? wantZ : cam.z + (wantZ - cam.z) * ease(3);
        const dy = Math.atan2(Math.sin(wantYaw - cam.yaw), Math.cos(wantYaw - cam.yaw));
        cam.yaw = first ? wantYaw : cam.yaw + dy * ease(2.5);
        cam.pitch = first ? wantPitch : cam.pitch + (wantPitch - cam.pitch) * ease(3);
        if (u >= 1 && nowS - L.start > T + 0.6) {
          L.camPlaced = false;
          setPhase("aim");
        }
      } else if (L.reel) {
        Object.assign(cam, L.reel.clips[L.reel.k].cam(L.reel.el));
      } else if (pose && (L.shot || L.race)) {
        const cut = L.race?.cut;
        if (L.race) L.race.cut = false;
        const ease = (rate: number) => (cut ? 1 : 1 - Math.exp(-rate * dt));
        // Chase the item: a little behind and above it, so it sits just below the
        // middle of the view with the ground it's heading for beyond.
        const close = pose.item === "croquet" || pose.item === "cornhole";
        const back = close ? 3.4 : 4.6;
        const up = close ? 1.3 : 1.9;
        const gz = groundZ(hole, pose.x, pose.y);
        let dy = pose.h - cam.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        cam.yaw += dy * ease(2.2);
        const tx = pose.x - Math.cos(cam.yaw) * back;
        const ty = pose.y - Math.sin(cam.yaw) * back;
        // Over a drop it stays up at the decks' level and watches the item fall away.
        const rim = hole.decks ? Math.min(...hole.decks.map((d) => d.z)) + up + 1 : gz;
        const tz = Math.max(groundZ(hole, tx, ty) + up, gz + up, pose.z + up * 0.6, rim);
        const k = ease(10);
        cam.x += (tx - cam.x) * k;
        cam.y += (ty - cam.y) * k;
        cam.z += (tz - cam.z) * ease(8);
        const want =
          Math.atan2(cam.z - pose.z, Math.max(2, Math.hypot(pose.x - cam.x, pose.y - cam.y))) -
          0.12;
        cam.pitch += (Math.max(-0.15, Math.min(0.36, want)) - cam.pitch) * ease(8);
      } else {
        // Behind the spot and above it, looking down the shot.
        const close = it === "croquet" || it === "cornhole";
        const pinD = Math.hypot(hole.pin.x - S.spot.x, hole.pin.y - S.spot.y);
        const near = close || pinD < 30;
        // High enough on a long shot to see over the first rise to where it lands.
        const back = near ? 3.4 : 12;
        const up = near ? 1.6 : 6.5;
        const yaw = L.yawTarget + L.yawNudge;
        let dy = yaw - cam.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        const k = L.camPlaced ? ease(6) : 1;
        cam.yaw += dy * (L.camPlaced ? ease(7) : 1);
        const gz = groundZ(hole, S.spot.x, S.spot.y);
        // Never in the ground behind the spot when it rises (a bank, a valley
        // side): come in closer, and failing that lift clear of it.
        const margin = near ? 1.1 : 2;
        let cx = S.spot.x;
        let cy = S.spot.y;
        let clear = gz;
        let dist = back;
        for (const f of [1, 0.75, 0.55, 0.4]) {
          dist = back * f;
          cx = S.spot.x - Math.cos(cam.yaw) * dist;
          cy = S.spot.y - Math.sin(cam.yaw) * dist;
          clear = Math.max(
            groundZ(hole, cx, cy),
            groundZ(hole, (cx + S.spot.x) / 2, (cy + S.spot.y) / 2),
          );
          if (clear + margin <= gz + up) break;
        }
        const camZ = Math.max(gz + up, clear + margin);
        cam.x += (cx - cam.x) * k;
        cam.y += (cy - cam.y) * k;
        cam.z += (camZ - cam.z) * k;
        // Look at a point down the shot: the pin if it's close, else well
        // ahead; tipped down enough to keep the spot itself in view.
        const ahead = Math.min(pinD, near ? 14 : 120);
        const look = ahead + dist;
        // At the ground there, so a hole running uphill isn't lost behind its own slope.
        const lx = S.spot.x + Math.cos(cam.yaw) * ahead;
        const ly = S.spot.y + Math.sin(cam.yaw) * ahead;
        const zLook = near ? gz : Math.min(camZ - 0.5, groundZ(hole, lx, ly));
        const want = Math.max(Math.atan2(camZ - zLook, look), Math.atan2(camZ - gz, dist) - 0.38);
        cam.pitch += (want - cam.pitch) * k;
        L.camPlaced = true;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const P = makeProjector(cam, { w, h, focal: h * 1.05, cx: w / 2, cy: h * 0.44 });
      if (L.knock) {
        // The flagstick springs back and forth, less each time.
        const u = nowS - L.knock.t0;
        const left = Math.exp(-2.6 * u);
        const sway = left * Math.cos(u * 21);
        const shake = Math.min(0.22, Math.hypot(L.knock.x, L.knock.y) * 1.4) * left;
        course.setPin(L.knock.x * sway, L.knock.y * sway, shake);
        if (u > 2.5) L.knock = null;
      } else course.setPin(0, 0, 0);
      const ghost = L.race && !raceRef.current?.own ? pose : null;
      const solid = ghost ? beside : pose;
      course.draw(P, solid, reduced ? 0 : nowS, ghost);
      drawAids(ctx, hole, P, {
        now: nowS,
        obj: solid,
        ghost: ghost && { pose: ghost, name: raceRef.current?.name ?? "" },
        spot: S.spot,
        aim: aimRing(),
        guide: guide(),
        holiday,
      });
      {
        const gz = groundZ(hole, S.spot.x, S.spot.y);
        const g = P.project([S.spot.x, S.spot.y, gz]);
        L.spotPx = g ? { x: g[0], y: g[1] } : null;
      }
      drawFx(ctx, P, nowS);
      if (windRef.current) {
        const turn = `rotate(${Math.round(180 - ((hole.wind.angle - cam.yaw) * 180) / Math.PI)}deg)`;
        if (windRef.current.style.transform !== turn) windRef.current.style.transform = turn;
      }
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
  }, [hole, settle, endReel, raceShot]);

  // The side map (always up, like a golf game's course strip) and the full
  // map when it is open. Each is drawn again only when something on it moved.
  const sideMap = phase !== "intro" && phase !== "reel";
  // biome-ignore lint/correctness/useExhaustiveDependencies: runsTo and wound read the hole and refs
  useEffect(() => {
    if (!sideMap && !showMap) return;
    let raf = 0;
    const drawn = new Map<HTMLCanvasElement, string>();
    const paint = (cv: HTMLCanvasElement | null, compact: boolean) => {
      const ctx = cv?.getContext("2d");
      if (!cv || !ctx) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      if (!w || !h) return;
      const S = saveRef.current;
      const L = live.current;
      const a = L.yawTarget + L.yawNudge;
      const it = itemRef.current;
      const at = L.pose ?? S.spot;
      const power = it && groundOnly(it) && !L.shot ? Math.round(wound(it) * 40) / 40 : 1;
      const key = `${w}x${h} ${a.toFixed(3)} ${it} ${power} ${at.x.toFixed(1)},${at.y.toFixed(1)} ${S.log.length}`;
      if (drawn.get(cv) === key) return;
      drawn.set(cv, key);
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const lie = lieAt(hole, S.spot.x, S.spot.y);
      const near = it ? approachFor(hole, S.spot, it, a, lie) : null;
      const d = near ? targetFor(near, power) : it ? reach(it, lie, hole) : 0;
      const full = { x: S.spot.x + Math.cos(a) * d, y: S.spot.y + Math.sin(a) * d };
      drawPlan(ctx, hole, w, h, {
        ball: L.pose ? { x: L.pose.x, y: L.pose.y } : S.spot,
        trail: S.log.map((l) => l.from),
        aim: it && !L.shot ? (!near && groundOnly(it) ? runsTo(it, a, power) : full) : null,
        compact,
      });
    };
    const draw = () => {
      raf = requestAnimationFrame(draw);
      paint(miniRef.current, true);
      paint(mapRef.current, false);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [sideMap, showMap, hole]);

  // ── input ───────────────────────────────────────────────────────────────

  // A swing often ends past the canvas (a drag up through the ball lets go
  // over the bar above it). The pointer is captured so the swing still ends
  // here, and for a moment after it any click, wherever it lands on the page,
  // is dropped so the release cannot press a button or follow a link.
  const quietUntil = useRef(0);
  const hush = () => {
    quietUntil.current = performance.now() + QUIET_MS;
  };
  useEffect(() => {
    const swallow = (e: MouseEvent) => {
      if (performance.now() >= quietUntil.current) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("click", swallow, true);
    window.addEventListener("auxclick", swallow, true);
    return () => {
      window.removeEventListener("click", swallow, true);
      window.removeEventListener("auxclick", swallow, true);
    };
  }, []);

  const local = (e: RPointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, t: performance.now() };
  };

  const onDown = (e: RPointerEvent<HTMLCanvasElement>) => {
    if (scene !== "ready") return;
    audio.unlock();
    // No text selection or focus change while dragging over the page.
    e.preventDefault();
    const L = live.current;
    if (phase === "intro") {
      L.start = performance.now() / 1000 - introTime(hole) - 1;
      return;
    }
    if (phase === "reel") {
      hush();
      endReel();
      return;
    }
    if (phase === "play") {
      // Hurry the shot along.
      const s = L.shot;
      if (s) s.want = Math.max(s.want, 4);
      return;
    }
    if (phase !== "aim") return;
    const p = local(e);
    const c = L.ctl;
    // A field goal kick: the first tap stops the marker, and the swipe comes after.
    if (item === "fieldgoal" && !L.kick && p.y >= size.current.h * PAN_ZONE) {
      L.kick = { at: kickMarker(p.t / 1000), yaw: L.yawNudge };
      setSteady(true);
      audio.play("tap", 0.8);
      buzz(strikeOf(L.kick.at) === "green" ? [12, 30, 12] : 10);
      return;
    }
    // Dragging the sky (or anywhere, before an item is picked) turns the aim.
    if (c.stage === "idle" && !aimSet() && (!item || p.y < size.current.h * PAN_ZONE)) {
      L.ctl = { ...idleCtl(), stage: "pan", x0: p.x, x: p.x, power: L.yawNudge };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    if (!item) return;
    setEngaged(true);
    const now = p.t / 1000;
    const ctl = SPECS[item].control;
    if (ctl === "toss") {
      e.currentTarget.setPointerCapture(e.pointerId);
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
        // A baseball is smaller: a smaller target, and less time to time it.
        const res = softballSwing(
          s - TOSS.ideal * TOSS.time,
          (p.y - by) / tossReach(item),
          item === "baseball" ? 0.65 : item === "tennis" ? 0.9 : 1,
        );
        if (!res) {
          L.ctl = idleCtl();
          setEngaged(false);
          setBanner("Missed! Toss again");
          window.setTimeout(() => setBanner(null), 1100);
          return;
        }
        hush();
        shoot(item, res);
      }
      return;
    }
    if (ctl === "rally") {
      e.currentTarget.setPointerCapture(e.pointerId);
      if (c.stage === "idle") {
        c.stage = "up";
        c.t0 = now;
        audio.play("whoosh", 0.2);
        return;
      }
      if (c.stage !== "up") return;
      const s = now - c.t0;
      // (A stray second tap straight after a touch is let go.)
      if (s < RALLY.beat * 0.4) return;
      const off = s - RALLY.beat;
      if (Math.abs(off) > RALLY.window) {
        dropped();
        return;
      }
      const offs = [...c.offs, off];
      if (offs.length < TOUCHES.length) {
        c.met = rallyHeight(c.offs.length, s, c.met);
        c.offs = offs;
        c.t0 = now;
        audio.play("tap", 0.5 + 0.25 * offs.length);
        buzz(8);
        return;
      }
      const res = rallySwing(offs);
      hush();
      if (res) {
        setTimeout(() => {
          setBanner(offs.every((o) => touchName(o) === "Perfect") ? "Perfect rally!" : null);
          window.setTimeout(() => setBanner((b) => (b === "Perfect rally!" ? null : b)), 1100);
        });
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
    if (c.stage === "pan") {
      const p = local(e);
      c.x = p.x;
      // A full screen's width turns about 50°; the view follows the finger.
      L.yawNudge = c.power + ((p.x - c.x0) / size.current.w) * 0.9;
      return;
    }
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
    if (c.stage !== "idle") hush();
    if (c.stage === "pan") {
      L.ctl = idleCtl();
      return;
    }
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
      case "golf":
        res = golfSwing(c.pts, h);
        miss = "Pull back, then swipe up";
        break;
      case "disc":
        res = discSwing(c.pts, h);
        miss = "Swipe up to throw";
        break;
      case "swipe":
        res = bagSwing(c.pts, h);
        miss = "Swipe up to toss";
        break;
      case "kick":
        res =
          item === "fieldgoal"
            ? fieldGoalSwing(c.pts, kickBall().y, L.kick?.at ?? 0)
            : kickSwing(c.pts, kickBall(), h);
        miss = item === "fieldgoal" ? "Now swipe up to kick" : "Swipe up through the ball";
        break;
      case "throw":
        res = throwSwing(dx, dy, spiralNeedle(now - c.t0), h);
        // A lacrosse ball let go off the needle's centre goes wide that way.
        if (res && item === "lacrosse") res.aimOff -= spiralNeedle(now - c.t0) * 0.09;
        miss = "Pull back, then let go";
        break;
      case "bow":
        res = bowSwing(dx, dy, c.heldFrom ? bowSway(now - c.heldFrom, now) : 0, h);
        miss = "Pull back to draw";
        break;
      case "pendulum":
        res = croquetSwing(malletBack(now - c.t0), dx, w);
        miss = "Hold a little longer";
        break;
      case "run": {
        const u = runUp(now - c.t0);
        res = javelinSwing(u, dx, w);
        miss = "Hold to run, then let go";
        if (res && u > 1) foul();
        break;
      }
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

  /** The volleyball fell: toss it again, no stroke lost. */
  const dropped = () => {
    const missed = `Missed the ${TOUCHES[live.current.ctl.offs.length].toLowerCase()}! Toss again`;
    cancel();
    setBanner(missed);
    window.setTimeout(() => setBanner((b) => (b === missed ? null : b)), 1100);
  };

  const foul = () => {
    setBanner("Foul! Over the line");
    buzz(40);
    window.setTimeout(() => setBanner((b) => (b === "Foul! Over the line" ? null : b)), 1400);
  };

  const cancel = () => {
    live.current.ctl = idleCtl();
    setEngaged(false);
  };
  /** The browser took the touch away: whatever it was doing is dropped. */
  const lost = () => {
    const { stage } = live.current.ctl;
    if (stage !== "drag" && stage !== "pan") return;
    hush();
    cancel();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (aimSet()) return;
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

  /** The aim can't be turned once a field goal kick's marker is stopped. */
  const aimSet = () => !!live.current.kick && itemRef.current === "fieldgoal";

  // Holding a turn button keeps turning.
  const turning = useRef(0);
  const turn = (dir: number) => {
    window.clearInterval(turning.current);
    if (!dir || aimSet()) return;
    live.current.yawNudge += dir * 0.02;
    turning.current = window.setInterval(() => {
      live.current.yawNudge += dir * 0.012;
    }, 40);
  };
  useEffect(() => () => window.clearInterval(turning.current), []);

  const lie = lieAt(hole, save.spot.x, save.spot.y);
  // Whether the item picked plays an approach from here (aimed at the pin).
  const approach =
    item && phase === "aim"
      ? approachFor(
          hole,
          save.spot,
          item,
          Math.atan2(hole.pin.y - save.spot.y, hole.pin.x - save.spot.x),
          lie,
        )
      : null;
  const aiming = phase === "aim" && !save.done;
  const pick = (id: ItemId) => {
    if (!aiming) return;
    // (A tossed ball comes down by itself first.) A swing or a turn still held
    // is dropped: its finger may have left without the page being told.
    if (live.current.ctl.stage === "up") return;
    cancel();
    audio.unlock();
    setToast(null);
    // Its marker stays where it was stopped, and so does the aim: no second goes.
    const { kick } = live.current;
    if (kick && id === "fieldgoal") live.current.yawNudge = kick.yaw;
    setItem((cur) => (cur === id ? null : id));
  };
  const yawShown = live.current.cam.yaw;

  return (
    <div className="pt-play">
      <div className="pt-stage" ref={wrapRef}>
        <div className="pt-scene" ref={sceneRef} aria-hidden="true" />
        <canvas
          ref={canvasRef}
          className="pt-canvas"
          onPointerDown={(e) => {
            if (!ambient) setAmbient(true);
            onDown(e);
          }}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={lost}
          onLostPointerCapture={lost}
          aria-label="Putty hole. Pick an item from the bag, then play it."
        />
        {phase !== "intro" && phase !== "reel" && (
          <div className="pt-info">
            {save.done ? (
              <b>{save.holed ? "In the hole" : "Picked up"}</b>
            ) : (
              <>
                {/* Written by the draw loop, so it counts down while the item flies. */}
                <b ref={distRef} /> to the pin · <span ref={lieRef} />
                {approach ? " · approach" : ""}
              </>
            )}
          </div>
        )}
        <div className="pt-tools">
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
        {aiming && !(steady && item === "fieldgoal") && (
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
        {hole.wind.speed > 0 && phase !== "intro" && phase !== "reel" && (
          <div className="pt-wind" aria-label={`Wind ${mph(hole.wind.speed)} miles per hour`}>
            <svg
              ref={windRef}
              viewBox="0 0 24 24"
              aria-hidden="true"
              style={{
                transform: `rotate(${Math.round(180 - ((hole.wind.angle - yawShown) * 180) / Math.PI)}deg)`,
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
            <span>{mph(hole.wind.speed)} mph</span>
          </div>
        )}
        {scene !== "ready" && (
          <div className="pt-cover">
            <b>{featureName(hole)}</b>
            <span>
              Par {hole.par} · {Math.round(hole.length)} m
            </span>
            {scene === "loading" ? (
              <progress
                ref={barRef}
                max={1}
                defaultValue={0}
                aria-label="Getting the course ready"
              />
            ) : scene === "no-webgl2" ? (
              <p role="alert">
                Putty needs 3D graphics (WebGL 2), which this browser has turned off or doesn't
                have. Try updating it, or play in another browser. Your round is saved.
              </p>
            ) : (
              <>
                <p role="alert">The course couldn't be drawn. Your round is saved.</p>
                <button type="button" onClick={() => setAttempt((n) => n + 1)}>
                  Try again
                </button>
              </>
            )}
          </div>
        )}
        {phase === "intro" && scene === "ready" && (
          <>
            <div className="pt-title-card">
              {(title || holiday) && (
                <span className="pt-title-kicker">
                  {[title, holiday?.greeting].filter(Boolean).join(" · ")}
                </span>
              )}
              <b>{featureName(hole)}</b>
              <span className="pt-title-par">
                Par {hole.par} · {Math.round(hole.length)} m
              </span>
              <span className="pt-title-look">
                {THEMES[hole.theme].name} · {WEATHER[hole.weather].name}
                {hole.wind.speed > 0 ? ` · wind ${mph(hole.wind.speed)} mph` : ""}
              </span>
              {holeRule(hole) && <span className="pt-title-rule">{holeRule(hole)}</span>}
              {FEATURES[hole.feature].inspiredBy && (
                <span className="pt-title-rule">
                  Signature hole · inspired by {FEATURES[hole.feature].inspiredBy}
                </span>
              )}
            </div>
            <div className="pt-hint pt-hint-skip">Tap to skip the flyover</div>
          </>
        )}
        {phase === "reel" && (
          <div className="pt-reel">
            <span className="pt-reel-tag">
              {caption ? (
                <>
                  <b className={race?.own ? "" : "pt-reel-ghost"}>
                    {race?.own ? "Replay" : "Ghost"}
                  </b>{" "}
                  {caption}
                </>
              ) : (
                <>
                  <b>Replay</b> {angle}
                </>
              )}
            </span>
            <span className="pt-reel-skip">Tap to skip</span>
          </div>
        )}
        {phase === "done" && (next || ((canReplay || race) && !banner)) && scene === "ready" && (
          <div className="pt-agains" data-next={!!next}>
            {next && (
              <>
                <p className="pt-next-score">
                  <b>{next.score}</b>
                  {next.line}
                </p>
                <button type="button" className="pt-again pt-next" onClick={next.go}>
                  {next.label}
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      d="M5 12h13m-6-6 6 6-6 6"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              </>
            )}
            {canReplay && (
              <button type="button" className="pt-again" onClick={() => startReel()}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M8 5v14l11-7Z" fill="currentColor" />
                </svg>
                Watch again
              </button>
            )}
            {race && (
              <button type="button" className="pt-again" onClick={startRace}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d="M5 21V11a7 7 0 0 1 14 0v10l-2.3-2-2.4 2-2.3-2-2.3 2-2.4-2Z"
                    fill="currentColor"
                  />
                  <circle cx="9.5" cy="11" r="1.4" fill="#fff" />
                  <circle cx="14.5" cy="11" r="1.4" fill="#fff" />
                </svg>
                {race.own ? "Watch my round" : `Race ${race.name}`}
              </button>
            )}
          </div>
        )}
        {aiming && !item && (
          <div className="pt-hint">
            {save.log.length
              ? "Pick your next item"
              : `${bagOf(hole).length} items, one shot each: pick one`}
          </div>
        )}
        {aiming && item && !engaged && !banner && (
          <div
            className="pt-hint pt-hint-low"
            key={item}
            // Beside the side map, not under it.
            style={
              sideMap && !showMap && miniRef.current?.parentElement
                ? { left: 18 + miniRef.current.parentElement.offsetWidth }
                : undefined
            }
          >
            {steady && item === "fieldgoal"
              ? "Now swipe up: to the middle goes furthest, to the top is a lob"
              : PLAY[item].hint}
            {!(steady && item === "fieldgoal") && (
              <span className="pt-hint-con">
                <b>Watch out:</b> {SPECS[item].con}
              </span>
            )}
            {approach && <span className="pt-hint-note">A full swing stops at the pin</span>}
          </div>
        )}
        {banner && !(next && phase === "done") && <div className="pt-banner">{banner}</div>}
        {toast && (
          <div className="pt-toast" key={toast.id}>
            <ItemIcon item={toast.item} size={30} />
            <div>
              <b>{toast.title}</b>
              <span>{toast.line}</span>
            </div>
            {toast.cheer && <em>{toast.cheer}</em>}
          </div>
        )}
        {sideMap && !showMap && (
          <button
            type="button"
            className="pt-minimap"
            onClick={() => setShowMap(true)}
            aria-label="Open the hole map"
          >
            <canvas ref={miniRef} />
          </button>
        )}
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
        {bagOf(hole).map((id) => {
          const left = save.bag.includes(id);
          const spec = SPECS[id];
          const order = save.log.findIndex((l) => l.item === id);
          const lost =
            order >= 0 &&
            (save.log[order].outcome === "water" || save.log[order].outcome === "oob");
          return (
            <button
              key={id}
              type="button"
              className={`pt-item${item === id ? " on" : ""}${left ? "" : " used"}`}
              disabled={!left || !aiming || busy}
              onClick={() => pick(id)}
              aria-pressed={item === id}
              aria-label={`${spec.name}${left ? "" : `, used for shot ${order + 1}`}`}
              title={`${spec.name}: ${spec.blurb}. ${spec.con}`}
            >
              <span className="pt-item-emoji">
                <ItemIcon item={id} size={30} />
              </span>
              <span className="pt-item-name">{PLAY[id].short}</span>
              {order >= 0 && (
                <span className={`pt-item-order${lost ? " lost" : ""}`} aria-hidden="true">
                  {order + 1}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
