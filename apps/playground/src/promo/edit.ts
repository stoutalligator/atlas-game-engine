// Cuts filmed footage into a video: everything laid over it (captions that follow the voice, item labels,
// scores, maps, the end card), with the game's own sounds at their moments. What shows when is all in the
// cut promo-build.py makes from a story, so nothing here knows which video it is.
import { EVENT_SFX, PLAY } from "../../../../packages/engine/src/games/putty/PuttyPlay";
import { PuttyAudio, type Sfx } from "../../../../packages/engine/src/games/putty/audio";
import { holeFor } from "../../../../packages/engine/src/games/putty/day";
import type { GolfHole } from "../../../../packages/engine/src/games/putty/hole";
import { drawPlan } from "../../../../packages/engine/src/games/putty/holeRender";
import {
  type ItemId,
  type ShotResult,
  type Swing,
  bagOf,
  frameAt,
  simulate,
} from "../../../../packages/engine/src/games/putty/items";
import { drawItemIcon } from "../../../../packages/engine/src/games/putty/sprites";

type Team = "red" | "blue";
interface Shot {
  date: string;
  variant: number;
  item: ItemId;
  from: { x: number; y: number };
  swing: Swing;
  /** Whose it is, in a match. */
  team?: Team;
  /** Metres it went, and its name on screen. */
  far: number;
  name: string;
}
/** What's laid over a scene. */
interface Over {
  kind:
    | "none"
    | "hook"
    | "title"
    | "bag"
    | "shot"
    | "pick"
    | "options"
    | "win"
    | "goal"
    | "signoff"
    | "flop"
    | "map"
    | "end";
  /** Shot: the line under the name. */
  sub?: string;
  /** Shot, hook: no metres counted up. */
  plain?: boolean;
  /** A big word stamped on, `stampAt` seconds in. */
  stamp?: string;
  stampAt?: number;
  /** Hook, win, map, end: the words. */
  text?: string;
  small?: string;
  /** Map: whose shots. Pick: the ones already played, then the one it stops on. */
  shots?: string[];
  /** Pick: when the bag starts to go round, and stops (seconds in). */
  spin?: number;
  reveal?: number;
  /** Options: the choices, and the one now being shown (0 …) with how it went. */
  options?: ItemId[];
  names?: string[];
  on?: number;
  fate?: (boolean | null)[];
  count?: boolean;
  /** Goal: what went in (it's every O, and it flies about after). */
  item?: ItemId;
  /** The colour's gone out of it (a flop drains it first). */
  gray?: boolean;
  color?: Team;
}
interface Scene {
  at: number;
  to: number;
  shot: string;
  angle: string;
  /** Moment of the shot it starts at, and how fast it plays. */
  el: number;
  rate: number;
  over: Over;
  /** The score kept at the top: strokes for red and blue, or for each hole. */
  hud?: { duel?: [number, number]; holes?: (number | null)[]; pars?: number[] };
  /** When each thing said in it starts, seconds into the video. */
  says: number[];
}
interface Cut {
  length: number;
  tag: string;
  /** Told by someone who's had enough: small, quiet words until the end card. */
  calm?: boolean;
  /** When the drums stop, and when everything lands. */
  quiet: [number, number];
  shots: Record<string, Shot>;
  voice: { at: number; to: number; text: string }[];
  scenes: Scene[];
}

const W = 540;
const H = 960;
/** Clear of the buttons and text TikTok, Reels and Shorts lay over a video. */
const TOP = 118;
const CAPTION_Y = 640;
const FONT = '"Inter Display", Inter, sans-serif';
const YELLOW = "#ffe14d";
const INK = "#0b2b1d";
const TEAM: Record<Team, string> = { red: "#ff3b30", blue: "#2f7bff" };

const CUT = (await fetch("/film/cut.json").then((r) => r.json())) as Cut;
const { scenes, shots } = CUT;
const lines = CUT.voice;

const stage = document.getElementById("film") as HTMLDivElement;
const cv = document.createElement("canvas");
cv.width = W * 2;
cv.height = H * 2;
stage.append(cv);
const ctx = cv.getContext("2d") as CanvasRenderingContext2D;

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
/** Springs from 0 to 1, a little past on the way. */
const pop = (t: number) => (t <= 0 ? 0 : 1 - Math.exp(-13 * t) * Math.cos(15 * t));
const font = (px: number, weight = 900) => {
  ctx.font = `${weight} ${px}px ${FONT}`;
};

