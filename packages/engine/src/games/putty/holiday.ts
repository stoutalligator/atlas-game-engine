// Holidays: a day's dressing on top of its hole. Snow and presents at
// Christmas, fireworks at New Year and on the Fourth of July, fog and
// pumpkins at Halloween, hearts on Valentine's Day. Drawing only: the hole
// itself (and so its fingerprint and how it plays) is the one the date
// always had.

import type { Projector } from "./render.js";

export type HolidayId = "christmas" | "newYear" | "halloween" | "july4" | "valentine";

export interface Holiday {
  id: HolidayId;
  /** For the title card. */
  greeting: string;
  /** The flag's colour, and the tee markers'. */
  flag: string;
  marker: "present" | "pumpkin" | "heart" | "star";
}

const HOLIDAYS: Record<HolidayId, Holiday> = {
  christmas: { id: "christmas", greeting: "Merry Christmas", flag: "#dc2626", marker: "present" },
  newYear: { id: "newYear", greeting: "Happy New Year", flag: "#facc15", marker: "star" },
  halloween: { id: "halloween", greeting: "Happy Halloween", flag: "#f97316", marker: "pumpkin" },
  july4: { id: "july4", greeting: "Happy Fourth of July", flag: "#2563eb", marker: "star" },
  valentine: {
    id: "valentine",
    greeting: "Happy Valentine's Day",
    flag: "#ec4899",
    marker: "heart",
  },
};

/** The holiday on a date ("YYYY-MM-DD"), if any. */
export function holidayFor(date: string | undefined): Holiday | null {
  if (!date) return null;
  const md = date.slice(5);
  if (md >= "12-24" && md <= "12-26") return HOLIDAYS.christmas;
  if (md === "12-31" || md === "01-01") return HOLIDAYS.newYear;
  if (md === "10-31") return HOLIDAYS.halloween;
  if (md === "07-04") return HOLIDAYS.july4;
  if (md === "02-14") return HOLIDAYS.valentine;
  return null;
}

type Ctx = CanvasRenderingContext2D;

/** A steady pseudo-random number for index i. */
const rnd = (i: number) => {
  const n = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return n - Math.floor(n);
};

