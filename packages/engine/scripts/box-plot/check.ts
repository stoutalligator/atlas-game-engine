/**
 * Checks every Box Plot source without touching a database: the drawn shapes
 * in content/box-plot/sources/*.json (format, who drew them, the engine's
 * validator) and the boards each source makes, library included.
 *
 *   pnpm --filter @stoutalligator/engine box-plot:check              # summary
 *   pnpm --filter @stoutalligator/engine box-plot:check -- --verbose # every drawn source's boards and metrics
 *
 * Exits non-zero when a source file is invalid, so CI can run it.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  BOX_PLOT_SOURCE_DIR,
  librarySources,
  loadBoxPlotSourceFiles,
} from "../../src/games/box-plot/content/sourceFiles.js";
import {
  BOX_PLOT_WEEK,
  type BoxPlotPoolItem,
  fitsSlot as boxPlotFitsSlot,
} from "../../src/games/box-plot/schedule.js";
import { boxPlotCandidates } from "../../src/games/box-plot/variants.js";

const verbose = process.argv.includes("--verbose");
const { sources: drawn, errors } = loadBoxPlotSourceFiles(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", BOX_PLOT_SOURCE_DIR),
);
const all = [...librarySources(), ...drawn];
const items: BoxPlotPoolItem[] = [];
const byKey: Record<string, number> = {};
const empty: string[] = [];
for (const s of all) {
  const { candidates, problems } = boxPlotCandidates(s.picture);
  if (!candidates.length) empty.push(`${s.id}: ${Object.values(problems).flat().join("; ")}`);
  for (const c of candidates) {
    byKey[`${c.kind}/${c.difficulty}`] = (byKey[`${c.kind}/${c.difficulty}`] ?? 0) + 1;
    items.push({
      id: `${s.id}~${c.key}`,
      sourceId: s.id,
      kind: c.kind,
      size: Math.max(c.metrics.width, c.metrics.height),
      difficulty: c.difficulty,
      effort: c.effort,
      approvedAt: "",
    });
    if (verbose && s.origin === "file") {
      const m = c.metrics;
      console.log(
        `${s.id.padEnd(28)} ${c.key.padEnd(6)} ${c.kind.padEnd(10)} ${c.difficulty.padEnd(6)} effort ${String(c.effort).padStart(3)}  ` +
          `${m.width}×${m.height} ${m.cells} cells, ${m.passes} passes, ${m.corners} corner(s)${m.zeroCorners ? ` (${m.zeroCorners} zero)` : ""}, outline ${Math.round(m.outlineFill * 100)}%`,
      );
    }
  }
}
console.log(`\n${all.length} source(s) (${drawn.length} drawn) → ${items.length} board(s)`);
console.log(
  `  by kind/difficulty: ${Object.entries(byKey)
    .sort()
    .map(([k, n]) => `${k} ${n}`)
    .join(", ")}`,
);
const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
console.log(
  `  fit each weekday: ${[1, 2, 3, 4, 5, 6, 0].map((d) => `${names[d]} ${items.filter((v) => boxPlotFitsSlot(v, BOX_PLOT_WEEK[d])).length}`).join(" · ")}`,
);
if (empty.length) console.log(`\n⚠ Makes no board:\n  ${empty.join("\n  ")}`);
if (errors.length) {
  console.error(`\n✖ ${errors.length} invalid source(s):\n  ${errors.join("\n  ")}`);
  process.exit(1);
}