const holes = new Map<string, GolfHole>();
const holeOf = (s: Shot): GolfHole => {
  const key = `${s.date}~${s.variant}`;
  let h = holes.get(key);
  if (!h) {
    h = holeFor(s.date, s.variant);
    holes.set(key, h);
  }
  return h;
};
const results = new Map<string, ShotResult>();
const resultOf = (id: string): ShotResult => {
  let r = results.get(id);
  if (!r) {
    const s = shots[id];
    r = simulate(holeOf(s), s.from, s.item, s.swing);
    results.set(id, r);
  }
  return r;
};

function outlined(text: string, x: number, y: number, px: number, fill: string) {
  font(px);
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(0,0,0,0.92)";
  ctx.lineWidth = px * 0.22;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

const sceneAt = (t: number): Scene =>
  scenes.find((x) => t >= x.at && t < x.to) ?? scenes[scenes.length - 1];

/** A few words at a time, the one being said lit up. */
function caption(t: number) {
  // (Held a moment, but not into the next scene.)
  const line = lines.find((v) => t >= v.at && t < v.to + (sceneAt(v.at) === sceneAt(t) ? 0.1 : 0));
  if (!line) return;
  const words = line.text.split(" ");
  const cost = words.map((w) => w.length + 2 + (/[.?!]$/.test(w) ? 5 : /,$/.test(w) ? 2 : 0));
  const total = cost.reduce((a, b) => a + b, 0);
  let sum = 0;
  const starts = cost.map((c) => {
    const s = line.at + ((line.to - line.at) * sum) / total;
    sum += c;
    return s;
  });
  // Broken after a stop, or once there's a line's worth.
  const groups: number[][] = [[]];
  words.forEach((w, i) => {
    const g = groups[groups.length - 1];
    g.push(i);
    const long = g.map((k) => words[k]).join(" ").length;
    const next = words[i + 1];
    // (Never a word left by itself at the end of a phrase.)
    const lone = !!next && /[.?!,]$/.test(next) && long + next.length <= 27;
    // (Nor "a" or "the" at the end of a line.)
    const small =
      !!next && /^(a|an|the)$/i.test(next) && long + 2 + (words[i + 2]?.length ?? 0) > 17;
    if (next && (/[.?!,]$/.test(w) || small || (long + next.length > 17 && !lone))) groups.push([]);
  });
  const now = starts.reduce((a, s, i) => (t >= s ? i : a), 0);
  const g = groups.find((x) => x.includes(now)) as number[];
  const px = CUT.calm ? 41 : 45;
  font(px);
  const calm = CUT.calm && sceneAt(line.at).over.kind !== "end";
  const shown = g.map((i) => {
    const w = words[i].replace(/[.,]+$/, "");
    return calm ? w : w.toUpperCase();
  });
  const gap = 12;
  // Wrapped if it's too wide for the clear middle of the screen.
  const rows: number[][] = [[]];
  let wide = 0;
  shown.forEach((w, k) => {
    const ww = ctx.measureText(w).width;
    if (wide && wide + gap + ww > 410) {
      rows.push([]);
      wide = 0;
    }
    rows[rows.length - 1].push(k);
    wide += (wide ? gap : 0) + ww;
  });
  // (A web address can be wider than the screen.)
  const widest = Math.max(...shown.map((w) => ctx.measureText(w).width));
  const grow = Math.min(1, 470 / widest) * (0.86 + 0.14 * pop(t - starts[g[0]]));
  ctx.save();
  ctx.translate(W / 2, CAPTION_Y);
  ctx.scale(grow, grow);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  rows.forEach((row, r) => {
    const ws = row.map((k) => ctx.measureText(shown[k]).width);
    let x = -(ws.reduce((a, b) => a + b, 0) + gap * (row.length - 1)) / 2;
    row.forEach((k, j) => {
      outlined(shown[k], x, r * 54, px, g[k] === now && !calm ? YELLOW : "#fff");
      x += ws[j] + gap;
    });
  });
  ctx.restore();
}

/** Middle of the screen, scaled in. */
function at(x: number, y: number, k: number, draw: () => void) {
  if (!k) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  draw();
  ctx.restore();
}

/** As big as asked, or as fits across. */
function fitted(text: string, y: number, px: number, fill: string, wide = W - 44) {
  font(100);
  const fit = Math.min(px, wide / (ctx.measureText(text).width / 100 + 0.22));
  outlined(text, 0, y, fit, fill);
}

/** An item's picture on a white disc, ringed in its team's colour. */
function badge(item: ItemId, x: number, y: number, size: number, used = false, team?: Team) {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha *= used ? 0.4 : 1;
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.beginPath();
  ctx.arc(0, size * 0.05, size / 2, 0, 7);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(0, 0, size / 2, 0, 7);
  ctx.fill();
  if (team) {
    ctx.strokeStyle = TEAM[team];
    ctx.lineWidth = size * 0.09;
    ctx.stroke();
  }
  const s = size * 0.76;
  ctx.translate(-s / 2, -s / 2);
  drawItemIcon(ctx, item, s);
  ctx.restore();
}

function pill(
  text: string,
  x: number,
  y: number,
  px: number,
  bg: string,
  fg: string,
  left = false,
) {
  font(px, 800);
  const w = ctx.measureText(text).width + px * 1.5;
  const x0 = left ? x : x - w / 2;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(x0, y - px * 0.95, w, px * 1.9, px * 0.95);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x0 + px * 0.75, y + 1);
  return w;
}

