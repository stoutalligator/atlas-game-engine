// Films Putty shots one frame at a time, for short videos. Every frame is worked out from its own
// time, never from the clock, so a slow computer makes the same film as a fast one, only later.
import {
  FLAT,
  MOST_SPIN,
  PLAY,
  playZ,
  showing,
} from "../../../../packages/engine/src/games/putty/PuttyPlay";
import { holeFor } from "../../../../packages/engine/src/games/putty/day";
import {
  type GolfHole,
  type Vec2,
  groundZ,
  pointAlong,
} from "../../../../packages/engine/src/games/putty/hole";
import {
  type ItemPose,
  drawAids,
  tracerOf,
} from "../../../../packages/engine/src/games/putty/holeRender";
import {
  type ItemId,
  type ShotResult,
  type Swing,
  frameAt,
  simulate,
  swing,
} from "../../../../packages/engine/src/games/putty/items";
import { planReel } from "../../../../packages/engine/src/games/putty/reel";
import {
  type Camera,
  type V3,
  makeProjector,
} from "../../../../packages/engine/src/games/putty/render";
import {
  type Course,
  createCourse,
} from "../../../../packages/engine/src/games/putty/scene/renderer";
import { rollOn, rotate, spinInAir } from "../../../../packages/engine/src/games/putty/spin3d";

/** A shot to film: which hole, how far back from its pin, and how it's played. */
export interface ShotSpec {
  date: string;
  variant: number;
  /** Metres back along the hole's line; 0 plays from the tee. */
  back: number;
  item: ItemId;
  power: number;
  /** Radians off the pin. */
  off: number;
  loft?: number;
  curve?: number;
}

/** A shot of a saved round, played again from its own swing. */
export interface SavedShot {
  date: string;
  variant: number;
  item: ItemId;
  from: Vec2;
  swing: Swing;
  /** Dyed a colour, with its streak: whose it is. */
  tint?: V3;
}

export type AnyShot = ShotSpec | SavedShot;

export type Angle = "chase" | "side" | "green" | "above";

export const W = 540;
export const H = 960;
/** The follow camera moves on by this much at a time, seconds (a frame is drawn between two of them). */
const STEP = 1 / 240;

