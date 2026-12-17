/**
 * The Putty pipeline, step by step:
 *
 *   DATABASE_URL=… pnpm --filter @stoutalligator/engine putty:pipeline            # refresh, suggest, schedule, report
 *   DATABASE_URL=… pnpm --filter @stoutalligator/engine putty:pipeline -- --days 7
 *
 * 1. Re-make every waiting hole with this engine: one an update changed goes back to review
 *    (or is retired if the bot can't play it).
 * 2. Suggest holes the bot can play in about par for each date ahead, steered by reviews.
 * 3. Plan each date from the day after tomorrow with an approved hole.
 * 4. Report. Alerts are the host's job: this prints what an alert would say; the study site's
 *    (or the games site's) own job sends the email.
 */
import { createGamesDb } from "../../src/db/client.js";
import { puttyAlert } from "../../src/games/putty/content/alerts.js";
import {
  refreshPuttyHoles,
  schedulePutty,
  suggestPuttyHoles,
} from "../../src/games/putty/content/pipeline.js";
import { puttyStatus } from "../../src/games/putty/content/rules.js";
import { pickPuttyDatabase, value } from "./env.js";

const { envName, connectionString, host } = pickPuttyDatabase();
const db = createGamesDb({
  connectionString,
  max: Number(process.env.DATABASE_POOL_MAX) || undefined,
});
const notice = (msg: string) =>
  console.log(process.env.GITHUB_ACTIONS ? `::notice::${msg}` : `ℹ ${msg}`);
const warn = (msg: string) =>
  console.log(process.env.GITHUB_ACTIONS ? `::warning::${msg}` : `⚠ ${msg}`);

async function main() {
  const days = value("days") ? Number(value("days")) : undefined;
  console.log(`Putty pipeline → ${envName} (${host})\n`);

  const refresh = await refreshPuttyHoles(db);
  console.log(
    `1. Refresh: ${refresh.changed.length} hole(s) changed by the engine (back in review), ${refresh.retired.length} retired` +
      `${refresh.freed.length ? `, ${refresh.freed.length} planned day(s) freed` : ""}.`,
  );
  for (const id of refresh.changed)
    warn(`Putty ${id} changed with the engine update: review it again.`);

  const started = Date.now();
  const sug = await suggestPuttyHoles(db, { days });
  console.log(
    `2. Suggest: ${sug.created.length} new hole(s) for review (${Math.round((Date.now() - started) / 1000)} s of bot checks).`,
  );
  for (const d of sug.short)
    warn(`Putty ${d}: the engine ran out of holes the bot can play in about par.`);

  const sched = await schedulePutty(db, { days });
  console.log(
    `3. Schedule: ${sched.added.length} day(s) added; planned through ${sched.through ?? "—"}.`,
  );
  for (const a of sched.added)
    console.log(
      `   ${a.date}  ${a.holeId}${a.unreviewed ? "  (unreviewed: nothing approved in time)" : ""}`,
    );
  if (sched.open.length) console.log(`   Waiting for approvals: ${sched.open.length} day(s).`);

  const status = await puttyStatus(db);
  console.log(
    `4. Status: ${status.daysAhead} day(s) planned ahead; ${status.pending} awaiting review; ${status.openReports} open bug report(s).`,
  );
  if (sug.created.length)
    notice(`${sug.created.length} new Putty hole(s) are ready to play and review.`);
  if (status.unreviewedAhead)
    warn(`Putty: ${status.unreviewedAhead} planned day(s) were never reviewed.`);
  const alert = puttyAlert(status, { envLabel: envName });
  console.log(alert ? `   Alert for the host to send: ${alert.headline}` : "   No alert needed.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