/** A tee marker for the holiday, standing on the ground at (x, y) with radius r. */
export function drawHolidayMarker(ctx: Ctx, hol: Holiday, x: number, y: number, r: number): void {
  ctx.save();
  switch (hol.marker) {
    case "present": {
      const s = r * 1.1;
      ctx.fillStyle = "#16a34a";
      ctx.fillRect(x - s, y - s * 1.6, s * 2, s * 1.6);
      ctx.fillStyle = "#15803d";
      ctx.fillRect(x + s * 0.2, y - s * 1.6, s * 0.8, s * 1.6);
      ctx.fillStyle = "#fde047";
      ctx.fillRect(x - s * 0.18, y - s * 1.6, s * 0.36, s * 1.6);
      ctx.beginPath();
      ctx.ellipse(x - s * 0.35, y - s * 1.75, s * 0.35, s * 0.2, -0.5, 0, Math.PI * 2);
      ctx.ellipse(x + s * 0.35, y - s * 1.75, s * 0.35, s * 0.2, 0.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "pumpkin": {
      const s = r * 1.15;
      ctx.fillStyle = "#c2410c";
      ctx.beginPath();
      ctx.ellipse(x, y - s * 0.8, s * 1.2, s * 0.85, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#f97316";
      ctx.beginPath();
      ctx.ellipse(x - s * 0.15, y - s * 0.85, s * 0.75, s * 0.75, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#3f6212";
      ctx.fillRect(x - s * 0.1, y - s * 1.85, s * 0.2, s * 0.4);
      if (s > 4) {
        ctx.fillStyle = "#fde047";
        ctx.beginPath();
        ctx.moveTo(x - s * 0.5, y - s * 0.95);
        ctx.lineTo(x - s * 0.25, y - s * 1.2);
        ctx.lineTo(x - s * 0.05, y - s * 0.95);
        ctx.moveTo(x + s * 0.05, y - s * 0.95);
        ctx.lineTo(x + s * 0.3, y - s * 1.2);
        ctx.lineTo(x + s * 0.5, y - s * 0.95);
        ctx.fill();
      }
      break;
    }
    case "heart":
      heart(ctx, x, y - r * 1.1, r * 1.2, "#ec4899");
      break;
    case "star":
      star(ctx, x, y - r * 1.1, r * 1.25, hol.flag);
      break;
  }
  ctx.restore();
}

function heart(ctx: Ctx, x: number, y: number, s: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.9);
  ctx.bezierCurveTo(x - s * 1.4, y - s * 0.1, x - s * 0.6, y - s * 1.1, x, y - s * 0.35);
  ctx.bezierCurveTo(x + s * 0.6, y - s * 1.1, x + s * 1.4, y - s * 0.1, x, y + s * 0.9);
  ctx.fill();
}

function star(ctx: Ctx, x: number, y: number, s: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    const rr = k % 2 ? s * 0.45 : s;
    const px = x + Math.cos(a) * rr;
    const py = y + Math.sin(a) * rr;
    if (k) ctx.lineTo(px, py);
    else ctx.moveTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

const FIREWORK_COLORS: Record<string, string[]> = {
  newYear: ["#facc15", "#f472b6", "#38bdf8", "#a3e635", "#ffffff"],
  july4: ["#ef4444", "#ffffff", "#3b82f6"],
};

/**
 * The holiday's weather over the whole view, drawn last: snowfall, fireworks
 * in the sky, Halloween's dusk and fog, Valentine's hearts drifting up.
 */
export function drawHolidayOverlay(
  ctx: Ctx,
  P: Projector,
  hol: Holiday,
  now: number,
  /** The day already has its own rain or snow: no holiday snow on top of it. */
  falling = false,
): void {
  const { w, h } = P.view;
  const horizon = P.view.cy - P.view.focal * Math.tan(P.cam.pitch);
  ctx.save();
  switch (hol.id) {
    case "christmas": {
      if (falling) break;
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      for (let i = 0; i < 90; i++) {
        const l = 0.4 + rnd(i) * 0.6;
        const y = ((rnd(i + 500) + now * 0.06 * l) % 1) * h;
        const x = (((rnd(i + 900) + Math.sin(now * 0.7 + i) * 0.01) % 1) + 1) % 1;
        ctx.beginPath();
        ctx.arc(x * w, y, 0.8 + l * 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "newYear":
    case "july4": {
      // A burst every second or so, somewhere in the sky above the horizon.
      const colors = FIREWORK_COLORS[hol.id];
      const top = Math.max(30, horizon - P.view.focal * 0.5);
      const PERIOD = 1.1;
      ctx.globalCompositeOperation = "lighter";
      for (let k = 0; k < 3; k++) {
        const n = Math.floor(now / PERIOD) - k;
        const age = now - n * PERIOD;
        const life = 2.2;
        if (age < 0 || age > life) continue;
        const cx = w * (0.15 + rnd(n) * 0.7);
        const cy = top + (horizon - top) * (0.15 + rnd(n + 77) * 0.5);
        if (cy > horizon - 20) continue;
        const color = colors[n % colors.length < 0 ? 0 : Math.abs(n) % colors.length];
        const R = Math.min(w, h) * (0.08 + rnd(n + 33) * 0.06) * Math.min(1, age / 0.5);
        const fade = 1 - age / life;
        ctx.globalAlpha = Math.max(0, fade);
        ctx.fillStyle = color;
        for (let s = 0; s < 18; s++) {
          const a = (s / 18) * Math.PI * 2 + rnd(n + s) * 0.2;
          const drop = age * age * 6;
          ctx.beginPath();
          ctx.arc(cx + Math.cos(a) * R, cy + Math.sin(a) * R + drop, 1.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case "halloween": {
      // Dusk, and low fog drifting across the ground.
      ctx.globalCompositeOperation = "multiply";
      ctx.fillStyle = "rgba(120,70,150,0.28)";
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = "source-over";
      for (let i = 0; i < 6; i++) {
        const y = horizon + (h - horizon) * (0.05 + i * 0.16);
        const x = ((now * 8 * (1 + i * 0.2) + rnd(i) * w) % (w * 1.6)) - w * 0.3;
        const g = ctx.createRadialGradient(x, y, 0, x, y, w * 0.45);
        g.addColorStop(0, "rgba(230,225,240,0.28)");
        g.addColorStop(1, "rgba(230,225,240,0)");
        ctx.fillStyle = g;
        ctx.fillRect(x - w * 0.45, y - w * 0.2, w * 0.9, w * 0.4);
      }
      break;
    }
    case "valentine": {
      for (let i = 0; i < 14; i++) {
        const l = 0.5 + rnd(i) * 0.5;
        const y = h - ((rnd(i + 40) + now * 0.035 * l) % 1) * h;
        const x = w * rnd(i + 80) + Math.sin(now + i) * 8;
        ctx.globalAlpha = 0.55;
        heart(ctx, x, y, 4 + l * 5, i % 3 ? "#f472b6" : "#ef4444");
      }
      break;
    }
  }
  ctx.restore();
}
