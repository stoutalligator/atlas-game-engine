// Shots by real physics (holes with `kit` 3, from `PHYSICS_EPOCH`): every item
// has its true mass and size and leaves at a real speed, angle and spin. In the
// air it feels gravity, drag and the lift of its spin (or its wings) against
// air that moves with the wind, faster higher up. On the ground it bounces off
// the slope it meets, its spin gripping the turf, then rolls or skids. The
// flagstick is solid and the cup is a hole: a ball drops in, rattles the stick
// or lips out. Earlier holes play by the preset arcs in items.ts.

import { hashString, mulberry32 } from "../../core/rng.js";
import {
  CUP_DEPTH,
  CUP_RADIUS,
  type GolfHole,
  HOLE_RADIUS,
  type Lie,
  type Vec2,
  deckAt,
  groundAt,
  groundZ,
  lieAt,
  seated,
  solidAt,
  solidNormal,
  treeAt,
  treeShape,
  wayOff,
} from "./hole.js";
import {
  type EventKind,
  type Frame,
  type ItemId,
  MAX_POWER,
  type Outcome,
  SLAP_FROM,
  type ShotEvent,
  type ShotResult,
  type SimOptions,
  type Swing,
  cupCounts,
  cupRadius,
  flightScale,
  inIsleRock,
  isDisc,
  rollDecel,
  specOf,
  spirals,
  sticks,
  tumbles,
  wintry,
} from "./items.js";

type V3 = [number, number, number];
type Hole = Partial<Pick<GolfHole, "gravity" | "ice" | "murk" | "theme" | "weather" | "kit">>;

const G0 = 9.81;
const AIR = 1.2;
const DEG = Math.PI / 180;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

interface Body {
  kind: "ball" | "disc" | "shaft" | "glider" | "bag";
  /** Mass, kg; radius, m; the area it shows the air, m². */
  m: number;
  r: number;
  area: number;
  /** Drag coefficient. */
  cd: number;
  /** Full-power launch speed, m/s, and angle above level, degrees (no loft … full loft). */
  v: readonly [number, number];
  up: readonly [number, number];
  /** Backspin leaving, rad/s (no loft … full loft; negative is topspin), and sidespin at full curve. */
  back?: readonly [number, number];
  side?: number;
  /** Moment of inertia as a share of m r²: 2/5 solid, 2/3 hollow. */
  beta?: number;
  /** Liveliness off firm turf at a gentle drop, and how well it grips. */
  e?: number;
  mu?: number;
  /** How much of its hop is left once grass has soaked some of it up (all of it if not given). */
  hop?: number;
  /** Rolling slowed by the turf, as a share of a golf ball's. */
  drag?: Partial<Record<Lie, number>>;
}

const disc = (r: number) => Math.PI * r * r;
/** Big balls ride over grass that stops a small one. */
const BIG = { rough: 0.55, fringe: 0.85, fairway: 0.85, tee: 0.85, sand: 0.7 };
const MID = { rough: 0.8, fairway: 1.25, tee: 1.25 };
/** A small hard ball sinks into the fairway's grass a little. */
const SMALL = { fairway: 1.35, tee: 1.35, fringe: 1.2 };

export const BODIES: Record<ItemId, Body> = {
  driver: {
    kind: "ball",
    m: 0.0459,
    r: 0.0213,
    area: disc(0.0213),
    cd: 0.25,
    v: [72, 72],
    up: [12, 12],
    back: [270, 270],
    side: 95,
    beta: 0.4,
    e: 0.5,
    mu: 0.4,
    hop: 0.42,
    drag: SMALL,
  },
  softball: {
    kind: "ball",
    m: 0.188,
    r: 0.0485,
    area: disc(0.0485),
    cd: 0.38,
    v: [43, 43],
    up: [9, 52],
    back: [70, 190],
    side: 60,
    beta: 0.4,
    e: 0.36,
    mu: 0.45,
    drag: MID,
  },
  baseball: {
    kind: "ball",
    m: 0.145,
    r: 0.0366,
    area: disc(0.0366),
    cd: 0.34,
    v: [47, 47],
    up: [8, 52],
    back: [70, 210],
    side: 90,
    beta: 0.4,
    e: 0.44,
    mu: 0.42,
    drag: SMALL,
  },
  tennis: {
    kind: "ball",
    m: 0.058,
    r: 0.0335,
    area: disc(0.0335),
    cd: 0.53,
    v: [56, 49],
    up: [13, 21],
    back: [-160, 200],
    side: 130,
    beta: 0.62,
    e: 0.72,
    mu: 0.55,
    drag: SMALL,
  },
  soccer: {
    kind: "ball",
    m: 0.43,
    r: 0.11,
    area: disc(0.11),
    cd: 0.22,
    v: [27, 28],
    up: [3, 36],
    back: [0, 35],
    side: 48,
    beta: 0.66,
    e: 0.62,
    mu: 0.5,
    drag: BIG,
  },
  football: {
    kind: "ball",
    m: 0.41,
    r: 0.085,
    area: disc(0.085),
    cd: 0.13,
    v: [27.5, 27.5],
    up: [38, 38],
    beta: 0.5,
    e: 0.55,
    mu: 0.6,
    drag: { ...BIG, fairway: 1.6, tee: 1.6, green: 2, fringe: 1.6 },
  },
  lacrosse: {
    kind: "ball",
    m: 0.145,
    r: 0.0318,
    area: disc(0.0318),
    cd: 0.38,
    v: [42, 42],
    up: [21, 21],
    back: [60, 60],
    beta: 0.4,
    e: 0.62,
    mu: 0.55,
    hop: 0.6,
    drag: SMALL,
  },
  bow: {
    kind: "shaft",
    m: 0.026,
    r: 0.003,
    area: 3.2e-5,
    cd: 2,
    v: [59, 59],
    up: [13.5, 13.5],
  },
  javelin: {
    kind: "shaft",
    m: 0.8,
    r: 0.013,
    area: 0.0012,
    cd: 1.2,
    v: [34, 34],
    up: [40, 40],
  },
  cornhole: {
    kind: "bag",
    m: 0.45,
    r: 0.08,
    area: 0.0232,
    cd: 0.8,
    v: [11.4, 11.4],
    up: [42, 42],
  },
  croquet: {
    kind: "ball",
    m: 0.454,
    r: 0.046,
    area: disc(0.046),
    cd: 0.45,
    v: [0, 0],
    up: [0, 0],
    beta: 0.4,
    e: 0.35,
    mu: 0.4,
  },
  puck: {
    kind: "disc",
    m: 0.165,
    r: 0.038,
    area: 0.0022,
    cd: 0.6,
    v: [13, 43],
    up: [6, 12],
    e: 0.25,
    mu: 0.3,
  },
  // A disc golf driver: smaller, flatter and sharper than one for playing catch.
  frisbee: { kind: "disc", m: 0.175, r: 0.106, area: 0.0353, cd: 0.03, v: [42, 42], up: [8, 8] },
  boomerang: { kind: "disc", m: 0.16, r: 0.2, area: 0.043, cd: 0.045, v: [32, 32], up: [8, 8] },
  // The same ball as the driver's, hit softly up with a lot of backspin.
  wedge: {
    kind: "ball",
    m: 0.0459,
    r: 0.0213,
    area: disc(0.0213),
    cd: 0.3,
    v: [25, 25],
    up: [42, 42],
    back: [620, 620],
    side: 60,
    beta: 0.4,
    e: 0.4,
    mu: 0.5,
    hop: 0.42,
    drag: SMALL,
  },
  // A thin open ring: flies just as the disc golf driver did.
  aeroring: { kind: "disc", m: 0.175, r: 0.106, area: 0.0353, cd: 0.03, v: [42, 42], up: [8, 8] },
  // One for playing catch: wide, light and draggy, so it floats.
  flyer: { kind: "disc", m: 0.175, r: 0.136, area: 0.058, cd: 0.06, v: [37, 37], up: [10, 10] },
  // Foam with a finned tail that keeps it nose first.
  vortex: {
    kind: "ball",
    m: 0.135,
    r: 0.045,
    area: disc(0.045),
    cd: 0.09,
    v: [53, 53],
    up: [24, 24],
    beta: 0.5,
    e: 0.4,
    mu: 0.6,
    drag: { ...BIG, fairway: 3.4, tee: 3.4, green: 3, fringe: 3 },
  },
  // A football tumbling end over end: far more in the way of the air than a spiral.
  fieldgoal: {
    kind: "ball",
    m: 0.41,
    r: 0.085,
    area: disc(0.085) * 1.25,
    cd: 0.36,
    v: [30, 30],
    // A dinky kick skims off low, a hard one (half way) goes furthest, and a lob goes nearly straight up.
    up: [16, 66],
    side: 40,
    beta: 0.5,
    e: 0.5,
    mu: 0.6,
    hop: 0.7,
    drag: { ...BIG, fairway: 1.8, tee: 1.8, green: 2, fringe: 1.8 },
  },
  volleyball: {
    kind: "ball",
    m: 0.27,
    r: 0.105,
    area: disc(0.105),
    cd: 0.22,
    v: [51, 51],
    up: [10, 42],
    back: [-20, 20],
    side: 40,
    beta: 0.66,
    e: 0.5,
    mu: 0.6,
    hop: 0.55,
    drag: { rough: 1.2, fringe: 2.8, fairway: 3.2, tee: 3.2, green: 2, sand: 1 },
  },
  plane: { kind: "glider", m: 0.01, r: 0.12, area: 0.03, cd: 0, v: [26, 26], up: [12, 12] },
};