/** The first scene of a run that shows the same thing, so its label doesn't bounce in again. */
const startOf = (s: Scene, same: (x: Scene) => boolean) => {
  let i = scenes.indexOf(s);
  while (i > 0 && same(scenes[i - 1])) i--;
  return scenes[i];
};

/** The score along the top. */
function hud(s: Scene, t: number) {
  const h = s.hud;
  if (!h) return;
  const before = scenes[scenes.indexOf(s) - 1]?.hud;
  const y = TOP - 4;
  if (h.duel)
    for (const [i, team] of (["red", "blue"] as const).entries()) {
      const fresh = before?.duel && before.duel[i] !== h.duel[i];
      const k = fresh ? 0.6 + 0.4 * pop(t - s.at) : 1;
      const x = W / 2 + (i ? 112 : -112);
      ctx.fillStyle = TEAM[team];
      ctx.beginPath();
      ctx.roundRect(x - 104, y - 28, 208, 56, 28);
      ctx.fill();
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      font(28);
      ctx.fillStyle = "#fff";
      ctx.fillText(team.toUpperCase(), x - 80, y + 2);
      at(x + 72, y + 1, k, () => {
        font(44);
        ctx.fillStyle = "#fff";
        ctx.fillText(String(h.duel?.[i]), 0, 2);
      });
    }
  if (h.holes) {
    const boxes = [...h.holes.map((v, i) => ({ v, name: `PAR ${h.pars?.[i]}`, sum: false }))];
    boxes.push({ v: h.holes.reduce((a: number, b) => a + (b ?? 0), 0), name: "TOTAL", sum: true });
    boxes.forEach(({ v, name, sum }, i) => {
      const x = W / 2 + (i - 1.5) * 112;
      const old = sum
        ? before?.holes?.reduce((a: number, b) => a + (b ?? 0), 0)
        : before?.holes?.[i];
      const k = before && old !== v ? 0.5 + 0.5 * pop(t - s.at) : 1;
      ctx.fillStyle = sum ? YELLOW : "rgba(255,255,255,0.95)";
      ctx.beginPath();
      ctx.roundRect(x - 50, y - 34, 100, 74, 16);
      ctx.fill();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      font(16, 800);
      ctx.fillStyle = INK;
      ctx.fillText(name, x, y - 17);
      at(x, y + 16, k, () => {
        font(40);
        ctx.fillStyle = INK;
        ctx.fillText(v === null ? "–" : String(v), 0, 2);
      });
    });
  }
}

/** A word stamped across the picture. */
function stamp(s: Scene, t: number) {
  const { stamp: text, stampAt = 0 } = s.over;
  if (!text || t < s.at + stampAt) return;
  const u = t - s.at - stampAt;
  if (CUT.calm) {
    ctx.save();
    ctx.globalAlpha = clamp(u * 3);
    at(W / 2, 470, 1, () => outlined(text, 0, 0, 50, "#fff"));
    ctx.restore();
    return;
  }
  at(W / 2, 470, 1 + 1.1 * Math.exp(-u * 18), () => {
    ctx.rotate(-0.06);
    ctx.globalAlpha = clamp(u * 12);
    fitted(text, 0, 84, YELLOW);
  });
}

/** An opening flash: what was played, slammed in, or just words. */
function hook(s: Scene, t: number) {
  const { text, small } = s.over;
  const u = t - s.at;
  if (text) {
    at(W / 2, 270, 0.5 + 0.5 * pop(u), () => fitted(text, 0, 92, YELLOW));
    if (small) at(W / 2, 356, pop(u - 0.15), () => fitted(small, 0, 50, "#fff"));
    return;
  }
  const shot = shots[s.shot];
  at(W / 2, 226, pop(u), () => badge(shot.item, 0, 0, 190, false, shot.team));
  at(W / 2, 362, clamp(u * 8), () => fitted(shot.name, 0, 50, YELLOW));
}

