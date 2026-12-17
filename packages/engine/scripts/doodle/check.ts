/**
 * Checks every Doodle source file without touching a database: shape,
 * provenance, complexity, labels that run off the board, charts that aren't
 * fun (see FUN_CHART_SOURCES), and how many valid variants each source yields.
 *
 *   pnpm --filter @stoutalligator/engine doodle:check            # summary
 *   pnpm --filter @stoutalligator/engine doodle:check -- --verbose   # every source's variants
 *
 * Exits non-zero when a source file is invalid, so CI can run it.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

import { doodleLabelProblems } from "../../src/games/doodle/content/labels.js";
import {
  DOODLE_SOURCE_DIR,
  loadDoodleSourceFiles,
} from "../../src/games/doodle/content/sourceFiles.js";
import { pickDoodleVariants } from "../../src/games/doodle/logic.js";
import { DOODLE_DIFFICULTIES } from "../../src/games/doodle/schedule.js";

const verbose = process.argv.includes("--verbose");
/**
 * Charts must be fun, not informative: they show what people looked up (a song
 * every December, a game's boom and fade, leap-year curiosity), never official
 * statistics (GDP, population, prices, climate series). A chart's data must
 * come from one of these. Add a source here only for data that is just as
 * playful (people's interest in something), never for economic or government series.
 */
const FUN_CHART_SOURCES = ["Wikimedia Pageviews API", "Google Trends"];
const notFun: string[] = [];
const { sources, errors } = loadDoodleSourceFiles(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", DOODLE_SOURCE_DIR),
);
const byType = new Map<string, number>();
const byCat = new Map<string, number>();
const byDiff = Object.fromEntries(DOODLE_DIFFICULTIES.map((d) => [d, 0])) as Record<string, number>;
let variants = 0;
const weak: string[] = [];
const labelErrors: string[] = [];
for (const s of sources) {
  byType.set(s.type, (byType.get(s.type) ?? 0) + 1);
  byCat.set(s.category, (byCat.get(s.category) ?? 0) + 1);
  for (const p of doodleLabelProblems(s)) labelErrors.push(`${s.id}: ${p}`);
  if (s.type === "trend" && !FUN_CHART_SOURCES.some((f) => s.provenance.source.startsWith(f)))
    notFun.push(`${s.id} (${s.provenance.source})`);
  const vs = pickDoodleVariants(s);
  variants += vs.length;
  for (const v of vs) byDiff[v.difficulty]++;
  if (vs.length === 0) weak.push(s.id);
  if (verbose)
    console.log(
      `${s.id.padEnd(32)} ${vs.map((v) => `${v.difficulty}:${Math.round(v.metrics.visibility * 100)}% ${v.mask.strategy}`).join("  ") || "(no valid cut)"}`,
    );
}
const fmt = (m: Map<string, number>) =>
  [...m]
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${k} ${n}`)
    .join(", ");
console.log(`\n${sources.length} source(s) → ${variants} candidate variant(s)`);
console.log(`  by difficulty: easy ${byDiff.easy}, medium ${byDiff.medium}, hard ${byDiff.hard}`);
console.log(`  by type: ${fmt(byType)}`);
console.log(`  by category: ${fmt(byCat)}`);
if (weak.length) console.log(`\n⚠ No valid cut (fix or remove): ${weak.join(", ")}`);
if (labelErrors.length)
  console.error(
    `\n✖ ${labelErrors.length} label(s) don't fit on the board:\n  ${labelErrors.join("\n  ")}`,
  );
if (errors.length)
  console.error(`\n✖ ${errors.length} invalid source(s):\n  ${errors.join("\n  ")}`);
if (notFun.length)
  console.error(
    `\n✖ ${notFun.length} chart(s) aren't fun: charts show what people looked up (Wikipedia views, Google Trends), not official statistics:\n  ${notFun.join("\n  ")}`,
  );
if (errors.length || labelErrors.length || notFun.length) process.exit(1);
