/**
 * Turns content/doodle/ideas.json into Doodle sources wherever the data can be
 * fetched, and lists the rest as a to-do.
 *
 *   npm run doodle:ideas                    # build ideas that have no source file yet
 *   npm run doodle:ideas -- --refresh       # rebuild every buildable idea
 *   npm run doodle:ideas -- --only wiki-wordle
 *   npm run doodle:ideas -- --checked-by "Your Name"
 *
 * Kinds:
 * - wiki-chart: monthly or weekly English Wikipedia page views of an article
 *   (Wikimedia Pageviews API, CC0). Fetched politely: one request at a time,
 *   backing off on "too many requests".
 * - trends-csv: a Google Trends export a person saved as
 *   content/doodle/data/trends/<id>.csv (trends.google.com → the chart's
 *   download button). Never scraped.
 * - drawn / map: built by content/doodle/recipes (landmarks.py, geo.json); listed here
 *   as done or to-do.
 * Writes content/doodle/sources/<id>.json; review with npm run doodle:check.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import {
  type DoodleSource,
  trendSource,
  validateDoodleSource,
} from "../../src/games/doodle/logic.js";

import { args, flag, value } from "../lib/env.js";

interface Idea {
  id: string;
  kind: "wiki-chart" | "trends-csv" | "drawn" | "map";
  audience: "us" | "global";
  category?: string;
  title?: string;
  label?: string;
  article?: string;
  from?: string;
  to?: string;
  bucket?: "month" | "week";
  term?: string;
  region?: string;
  range?: string;
  /**
   * Days (YYYY-MM-DD) whose Wikipedia views are a one-off burst nobody searched for (no matching Google
   * Trends bump, e.g. a link or undetected bot). Weekly charts count each as the average of the
   * week's other days, so the chart shows real interest.
   */
  ignoreDays?: string[];
  /** built | skipped (with a note on why) */
  status?: string;
  note?: string;
}

const ROOT = path.join("content", "doodle");
const SOURCES = path.join(ROOT, "sources");
const TRENDS_DIR = path.join(ROOT, "data", "trends");
const UA = "ATLAS-Doodle/1.0 (https://study-atlas.com/support; daily puzzle content)";
const checkedBy = value("checked-by") ?? "awaiting first review";
const only = value("only");
void args;

const ideas: Idea[] = JSON.parse(fs.readFileSync(path.join(ROOT, "ideas.json"), "utf8")).ideas;
const exists = (id: string) => fs.existsSync(path.join(SOURCES, `${id}.json`));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** GET through curl (it honours the session's proxy settings everywhere), with polite back-off. */
async function getJson(url: string): Promise<unknown> {
  for (let attempt = 0; attempt < 6; attempt++) {
    let out = "";
    try {
      out = execFileSync("curl", ["-sS", "-A", UA, "-w", "\n%{http_code}", url], {
        encoding: "utf8",
      });
    } catch (err) {
      out = `\n000 ${(err as Error).message}`;
    }
    const cut = out.lastIndexOf("\n");
    const code = out.slice(cut + 1).trim();
    if (code === "200") return JSON.parse(out.slice(0, cut));
    if (code === "404") throw new Error("not found (check the article title)");
    await sleep(5000 * (attempt + 1)); // 429 or a hiccup: wait longer each time
  }
  throw new Error("Wikimedia kept refusing; try again later");
}

const ymd = (ym: string, end = false) => {
  const [y, m] = ym.split("-").map(Number);
  if (!end) return `${y}${String(m).padStart(2, "0")}0100`;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}${String(m).padStart(2, "0")}${last}00`;
};

async function wikiSeries(idea: Idea): Promise<Array<[string, number]>> {
  const daily = idea.bucket === "week";
  const url = `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/${encodeURIComponent((idea.article ?? "").replace(/ /g, "_"))}/${daily ? "daily" : "monthly"}/${ymd(idea.from ?? "2016-01")}/${ymd(idea.to ?? "2024-12", true)}`;
  const data = (await getJson(url)) as { items: Array<{ timestamp: string; views: number }> };
  const rows = data.items.map(
    (i) =>
      [
        `${i.timestamp.slice(0, 4)}-${i.timestamp.slice(4, 6)}-${i.timestamp.slice(6, 8)}`,
        i.views,
      ] as [string, number],
  );
  if (!daily) return rows.map(([d, v]) => [d.slice(0, 7), v]);
  // Weekly sums (Mondays), which tame day-to-day noise.
  const weeks = new Map<string, number>();
  const days = new Map<string, number>();
  const ignore = new Set(idea.ignoreDays ?? []);
  const kept = new Map<string, number[]>();
  const weekOf = (d: string) => {
    const t = new Date(`${d}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
    return t.toISOString().slice(0, 10);
  };
  for (const [d, v] of rows)
    if (!ignore.has(d)) kept.set(weekOf(d), [...(kept.get(weekOf(d)) ?? []), v]);
  for (const r of rows) {
    if (!ignore.has(r[0])) continue;
    const others = kept.get(weekOf(r[0])) ?? [];
    r[1] = others.length ? Math.round(others.reduce((a, b) => a + b, 0) / others.length) : 0;
  }
  for (const [d, v] of rows) {
    const t = new Date(`${d}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
    const k = t.toISOString().slice(0, 10);
    weeks.set(k, (weeks.get(k) ?? 0) + v);
    days.set(k, (days.get(k) ?? 0) + 1);
  }
  // Partial weeks at either end would read as a dip.
  return [...weeks].filter(([k]) => days.get(k) === 7);
}

const years = (from: string, to: string) =>
  from.slice(0, 4) === to.slice(0, 4) ? from.slice(0, 4) : `${from.slice(0, 4)}–${to.slice(0, 4)}`;

function scaleFor(points: Array<[string, number]>): { scale: number; unit: string } {
  const max = Math.max(...points.map(([, v]) => v));
  if (max >= 1e6) return { scale: 1e6, unit: "millions" };
  if (max >= 1e3) return { scale: 1e3, unit: "thousands" };
  return { scale: 1, unit: "" };
}

async function buildWiki(idea: Idea): Promise<DoodleSource> {
  const raw = await wikiSeries(idea);
  const { scale, unit } = scaleFor(raw);
  // Two decimals in millions, one in thousands: enough to keep the shape's detail.
  const dp = scale >= 1e6 ? 100 : 10;
  const points = raw.map(([d, v]) => [d, Math.round((v / scale) * dp) / dp] as [string, number]);
  const per = idea.bucket === "week" ? "weekly" : "monthly";
  return trendSource({
    id: idea.id,
    category: idea.category ?? "pop culture",
    title: `${per} Wikipedia views of ${idea.label}, ${years(points[0][0], points[points.length - 1][0])}${unit ? ` (${unit})` : ""}`,
    prompt: `Finish the chart: ${per} Wikipedia page views for ${idea.label}, ${years(points[0][0], points[points.length - 1][0])}.`,
    series: {
      measure: `English Wikipedia page views of “${idea.article}” (${per}${unit ? `, ${unit}` : ""})`,
      unit: "views by people (bots excluded)",
      points,
    },
    yMin: 0,
    provenance: {
      method: "open-data",
      source: "Wikimedia Pageviews API",
      license: "CC0 1.0 (Wikimedia pageview data)",
      url: `https://pageviews.wmcloud.org/?project=en.wikipedia.org&pages=${encodeURIComponent((idea.article ?? "").replace(/ /g, "_"))}`,
      attribution: "Wikimedia Foundation pageview statistics",
      checkedBy,
      notes: `Built by scripts/doodle/ideas.ts from content/doodle/ideas.json on ${new Date().toISOString().slice(0, 10)}.`,
    },
  });
}