/** The whole bag, dealt out over the flight down the hole. */
function bag(s: Scene, t: number) {
  const hole = holeOf(shots[s.shot]);
  const u = t - s.at;
  const y0 = TOP + (s.hud ? 74 : 12);
  pill(`PAR ${hole.par}  ·  ${Math.round(hole.length)} M`, W / 2, y0, 23, "#fff", INK);
  [...bagOf(hole)].forEach((item, i) =>
    at(
      W / 2 + ((i % 5) - (i < 5 ? 2 : 1.5)) * 84,
      y0 + 84 + Math.floor(i / 5) * 86,
      pop(u - 0.15 - i * 0.09),
      () => badge(item, 0, 0, 74),
    ),
  );
}

/** Which item, which stroke, and how far it went. */
function shot(s: Scene, t: number) {
  const id = s.shot;
  const { item, name, team, from, far } = shots[id];
  const first = startOf(s, (x) => x.over.kind === "shot" && x.shot === id);
  const y = s.hud ? TOP + 4 : TOP;
  if (!s.hud && CUT.tag) pill(CUT.tag, 32, TOP, 18, YELLOW, INK, true);
  at(76, y + 82, pop(t - first.at), () => badge(item, 0, 0, 88, false, team));
  ctx.save();
  ctx.globalAlpha = clamp((t - first.at) * 6);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  outlined(name, 134, y + (s.over.sub ? 66 : 82), 32, "#fff");
  if (s.over.sub) outlined(s.over.sub, 134, y + 102, 20, YELLOW);
  ctx.restore();
  if (far < 3 || s.over.plain) return;
  // Counting up as it flies.
  const res = resultOf(id);
  const el = Math.min(res.duration, s.el + (t - s.at) * s.rate);
  const f = frameAt(res, el);
  const gone = el >= res.duration ? far : Math.hypot(f.x - from.x, f.y - from.y);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  outlined(`${Math.round(gone)} m`, W / 2, s.hud ? 324 : 308, 66, "#fff");
}

/** What's still in the bag goes round, and stops on the next item. */
function pick(s: Scene, t: number) {
  const u = t - s.at;
  const { spin = 0, reveal = 1, shots: ids = [] } = s.over;
  const played = ids.map((i) => shots[i]);
  const next = played[played.length - 1];
  const gone = played.slice(0, -1).map((l) => l.item);
  const left = [...bagOf(holeOf(next))].filter((i) => !gone.includes(i));
  if (!s.hud && CUT.tag) pill(CUT.tag, 32, TOP, 18, YELLOW, INK, true);
  if (u < spin) {
    // Gone, and one to go.
    played.forEach((l, i) =>
      at(W / 2 + (i - gone.length / 2) * 128, 270, pop(u - 0.1 - i * 0.14), () => {
        if (i < gone.length) return badge(l.item, 0, 0, 104, true);
        ctx.fillStyle = YELLOW;
        ctx.beginPath();
        ctx.arc(0, 0, 58 + 4 * Math.sin(u * 9), 0, 7);
        ctx.fill();
        font(70);
        ctx.fillStyle = INK;
        ctx.fillText("?", 0, 4);
      }),
    );
    return;
  }
  const on = u >= reveal;
  // Slowing down as it nears the end.
  const q = clamp((u - spin) / Math.max(0.1, reveal - spin));
  const steps = Math.max(4, Math.round((reveal - spin) * 11));
  const n = left.indexOf(next.item) - steps + Math.floor((1 - (1 - q) ** 1.7) * steps);
  const item = on ? next.item : left[((n % left.length) + left.length) % left.length];
  if (on) {
    const b = clamp((u - reveal) / 0.45);
    ctx.strokeStyle = `rgba(255,225,77,${1 - b})`;
    ctx.lineWidth = 16 * (1 - b);
    ctx.beginPath();
    ctx.arc(W / 2, 262, 100 + b * 210, 0, 7);
    ctx.stroke();
  }
  at(W / 2, 262, on ? 0.75 + 0.45 * pop(u - reveal) : 0.85, () => badge(item, 0, 0, 200));
  if (on) at(W / 2, 424, 1, () => fitted(next.name, 0, 50, YELLOW));
}

