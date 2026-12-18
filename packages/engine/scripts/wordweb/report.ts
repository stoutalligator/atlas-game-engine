/**
 * Prints a WordWeb puzzle's validation report — the answers, grid, unlock
 * tree, difficulty breakdown and every validator result. For developers only;
 * none of this reaches players beyond the puzzle itself.
 *
 *   pnpm --filter @stoutalligator/engine wordweb:report -- 2026-11-02      # a queued date
 *   pnpm --filter @stoutalligator/engine wordweb:report -- evergreen       # list evergreen puzzles
 */
import {
  HOUSEHOLD_PETS,
  type WordWebRecord,
  cellsOf,
  recordForDate,
} from "../../src/games/wordweb/logic.js";

import { openQueue, todayKey } from "./content";

const which = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? todayKey();
const { queue } = await openQueue();

function print(record: WordWebRecord, source: string) {
  const p = record.puzzle;
  console.log(`\n${p.id}  (${source})`);
  console.log(`${p.category} · ${p.difficulty} · score ${p.difficultyScore} · ${p.rows}×${p.cols}`);
  const grid = Array.from({ length: p.rows }, () => Array<string>(p.cols).fill("·"));
  for (const a of p.answers)
    cellsOf(a).forEach(([r, c], i) => {
      grid[r][c] = a.grid[i];
    });
  console.log(`\n${grid.map((row) => `  ${row.join(" ")}`).join("\n")}\n`);
  const meta = new Map(record.answers.map((a) => [a.id, a]));
  const walk = (parent: string | null, depth: number) => {
    for (const a of p.answers.filter((x) => x.parent === parent)) {
      const pad = "  ".repeat(depth + 1);
      const how =
        a.id === p.start ? `start, reveals ${p.revealed.map((i) => a.grid[i]).join("")}` : "";
      console.log(`${pad}${a.grid} (${a.direction} @ ${a.row},${a.col}${how ? `, ${how}` : ""})`);
      console.log(
        `${pad}  fit: ${meta.get(a.id)?.fit} · familiarity ${a.familiarity} · alternates ${a.alternates.join(", ") || "—"}`,
      );
      walk(a.id, depth + 1);
    }
  };
  walk(null, 0);
  const d = record.validation.difficulty;
  console.log(`\nDifficulty ${d.score} (target ${d.target.join("–")}):`);
  for (const [k, v] of Object.entries(d.components))
    console.log(`  ${k.padEnd(22)} ${String(v).padEnd(6)} × ${d.weights[k]}`);
  for (const group of ["layout", "graph", "safety", "recurrence"] as const) {
    const results = record.validation[group];
    const bad = results.filter((r) => !r.ok);
    console.log(
      `${group}: ${results.length - bad.length}/${results.length} pass${bad.length ? ` — ${bad.map((b) => `${b.rule}: ${b.detail}`).join("; ")}` : ""}`,
    );
  }
  const g = record.generation;
  console.log(
    `generation: ${g.generator}@${g.generatorVersion}, ${g.pipelineVersion}, ${g.generatedAt}, attempt ${g.attempts}, ${g.constructionAttempts} placements tried, ${g.rejected.length} rejected attempt(s)`,
  );
}

if (which === "evergreen") {
  for (const r of queue.evergreen) print(r, "evergreen");
  if (!queue.evergreen.length) print(HOUSEHOLD_PETS, "built-in fixture");
} else {
  const { record, source } = recordForDate(queue, which);
  print(
    record,
    source === "scheduled" ? `scheduled for ${which}` : `${source} fallback for ${which}`,
  );
}