/** Items that go in the cup: balls (and the puck) narrower than it. The rest can only finish in the ring. */
export const fitsCup = (item: ItemId): boolean => {
  const B = BODIES[item];
  return (
    B.r < CUP_RADIUS && (item === "puck" || (B.kind === "ball" && !spirals(item) && !tumbles(item)))
  );
};

/**
 * The wind at a height, as a share of what's given for the hole: that is its
 * gusts, about half as strong again as the steady wind ten metres up, and
 * near the ground it's slower still.
 */
export const windAt = (z: number) =>
  0.66 * Math.min(1.2, Math.log(Math.max(0, z) / 0.05 + 1) / Math.log(10 / 0.05 + 1));

/** Lift of a spinning ball, from how fast its surface moves against the air. */
const magnus = (s: number) => (s > 1e-4 ? 1 / (2.32 + 0.4 / s) : 0);

/** Launch speed for a gesture's strength: distance goes up about evenly with it. */
const speedShare = (p: number) => p ** 0.56;

interface Flight {
  p: V3;
  v: V3;
  /** Spin, rad/s, as a vector. */
  w: V3;
  /** A disc's or plane's upward side. */
  n: V3;
  bank: number;
}

interface Launch {
  body: Body;
  aim: number;
  /** How far round a flat thing is banked. */
  bank: number;
  /** The nose above level, radians. */
  nose: number;
  /** A football's wobble, 0 tight … 1. */
  wobble: number;
  /** Air (and gravity) against Earth's: both thinner by the same share make a shot go that much further. */
  thin: number;
  wind: { x: number; y: number };
}

/** The acceleration on something in the air, and its attitude. */
function accel(L: Launch, f: Flight, v: V3, z: number, out: V3): void {
  const { body: B } = L;
  const k = windAt(z);
  const ux = v[0] - L.wind.x * k;
  const uy = v[1] - L.wind.y * k;
  const uz = v[2];
  const u = Math.hypot(ux, uy, uz) || 1e-9;
  const q = (0.5 * AIR * L.thin * B.area) / B.m;
  out[0] = 0;
  out[1] = 0;
  out[2] = -G0 * L.thin;
  if (B.kind === "glider") {
    // Trimmed to glide: its wings carry its weight at 11 m/s, a little more or less as it speeds up or slows.
    const lift = G0 * L.thin * Math.min(1.12, (u / 11) ** 2);
    const h = Math.hypot(ux, uy) || 1e-9;
    const dragged = 0.085 * lift + G0 * L.thin * 0.16 * (u / 11) ** 2;
    out[0] +=
      (-dragged * ux) / u - ((lift * uz) / u) * (ux / h) + (uy / h) * lift * Math.sin(f.bank);
    out[1] +=
      (-dragged * uy) / u - ((lift * uz) / u) * (uy / h) - (ux / h) * lift * Math.sin(f.bank);
    out[2] += (-dragged * uz) / u + (lift * h * Math.cos(f.bank)) / u;
    return;
  }
  if (B.kind === "disc" && B.r > 0.1) {
    const across = (ux * f.n[0] + uy * f.n[1] + uz * f.n[2]) / u;
    const a = -Math.asin(clamp(across, -1, 1));
    const cl = clamp(0.05 + 1.05 * a, -0.6, 1);
    const cd = B.cd + 1.3 * (a + 0.05) ** 2;
    const lx = f.n[0] - (ux / u) * across;
    const ly = f.n[1] - (uy / u) * across;
    const lz = f.n[2] - (uz / u) * across;
    const l = Math.hypot(lx, ly, lz) || 1;
    const qq = q * u * u;
    out[0] += qq * ((cl * lx) / l - (cd * ux) / u);
    out[1] += qq * ((cl * ly) / l - (cd * uy) / u);
    out[2] += qq * ((cl * lz) / l - (cd * uz) / u);
    return;
  }
  const cd = B.cd * (1 + (B.r < 0.06 ? 5 : 3.4) * L.wobble);
  out[0] -= q * cd * u * ux;
  out[1] -= q * cd * u * uy;
  out[2] -= q * cd * u * uz;
  const w = Math.hypot(f.w[0], f.w[1], f.w[2]);
  if (w > 1 && B.kind === "ball") {
    // Across the flight, by the spin.
    const mx = f.w[1] * uz - f.w[2] * uy;
    const my = f.w[2] * ux - f.w[0] * uz;
    const mz = f.w[0] * uy - f.w[1] * ux;
    const across = Math.hypot(mx, my, mz) / u;
    const g = (q * magnus((B.r * across) / u) * u) / (across || 1);
    out[0] += g * mx;
    out[1] += g * my;
    out[2] += g * mz;
  }
}