/** A, B or C: dealt as they're named, then each one's fate. */
function options(s: Scene, t: number) {
  const { options: list = [], names = [], on, fate = [], count } = s.over;
  const all = scenes.filter((x) => x.over.kind === "options");
  const dealt = all[0];
  list.forEach((item, i) => {
    // (The first three things said over the first of them are the choices.)
    const k = s === dealt ? pop(t - (dealt.says[i] ?? dealt.at)) : 1;
    const now = on === i;
    const x = W / 2 + (i - 1) * 156;
    const y = 208;
    const dim = on !== undefined && !now;
    at(x, y, k * (now ? 1.12 : dim ? 0.86 : 1), () => {
      ctx.globalAlpha = dim ? 0.6 : 1;
      badge(item, 0, 0, 128);
      ctx.fillStyle = YELLOW;
      ctx.beginPath();
      ctx.arc(-48, -48, 25, 0, 7);
      ctx.fill();
      font(32);
      ctx.fillStyle = INK;
      ctx.fillText("ABC"[i], -48, -46);
      outlined(names[i] ?? "", 0, 88, 21, "#fff");
      // (Its fate shows once it's met it.)
      const f = now && t < s.at + (s.over.stampAt ?? 0) ? null : fate[i];
      if (f === undefined || f === null) return;
      ctx.globalAlpha = 1;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const [lw, col] of [
        [22, "rgba(0,0,0,0.85)"],
        [13, f ? "#3ddc62" : "#ff3b30"],
      ] as const) {
        ctx.strokeStyle = col;
        ctx.lineWidth = lw;
        ctx.beginPath();
        if (f) {
          ctx.moveTo(-32, 2);
          ctx.lineTo(-8, 28);
          ctx.lineTo(36, -28);
        } else {
          ctx.moveTo(-30, -30);
          ctx.lineTo(30, 30);
          ctx.moveTo(30, -30);
          ctx.lineTo(-30, 30);
        }
        ctx.stroke();
      }
    });
  });
  if (count) {
    // Three, two, one: the last three things said.
    const from = s.says.slice(-3);
    const i = from.filter((a) => t >= a).length;
    if (i) {
      const u = t - from[i - 1];
      at(W / 2, 440, 1 + 1.2 * Math.exp(-u * 14), () => outlined(String(4 - i), 0, 0, 190, YELLOW));
    }
  }
}

/** Light turning behind the big moment, and a ring out of it. */
function rays(s: Scene, t: number, back: string) {
  const u = t - s.at;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + u * 0.35;
    ctx.fillStyle = `rgba(${back},${0.26 * clamp(u * 6) * clamp((s.to - t) * 5)})`;
    ctx.beginPath();
    ctx.moveTo(W / 2, 400);
    ctx.lineTo(W / 2 + Math.cos(a) * 1100, 400 + Math.sin(a) * 1100);
    ctx.lineTo(W / 2 + Math.cos(a + 0.2) * 1100, 400 + Math.sin(a + 0.2) * 1100);
    ctx.fill();
  }
  const b = clamp(u / 0.5);
  ctx.strokeStyle = `rgba(255,255,255,${1 - b})`;
  ctx.lineWidth = 26 * (1 - b);
  ctx.beginPath();
  ctx.arc(W / 2, 400, 60 + b * 460, 0, 7);
  ctx.stroke();
}

/** What went in, called like a goal: three times over, with it for every O. */
function goal(s: Scene, t: number) {
  const u = t - s.at;
  const { item = "soccer" } = s.over;
  rays(s, t, "255,255,255");
  [0, 0.28, 0.56].forEach((late, row) => {
    const v = u - late;
    if (v <= 0) return;
    // The word stretches as it's shouted.
    const os = 1 + Math.min(3, Math.floor(v / 0.09));
    const letters = ["G", ...Array(os).fill("O"), "A", "L", "!"];
    const px = 104;
    const from = (row % 2 ? 1 : -1) * 420 * Math.exp(-v * 13);
    at(W / 2 + from, 262 + row * 128, 1 + 0.04 * Math.sin(u * 13 + row), () => {
      ctx.rotate(-0.07);
      font(px);
      const wide = letters.map((l) => (l === "O" ? px * 0.8 : ctx.measureText(l).width));
      const total = wide.reduce((a, b) => a + b, 0);
      const fit = Math.min(1, (W - 36) / (total + px * 0.2));
      ctx.scale(fit, fit);
      ctx.textAlign = "center";
      let x = -total / 2;
      letters.forEach((l, i) => {
        const mid = x + wide[i] / 2;
        if (l === "O") {
          ctx.save();
          ctx.translate(mid, -px * 0.02);
          ctx.rotate(u * 5 + i);
          ctx.fillStyle = "rgba(0,0,0,0.92)";
          ctx.beginPath();
          ctx.arc(0, 0, px * 0.47, 0, 7);
          ctx.fill();
          const size = px * 0.92;
          ctx.translate(-size / 2, -size / 2);
          drawItemIcon(ctx, item, size);
          ctx.restore();
        } else outlined(l, mid, 0, px, row === 1 ? "#fff" : YELLOW);
        x += wide[i];
      });
    });
  });
  ctx.fillStyle = `rgba(255,255,255,${0.85 * Math.exp(-u * 11)})`;
  ctx.fillRect(0, 0, W, H);
}

