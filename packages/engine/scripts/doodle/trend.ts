/**
 * Turns a data series into a Doodle trend source file. The source keeps the
 * numbers; the chart is drawn from them (never a screenshot).
 *
 * Google Trends: a person downloads the CSV from trends.google.com (the
 * download button on an "Interest over time" chart). No scraping: this only
 * converts the export.
 *
 *   npm run doodle:trend -- path/to/multiTimeline.csv --id trend-pumpkin-spice \
 *     --title 'US Google searches for "pumpkin spice", 2019–2024' --region "United States" --checked-by "Your Name"
 *
 * Any other CSV: name the columns and the provenance. Charts must be fun (what
 * people looked up), not official statistics: doodle:check rejects a chart whose
 * --source isn't in FUN_CHART_SOURCES (scripts/doodle/check.ts).
 *
 *   npm run doodle:trend -- views.csv --format csv --date-col Date --value-col Views \
 *     --id wiki-example --title "…" --source "Wikimedia Pageviews API" --license "CC0 1.0" \
 *     --url https://pageviews.wmcloud.org/ --checked-by "Your Name"
 *
 * Options: --filter "Country Name=Japan" (long CSVs), --y-fit (axis from just
 * under the lowest value), --scale 1e6 (show millions), --category (default "trends"), --monthly (average weekly/daily
 * points by month; default on for > 120 points), --yearly (average by year),
 * --y-min/--y-max (axis range), --out (default content/doodle/sources/<id>.json).
 */
import fs from "node:fs";
import path from "node:path";

import { trendSource, validateDoodleSource } from "../../src/games/doodle/logic.js";

import { args, fail, flag, value } from "../lib/env.js";

const file = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
if (!file || !fs.existsSync(file)) fail("Give the path to a Google Trends CSV export.");
const id = value("id");
const title = value("title");
const checkedBy = value("checked-by");
if (!id || !title || !checkedBy) fail("--id, --title and --checked-by are required.");

/** Parses Google Trends' CSV: a "Category:" line, a blank line, a header, then date,value rows. */
function parseTrendsCsv(text: string): { term: string; points: Array<[string, number]> } {
  const lines = text
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const headerAt = lines.findIndex((l) => /^(Week|Month|Day|Time),/i.test(l));
  if (headerAt < 0)
    throw new Error("No Week/Month/Day header row found; is this an Interest over time export?");
  const term = lines[headerAt]
    .split(",")
    .slice(1)
    .join(",")
    .replace(/:\s*\(.*\)$/, "")
    .trim();
  const points: Array<[string, number]> = [];
  for (const l of lines.slice(headerAt + 1)) {
    const [date, raw] = l.split(",");
    if (!/^\d{4}-\d{2}(-\d{2})?$/.test(date)) continue;
    // Google writes "<1" for tiny values.
    const v = raw?.trim() === "<1" ? 0.5 : Number(raw);
    if (Number.isFinite(v)) points.push([date, v]);
  }
  if (points.length < 8) throw new Error(`Only ${points.length} data points; need at least 8.`);
  return { term, points };
}

function monthly(points: Array<[string, number]>): Array<[string, number]> {
  const by = new Map<string, number[]>();
  for (const [d, v] of points) {
    const m = d.slice(0, 7);
    by.set(m, [...(by.get(m) ?? []), v]);
  }
  return [...by].map(([m, vs]) => [
    m,
    Math.round((vs.reduce((a, b) => a + b, 0) / vs.length) * 10) / 10,
  ]);
}