async function main() {
  const built: string[] = [];
  const failed: string[] = [];
  const todo: string[] = [];
  for (const idea of ideas) {
    if (only && idea.id !== only) continue;
    if (idea.status === "skipped") continue;
    if (idea.kind === "drawn" || idea.kind === "map") {
      if (!exists(idea.id)) todo.push(`${idea.kind.padEnd(10)} ${idea.id}: ${idea.title ?? ""}`);
      continue;
    }
    if (exists(idea.id) && !flag("refresh")) continue;
    try {
      let source: DoodleSource | null = null;
      if (idea.kind === "wiki-chart") {
        source = await buildWiki(idea);
        await sleep(1500); // be polite to Wikimedia
      } else if (idea.kind === "trends-csv") {
        const csv = path.join(TRENDS_DIR, `${idea.id}.csv`);
        if (!fs.existsSync(csv)) {
          todo.push(
            `trends-csv ${idea.id}: export “${idea.term}” (${idea.region}, ${idea.range}) to ${csv}`,
          );
          continue;
        }
        execFileSync(
          "npx",
          [
            "tsx",
            "scripts/doodle/trend.ts",
            csv,
            "--format",
            "google",
            "--id",
            idea.id,
            "--title",
            idea.label ?? idea.term ?? idea.id,
            "--category",
            idea.category ?? "trends",
            "--region",
            idea.region ?? "United States",
            "--checked-by",
            checkedBy,
          ],
          { stdio: "inherit" },
        );
        built.push(idea.id);
        continue;
      }
      if (!source) continue;
      const check = validateDoodleSource(source);
      if (!check.ok) throw new Error(check.problems.join("; "));
      (source as DoodleSource & { audience?: string }).audience = idea.audience;
      fs.writeFileSync(path.join(SOURCES, `${idea.id}.json`), `${JSON.stringify(source)}\n`);
      built.push(idea.id);
      console.log(`✔ ${idea.id} (${source.series?.points.length} points)`);
    } catch (err) {
      failed.push(`${idea.id}: ${(err as Error).message}`);
      console.error(`✖ ${idea.id}: ${(err as Error).message}`);
    }
  }
  console.log(`\n${built.length} built, ${failed.length} failed.`);
  if (todo.length) console.log(`\nTo do (${todo.length}):\n  ${todo.join("\n  ")}`);
  if (built.length)
    console.log(
      "\nNext: python3 content/doodle/recipes/families.py content/doodle/sources && npm run doodle:check -- --verbose",
    );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
