// Lays everything over the filmed pictures: node scripts/promo-edit.cjs <cut.json> <film dir> <out dir> [part/parts] [seconds,…]
// With a list of seconds it only draws those moments, to check. Part 0 also writes the game's sounds (sfx.raw).
const { chromium } = require("playwright");
const { mkdirSync, existsSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { FPS, framesOf } = require("./promo-frames.cjs");

const [file, film, out, part = "0/1", only] = process.argv.slice(2);
const [me, of] = part.split("/").map(Number);

(async () => {
  mkdirSync(out, { recursive: true });
  const all = framesOf(JSON.parse(readFileSync(file, "utf8")));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 540, height: 960 } });
  // (Vite's live reload is cut off: a file saved elsewhere would restart the page halfway.)
  await page.routeWebSocket(/.*/, () => {});
  page.on("pageerror", (e) => console.error("page:", e.message));
  await page.route("**/film/**", (r) => {
    const name = new URL(r.request().url()).pathname.replace("/film/", "");
    const path = name === "cut.json" ? file : join(film, name);
    return existsSync(path) ? r.fulfill({ body: readFileSync(path) }) : r.fulfill({ status: 404 });
  });
  await page.goto(`${process.env.PROMO_URL ?? "http://localhost:5230"}/promo-edit.html`);
  await page.waitForFunction(() => window.edit, null, { timeout: 60000 });
  const frames = only
    ? only.split(",").map((s) => Math.min(all.length - 1, Math.round(s * FPS)))
    : all.map((_, k) => k).filter((k) => k % of === me);
  for (const k of frames) {
    const data = await page.evaluate(
      async ([t, url]) => {
        await window.edit.show(t, url);
        return window.edit.still();
      },
      [k / FPS, `/film/${all[k].path}`],
    );
    writeFileSync(
      `${out}/${String(k).padStart(5, "0")}.jpg`,
      Buffer.from(data.split(",")[1], "base64"),
    );
  }
  if (!me && !only)
    writeFileSync(
      `${out}/sfx.raw`,
      Buffer.from(await page.evaluate(() => window.edit.sounds()), "base64"),
    );
  await browser.close();
})();
