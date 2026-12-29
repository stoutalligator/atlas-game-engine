// Films what a cut needs, one JPEG for every frame of the video: node scripts/promo-film.cjs <cut.json> <film dir> [part/parts] [seconds,…]
// With a list of seconds it only films those moments, to check with promo-edit.cjs before filming it all.
// Needs the playground running (PROMO_URL, default http://localhost:5230). Pictures already there are kept.
const { chromium } = require("playwright");
const { mkdirSync, existsSync, readFileSync, writeFileSync, renameSync } = require("node:fs");
const { FPS, framesOf } = require("./promo-frames.cjs");

const [file, out, part = "0/1", only] = process.argv.slice(2);
const [me, of] = part.split("/").map(Number);
const cut = JSON.parse(readFileSync(file, "utf8"));

/** Each picture once, a hole at a time (setting one up is slow). */
const jobs = new Map();
const frames = framesOf(cut);
const wanted = only ? only.split(",").map((s) => frames[Math.round(s * FPS)]) : frames;
for (const f of wanted) jobs.set(f.path, f);
const hole = (f) => `${cut.shots[f.shot].date}~${cut.shots[f.shot].variant}`;
const list = [...jobs.values()].sort((a, b) => hole(a).localeCompare(hole(b)));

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
  let made = 0;
  for (const [k, f] of list.entries()) {
    if (k % of !== me) continue;
    const path = `${out}/${f.path}`;
    if (existsSync(path)) continue;
    mkdirSync(path.replace(/\/[^/]*$/, ""), { recursive: true });
    const data = await page.evaluate(
      async ([s, angle, el]) => {
        // (The water and the flag move with the shot, so a picture is the same whichever cut it's for.)
        if (angle === "fly") await window.film.fly(s, el, 5 + el * 8);
        else if (angle === "look") await window.film.look(s, el, 5 + el * 8);
        else await window.film.shoot(s, el, angle, 5 + el);
        return window.film.still();
      },
      [cut.shots[f.shot], f.angle, f.el],
    );
    writeFileSync(`${path}.part`, Buffer.from(data.split(",")[1], "base64"));
    renameSync(`${path}.part`, path);
    made++;
  }
  console.log(`part ${part}: ${made} new pictures (${list.length} in the cut)`);
  await browser.close();
})();