/** The host signs off too soon, while it's still rolling behind. */
function signoff(s: Scene, t: number) {
  const u = t - s.at;
  ctx.fillStyle = `rgba(6,38,25,${0.5 * clamp(u * 3)})`;
  ctx.fillRect(0, 0, W, H);
  at(W / 2, 226, pop(u - 0.1), () => {
    fitted("THANKS FOR", 0, 62, "#fff", 470);
    fitted("WATCHING", 74, 84, YELLOW, 470);
  });
}

/** It didn't go in. Nothing happens for a while, then the score, small. */
function flop(s: Scene, t: number) {
  ctx.save();
  ctx.globalAlpha = clamp((t - s.at - 1.1) * 1.2);
  at(W / 2, 330, 1, () => outlined(s.over.text ?? "", 0, 0, 44, "#fff"));
  ctx.restore();
}

/** The big moment, slammed in as big as the screen takes. */
function win(s: Scene, t: number) {
  const u = t - s.at;
  const { text = "", color } = s.over;
  rays(s, t, color === "blue" ? "47,123,255" : "255,225,77");
  // Two words go one above the other. In from too big, then beating while it's held.
  const rows = text.split("|");
  const k = 1 + 1.6 * Math.exp(-u * 16) + 0.05 * Math.sin(u * 13) * Math.exp(-u * 1.5);
  at(W / 2, 400, k, () => {
    ctx.rotate(-0.07);
    rows.forEach((row, i) => {
      font(100);
      const fit = Math.min(190, (W - 44) / (ctx.measureText(row).width / 100 + 0.22));
      const y = (i - (rows.length - 1) / 2) * 138;
      outlined(row, 0, y + 7, fit, "#ff5a1f");
      outlined(row, 0, y, fit, color ? "#fff" : YELLOW);
    });
  });
  ctx.fillStyle = `rgba(255,255,255,${0.85 * Math.exp(-u * 11)})`;
  ctx.fillRect(0, 0, W, H);
}

const PATHS = ["#ffe14d", "#ff8a3d", "#ff5fa8", "#a78bfa", "#38bdf8"];

/** The shots on the hole's own map: how it was done. */
function map(s: Scene, t: number) {
  const u = t - s.at;
  const { shots: ids = [], text = "" } = s.over;
  const w = 250;
  const h = 430;
  const hole = holeOf(shots[ids[0]]);
  const each = Math.min(0.55, (s.to - s.at - 0.9) / ids.length);
  ctx.fillStyle = "rgba(5,25,16,0.55)";
  ctx.fillRect(0, 0, W, H);
  at(W / 2, 374, pop(u), () => {
    ctx.translate(-w / 2, -h / 2);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, 22);
    ctx.clip();
    const on = drawPlan(ctx, hole, w, h, { ball: null, trail: [], aim: null });
    ids.forEach((id, i) => {
      const f = clamp((u - 0.35 - i * each) / 0.5);
      if (!f) return;
      const res = resultOf(id);
      const { team } = shots[id];
      for (const [lw, col] of [
        [8, "rgba(0,0,0,0.45)"],
        [5, team ? TEAM[team] : PATHS[i % PATHS.length]],
      ] as const) {
        ctx.strokeStyle = col;
        ctx.lineWidth = lw;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        for (let j = 0; j <= 40; j++) {
          const q = on(frameAt(res, (res.duration * f * j) / 40));
          if (j) ctx.lineTo(q[0], q[1]);
          else ctx.moveTo(q[0], q[1]);
        }
        ctx.stroke();
      }
    });
    ctx.restore();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, 22);
    ctx.stroke();
    // (Beside the line, each clear of the one before.)
    let low = Number.POSITIVE_INFINITY;
    const spots = ids.map((id, i) => {
      const a = on(shots[id].from);
      const y = Math.min(a[1] - 20, low - 34);
      low = y;
      return [a[0] + (i % 2 ? -58 : 58), clamp(y, 8, h - 10)] as const;
    });
    ids.forEach((id, i) => {
      const k = pop(u - 0.35 - i * each);
      if (k)
        at(spots[i][0], spots[i][1], k, () =>
          badge(shots[id].item, 0, 0, 58, false, shots[id].team),
        );
    });
  });
  at(W / 2, TOP + 4, pop(u - 0.05), () => fitted(text, 0, 44, YELLOW));
}