/** One CSV line, honouring double quotes ("Korea, Rep."). */
function csvCells(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

/** A plain CSV: pick the date and value columns by header name, optionally only rows where `filter` matches. */
function parseCsv(
  text: string,
  dateCol: string,
  valueCol: string,
  filter?: [string, string],
): Array<[string, number]> {
  const rows = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((l) => l.trim());
  const head = csvCells(rows[0]);
  const di = head.indexOf(dateCol);
  const vi = head.indexOf(valueCol);
  const fi = filter ? head.indexOf(filter[0]) : -1;
  if (di < 0 || vi < 0 || (filter && fi < 0))
    throw new Error(`Columns not found; the header is: ${head.join(", ")}`);
  const out: Array<[string, number]> = [];
  for (const r of rows.slice(1)) {
    const cells = csvCells(r);
    if (filter && cells[fi] !== filter[1]) continue;
    const v = Number(cells[vi]);
    if (cells[di] && cells[vi] && Number.isFinite(v)) out.push([cells[di].slice(0, 10), v]);
  }
  return out;
}

function yearly(points: Array<[string, number]>): Array<[string, number]> {
  const by = new Map<string, number[]>();
  for (const [d, v] of points) by.set(d.slice(0, 4), [...(by.get(d.slice(0, 4)) ?? []), v]);
  return [...by].map(([y, vs]) => [
    y,
    Math.round((vs.reduce((a, b) => a + b, 0) / vs.length) * 100) / 100,
  ]);
}

const text = fs.readFileSync(file, "utf8");
const isGoogle =
  (value("format") ?? (/^(Week|Month|Day|Time),/im.test(text) ? "google" : "csv")) === "google";
const today = new Date().toISOString().slice(0, 10);
const num = (k: string) => (value(k) !== undefined ? Number(value(k)) : undefined);
let points: Array<[string, number]>;
let series: { measure: string; unit?: string };
let provenance: Parameters<typeof trendSource>[0]["provenance"];
let yMin = num("y-min");
let yMax = num("y-max");
if (isGoogle) {
  const parsed = parseTrendsCsv(text);
  points = parsed.points;
  const region = value("region") ?? "Worldwide";
  series = {
    measure: `Google search interest: "${parsed.term}"`,
    unit: `${region}, relative interest 0–100`,
  };
  yMin ??= 0;
  yMax ??= 100;
  provenance = {
    method: "open-data",
    source: "Google Trends (manual CSV export)",
    license: "Google Trends data; attribution required",
    url: "https://trends.google.com/trends/explore",
    attribution: `Google Trends: "${parsed.term}", ${region}`,
    checkedBy,
    notes: `Imported from ${path.basename(file)} on ${today}.`,
  };
} else {
  const dateCol = value("date-col");
  const valueCol = value("value-col");
  const src = value("source");
  const license = value("license");
  if (!dateCol || !valueCol || !src || !license || !value("url"))
    fail("--format csv needs --date-col, --value-col, --source, --license and --url.");
  const where = value("filter");
  const eq = where?.indexOf("=") ?? -1;
  points = parseCsv(
    text,
    dateCol,
    valueCol,
    where && eq > 0 ? [where.slice(0, eq), where.slice(eq + 1)] : undefined,
  );
  series = { measure: value("measure") ?? valueCol, unit: value("unit") };
  provenance = {
    method: "open-data",
    source: src,
    license,
    url: value("url"),
    attribution: value("attribution"),
    checkedBy,
    notes: `Imported from ${path.basename(file)} (${valueCol}) on ${today}.`,
  };
}
const from = value("from");
const to = value("to");
points = points.filter(([d]) => (!from || d >= from) && (!to || d.slice(0, to.length) <= to));
if (flag("yearly")) points = yearly(points);
else if (
  value("monthly") !== "false" &&
  points.length > 120 &&
  /^\d{4}-\d{2}-\d{2}$/.test(points[0][0])
)
  points = monthly(points);
if (points.length < 8) fail(`Only ${points.length} points after filtering; need at least 8.`);
// --y-fit: start the axis just under the lowest value, so slow-moving series (population) show their shape.
if (flag("y-fit")) {
  const vs = points.map(([, v]) => v);
  const lo = Math.min(...vs);
  const hi = Math.max(...vs);
  yMin = lo - (hi - lo) * 0.08;
  yMax ??= hi;
}
// --scale 1e6: show values in millions (axis labels stay short).
const scale = Number(value("scale") ?? 1);
if (scale !== 1) {
  points = points.map(([d, v]) => [d, Math.round((v / scale) * 100) / 100]);
  if (yMin !== undefined) yMin /= scale;
  if (yMax !== undefined) yMax /= scale;
}
const source = trendSource({
  id,
  category: value("category") ?? "trends",
  title,
  series: { ...series, points },
  yMin,
  yMax,
  provenance,
});
const check = validateDoodleSource(source);
if (!check.ok) fail(`The source isn't valid: ${check.problems.join("; ")}`);
const out = value("out") ?? path.join("content", "doodle", "sources", `${id}.json`);
fs.writeFileSync(out, `${JSON.stringify(source, null, 1)}\n`);
console.log(
  `✔ Wrote ${out} (${points.length} points). Run npm run doodle:check, then doodle:pipeline.`,
);
