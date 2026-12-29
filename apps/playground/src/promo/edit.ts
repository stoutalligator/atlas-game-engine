import { EVENT_SFX, PLAY } from "../../../../packages/engine/src/games/putty/PuttyPlay";
// Cuts filmed footage into a video: which clip shows when, and everything laid over it (captions that
// follow the voice, item labels, the map, the end card), with the game's own sounds at their moments.
// The timing is all in cut.json, so it can be fitted to a recorded voice without filming again.
import { PuttyAudio, type Sfx } from "../../../../packages/engine/src/games/putty/audio";
import { holeFor } from "../../../../packages/engine/src/games/putty/day";
import { drawPlan } from "../../../../packages/engine/src/games/putty/holeRender";
import {
  type ItemId,
  type Swing,
  bagOf,
  frameAt,
  simulate,
} from "../../../../packages/engine/src/games/putty/items";
import { drawItemIcon } from "../../../../packages/engine/src/games/putty/sprites";
import GUIDE from "./cut.json";

interface Scene {
  at: number;
  to: number;
  clip: string;
  /** Moment of the clip it starts at, and how fast it plays. */
  el: number;
  rate: number;
  kind: string;
  shot?: number;
  /** The bag: when it's dealt, and how long the game's name shows first (seconds in). */
  deal?: number;
  title?: number;
  /** When "once" is said: the first item is crossed out (arcade look). */
  used?: number;
  /** Choosing what's next: when the bag starts to spin, and when it stops. */
  spin?: number;
  reveal?: number;
}
interface Line {
  at: number;
  to: number;
  text: string;
}
interface Clip {
  name: string;
  from: number;
  to: number;
  step: number;
  frames: number;
}
interface Round {
  date: string;
  variant: number;
  par: number;
  strokes: number;
  log: { item: ItemId; from: { x: number; y: number }; swing: Swing; far: number; left: number }[];
}

const W = 540;
const H = 960;
/** Clear of the buttons and text TikTok, Reels and Shorts lay over a video. */
const TOP = 118;
const CAPTION_Y = 640;
const FONT = '"Inter Display", Inter, sans-serif';
const YELLOW = "#ffe14d";
const INK = "#0b2b1d";
/** The cut fitted to a voice (promo-fit.py), or the guide one. */
const CUT: typeof GUIDE = await fetch("/film/cut.json").then((r) => (r.ok ? r.json() : GUIDE));
const { look, beat = 0 } = CUT as { look?: string; beat?: number };
/** The second look: pixel effects, captions in a box, a drawn chart, everything nodding to the beat. */
const ARCADE = look === "arcade";
const scenes = CUT.scenes as Scene[];
/** What's said when: a sentence at a time where that's known. */
const lines = (CUT.voice as (Line & { parts?: Line[] })[]).flatMap((v) => v.parts ?? [v]);
const names = CUT.names as Record<string, string>;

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

const [clips, round] = (await Promise.all(
  ["/film/clips.json", "/film/round.json"].map((u) => fetch(u).then((r) => r.json())),
)) as [Clip[], Round];
const hole = holeFor(round.date, round.variant);
const results = round.log.map((s) => simulate(hole, s.from, s.item, s.swing));

/** Pixel effects (sheets exported from pixelfx, MIT): each frame drawn big, with hard edges. */
interface Sheet {
  img: ImageBitmap;
  fps: number;
  loop: boolean;
  frames: number;
  size: [number, number];
  pivot: [number, number];
  columns: number;
}
const sheets = new Map<string, Sheet>();
if (ARCADE)
  for (const name of ["confetti", "firework-burst", "cartoon-pow", "collect-burst"]) {
    const { meta } = await fetch(`/film/fx/${name}.json`).then((r) => r.json());
    const { frameSize: size, ...rest } = meta.pixelfx;
    const img = await createImageBitmap(await fetch(`/film/fx/${name}.png`).then((r) => r.blob()));
    sheets.set(name, { ...rest, size, img });
  }