const PINK = ["#ffe14d", "#ff5fa8", "#38bdf8", "#4ade80", "#fff"];
/** Confetti from when the last shot drops. */
function confetti(u: number) {
  const item = scenes.find((s) => s.over.kind === "goal")?.over.item;
  if (u < 0 || u > 2.6) return;
  for (let i = 0; i < 70; i++) {
    const r = (n: number) => ((Math.sin(i * 127.1 + n * 311.7) * 43758.5) % 1) + 0;
    const vx = r(1) * 330;
    const vy = -520 - Math.abs(r(2)) * 420;
    const x = W / 2 + vx * u;
    const y = 560 + vy * u + 640 * u * u;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(r(3) * 6 + u * 9 * r(4));
    ctx.globalAlpha = clamp((2.6 - u) * 1.5);
    if (item && i % 4 === 0) {
      ctx.translate(-20, -20);
      drawItemIcon(ctx, item, 40);
    } else {
      ctx.fillStyle = PINK[i % PINK.length];
      ctx.fillRect(-6, -3.5, 12, 7);
    }
    ctx.restore();
  }
}

/** Can you beat it, and where. */
function end(s: Scene, t: number) {
  const u = t - s.at;
  const { small = "", text = "", shots: ids = [] } = s.over;
  ctx.fillStyle = "rgba(6,38,25,0.72)";
  ctx.fillRect(0, 0, W, H);
  at(W / 2, 236, pop(u), () => {
    fitted(small, 0, 62, "#fff", 470);
    fitted(text, 74, 84, YELLOW, 470);
  });
  const size = ids.length > 4 ? 78 : 96;
  ids.forEach((id, i) =>
    at(W / 2 + (i - (ids.length - 1) / 2) * (size + 14), 420, pop(u - 0.3 - i * 0.12), () =>
      badge(shots[id].item, 0, 0, size, false, shots[id].team),
    ),
  );
  // The address, bigger while it's being read out.
  const site = lines.find((l) => l.text.includes("study-atlas"));
  const big = site ? pop(t - site.at - 0.25) : 0;
  at(W / 2, 532 + 14 * big, pop(u - 0.7), () =>
    pill("games.study-atlas.com", 0, 0, 27 + 7 * big, YELLOW, INK),
  );
}

const DRAW: Record<Over["kind"], (s: Scene, t: number) => void> = {
  none: () => {},
  hook,
  title: (s, t) =>
    at(W / 2, 300, pop(t - s.at - 0.05) * clamp((s.to - t) * 6), () =>
      outlined(s.over.text ?? "PUTTY", 0, 0, 128, YELLOW),
    ),
  bag,
  shot,
  pick,
  options,
  win,
  goal,
  signoff,
  flop,
  map,
  end,
};

/** Draws the video at `t` seconds over its filmed picture. */
async function show(t: number, url: string): Promise<void> {
  const s = sceneAt(t);
  const blob = await fetch(url).then((r) => {
    if (!r.ok) throw new Error(`not filmed: ${url}`);
    return r.blob();
  });
  const img = await createImageBitmap(blob);
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.globalAlpha = 1;
  const { kind } = s.over;
  const u = t - s.at;
  const still = kind === "map" || kind === "end";
  // A small punch in at each cut, easing off (not where one picture runs on into the next).
  const prev = scenes[scenes.indexOf(s) - 1];
  const runsOn =
    prev?.shot === s.shot &&
    prev.angle === s.angle &&
    Math.abs(prev.el + (prev.to - prev.at) * prev.rate - s.el) < 0.02;
  const big = kind === "win" || kind === "goal";
  const push = big ? 0.12 + 0.05 * u : kind === "pick" || kind === "flop" ? 0.03 * u : 0;
  // (A blurred picture is drawn past the edges, which would fade out.)
  const z = still
    ? 1.08
    : 1 + push + ((runsOn && !big) || kind === "flop" ? 0 : 0.05 * Math.exp(-u * 7));
  // The big moment shakes the picture.
  const jolt = big ? 16 * Math.exp(-u * 6) : 0;
  const gray = s.over.gray ? (kind === "flop" ? clamp((u - 0.3) / 1.4) : 1) : 0;
  const looks = [
    still ? "blur(14px)" : "",
    gray ? `grayscale(${gray}) brightness(${1 - 0.18 * gray})` : "",
  ];
  ctx.filter = looks.join(" ").trim() || "none";
  ctx.drawImage(
    img,
    (W - W * z) / 2 + jolt * Math.sin(u * 71),
    (H - H * z) / 2 + jolt * Math.cos(u * 57),
    W * z,
    H * z,
  );
  img.close();
  ctx.filter = "none";
  DRAW[kind](s, t);
  if (!big && kind !== "end" && kind !== "map") hud(s, t);
  stamp(s, t);
  if (!scenes.some((x) => x.over.kind === "flop")) confetti(t - CUT.quiet[1]);
  caption(t);
}

