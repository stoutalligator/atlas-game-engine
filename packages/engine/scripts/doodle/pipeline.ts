/**
 * The Doodle pipeline, step by step (the "Doodle pipeline" workflow runs it daily):
 *
 *   DATABASE_URL=… pnpm --filter @stoutalligator/engine doodle:pipeline
 *   … doodle:pipeline -- --force-generate --limit 150 --days 14
 *
 * 1. Sync human-checked sources from content/doodle/sources/*.json.
 * 2. Inspect inventory; below 120 approved-unused, cut new candidate variants (drafts).
 * 3. Fill the next 14 days of the schedule from approved variants.
 * 4. Check the scheduled puzzles' labels fit on the board.
 * 5. Report. Alerts are the host's job: this prints what an alert would say.
 * Nothing is approved here: drafts wait in the review queue.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

import { doodleAlert } from "../../src/games/doodle/content/alerts.js";
import {
  generateDoodleCandidates,
  scheduleDoodles,
  scheduledLabelProblems,
  syncDoodleSources,
} from "../../src/games/doodle/content/pipeline.js";
import { doodleStatus } from "../../src/games/doodle/content/rules.js";
import {
  DOODLE_SOURCE_DIR,
  loadDoodleSourceFiles,
} from "../../src/games/doodle/content/sourceFiles.js";
import { flag, notice, pickDatabase, value, warn } from "../lib/env.js";

const { envName, host, db } = pickDatabase("Doodle");
const sourceDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  DOODLE_SOURCE_DIR,
);

async function main() {
  console.log(`Doodle pipeline → ${envName} (${host})\n`);

  const { sources, errors, allIds } = loadDoodleSourceFiles(sourceDir);
  for (const e of errors) warn(`source skipped: ${e}`);
  const sync = await syncDoodleSources(db, sources, allIds);
  console.log(
    `1. Sources: ${sources.length} in files; ${sync.created.length} new, ${sync.updated.length} updated, ` +
      `${sync.deleted.length + sync.removed.length} taken out (${sync.deleted.length} never played, deleted).`,
  );
  for (const w of sync.warnings) warn(w);

  const before = await doodleStatus(db);
  console.log(
    `2. Inventory: ${before.reserve} approved unused (${before.level}), ${before.pending} awaiting review.`,
  );
  const gen = await generateDoodleCandidates(db, {
    force: flag("force-generate"),
    limit: Number(value("limit") ?? 150),
  });
  if (gen.skipped) console.log(`   Generation skipped: ${gen.skipped}.`);
  else console.log(`   Generated ${gen.created.length} candidate(s) for review.`);
  if (gen.noCandidates.length) warn(`no valid cut for: ${gen.noCandidates.join(", ")}`);
  if (gen.retired.length) console.log(`   Retired exhausted source(s): ${gen.retired.join(", ")}`);

  const sched = await scheduleDoodles(db, { days: Number(value("days") ?? 14) });
  console.log(
    `3. Schedule: ${sched.added.length} day(s) added; planned through ${sched.through ?? "—"}.`,
  );
  for (const a of sched.added) console.log(`   ${a.date}  ${a.variantId}`);
  for (const w of sched.warnings) warn(w);

  const status = await doodleStatus(db);
  console.log(
    `4. Status: reserve ${status.reserve} (easy ${status.reserveByDifficulty.easy} / medium ${status.reserveByDifficulty.medium} / hard ${status.reserveByDifficulty.hard}), ` +
      `${status.level}; ${status.daysAhead} day(s) planned ahead; ${status.pending} awaiting review.`,
  );
  const labelProblems = await scheduledLabelProblems(db);
  if (labelProblems.length) for (const p of labelProblems) warn(`label off the board: ${p}`);
  else console.log("   Labels: every scheduled puzzle's labels fit on the board.");
  if (gen.created.length)
    notice(`${gen.created.length} new Doodle candidate(s) are ready for review.`);
  const alert = doodleAlert(status, { envLabel: envName, labelProblems });
  console.log(alert ? `   Alert for the host to send: ${alert.headline}` : "   No alert needed.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