function effect(name: string, u: number, x: number, y: number, scale: number) {
  const f = sheets.get(name);
  if (!f || u < 0) return;
  let k = Math.floor(u * f.fps);
  if (f.loop) k %= f.frames;
  if (k >= f.frames) return;
  const [w, h] = f.size;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    f.img,
    (k % f.columns) * w,
    Math.floor(k / f.columns) * h,
    w,
    h,
    x - f.pivot[0] * scale,
    y - f.pivot[1] * scale,
    w * scale,
    h * scale,
  );
  ctx.imageSmoothingEnabled = true;
}
/** 1 on the beat, falling away after it. */
const nod = (t: number) => (beat ? Math.exp(-(t % beat) * 9) : 0);

const pictures = new Map<string, Promise<ImageBitmap>>();
function picture(name: string, el: number): Promise<ImageBitmap> {
  const c = clips.find((x) => x.name === name);
  if (!c) throw new Error(`no clip ${name}`);
  const k = clamp(Math.round((el - c.from) / c.step), 0, c.frames - 1);
  const url = `/film/${name}/${String(k).padStart(4, "0")}.jpg`;
  let p = pictures.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => r.blob())
      .then(createImageBitmap);
    pictures.set(url, p);
    // (A few at a time: they are large.)
    const first = pictures.size > 12 && pictures.keys().next().value;
    if (first) {
      void pictures.get(first)?.then((b) => b.close());
      pictures.delete(first);
    }
  }
  return p;
}

function outlined(text: string, x: number, y: number, px: number, fill: string) {
  font(px);
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(0,0,0,0.92)";
  ctx.lineWidth = px * 0.22;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

/** A few words at a time, the one being said lit up. */
function caption(t: number) {
  const line = lines.find((v) => t >= v.at && t < v.to + 0.1);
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
    if (next && (/[.?!,]$/.test(w) || (long + next.length > (ARCADE ? 12 : 17) && !lone)))
      groups.push([]);
  });
  const now = starts.reduce((a, s, i) => (t >= s ? i : a), 0);
  const g = groups.find((x) => x.includes(now)) as number[];
  const px = ARCADE ? 54 : 45;
  font(px);
  const shown = g.map((i) => words[i].replace(/[.,]+$/, "").toUpperCase());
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
      const y = r * (px + 9);
      if (ARCADE && g[k] === now) {
        // The word being said sits in a box.
        ctx.fillStyle = "#ff3d7f";
        ctx.beginPath();
        ctx.roundRect(x - 9, y - px * 0.6, ws[j] + 18, px * 1.14, 8);
        ctx.fill();
        font(px);
        ctx.fillStyle = "#fff";
        ctx.fillText(shown[k], x, y);
      } else outlined(shown[k], x, y, px, ARCADE || g[k] !== now ? "#fff" : YELLOW);
      x += ws[j] + gap;
    });
  });
  ctx.restore();
}