const A: V3 = [0, 0, 0];
/** One step through the air (midpoint rule). */
function fly(L: Launch, f: Flight, dt: number): void {
  accel(L, f, f.v, f.p[2] - L0, A);
  const mid: V3 = [f.v[0] + (A[0] * dt) / 2, f.v[1] + (A[1] * dt) / 2, f.v[2] + (A[2] * dt) / 2];
  accel(L, f, mid, f.p[2] - L0, A);
  for (let i = 0; i < 3; i++) {
    f.p[i] += mid[i] * dt;
    f.v[i] += A[i] * dt;
    f.w[i] *= 1 - 0.04 * dt;
  }
  if (L.body.kind === "disc" && L.body.r > 0.1) {
    if (L.body.r > 0.15) {
      // A boomerang turns with its flight, laying over flatter as it goes.
      f.bank *= 1 - 0.1 * dt;
      attitude(f, Math.atan2(f.v[1], f.v[0]), L.nose, f.bank);
    } else attitude(f, L.aim, L.nose, f.bank);
  }
}
/** The height the wind is measured from: the ground the shot left. */
let L0 = 0;

function attitude(f: Flight, a: number, nose: number, bank: number): void {
  const cn = Math.cos(nose);
  const sn = Math.sin(nose);
  const cb = Math.cos(bank);
  const sb = Math.sin(bank);
  f.n[0] = -Math.cos(a) * sn * cb + Math.sin(a) * sb;
  f.n[1] = -Math.sin(a) * sn * cb - Math.cos(a) * sb;
  f.n[2] = cn * cb;
}

/** How fast flat things spin as they leave, rad/s. */
const FLAT_SPIN: Partial<Record<ItemId, number>> = {
  frisbee: 42,
  aeroring: 42,
  flyer: 34,
  boomerang: 55,
  puck: 12,
};

/** What a slapped puck keeps of its speed as it slaps down on grass. */
const PUCK_KEEP = 0.6;

/** How far off the centre a spiral can be let go (0 … 1) and still be tight: the green on its meter. */
export const TIGHT = 0.15;

/** The hop off turf of things that sprang up too high before `RULES_EPOCH`, as a share of it. */
const CALMER: Partial<Record<ItemId, number>> = { baseball: 0.6 };
/** Roll across a green's slopes from `RULES_EPOCH`, as a share: putts hold their line better. */
const GREEN_BREAK = 0.5;

/** What a swing sends off, and how. */
function launch(
  h: Hole | undefined,
  wind: { speed: number; angle: number } | undefined,
  item: ItemId,
  lie: Lie,
  sw: Swing,
  at: V3,
): { L: Launch; f: Flight } {
  const B = BODIES[item];
  const S = specOf(item, { kit: 3 });
  const power = clamp(sw.power, 0, MAX_POWER);
  const slapU = item === "puck" ? clamp((power - SLAP_FROM) / (1 - SLAP_FROM), 0, 1.1) : 0;
  const t = item === "puck" ? slapU : S.loft ? clamp(sw.loft, 0, 1) : 0.5;
  const share = item === "puck" ? 1 : speedShare(Math.max(0.0002, power));
  let v = lerp(B.v[0], B.v[1], t) * share * Math.sqrt(S.lie[lie] ?? 1);
  if (item === "puck" && lie === "sand") v *= 0.6;
  const loose = spirals(item) || tumbles(item) ? 1 - clamp(sw.spiral, 0, 1) : 0;
  // The Vortex's tail steadies it: let go near the centre, it flies as well as dead on.
  const wobble =
    item === "vortex"
      ? Math.max(0, (loose - TIGHT) / (1 - TIGHT)) ** 1.4
      : tumbles(item)
        ? loose * 0.3
        : loose;
  v *= 1 - 0.1 * wobble;
  const up = lerp(B.up[0], B.up[1], t) * DEG;
  const curve = clamp(sw.curve, -1, 1);
  const a = sw.aim;
  const c = Math.cos(up);
  const spin = Math.max(0.35, share);
  const back = B.back ? lerp(B.back[0], B.back[1], t) * spin : 0;
  const side = (B.side ?? 0) * curve * spin;
  const bank = isDisc(item)
    ? curve * (item === "flyer" ? 0.5 : 0.36)
    : item === "boomerang"
      ? (curve > 0 ? 1 : -1) * Math.max(0.6, Math.abs(curve)) * 0.62
      : item === "plane"
        ? curve * 0.09
        : 0;
  const L: Launch = {
    body: B,
    aim: a,
    bank,
    nose: up + (isDisc(item) ? 0 : 1) * DEG,
    wobble,
    thin: 1 / flightScale(h),
    wind: wind
      ? { x: Math.cos(wind.angle) * wind.speed, y: Math.sin(wind.angle) * wind.speed }
      : { x: 0, y: 0 },
  };
  const f: Flight = {
    p: [at[0], at[1], at[2] + S.release],
    v: [Math.cos(a) * c * v, Math.sin(a) * c * v, Math.sin(up) * v],
    // Backspin is about the level axis to the right; a ball bending right spins that way round.
    // A flat thing just spins about its own upright.
    w: [Math.sin(a) * back, -Math.cos(a) * back, FLAT_SPIN[item] ?? -side],
    n: [0, 0, 1],
    bank,
  };
  if (B.kind === "disc" && B.r > 0.1) attitude(f, a, L.nose, bank);
  return { L, f };
}

/** Where a swing comes down on flat ground in still air: how far on, and how far to the right. */
function flatFlight(
  h: Hole | undefined,
  item: ItemId,
  lie: Lie,
  sw: Swing,
): { on: number; right: number } {
  const { L, f } = launch(h, undefined, item, lie, { ...sw, aim: 0 }, [0, 0, 0]);
  const was = L0;
  L0 = 0;
  const dt = 1 / 60;
  let px = 0;
  let py = 0;
  let pz = f.p[2];
  for (let k = 0; k < 60 * 25 && f.p[2] > 0; k++) {
    px = f.p[0];
    py = f.p[1];
    pz = f.p[2];
    fly(L, f, dt);
  }
  L0 = was;
  const u = f.p[2] < pz ? pz / (pz - f.p[2]) : 1;
  return { on: px + (f.p[0] - px) * u, right: -(py + (f.p[1] - py) * u) };
}

const carries = new Map<string, number>();
/** Carry on flat ground in still air. */
export function realCarry(
  item: ItemId,
  lie: Lie,
  s: Pick<Swing, "power" | "loft" | "spiral">,
  h?: Hole,
): number {
  if (item === "croquet" || (item === "puck" && s.power <= SLAP_FROM)) return 0;
  const key = `${item} ${lie} ${s.power.toFixed(3)} ${s.loft.toFixed(2)} ${s.spiral.toFixed(2)} ${flightScale(h)}`;
  let c = carries.get(key);
  if (c === undefined) {
    if (carries.size > 4000) carries.clear();
    c = flatFlight(h, item, lie, { ...s, aim: 0, curve: 0, bendsBack: false }).on;
    carries.set(key, c);
  }
  return c;
}