interface Take {
  spec: AnyShot;
  hole: GolfHole;
  res: ShotResult;
  from: Vec2;
  /** Where the item is and the follow camera, every STEP of the shot. */
  poses: ItemPose[];
  chase: Camera[];
  angles: Partial<Record<Angle, (el: number) => Camera>>;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** The shot, and everything that moves in it. */
export function takeOf(spec: AnyShot): Take {
  const hole = holeFor(spec.date, spec.variant);
  const saved = "swing" in spec;
  const from = saved
    ? spec.from
    : spec.back
      ? { ...pointAlong(hole, Math.max(5, hole.length - spec.back)).p }
      : { ...hole.tee };
  const sw = saved
    ? spec.swing
    : swing(Math.atan2(hole.pin.y - from.y, hole.pin.x - from.x) + spec.off, spec.power, {
        loft: spec.loft ?? 0.6,
        curve: spec.curve ?? 0,
      });
  const aim = sw.aim;
  const res = simulate(hole, from, spec.item, sw);
  const sh = showing(res, spec.item);
  const poses: ItemPose[] = [];
  const chase: Camera[] = [];
  const play = PLAY[spec.item];
  const cam: Camera = { x: 0, y: 0, z: 0, yaw: aim, pitch: 0.15 };
  const n = Math.ceil(res.duration / STEP) + 1;
  const down = res.events.find((e) => e.kind === "land")?.t ?? res.duration;
  /** The height the camera follows: the item's in flight, then only the drift of it, not every bounce. */
  let eye = 0;
  for (let k = 0; k <= n; k++) {
    const el = Math.min(res.duration, k * STEP);
    const f = frameAt(res, el);
    const f0 = frameAt(res, Math.max(0, el - 0.05));
    const dist = Math.hypot(f.x - f0.x, f.y - f0.y);
    if (sh.last) {
      const air = f.z - groundZ(hole, f.x, f.y) > 0.15;
      const moved = Math.hypot(f.x - sh.last.x, f.y - sh.last.y);
      const dEl = Math.max(0, el - sh.last.el);
      const w = f.w ? Math.hypot(...f.w) : 0;
      if (FLAT.has(spec.item)) {
        if (!air) sh.whirl = Math.min(sh.whirl * Math.exp(-1.6 * dEl), dist * 50);
        sh.spin += dEl * sh.whirl * (f.w && f.w[2] < 0 ? -1 : 1);
      } else sh.spin += air ? dEl * play.air : moved * play.roll;
      if (play.rolls3d)
        sh.orient = !air
          ? rollOn(sh.orient, hole, sh.last.x, sh.last.y, f.x, f.y, play.roll)
          : f.w && w > 0.01
            ? rotate(sh.orient, [f.w[0] / w, f.w[1] / w, f.w[2] / w], Math.min(w, MOST_SPIN) * dEl)
            : spinInAir(
                sh.orient,
                f.x - sh.last.x,
                f.y - sh.last.y,
                dEl * Math.min(MOST_SPIN, play.air),
              );
    }
    sh.last = { el, x: f.x, y: f.y, v: dist * 20 };
    const pose: ItemPose = {
      item: spec.item,
      x: f.x,
      y: f.y,
      z: f.z,
      h: f.h,
      pitch: Math.atan2(f.z - f0.z, Math.max(1e-3, dist)),
      ...(res.wobble && { wobble: [0.12 + 0.4 * res.wobble, el * 16] as [number, number] }),
      spin: sh.spin,
      orient: sh.orient,
      n: f.n,
      stuck: res.pose.stuck && el >= res.duration,
      // Larger in flight, easing to its own size once it's down (and no pulsing as it bounces).
      grow:
        el < down
          ? Math.min(1, Math.max(0, (f.z - groundZ(hole, f.x, f.y) - 0.05) / 0.6))
          : Math.exp(-4 * (el - down)),
      ...(saved && spec.tint && { tint: spec.tint }),
    };
    poses.push(pose);
    // The game's own follow camera.
    const back = 4.6;
    const up = 1.9;
    const gz = groundZ(hole, pose.x, pose.y);
    const e = (r: number) => (k ? 1 - Math.exp(-r * STEP) : 1);
    eye += (pose.z - eye) * (el < down ? 1 : e(2.5));
    eye = Math.max(pose.z - 0.12, Math.min(pose.z + 0.12, eye));
    if (k) cam.yaw += wrap(pose.h - cam.yaw) * e(2.2);
    const tx = pose.x - Math.cos(cam.yaw) * back;
    const ty = pose.y - Math.sin(cam.yaw) * back;
    const rim = hole.decks ? Math.min(...hole.decks.map((d) => d.z)) + up + 1 : gz;
    const tz = Math.max(groundZ(hole, tx, ty) + up, gz + up, eye + up * 0.6, rim);
    cam.x += (tx - cam.x) * e(10);
    cam.y += (ty - cam.y) * e(10);
    cam.z += (tz - cam.z) * e(8);
    const want =
      Math.atan2(cam.z - eye, Math.max(2, Math.hypot(pose.x - cam.x, pose.y - cam.y))) - 0.12;
    cam.pitch += (Math.max(-0.15, Math.min(0.36, want)) - cam.pitch) * e(8);
    chase.push({ ...cam });
  }
  const angles: Take["angles"] = {};
  const names: Record<string, Angle> = {
    "Ball cam": "side",
    Greenside: "green",
    "From above": "above",
  };
  for (const c of planReel(hole, res, true)) angles[names[c.name]] = c.cam;
  return { spec, hole, res, from, poses, chase, angles };
}

const takes = new Map<string, Take>();
export const take = (spec: AnyShot): Take => {
  const key = JSON.stringify(spec);
  let t = takes.get(key);
  if (!t) {
    t = takeOf(spec);
    takes.set(key, t);
  }
  return t;
};

const stage = document.getElementById("film") as HTMLDivElement;
const flat = document.createElement("canvas");
flat.width = W * 2;
flat.height = H * 2;
const ctx = flat.getContext("2d") as CanvasRenderingContext2D;

let course: { key: string; c: Course } | null = null;
async function courseFor(t: Take): Promise<Course> {
  const key = `${t.spec.date}/${t.spec.variant}`;
  if (course?.key !== key) {
    course?.c.dispose();
    const c = await createCourse(t.hole);
    c.setTier(0);
    course = { key, c };
    stage.replaceChildren(c.canvas, flat);
  }
  return course.c;
}

/** Draws a shot `el` seconds in from an angle; `now` is the film's own time (water, flag, weather). */
export async function shoot(spec: AnyShot, el: number, angle: Angle, now: number): Promise<void> {
  const t = take(spec);
  const c = await courseFor(t);
  // Between two steps, so slow motion is as smooth as the rest.
  const at = Math.max(0, Math.min(t.poses.length - 1.001, el / STEP));
  const k = Math.floor(at);
  const mix = (a: number, b: number) => a + (b - a) * (at - k);
  const p0 = t.poses[k];
  const p1 = t.poses[k + 1];
  const pose: ItemPose = {
    ...p0,
    x: mix(p0.x, p1.x),
    y: mix(p0.y, p1.y),
    z: mix(p0.z, p1.z),
    tracer: tracerOf(t.hole, t.res, el, 1.6),
  };
  const c0 = t.chase[k];
  const c1 = t.chase[k + 1];
  const cam = (angle !== "chase" && t.angles[angle]?.(el)) || {
    x: mix(c0.x, c1.x),
    y: mix(c0.y, c1.y),
    z: mix(c0.z, c1.z),
    yaw: c0.yaw + wrap(c1.yaw - c0.yaw) * (at - k),
    pitch: mix(c0.pitch, c1.pitch),
  };
  const P = makeProjector(cam, { w: W, h: H, focal: H * 0.95, cx: W / 2, cy: H * 0.46 });
  const knock = t.res.events.filter((e) => e.knock && e.t <= el).at(-1);
  if (knock?.knock) {
    const u = el - knock.t;
    const left = Math.exp(-2.6 * u);
    const sway = left * Math.cos(u * 21);
    const [x, y] = knock.knock;
    c.setPin(x * sway, y * sway, Math.min(0.22, Math.hypot(x, y) * 1.4) * left);
  } else c.setPin(0, 0, 0);
  c.draw(P, pose, now, null);
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  drawAids(ctx, t.hole, P, { now, obj: pose, spot: t.from, aim: null, guide: null });
}

/** A glide down the whole hole to its flag, `u` 0 … 1 of the way. */
export async function fly(spec: AnyShot, u: number, now: number): Promise<void> {
  const t = take(spec);
  const { hole } = t;
  const c = await courseFor(t);
  const e = u * u * (3 - 2 * u);
  /** The hole's line with its corners rounded off, and the lie of the land along it. */
  const along = (s: number): [number, number, number] => {
    // (A soft average over a long stretch: the line's own corners would show as twitches.)
    const sum = [0, 0, 0];
    let all = 0;
    for (let k = -30; k <= 30; k++) {
      const w = Math.exp(-((k / 13) ** 2));
      const q = pointAlong(hole, Math.max(-60, Math.min(hole.length, s + k * 3))).p;
      sum[0] += q.x * w;
      sum[1] += q.y * w;
      // (Over the drop between islands or roofs, the height of the nearest one.)
      sum[2] += playZ(hole, q.x, q.y) * w;
      all += w;
    }
    return sum.map((v) => v / all) as [number, number, number];
  };
  const s = -40 + (hole.length - 5) * e;
  const [x, y, z] = along(s);
  const [ax, ay, az] = along(Math.min(hole.length, s + 100));
  const up = z + 27 - 9 * e;
  const cam: Camera = {
    x,
    y,
    z: up,
    yaw: Math.atan2(ay - y, ax - x),
    pitch: Math.atan2(up - az, Math.max(20, Math.hypot(ax - x, ay - y))),
  };
  const P = makeProjector(cam, { w: W, h: H, focal: H * 0.95, cx: W / 2, cy: H * 0.46 });
  c.setPin(0, 0, 0);
  c.draw(P, null, now, null);
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  drawAids(ctx, hole, P, { now, obj: null, spot: hole.tee, aim: null, guide: null });
}

/** Standing over the next shot, looking at the flag: a slow rise and push in, `u` 0 … 1 of the way. */
export async function look(spec: AnyShot, u: number, now: number): Promise<void> {
  const t = take(spec);
  const { hole, from } = t;
  const c = await courseFor(t);
  const yaw = Math.atan2(hole.pin.y - from.y, hole.pin.x - from.x);
  const back = 9 - 4 * u;
  const x = from.x - Math.cos(yaw) * back + Math.sin(yaw) * (1.6 - 1.6 * u);
  const y = from.y - Math.sin(yaw) * back - Math.cos(yaw) * (1.6 - 1.6 * u);
  const z = groundZ(hole, from.x, from.y) + 3.2 + 3.4 * u;
  const far = Math.hypot(hole.pin.x - x, hole.pin.y - y);
  const pinZ = groundZ(hole, hole.pin.x, hole.pin.y);
  const cam: Camera = {
    x,
    y,
    z,
    yaw: Math.atan2(hole.pin.y - y, hole.pin.x - x),
    pitch: Math.atan2(z - pinZ, far) + 0.05,
  };
  const P = makeProjector(cam, { w: W, h: H, focal: H * 0.95, cx: W / 2, cy: H * 0.46 });
  c.setPin(0, 0, 0);
  c.draw(P, null, now, null);
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  drawAids(ctx, hole, P, { now, obj: null, spot: from, aim: null, guide: null });
}

/** The frame just drawn, as one JPEG. */
export function still(): string {
  const out = document.createElement("canvas");
  out.width = W * 2;
  out.height = H * 2;
  const o = out.getContext("2d") as CanvasRenderingContext2D;
  if (course) o.drawImage(course.c.canvas, 0, 0, out.width, out.height);
  o.drawImage(flat, 0, 0);
  return out.toDataURL("image/jpeg", 0.93);
}

export { ctx, stage };
Object.assign(window, {
  film: {
    shoot,
    fly,
    look,
    still,
    info: (s: AnyShot) => {
      const { res, hole } = take(s);
      return {
        outcome: res.outcome,
        cup: !!res.cup,
        duration: res.duration,
        top: Math.max(...res.frames.map((f) => f.z - groundZ(hole, f.x, f.y))),
        events: res.events,
      };
    },
  },
});
