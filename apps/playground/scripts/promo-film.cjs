// Films a round's footage, one JPEG a frame: node scripts/promo-film.cjs <round.json> <out dir> [part/parts]
// Needs the playground running (PROMO_URL, default http://localhost:5230). Frames already there are kept.
const { chromium } = require("playwright");
const { mkdirSync, existsSync, readFileSync, writeFileSync } = require("node:fs");

const [file, out, part = "0/1"] = process.argv.slice(2);
const [me, of] = part.split("/").map(Number);
const round = JSON.parse(readFileSync(file, "utf8"));
const shots = round.log.map((s) => ({ date: round.date, variant: round.variant, ...s }));

/** Every clip: which shot, from where, and the moments of it (seconds into the shot, or 0 … 1 of the flyover). */
const clips = [{ name: "fly", shot: 0, angle: "fly", from: 0, to: 1, step: 1 / 125 }];
shots.forEach((s, i) => {
  const d = s.sec;
  const n = i + 1;
  const last = i === shots.length - 1;
  // A long shot: its start and its finish, the middle left out.
  if (d > 9) {
    clips.push({ name: `s${n}-chase`, shot: i, angle: "chase", from: 0, to: 4.5, step: 0.05 });
    clips.push({ name: `s${n}-end`, shot: i, angle: "chase", from: d - 3.4, to: d, step: 0.05 });
  } else clips.push({ name: `s${n}-chase`, shot: i, angle: "chase", from: 0, to: d, step: 1 / 30 });
  if (last || d < 4)
    clips.push({
      name: `s${n}-green`,
      shot: i,
      angle: "green",
      from: Math.max(0, d - (last ? 2.6 : 1.4)),
      to: d + 0.3,
      step: last ? 1 / 45 : 1 / 60,
    });
  if (d < 4)
    clips.push({ name: `s${n}-side`, shot: i, angle: "side", from: 0.1, to: 1.9, step: 1 / 30 });
});

(async () => {
  const browser = await chromium.launch({
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({
    viewport: { width: 540, height: 960 },
    deviceScaleFactor: 2,
  });
  // (Vite's live reload is cut off: a file saved elsewhere would restart the page halfway.)
  await page.routeWebSocket(/.*/, () => {});
  page.on("pageerror", (e) => console.error("page:", e.message));
  await page.goto(`${process.env.PROMO_URL ?? "http://localhost:5230"}/promo.html`);
  await page.waitForFunction(() => window.film);
  const list = [];
  let all = 0;
  for (const c of clips) {
    const n = Math.floor((c.to - c.from) / c.step) + 1;
    mkdirSync(`${out}/${c.name}`, { recursive: true });
    list.push({ ...c, frames: n });
    for (let k = 0; k < n; k++) {
      if (all++ % of !== me) continue;
      const path = `${out}/${c.name}/${String(k).padStart(4, "0")}.jpg`;
      if (existsSync(path)) continue;
      const at = c.from + k * c.step;
      const data = await page.evaluate(
        async ([s, angle, at, now]) => {
          if (angle === "fly") await window.film.fly(s, at, now);
          else await window.film.shoot(s, at, angle, now);
          return window.film.still();
        },
        [shots[c.shot], c.angle, at, 5 + k / 30],
      );
      writeFileSync(path, Buffer.from(data.split(",")[1], "base64"));
    }
  }
  if (!me) writeFileSync(`${out}/clips.json`, JSON.stringify(list, null, 1));
  console.log(`part ${part} done, ${all} frames in all`);
  await browser.close();
})();