const reaches = new Map<string, number>();
/** How far an item goes in all, carry and roll, at full power along a flat fairway in still air. */
export function realReach(item: ItemId, lie: Lie, h?: Hole): number {
  const key = `${item} ${lie} ${flightScale(h)} ${h?.gravity ?? 1} ${h?.ice ? 1 : 0} ${wintry(h) ? 1 : 0} ${cupCounts(h) ? 1 : 0}`;
  let d = reaches.get(key);
  if (d === undefined) {
    const sw: Swing = {
      aim: 0,
      power: 1,
      curve: 0,
      loft: item === "soccer" ? 0.7 : 0.5,
      spiral: 1,
      bendsBack: false,
    };
    const far = (l: number) =>
      play(
        flatWorld(h, lie),
        { x: 0, y: 0 },
        item,
        { ...sw, loft: l },
        { record: false, dt: 1 / 120 },
      );
    d = Math.round(Math.abs(far(sw.loft).stop.x));
    reaches.set(key, d);
  }
  return d;
}

/** What a shot is played on: a hole, or a flat range for measuring. */
interface World {
  hole: GolfHole | null;
  like: Hole;
  wind?: { speed: number; angle: number };
  z(x: number, y: number): number;
  at(x: number, y: number): [number, number, number];
  lie(x: number, y: number): Lie;
}
const flatWorld = (h: Hole | undefined, start: Lie): World => ({
  hole: null,
  like: h ?? {},
  z: () => 0,
  at: () => [0, 0, 0],
  lie: (x) => (Math.abs(x) < 1 ? start : "fairway"),
});

/** How springy, soft and grippy each lie is to land on. */
const TURF: Record<Lie, { spring: number; soft: number; grip: number }> = {
  green: { spring: 0.8, soft: 1, grip: 1 },
  fringe: { spring: 0.85, soft: 0.9, grip: 1 },
  fairway: { spring: 1, soft: 0.6, grip: 1 },
  tee: { spring: 1, soft: 0.6, grip: 1 },
  rough: { spring: 0.5, soft: 1.4, grip: 1.5 },
  sand: { spring: 0.1, soft: 2, grip: 2 },
  water: { spring: 0, soft: 1, grip: 1 },
  oob: { spring: 0.5, soft: 1.2, grip: 1.3 },
};
/** The flagstick: its radius and height, metres. */
const STICK = 0.012;
/** At this speed or slower, anything over the edge of the cup falls in, m/s. */
const CREEP = 0.35;
const STICK_TOP = 2.2;
/** The flag: how far it flies out from the stick, and how low its cloth hangs, metres. */
export const FLAG_LONG = 0.78;
const FLAG_LOW = 1.72;
/** How much stick a hit has to move, kg: held firm in the cup, it bends away near the top. */
const stickMass = (z: number) => lerp(2.5, 0.15, Math.sqrt(clamp(z / STICK_TOP, 0, 1)));
/** How lively things come off it, and the most hits counted in one shot. */
const STICK_E = 0.45;
const STICK_HITS = 5;
/** Seconds on the ground after which a ball still rocking in a hollow is eased to a stop. */
const SETTLE_AFTER = 10;

/** One shot by real physics. */
export function simulateReal(
  h: GolfHole,
  from: Vec2,
  item: ItemId,
  sw: Swing,
  opts: SimOptions = {},
): ShotResult {
  return play(
    {
      hole: h,
      like: h,
      wind: h.wind,
      z: (x, y) => groundZ(h, x, y),
      at: (x, y) => groundAt(h, x, y),
      lie: (x, y) => lieAt(h, x, y),
    },
    from,
    item,
    sw,
    opts,
  );
}