/** An item's picture on a white disc. */
function badge(item: ItemId, x: number, y: number, size: number, used = false) {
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

const nameOf = (i: number) => (names[round.log[i].item] ?? round.log[i].item).toUpperCase();

/** When the opening line gets to the first club. */
const namedAt = (_: Scene) => CUT.named;

/** The opening: each club slams in as it's named. */
function hook(s: Scene, t: number) {
  const i = s.shot ?? 0;
  // The first is named late, once the line has got to it.
  const from = i === 0 ? namedAt(s) : s.at;
  const k = pop(t - from);
  if (!k) return;
  effect("collect-burst", t - from, W / 2, 426, 5);
  ctx.save();
  ctx.translate(W / 2, 226);
  ctx.scale(k, k);
  ctx.rotate((1 - k) * -0.4);
  badge(round.log[i].item, 0, 0, 190);
  ctx.restore();
  ctx.save();
  ctx.globalAlpha = clamp((t - from) * 8);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  outlined(nameOf(i), W / 2, 362, 50, YELLOW);
  ctx.restore();
}

/** The whole bag, dealt out over the flight down the hole; the ones used later stay lit. */
function bag(s: Scene, t: number) {
  const all = [...bagOf(hole)];
  const u = t - s.at;
  if (s.title && u < s.title + 0.2) {
    const k = pop(u - 0.05) * clamp((s.title + 0.2 - u) * 5);
    ctx.save();
    ctx.translate(W / 2, 300);
    ctx.scale(k, k);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    outlined("PUTTY", 0, 0, 128, YELLOW);
    ctx.restore();
    return;
  }
  pill(`PAR ${round.par}  ·  ${Math.round(hole.length)} M`, W / 2, TOP + 12, 23, "#fff", INK);
  all.forEach((item, i) => {
    const k = pop(u - (s.deal ?? 0.25) - i * 0.09);
    if (!k) return;
    ctx.save();
    const x = W / 2 + ((i % 5) - (i < 5 ? 2 : 1.5)) * 84;
    const y = TOP + 96 + Math.floor(i / 5) * 86;
    // (Dealt like cards from below, in the arcade look.)
    const v = u - (s.deal ?? 0.25) - i * 0.09;
    const fly = ARCADE ? (1 - clamp(v / 0.24)) ** 2 : 0;
    ctx.translate(x + (W / 2 - x) * fly, y + 640 * fly);
    ctx.rotate(fly * 5);
    const kk = (ARCADE ? 1 : k) * (1 + 0.05 * nod(t));
    ctx.scale(kk, kk);
    const crossed = ARCADE && i === 0 && s.used !== undefined && u > s.used;
    badge(item, 0, 0, 74, crossed);
    if (crossed) {
      const c = 1 + 1.5 * Math.exp(-(u - (s.used ?? 0)) * 18);
      ctx.scale(c, c);
      ctx.lineCap = "round";
      for (const [col, lw] of [
        ["#fff", 19],
        ["#ff2d4a", 12],
      ] as const) {
        ctx.strokeStyle = col;
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(-24, -24);
        ctx.lineTo(24, 24);
        ctx.moveTo(24, -24);
        ctx.lineTo(-24, 24);
        ctx.stroke();
      }
    }
    ctx.restore();
  });
}

/** Who's playing, which stroke, with what, and how far it went. */
function shot(s: Scene, t: number) {
  const i = s.shot ?? 0;
  const first = scenes.find((x) => x.kind === "shot" && x.shot === i) as Scene;
  const k = pop(t - first.at);
  pill(CUT.tag, 32, TOP, 18, YELLOW, INK, true);
  ctx.save();
  ctx.translate(76, TOP + 74);
  ctx.scale(k, k);
  badge(round.log[i].item, 0, 0, 88);
  ctx.restore();
  ctx.save();
  ctx.globalAlpha = clamp((t - first.at) * 6);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  outlined(nameOf(i), 134, TOP + 58, 32, "#fff");
  outlined(`STROKE ${i + 1}`, 134, TOP + 94, 20, YELLOW);
  ctx.restore();
  effect("cartoon-pow", t - first.at - 0.02, 400, 430, 2.4);
  // How far it has gone, counting up as it flies.
  const res = results[i];
  const el = Math.min(res.duration, s.el + (t - s.at) * s.rate);
  const f = frameAt(res, el);
  const { from, far } = round.log[i];
  if (far < 20) return;
  const gone = el >= res.duration ? far : Math.hypot(f.x - from.x, f.y - from.y);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  outlined(`${Math.round(gone)} m`, W / 2, 300, 66, "#fff");
}

/** One stroke left: what's still in the bag goes round, and stops on the last item. */
function pick(s: Scene, t: number) {
  const u = t - s.at;
  const { spin = 0, reveal = 1 } = s;
  const last = round.log.length - 1;
  const gone = round.log.slice(0, last).map((l) => l.item);
  const left = [...bagOf(hole)].filter((i) => !gone.includes(i));
  pill(CUT.tag, 32, TOP, 18, YELLOW, INK, true);
  if (u < spin) {
    // Two strokes gone, one to go.
    round.log.forEach((l, i) => {
      const k = pop(u - 0.1 - i * 0.14);
      if (!k) return;
      ctx.save();
      ctx.translate(W / 2 + (i - last / 2) * 128, 270);
      ctx.scale(k, k);
      if (i < last) badge(l.item, 0, 0, 104, true);
      else {
        ctx.fillStyle = YELLOW;
        ctx.beginPath();
        ctx.arc(0, 0, 58 + 4 * Math.sin(u * 9), 0, 7);
        ctx.fill();
        font(70);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = INK;
        ctx.fillText("?", 0, 4);
      }
      ctx.restore();
    });
    return;
  }
  const on = u >= reveal;
  // Slowing down as it nears the end.
  const q = clamp((u - spin) / Math.max(0.1, reveal - spin));
  const steps = Math.max(4, Math.round((reveal - spin) * 11));
  const n = left.indexOf(round.log[last].item) - steps + Math.floor((1 - (1 - q) ** 1.7) * steps);
  const item = on ? round.log[last].item : left[((n % left.length) + left.length) % left.length];
  const k = on ? 0.75 + 0.45 * pop(u - reveal) : 0.85;
  if (on) {
    const b = clamp((u - reveal) / 0.45);
    ctx.strokeStyle = `rgba(255,225,77,${1 - b})`;
    ctx.lineWidth = 16 * (1 - b);
    ctx.beginPath();
    ctx.arc(W / 2, 262, 100 + b * 210, 0, 7);
    ctx.stroke();
  }
  if (on) {
    effect("collect-burst", u - reveal, W / 2, 500, 6);
  }
  ctx.save();
  ctx.translate(W / 2, 262);
  ctx.scale(k, k);
  badge(item, 0, 0, 200);
  ctx.restore();
  if (on) {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    outlined(nameOf(last), W / 2, 424, 50, YELLOW);
  }
}

const scoreName = () => {
  const under = round.strokes - round.par;
  return under <= -3 ? "ALBATROSS" : (["EAGLE", "BIRDIE", "PAR"][under + 2] ?? `+${under}`);
};

/** The score, slammed in as big as the screen takes. */
function win(s: Scene, t: number) {
  const u = t - s.at;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + u * 0.35;
    ctx.fillStyle = `rgba(255,225,77,${0.24 * clamp(u * 6) * clamp((s.to - t) * 5)})`;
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
  // Fireworks behind the word, one a beat.
  [
    [150, 250],
    [410, 200],
    [270, 330],
  ].forEach(([x, y], i) => effect("firework-burst", u + 0.42 - i * (beat || 0.5), x, y, 3));
  const text = `${scoreName()}!`;
  font(100);
  const fit = (W - 44) / (ctx.measureText(text).width / 100 + 0.22);
  // In from too big, then beating while it's held.
  const k = 1 + 1.6 * Math.exp(-u * 16) + 0.05 * Math.sin(u * 13) * Math.exp(-u * 1.5);
  ctx.save();
  ctx.translate(W / 2, 400);
  ctx.rotate(-0.07);
  ctx.scale(k, k);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  outlined(text, 0, 7, fit, "#ff5a1f");
  outlined(text, 0, 0, fit, YELLOW);
  ctx.restore();
  ctx.fillStyle = `rgba(255,255,255,${0.85 * Math.exp(-u * 11)})`;
  ctx.fillRect(0, 0, W, H);
}

const PATHS = ["#ffe14d", "#ff8a3d", "#ff5fa8", "#a78bfa", "#38bdf8"];

/** The round on the hole's own map: how it was done. */
function map(s: Scene, t: number) {
  const u = t - s.at;
  const k = pop(u);
  const w = 250;
  const h = 430;
  ctx.fillStyle = "rgba(5,25,16,0.55)";
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2, 374);
  ctx.scale(k, k);
  ctx.translate(-w / 2, -h / 2);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, 0, w, h, 22);
  ctx.clip();
  const at = drawPlan(ctx, hole, w, h, { ball: null, trail: [], aim: null });
  results.forEach((res, i) => {
    const f = clamp((u - 0.35 - i * 0.55) / 0.5);
    if (!f) return;
    ctx.strokeStyle = "rgba(0,0,0,0.45)";
    for (const [lw, col] of [
      [8, "rgba(0,0,0,0.45)"],
      [5, PATHS[i % PATHS.length]],
    ] as const) {
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      for (let j = 0; j <= 40; j++) {
        const q = at(frameAt(res, (res.duration * f * j) / 40));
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
  round.log.forEach((l, i) => {
    const kk = pop(u - 0.35 - i * 0.55);
    if (!kk) return;
    const a = at(l.from);
    ctx.save();
    // (Off to the side of the line, so the short last one doesn't sit on the pin.)
    ctx.translate(a[0] + (i % 2 ? -52 : 52), a[1] - (i === round.log.length - 1 ? 6 : 24));
    ctx.scale(kk, kk);
    badge(l.item, 0, 0, 58);
    ctx.restore();
  });
  ctx.restore();
  const score = scenes.some((x) => x.kind === "win")
    ? `${round.strokes} SHOTS · PAR ${round.par}`
    : `${scoreName()}!`;
  ctx.save();
  const j = pop(u - 0.05);
  ctx.translate(W / 2, TOP + 4);
  ctx.scale(j, j);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  outlined(score, 0, 0, score.length > 10 ? 44 : 62, YELLOW);
  ctx.restore();
}

const PINK = ["#ffe14d", "#ff5fa8", "#38bdf8", "#4ade80", "#fff"];
/** Confetti from when the last shot drops. */
function confetti(u: number) {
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
    ctx.fillStyle = PINK[i % PINK.length];
    ctx.fillRect(-6, -3.5, 12, 7);
    ctx.restore();
  }
}

/** The drawn chart, with what each shot was played with under it. */
function chart(s: Scene, t: number) {
  const total = round.log.reduce((a, l) => a + l.far, 0);
  let gone = 0;
  round.log.forEach((l, i) => {
    const mid = i === round.log.length - 1 ? total : gone + l.far / 2;
    gone += l.far;
    const k = pop(t - s.at - (i + 1) * beat);
    if (!k) return;
    ctx.save();
    // (Where the chart's ground is: see promo-recap.py.)
    ctx.translate(Math.min(W - 52, 48 + (444 * mid) / total), 502);
    ctx.scale(k, k);
    badge(l.item, 0, 0, 82);
    ctx.restore();
  });
}

function end(s: Scene, t: number) {
  const u = t - s.at;
  ctx.fillStyle = "rgba(6,38,25,0.72)";
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.save();
  ctx.translate(W / 2, 236);
  const k = pop(u) * (1 + 0.04 * nod(t));
  ctx.scale(k, k);
  outlined("CAN YOU", 0, 0, 62, "#fff");
  outlined(`BEAT ${round.strokes}?`, 0, 74, 84, YELLOW);
  ctx.restore();
  round.log.forEach((l, i) => {
    const q = pop(u - 0.3 - i * 0.12);
    if (!q) return;
    ctx.save();
    ctx.translate(W / 2 + (i - (round.log.length - 1) / 2) * 112, 420);
    ctx.scale(q, q);
    badge(l.item, 0, 0, 96);
    ctx.restore();
  });
  const j = pop(u - 0.7);
  if (j) {
    ctx.save();
    ctx.translate(W / 2, 532);
    ctx.scale(j, j);
    // Bigger while it's being read out.
    const site = lines.find((l) => l.text.includes("study-atlas"));
    const big = site ? pop(t - site.at - 0.25) : 0;
    ctx.translate(0, 14 * big);
    pill("games.study-atlas.com", 0, 0, 27 + 7 * big, YELLOW, INK);
    ctx.restore();
  }
}

/** Draws the video at `t` seconds. */
async function show(t: number, words = true): Promise<void> {
  const s = scenes.find((x) => t >= x.at && t < x.to) ?? scenes[scenes.length - 1];
  const img = await picture(s.clip, s.el + (t - s.at) * s.rate);
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.globalAlpha = 1;
  // A small punch in at each cut, easing off.
  const u = t - s.at;
  const still = s.kind === "map" || s.kind === "end";
  const push = s.kind === "win" ? 0.12 + 0.05 * u : s.kind === "pick" ? 0.03 * u : 0;
  const z = still || s.kind === "chart" ? 1 : 1 + push + 0.05 * Math.exp(-u * 7);
  // The birdie shakes the picture.
  const jolt = s.kind === "win" ? 16 * Math.exp(-u * 6) : 0;
  ctx.filter = s.kind === "map" || s.kind === "end" ? "blur(14px)" : "none";
  ctx.drawImage(
    img,
    (W - W * z) / 2 + jolt * Math.sin(u * 71),
    (H - H * z) / 2 + jolt * Math.cos(u * 57),
    W * z,
    H * z,
  );
  ctx.filter = "none";
  if (s.kind === "hook") hook(s, t);
  else if (s.kind === "bag") bag(s, t);
  else if (s.kind === "shot") shot(s, t);
  else if (s.kind === "pick") pick(s, t);
  else if (s.kind === "win") win(s, t);
  else if (s.kind === "chart") chart(s, t);
  else if (s.kind === "map") map(s, t);
  else end(s, t);
  if (!ARCADE) confetti(t - CUT.quiet[1]);
  else if (s.kind === "win")
    for (const x of [140, 400]) effect("confetti", t - CUT.quiet[1], x, 900, 4.4);
  if (words) caption(t);
}

/** The game's own sounds where the footage has them, as 16-bit stereo (base64). */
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
    if (s.kind !== "hook") cue(s.at, "whoosh", 0.12);
    if (s.shot === undefined) continue;
    const res = results[s.shot];
    const until = s.el + (s.to - s.at) * s.rate;
    if (s.el < 0.2) cue(s.at + 0.02, PLAY[res.item].sfx, 0.9);
    for (const e of res.events) {
      const fx = EVENT_SFX[e.kind];
      if (fx && e.t >= s.el && e.t < until)
        cue(s.at + (e.t - s.el) / s.rate, fx, clamp(e.speed / 12, 0.15));
    }
  }
  const hooks = scenes.filter((s) => s.kind === "hook");
  hooks.forEach((s, i) => cue(i ? s.at : namedAt(s), "thunk", 0.7));
  cue(CUT.quiet[1], "ace", 1);
  cue(CUT.quiet[1] + 0.05, "cheer", 1);
  for (const s of scenes) {
    if (s.kind !== "pick") continue;
    const { spin = 0, reveal = 1 } = s;
    const steps = Math.max(4, Math.round((reveal - spin) * 11));
    for (let k = 1; k < steps; k++)
      cue(s.at + spin + (reveal - spin) * (1 - (1 - k / steps) ** (1 / 1.7)), "tap", 0.45);
    cue(s.at + reveal, "thunk", 1);
  }
  for (const s of scenes)
    if (s.kind === "map") results.forEach((_, k) => cue(s.at + 0.35 + k * 0.55, "tap", 0.6));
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
  edit: {
    show,
    sounds,
    length: CUT.length,
    quiet: CUT.quiet,
    /** Each shot's path from the side, for drawing it elsewhere: metres along, metres up. */
    flights: results.map((r, i) =>
      Array.from({ length: 61 }, (_, j) => {
        const f = frameAt(r, (r.duration * j) / 60);
        const { from } = round.log[i];
        return [Math.hypot(f.x - from.x, f.y - from.y), f.z];
      }),
    ),
    still: () => cv.toDataURL("image/jpeg", 0.95),
  },
});