/** The game's own sounds where the footage has them, as 16-bit mono (base64). */
async function sounds(): Promise<string> {
  const rate = 44100;
  const off = new OfflineAudioContext(1, Math.ceil(CUT.length * rate), rate);
  const audio = new PuttyAudio();
  const noise = off.createBuffer(1, rate, rate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < rate; i++) d[i] = Math.random() * 2 - 1;
  const master = off.createGain();
  master.connect(off.destination);
  Object.assign(audio, { ctx: off, master, noise });
  const cues = new Map<number, [Sfx, number][]>();
  const cue = (t: number, s: Sfx, k: number) => {
    // (The browser can only stop on whole blocks of 128 samples.)
    const at = Math.ceil((t * rate) / 128) * 128;
    if (t >= 0 && t < CUT.length - 0.05) cues.set(at, [...(cues.get(at) ?? []), [s, k]]);
  };
  for (const s of scenes) {
    const { over } = s;
    if (over.kind !== "flop")
      cue(s.at, over.kind === "hook" ? "thunk" : "whoosh", over.kind === "hook" ? 0.7 : 0.1);
    if (over.stamp) cue(s.at + (over.stampAt ?? 0), CUT.calm ? "tap" : "thunk", CUT.calm ? 0.4 : 1);
    if (over.kind === "signoff") cue(s.to, "thunk", 1);
    if (over.kind === "options") {
      if (over.count) for (const a of s.says.slice(-3)) cue(a, "tap", 1);
      if (s === scenes.find((x) => x.over.kind === "options"))
        for (const a of s.says.slice(0, 3)) cue(a, "thunk", 0.6);
    }
    if (over.kind === "pick") {
      const { spin = 0, reveal = 1 } = over;
      const steps = Math.max(4, Math.round((reveal - spin) * 11));
      for (let k = 1; k < steps; k++)
        cue(s.at + spin + (reveal - spin) * (1 - (1 - k / steps) ** (1 / 1.7)), "tap", 0.45);
      cue(s.at + reveal, "thunk", 1);
    }
    if (over.kind === "map") over.shots?.forEach((_, k) => cue(s.at + 0.35 + k * 0.4, "tap", 0.6));
    if (s.angle === "fly" || s.angle === "look" || s.rate <= 0) continue;
    const res = resultOf(s.shot);
    const until = s.el + (s.to - s.at) * s.rate;
    if (s.el < 0.2) cue(s.at + 0.02, PLAY[res.item].sfx, 0.9);
    for (const e of res.events) {
      const fx = EVENT_SFX[e.kind];
      if (fx && e.t >= s.el && e.t < until)
        cue(s.at + (e.t - s.el) / s.rate, fx, clamp(e.speed / 12, 0.15));
    }
  }
  if (!scenes.some((s) => s.over.kind === "flop")) {
    cue(CUT.quiet[1], "ace", 1);
    cue(CUT.quiet[1] + 0.05, "cheer", 1);
  }
  for (const [at, list] of cues) {
    const now = () => {
      for (const [s, k] of list) audio.play(s, k);
      if (at) void off.resume();
    };
    if (at) void off.suspend(at / rate).then(now);
    else now();
  }
  const pcm = (await off.startRendering()).getChannelData(0);
  const bytes = new Uint8Array(new Int16Array(pcm.map((v) => clamp(v, -1, 1) * 32767)).buffer);
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

await document.fonts.ready;
Object.assign(window, {
  edit: { show, sounds, still: () => cv.toDataURL("image/jpeg", 0.95) },
});