function play(W: World, from: Vec2, item: ItemId, sw: Swing, opts: SimOptions): ShotResult {
  const dt = opts.dt ?? 1 / 240;
  const record = opts.record ?? true;
  const h = W.hole;
  const B = BODIES[item];
  const S = specOf(item, { kit: 3 });
  const startLie = W.lie(from.x, from.y);
  const frames: Frame[] = [];
  const events: ShotEvent[] = [];
  const pose = { stuck: false, spin: 0 };
  let t = 0;
  let nextFrame = 0;
  // Each shot's luck (a football's bounce, a branch) is fixed by the shot itself.
  const luck = mulberry32(
    hashString(
      `${item}:${from.x.toFixed(2)}:${from.y.toFixed(2)}:${sw.aim.toFixed(4)}:${sw.power.toFixed(4)}`,
    ),
  );
  luck();
  const power = clamp(sw.power, 0, MAX_POWER);
  const rolls = item === "croquet" || (item === "puck" && power <= SLAP_FROM);
  const flat = B.kind === "disc" || B.kind === "glider";
  /** Something thrown flat that barely slides once it is down. */
  const calmed = flat && item !== "puck" && cupCounts(W.like);
  const gravity = G0 / flightScale(W.like);
  const z0 = W.z(from.x, from.y);
  let aim = sw.aim;
  if (!rolls && (sw.bendsBack || item === "boomerang")) {
    // Started out to the side, so the bend brings it back to the line.
    const d = flatFlight(W.like, item, startLie, { ...sw, power });
    if (d.on > 1) aim += Math.atan2(d.right, d.on);
  }
  // A paper airplane never flies quite where it's pointed.
  if (item === "plane") aim += (luck() - 0.5) * 0.12;
  const { L, f } = launch(W.like, W.wind, item, startLie, { ...sw, aim, power }, [
    from.x,
    from.y,
    z0,
  ]);
  const { p, v, w } = f;
  L0 = z0;
  let heading = aim;
  /** From `RULES_EPOCH` the stick gives, the flag is solid, and a shot can fly straight into the cup. */
  const gives = !!h && cupCounts(h);
  const fits = fitsCup(item);
  const cupR = cupRadius(h ?? undefined);
  let cup = false;

  const push = (force = false) => {
    if (!record || (!force && t < nextFrame)) return;
    const fr: Frame = { t, x: p[0], y: p[1], z: p[2], h: heading, w: [w[0], w[1], w[2]] };
    if (flat) fr.n = [f.n[0], f.n[1], f.n[2]];
    frames.push(fr);
    nextFrame = t + 1 / 60;
  };
  const ev = (kind: EventKind, speed: number) => events.push({ t, kind, speed });
  const done = (outcome: Outcome, stop: Vec2): ShotResult => {
    w[0] = 0;
    w[1] = 0;
    w[2] = 0;
    push(true);
    const back = outcome === "water" || outcome === "oob";
    return {
      item,
      outcome,
      end: back ? { ...from } : stop,
      stop,
      lie: back ? startLie : W.lie(stop.x, stop.y),
      frames,
      events,
      duration: t,
      ...((spirals(item) || tumbles(item)) &&
        sw.spiral < 1 - TIGHT && { wobble: 1 - clamp(sw.spiral, 0, 1) }),
      pose,
      ...(cup && { cup }),
    };
  };
  const rest = (stop: Vec2): ShotResult => {
    const lie = W.lie(stop.x, stop.y);
    if (lie === "water" || lie === "oob") return done(lie, stop);
    const holed = !!h && Math.hypot(stop.x - h.pin.x, stop.y - h.pin.y) <= HOLE_RADIUS;
    return done(holed ? "holed" : "rest", stop);
  };
  const flatSpeed = () => Math.hypot(v[0], v[1]);

  /** Into the cup. */
  const drop = (): ShotResult => {
    const pin = h?.pin ?? { x: 0, y: 0 };
    ev("cup", flatSpeed());
    cup = true;
    const zc = W.z(pin.x, pin.y);
    const x0 = p[0];
    const y0 = p[1];
    if (gives) {
      // Over the edge, down past the rim, and to rest at the bottom against the far side.
      const on = flatSpeed() > 0.05 ? Math.atan2(v[1], v[0]) : Math.atan2(y0 - pin.y, x0 - pin.x);
      const off = cupR - seated(B.r);
      const top = Math.max(p[2], zc);
      const fall = Math.sqrt((2 * (top - zc + CUP_DEPTH)) / gravity);
      const n = Math.ceil(fall * 60);
      for (let k = 1; k <= n; k++) {
        t += 1 / 60;
        const u = Math.min(1, (1.6 * k) / n);
        p[0] = x0 + (pin.x + Math.cos(on) * off - x0) * u;
        p[1] = y0 + (pin.y + Math.sin(on) * off - y0) * u;
        p[2] = Math.max(zc - CUP_DEPTH, top - 0.5 * gravity * (k / 60) ** 2);
        push(true);
      }
      return done("holed", { x: pin.x, y: pin.y });
    }
    // It falls against the far side and settles at the bottom.
    for (let k = 1; k <= 14; k++) {
      t += 1 / 60;
      const u = k / 14;
      p[0] = x0 + (pin.x - x0) * u;
      p[1] = y0 + (pin.y - y0) * u;
      p[2] = zc - Math.min(0.1, 0.5 * gravity * (k / 60) ** 2 * 2);
      push(true);
    }
    return done("holed", { x: pin.x, y: pin.y });
  };

  /** Past the pin this step? How near, and to which side. */
  const nearPin = (x0: number, y0: number, within: number) => {
    if (!h) return null;
    const dx = p[0] - x0;
    const dy = p[1] - y0;
    const l2 = dx * dx + dy * dy;
    const px = h.pin.x - x0;
    const py = h.pin.y - y0;
    if (px * px + py * py > (within + 0.01) ** 2 + 4 * l2 + 0.05) return null;
    const u = l2 > 1e-12 ? clamp((px * dx + py * dy) / l2, 0, 1) : 0;
    const ox = x0 + dx * u - h.pin.x;
    const oy = y0 + dy * u - h.pin.y;
    const d = Math.hypot(ox, oy);
    if (d > within) return null;
    // (Counted as it comes nearest, not on every step of the way in.)
    if (u >= 1 && l2 > 1e-12) return null;
    return { d, u, ox, oy };
  };

  const near = Math.min(B.r, 0.12);
  let stickHit = false;
  /** Off the flagstick: it takes most of the speed, and sends the rest away from it. */
  const offStick = (
    n: { d: number; u: number; ox: number; oy: number },
    x0: number,
    y0: number,
  ) => {
    const sp = flatSpeed();
    ev("pin", sp);
    stickHit = true;
    p[0] = x0 + (p[0] - x0) * n.u;
    p[1] = y0 + (p[1] - y0) * n.u;
    // The way it's thrown back: straight back off the middle, glancing off the edge.
    const wide = clamp(n.d / (near + STICK), 0, 1);
    const side = Math.sign(v[0] * n.oy - v[1] * n.ox) || 1;
    const turn = Math.PI - side * Math.asin(wide) * 2;
    const keep = lerp(0.28, 0.8, wide * wide);
    const a = Math.atan2(v[1], v[0]) + turn;
    v[0] = Math.cos(a) * sp * keep;
    v[1] = Math.sin(a) * sp * keep;
    for (let i = 0; i < 3; i++) w[i] *= 0.4;
  };

  /** How fast it can cross the cup `d` from its middle and still fall below the rim, falling at `down` already. */
  const catches = (d: number, down = 0) => {
    const chord = 2 * Math.sqrt(Math.max(0, cupR ** 2 - d ** 2));
    const time = Math.min(Math.sqrt((2 * B.r) / gravity), B.r / Math.max(1e-6, down));
    return Math.max(0, chord - B.r) / time;
  };
  let stickFree = 0;
  let stickHits = 0;
  let flagFree = 0;
  /** Falling straight down the stick, from here, into the cup. */
  let hug: [number, number] | null = null;
  /**
   * Off a flagstick that gives, `z` metres up it: a light ball springs back
   * and a heavy one pushes it aside, more easily the higher it's hit.
   */
  const hitStick = (n: { d: number; ox: number; oy: number }, z: number) => {
    const pin = (h as GolfHole).pin;
    const sp = flatSpeed() || 1e-9;
    const dx = v[0] / sp;
    const dy = v[1] / sp;
    const R = near + STICK;
    const back = Math.sqrt(Math.max(0, R * R - n.d * n.d));
    // From the stick to the ball as they touch.
    const nx = (n.ox - dx * back) / R;
    const ny = (n.oy - dy * back) / R;
    const vn = v[0] * nx + v[1] * ny;
    const M = stickMass(z);
    const after = (vn * (B.m - STICK_E * M)) / (B.m + M);
    const tx = (v[0] - vn * nx) * 0.85;
    const ty = (v[1] - vn * ny) * 0.85;
    v[0] = tx + nx * after;
    v[1] = ty + ny * after;
    v[2] *= 0.85;
    for (let i = 0; i < 3; i++) w[i] *= 0.5;
    const side = after < 0 ? 1 : -1;
    p[0] = pin.x + n.ox + dx * back * 1.02 * side;
    p[1] = pin.y + n.oy + dy * back * 1.02 * side;
    stickFree = t + 0.05;
    stickHits++;
    const knock = Math.min(0.4, B.m * Math.abs(vn - after) * 0.12 * (0.5 + z));
    events.push({ t, kind: "pin", speed: -vn, knock: [-nx * knock, -ny * knock] });
  };
  /** Into the flag's cloth this step: it takes the speed off, most of all from light things. */
  const throughFlag = (x0: number, y0: number, z: number) => {
    if (!h || t < flagFree || z < FLAG_LOW - near || z > STICK_TOP + near) return;
    const c = Math.cos(h.wind.angle);
    const s = Math.sin(h.wind.angle);
    const across = (x: number, y: number) => (y - h.pin.y) * c - (x - h.pin.x) * s;
    const a = across(x0, y0);
    const b = across(p[0], p[1]);
    if (a * b > 0 || a === b) return;
    const u = a / (a - b);
    const x = x0 + (p[0] - x0) * u - h.pin.x;
    const y = y0 + (p[1] - y0) * u - h.pin.y;
    const out = x * c + y * s;
    if (out < 0 || out > FLAG_LONG) return;
    const sp = flatSpeed();
    const keep = B.m / (B.m + 0.12);
    const knock = Math.min(0.3, B.m * sp * (1 - keep) * 0.15);
    events.push({ t, kind: "flag", speed: sp, knock: [(v[0] / sp) * knock, (v[1] / sp) * knock] });
    for (let i = 0; i < 3; i++) {
      v[i] *= keep;
      w[i] *= 0.3;
    }
    flagFree = t + 0.3;
  };

  let lastTree: unknown = null;
  let onGround = rolls;

  if (rolls) {
    const full = item === "croquet" ? CROQUET_V : PUCK_V;
    const sp = full * Math.sqrt(power);
    v[0] = Math.cos(aim) * sp;
    v[1] = Math.sin(aim) * sp;
    v[2] = 0;
    p[2] = z0;
    ev("launch", sp);
    push(true);
  } else {
    ev("launch", flatSpeed());
    push(true);
  }

  // ── in the air, and each bounce ──
  const gone = h?.decks ? Math.min(...h.decks.map((d) => d.z)) - 14 : Number.NEGATIVE_INFINITY;
  let air = 0;
  const pinZ = h ? W.z(h.pin.x, h.pin.y) : 0;
  /** Steps it can't yet have come down in, so the ground needn't be looked up. */
  let clear = 0;
  let landed = 0;
  while (!onGround) {
    const x0 = p[0];
    const y0 = p[1];
    const zw = p[2];
    t += dt;
    air += dt;
    fly(L, f, dt);
    if (flatSpeed() > 0.05) heading = Math.atan2(v[1], v[0]);

    if (h) {
      const solid = solidAt(h, p[0], p[1], p[2], S.radius);
      if (solid) {
        // Solid rock: off the face it met, with some of its speed.
        const was: V3 = [x0, y0, zw];
        const n = solidNormal(solid, ...was);
        const into = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
        if (into < 0) {
          ev("trunk", Math.abs(into));
          for (let i = 0; i < 3; i++) v[i] = (v[i] - 1.45 * into * n[i]) * 0.8;
        }
        // Off the top it always finds a way down, on the side it was going.
        if (n[2] > 0.6) {
          const off = wayOff(solid, p[0], p[1], v[0], v[1]);
          v[0] += off.x * 0.6;
          v[1] += off.y * 0.6;
        }
        for (let i = 0; i < 3; i++) {
          p[i] = was[i] + n[i] * 0.03;
          w[i] *= 0.4;
        }
        f.bank *= 0.3;
      }
      const hit = treeAt(h, p[0], p[1], p[2], S.radius);
      if (hit && sticks(item)) return stuckIn(hit);
      if (hit?.kind === "trunk") {
        const into = v[0] * hit.nx + v[1] * hit.ny;
        if (into < 0) {
          ev("trunk", flatSpeed());
          for (const i of [0, 1] as const) {
            const n = i ? hit.ny : hit.nx;
            v[i] = (v[i] - 1.4 * into * n) * 0.7;
            p[i] += n * 0.04;
          }
          v[2] *= 0.8;
          for (let i = 0; i < 3; i++) w[i] *= 0.3;
          f.bank *= 0.3;
        }
      } else if (hit?.kind === "canopy") {
        if (lastTree !== hit.tree) {
          // The first branch it meets: some go through with half their speed, most far less.
          lastTree = hit.tree;
          ev("canopy", flatSpeed());
          const heavy = clamp(B.m / 0.4, 0.15, 1);
          const keep = 0.12 + 0.4 * luck() * heavy + 0.1 * luck();
          const turn = (luck() - 0.5) * 1.5;
          const c = Math.cos(turn) * keep;
          const s = Math.sin(turn) * keep;
          const vx = v[0];
          v[0] = vx * c - v[1] * s;
          v[1] = vx * s + v[1] * c;
          v[2] *= keep + 0.1;
          for (let i = 0; i < 3; i++) w[i] *= 0.2;
        }
        // Leaves and twigs all the way through it.
        const slow = Math.exp(-2.2 * dt);
        v[0] *= slow;
        v[1] *= slow;
        if (flat) v[2] -= gravity * 0.3 * dt;
      }
      if (hug) {
        p[0] = hug[0];
        p[1] = hug[1];
      }
      if (gives && !hug) throughFlag(x0, y0, p[2] - pinZ);
      const free = gives ? !hug && t >= stickFree && stickHits < STICK_HITS : !stickHit;
      if (free && p[2] < pinZ + STICK_TOP) {
        const n = nearPin(x0, y0, near + STICK);
        if (n && gives && !sticks(item)) {
          hitStick(n, Math.max(0, p[2] - pinZ));
          // All but stopped against it: it drops down the stick and in.
          if (fits && v[2] < 0 && flatSpeed() < 1) {
            hug = [p[0], p[1]];
            v[0] = 0;
            v[1] = 0;
          }
        } else if (n) {
          if (sticks(item)) {
            ev("pin", flatSpeed());
            return slideDown({ x: h.pin.x + 0.1, y: h.pin.y });
          }
          offStick(n, x0, y0);
        }
      }
    }

    if (clear > 0) {
      clear--;
      push();
      continue;
    }
    const gz = W.z(p[0], p[1]);
    if (p[2] > gz) {
      if (!h?.decks && !h?.terrain.wall)
        clear = Math.min(
          20,
          Math.floor((p[2] - gz) / (Math.abs(v[2]) + flatSpeed() * 1.2 + 3) / dt / 1.3) - 1,
        );
      push();
      if (p[2] < gone || air > 30) break;
      continue;
    }
    if (h?.decks) {
      const deck = deckAt(h, p[0], p[1]);
      if (deck?.shape === "isle" && !inIsleRock(deck, p[0], p[1], gz - p[2])) {
        push();
        continue;
      }
      if (gz - zw > 0.4) {
        // The side of an island or a building: it bounces off and drops.
        p[0] = x0;
        p[1] = y0;
        p[2] = zw;
        ev("trunk", flatSpeed());
        v[0] *= -0.3;
        v[1] *= -0.3;
        v[2] = Math.min(v[2], 0);
        if (air > 30) break;
        continue;
      }
    }
    // Down: back to where it met the ground.
    const g0 = W.z(x0, y0);
    const above = Math.max(0, zw - g0);
    const back = 1 - above / Math.max(1e-9, above + (gz - p[2]));
    p[0] -= (p[0] - x0) * back;
    p[1] -= (p[1] - y0) * back;
    t -= dt * back;
    const [z, gx, gy] = W.at(p[0], p[1]);
    p[2] = z;
    const lie = W.lie(p[0], p[1]);
    const speed = Math.hypot(v[0], v[1], v[2]);
    if (h && gives && fits) {
      // Straight into the cup (the stick, if it meets it, holds it back).
      const d = Math.hypot(p[0] - h.pin.x, p[1] - h.pin.y);
      const most = catches(d, -v[2]) * (d < near + STICK ? 1.9 : 1);
      if (hug || (d < cupR && flatSpeed() <= most)) return drop();
    }
    landed++;
    if (lie === "water") {
      ev("splash", speed);
      return done("water", { x: p[0], y: p[1] });
    }
    if (lie === "oob") {
      ev("land", speed);
      ev("oob", 0);
      return done("oob", { x: p[0], y: p[1] });
    }
    ev(lie === "sand" ? "sand" : landed === 1 ? "land" : "bounce", speed);
    if (sticks(item)) {
      pose.stuck = true;
      return rest({ x: p[0], y: p[1] });
    }
    onGround = !bounce(gx, gy, lie);
    push();
    if (landed > 60) break;
  }

  /** Off the ground it meets. False once it's down to stay. */
  function bounce(gx: number, gy: number, lie: Lie): boolean {
    const T = TURF[lie];
    const icy = !!h?.ice && (lie === "fairway" || lie === "tee");
    const nl = Math.hypot(gx, gy, 1);
    let nx = -gx / nl;
    let ny = -gy / nl;
    let nz = 1 / nl;
    const speed = Math.hypot(v[0], v[1], v[2]) || 1e-9;
    if (!flat && B.kind !== "bag") {
      // Soft turf gives: the ball digs in and rebounds as if off a slope facing it,
      // more the harder and the lower it comes in.
      const low = Math.acos(clamp(-(v[0] * nx + v[1] * ny + v[2] * nz) / speed, 0, 1));
      const heavy = clamp(B.m / disc(B.r) / 32, 0.25, 1.15);
      const tip = Math.min(
        0.4,
        (icy ? 0 : T.soft) *
          heavy *
          0.85 *
          (speed / 18.6) *
          (low / 0.775) *
          Math.min(1, (Math.PI / 2 - low) * 4),
      );
      const s = flatSpeed() || 1;
      const ax = -v[0] / s;
      const ay = -v[1] / s;
      const c = Math.cos(tip);
      const sn = Math.sin(tip);
      nx = nx * c + ax * sn;
      ny = ny * c + ay * sn;
      nz *= c;
      const l = Math.hypot(nx, ny, nz);
      nx /= l;
      ny /= l;
      nz /= l;
    }
    const vn = v[0] * nx + v[1] * ny + v[2] * nz;
    const hit = Math.max(0, -vn);
    if (B.kind === "bag" || flat) {
      // A bag flops and slides an inch or two; a disc slaps down and skids.
      const keep = B.kind === "bag" ? 0.12 : item === "puck" ? PUCK_KEEP : 0.62;
      const gripped = Math.max(
        0,
        flatSpeed() - (B.kind === "bag" ? 0.8 : 0.35) * hit * T.grip * 0.6,
      );
      const s = flatSpeed() || 1;
      const go =
        gripped * keep * (lie === "sand" ? 0.15 : lie === "rough" && !wintry(W.like) ? 0.45 : 1);
      // From kit 4 a disc or a plane digs in and all but stops (on ice it still skims).
      const on = calmed && !icy ? Math.min(go * 0.3, 2.2) : go;
      v[0] = (v[0] / s) * on;
      v[1] = (v[1] / s) * on;
      f.n[0] = -gx / nl;
      f.n[1] = -gy / nl;
      f.n[2] = 1 / nl;
      const upv = item === "puck" ? hit * (B.e ?? 0) * T.spring : 0;
      v[2] = upv + v[0] * gx + v[1] * gy;
      f.bank = 0;
      return upv > 0.8;
    }
    const e =
      Math.max(0.14 * (B.e ?? 0.4) * 2, (B.e ?? 0.4) * (1 - 0.032 * hit + 0.0006 * hit * hit)) *
      (icy ? 1.05 : T.spring);
    // Along the ground, at the point of contact: the ball's own travel and its spin.
    const r = B.r;
    const beta = B.beta ?? 0.4;
    const cx = v[0] - vn * nx + r * (ny * 0 - (w[1] * nz - w[2] * ny));
    const cy = v[1] - vn * ny - r * (w[2] * nx - w[0] * nz);
    const cz = v[2] - vn * nz - r * (w[0] * ny - w[1] * nx);
    const slip = Math.hypot(cx, cy, cz) || 1e-9;
    const mu = (B.mu ?? 0.4) * T.grip * (icy ? 0.2 : 1);
    const j = Math.min(mu * (1 + e) * hit, slip * (beta / (1 + beta)));
    const jx = (-cx / slip) * j;
    const jy = (-cy / slip) * j;
    const jz = (-cz / slip) * j;
    v[0] += -(1 + e) * vn * nx + jx;
    v[1] += -(1 + e) * vn * ny + jy;
    v[2] += -(1 + e) * vn * nz + jz;
    // The same push turns it: torque from the contact point, r below its middle.
    const k = 1 / (beta * r);
    w[0] += -(ny * jz - nz * jy) * k;
    w[1] += -(nz * jx - nx * jz) * k;
    w[2] += -(nx * jy - ny * jx) * k;
    // Grass and sand drag at it as it digs in and out.
    const through = lie === "sand" ? 0.12 : lie === "rough" ? 0.62 : 1;
    v[0] *= through;
    v[1] *= through;
    if (spirals(item) || tumbles(item)) {
      // Pointed ends: a tight spiral skids on true, a wobbly one kicks anywhere.
      // (A kick only does that where it comes down hard: one from close in stays true.)
      const hard = Math.min(1, Math.abs(vn) / 9) ** 2;
      const wild = tumbles(item) ? 0.03 + (0.65 + L.wobble) * hard : 0.12 + L.wobble * 1.6;
      const turn = (luck() - 0.5) * wild;
      const c = Math.cos(turn);
      const s = Math.sin(turn);
      // (Soft foam gives up more of its speed than leather.)
      const go = (item === "vortex" ? 0.55 : 0.85) + (luck() - 0.5) * (0.15 + L.wobble * 0.8);
      const vx = v[0];
      v[0] = (vx * c - v[1] * s) * go;
      v[1] = (vx * s + v[1] * c) * go;
      v[2] *= 0.75 + luck() * 0.6;
    }
    heading = flatSpeed() > 0.05 ? Math.atan2(v[1], v[0]) : heading;
    // Up off the slope, not just up.
    let rise = v[2] - (v[0] * gx + v[1] * gy);
    const hop = (cupCounts(W.like) && CALMER[item]) || B.hop;
    if (hop && !icy && rise > 0) {
      v[2] -= rise * (1 - hop);
      rise *= hop;
    }
    return rise > 0.55;
  }

  function slideDown(stop: Vec2): ShotResult {
    pose.stuck = true;
    p[0] = stop.x;
    p[1] = stop.y;
    const z = W.z(stop.x, stop.y);
    const top = p[2];
    for (let k = 1; p[2] > z && k < 240; k++) {
      t += 1 / 60;
      p[2] = Math.max(z, top - 0.5 * gravity * (k / 60) ** 2);
      push(true);
    }
    p[2] = z;
    return rest(stop);
  }
  /** An arrow stays in the wood a moment, then drops at the foot of the tree (never inside the trunk). */
  function stuckIn(hit: NonNullable<ReturnType<typeof treeAt>>): ShotResult {
    ev("stick", flatSpeed());
    push(true);
    t += 0.25;
    push(true);
    const r = Math.max(
      treeShape(hit.tree).trunk + 0.3,
      Math.hypot(p[0] - hit.tree.x, p[1] - hit.tree.y),
    );
    return slideDown({ x: hit.tree.x + hit.nx * r, y: hit.tree.y + hit.ny * r });
  }

  if (B.kind === "bag" && flatSpeed() < 0.05) return rest({ x: p[0], y: p[1] });

  // ── along the ground ──
  const beta = B.beta ?? 0.4;
  if (!flat && B.kind === "ball" && !rolls) {
    // Skidding turns to rolling: its spin and its travel meet in between.
    const a = Math.atan2(v[1], v[0]);
    const spin = (-Math.sin(a) * w[0] + Math.cos(a) * w[1]) * B.r;
    const go = (flatSpeed() + beta * spin) / (1 + beta);
    v[0] = Math.cos(a) * go;
    v[1] = Math.sin(a) * go;
  }
  const roll = Math.max(dt, 1 / 240);
  const slide = flat || B.kind === "bag";
  const pulls = (slide ? (item === "puck" ? 0.5 : 0.12) : 1 / (1 + beta)) * gravity;
  let crawl = 0;
  let lipped = false;
  let bend = item === "soccer" ? sw.curve * 1.2 : 0;
  for (let step = 0; step * roll < 25; step++) {
    const [gz, gx, gy] = W.at(p[0], p[1]);
    const lie = W.lie(p[0], p[1]);
    const sp = flatSpeed();
    if (lie === "water") {
      ev("splash", sp);
      if (h?.decks) tipOff(h);
      return done("water", { x: p[0], y: p[1] });
    }
    if (lie === "oob") {
      ev("oob", 0);
      return done("oob", { x: p[0], y: p[1] });
    }
    const late = Math.max(0, step * roll - SETTLE_AFTER);
    const dec =
      (B.kind === "bag" || (calmed && !(h?.ice && (lie === "fairway" || lie === "tee")))
        ? 5
        : rollDecel(W.like, lie, item) * (B.drag?.[lie] ?? 1)) +
      late * late * 0.12;
    const pull = lie === "green" && cupCounts(W.like) ? pulls * GREEN_BREAK : pulls;
    const slope = Math.hypot(gx, gy) * pull;
    if (sp < 0.04 && slope < dec) break;
    crawl = sp < 0.3 ? crawl + roll : 0;
    if (crawl > 1.5) break;
    t += roll;
    const x0 = p[0];
    const y0 = p[1];
    if (sp > 1e-6) {
      const s = Math.min(sp, dec * roll);
      v[0] -= (v[0] / sp) * s;
      v[1] -= (v[1] / sp) * s;
      if (bend && sp > 0.5) {
        const vx = v[0];
        v[0] += (v[1] / sp) * bend * roll;
        v[1] -= (vx / sp) * bend * roll;
        bend *= 1 - 0.6 * roll;
      }
    }
    v[0] -= gx * pull * roll;
    v[1] -= gy * pull * roll;
    p[0] += v[0] * roll;
    p[1] += v[1] * roll;
    p[2] = W.z(p[0], p[1]);
    const now = flatSpeed();
    if (gives && fits && h) {
      // Over the cup and slow enough, on the way in as well as past the middle.
      const d = Math.hypot(p[0] - h.pin.x, p[1] - h.pin.y);
      if (d < cupR && now <= Math.max(CREEP, catches(d))) return drop();
    }
    if (now > 0.05) heading = Math.atan2(v[1], v[0]);
    if (slide) {
      const spun = w[2];
      w[2] = spun * (1 - 1.5 * roll);
      const l = Math.hypot(gx, gy, 1);
      f.n = [-gx / l, -gy / l, 1 / l];
    } else {
      w[0] = -v[1] / B.r;
      w[1] = v[0] / B.r;
      w[2] = 0;
    }
    pose.spin += now * roll;
    push();
    if (h) {
      const n = nearPin(x0, y0, Math.max(cupR, near + STICK));
      if (n) {
        const onStick = n.d < near + STICK && (gives ? t >= stickFree : !stickHit);
        // How fast it can cross that much of the cup and still fall below the rim.
        const most = catches(n.d);
        if (fits && n.d < cupR && now <= Math.max(most, onStick ? most * 1.9 : 0)) {
          if (onStick && now > most) ev("pin", now);
          return drop();
        }
        if (onStick && gives) {
          hitStick(n, B.r);
          // Stopped by it, over the cup: in it goes.
          if (fits && n.d < cupR && flatSpeed() < most * 0.8) return drop();
        } else if (onStick) offStick(n, x0, y0);
        else if (fits && n.d < cupR && !lipped) {
          // Round the lip and out, turned towards the hole.
          lipped = true;
          ev("lip", now);
          const turn =
            (Math.sign(v[0] * -n.oy + v[1] * n.ox) || 1) *
            Math.min(1.5, (1.1 * (n.d / cupR) * (most + 0.5)) / Math.max(0.3, now));
          const c = Math.cos(turn) * 0.8;
          const s = Math.sin(turn) * 0.8;
          const vx = v[0];
          v[0] = vx * c - v[1] * s;
          v[1] = vx * s + v[1] * c;
        }
      }
      const solid = solidAt(h, p[0], p[1], gz + 0.1, S.radius);
      if (solid) {
        const [nx, ny] = solidNormal(solid, p[0] - v[0] * dt * 2, p[1] - v[1] * dt * 2, gz + 0.1);
        const l = Math.hypot(nx, ny) || 1;
        const into = (v[0] * nx + v[1] * ny) / l;
        p[0] += (nx / l) * 0.05;
        p[1] += (ny / l) * 0.05;
        if (into < 0) {
          v[0] = (v[0] - (1.5 * into * nx) / l) * 0.75;
          v[1] = (v[1] - (1.5 * into * ny) / l) * 0.75;
          ev("trunk", Math.abs(into));
        }
      }
      const hit = treeAt(h, p[0], p[1], gz + 0.1, S.radius);
      if (hit?.kind === "trunk") {
        const into = v[0] * hit.nx + v[1] * hit.ny;
        if (into < 0) {
          v[0] = (v[0] - 1.5 * into * hit.nx) * 0.75;
          v[1] = (v[1] - 1.5 * into * hit.ny) * 0.75;
          ev("trunk", Math.abs(into));
        }
      }
    }
  }
  return rest({ x: p[0], y: p[1] });

  /** Over the edge of a deck: it tips off and drops out of sight. */
  function tipOff(hole: GolfHole) {
    const top = p[2];
    for (let k = 1; k < 55; k++) {
      t += 1 / 60;
      const x = p[0] + v[0] / 60;
      const y = p[1] + v[1] / 60;
      const under = deckAt(hole, x, y);
      if (!under || p[2] > under.z) {
        p[0] = x;
        p[1] = y;
      }
      p[2] = Math.min(top, hole.decks?.[0]?.z ?? top) - 0.5 * gravity * (k / 60) ** 2;
      push(true);
    }
  }
}

/** Full power along the ground, m/s: 25 m on a flat green for the mallet, ~110 m of fairway for the puck. */
const CROQUET_V = Math.sqrt(2 * 0.6 * 25);
const PUCK_V = Math.sqrt(2 * 1.0 * 110);
