/**
 * The Box Plot pipeline, step by step (the "Box Plot pipeline" workflow runs it daily):
 *
 *   DATABASE_URL=… pnpm --filter @stoutalligator/engine box-plot:pipeline   # sync, generate, schedule, report
 *   DATABASE_URL=… pnpm --filter @stoutalligator/engine box-plot:pipeline
 *
 * 1. Sync the engine library and content/box-plot/sources/*.json.
 * 2. Make every board each source gives that isn't in the bank (library squares
 *    arrive approved; carved silhouettes and drawn shapes are drafts).
 * 3. Fill 14 days from the day after tomorrow with approved boards.
 * 4. Report. Alerts are the host's job: this prints what an alert would say.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  boxPlotAlert,
  reserveLine,
  thinWeekdays,
} from "../../src/games/box-plot/content/alerts.js";
import {
  generateBoxPlotBoards,
  scheduleBoxPlots,
  syncBoxPlotSources,
} from "../../src/games/box-plot/content/pipeline.js";
import { boxPlotStatus } from "../../src/games/box-plot/content/rules.js";
import {
  BOX_PLOT_SOURCE_DIR,
  librarySources,
  loadBoxPlotSourceFiles,
} from "../../src/games/box-plot/content/sourceFiles.js";
import { notice, pickDatabase, value, warn } from "../lib/env.js";

const { envName, host, db } = pickDatabase("Box Plot");
const sourceDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  BOX_PLOT_SOURCE_DIR,
);

async function main() {
  console.log(`Box Plot pipeline → ${envName} (${host})\n`);

  const { sources: drawn, errors, fileIds } = loadBoxPlotSourceFiles(sourceDir);
  for (const e of errors) warn(`source skipped: ${e}`);
  const library = librarySources();
  const sync = await syncBoxPlotSources(db, [...library, ...drawn], fileIds);
  console.log(
    `1. Sources: ${library.length} library + ${drawn.length} drawn; ${sync.created.length} new, ${sync.updated.length} updated, ` +
      `${sync.deleted.length + sync.removed.length} taken out.`,
  );
  for (const w of sync.warnings) warn(w);

  const gen = await generateBoxPlotBoards(db);
  console.log(
    `2. Boards: ${gen.drafts.length} new draft(s) for review, ${gen.libraryApproved} library square(s) added to the bank` +
      `${gen.dropped.length ? `, ${gen.dropped.length} waiting board(s) remade` : ""}.`,
  );
  if (gen.noBoards.length) console.log(`   No valid board: ${gen.noBoards.length} source(s).`);

  const sched = await scheduleBoxPlots(db, { days: Number(value("days") ?? 14) });
  console.log(
    `3. Schedule: ${sched.added.length} day(s) added; planned through ${sched.through ?? "—"}.`,
  );
  for (const a of sched.added) console.log(`   ${a.date}  ${a.variantId}`);
  for (const w of sched.warnings) warn(w);

  const status = await boxPlotStatus(db);
  console.log(
    `4. Status: ${status.level}; reserve ${status.reserve} (${reserveLine(status)}); ` +
      `${status.daysAhead} day(s) planned ahead; ${status.pending} awaiting review.`,
  );
  for (const t of thinWeekdays(status)) warn(`Box Plot reserve is thin: ${t}`);
  if (gen.drafts.length) notice(`${gen.drafts.length} new Box Plot board(s) are ready for review.`);
  const alert = boxPlotAlert(status, { envLabel: envName });
  console.log(alert ? `   Alert for the host to send: ${alert.headline}` : "   No alert needed.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
