/**
 * Redraws every trend source's chart from the numbers it stores (after a
 * change to how charts are drawn), keeping its axis range. No downloads.
 *
 *   npm run doodle:rerender
 */
import fs from "node:fs";
import path from "node:path";

import { type DoodleSource, trendSource } from "../../src/games/doodle/logic.js";

const dir = path.join("content", "doodle", "sources");
const num = (t: string) => {
  const m = /^(-?[\d.,]+)([kM]?)$/.exec(t.trim());
  if (!m) return undefined;
  const n = Number(m[1].replace(/,/g, ""));
  return m[2] === "M" ? n * 1e6 : m[2] === "k" ? n * 1e3 : n;
};
let n = 0;
for (const f of fs.readdirSync(dir)) {
  const file = path.join(dir, f);
  const s = JSON.parse(fs.readFileSync(file, "utf8")) as DoodleSource & { audience?: string };
  if (s.type !== "trend" || !s.series) continue;
  // The two y-axis labels are the last two: top (max) then bottom (min).
  const labels = s.labels ?? [];
  let yMax = num(labels[labels.length - 2]?.text ?? "");
  let yMin = num(labels[labels.length - 1]?.text ?? "");
  let { series, title, prompt } = s;
  // Wikipedia charts in thousands that reach a million read better in millions.
  const max = Math.max(...series.points.map(([, v]) => v));
  if (/\(thousands\)/.test(title) && max >= 1000) {
    series = {
      ...series,
      measure: series.measure.replace("thousands", "millions"),
      points: series.points.map(([d, v]) => [d, Math.round(v / 10) / 100]),
    };
    title = title.replace("(thousands)", "(millions)");
    yMax = undefined;
    yMin = 0;
  }
  const out = trendSource({
    id: s.id,
    category: s.category,
    title,
    prompt,
    series,
    provenance: s.provenance,
    height: s.height,
    yMin,
    yMax,
  });
  const next = {
    ...out,
    ...(s.family ? { family: s.family } : {}),
    ...(s.audience ? { audience: s.audience } : {}),
  };
  fs.writeFileSync(file, `${JSON.stringify(next)}\n`);
  n++;
}
console.log(`Redrew ${n} chart(s).`);
