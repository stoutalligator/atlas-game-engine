/**
 * Loads the retired content/wordweb/queue.json into the database, once per environment:
 *
 *   DATABASE_URL=… pnpm --filter @stoutalligator/engine wordweb:import -- --env develop          # dry run
 *   DATABASE_URL=… pnpm --filter @stoutalligator/engine wordweb:import -- --env develop --apply
 *
 * Only adds: a date that already has a puzzle in the database is never changed, so running it twice
 * (or after the pipeline has filled days) is safe. Production is not written here; content moves on by
 * promotion (docs/promotion.md), or run it with the production URL by hand after taking a backup.
 */
import { loadWordWebQueue, saveWordWebQueue } from "../../src/games/wordweb/content/db.js";
import { flag, notice, pickDatabase } from "../lib/env.js";
import { readQueueFile } from "./content";

const { db, envName, host } = pickDatabase("Word Web");
const { queue, errors } = readQueueFile();
if (errors.length) {
  console.error("queue.json has invalid days:");
  for (const e of errors) console.error(`  ${e}`);
  process.exit(1);
}

const have = (await loadWordWebQueue(db)).queue;
const newDays = Object.keys(queue.days).filter((d) => !have.days[d]);
const newGreen = queue.evergreen.filter(
  (r) => !have.evergreen.some((e) => e.puzzle.id === r.puzzle.id),
);
// Postgres stores JSON with its keys reordered, so compare with keys sorted.
const canon = (v: unknown): string =>
  JSON.stringify(v, (_k, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)))
      : x,
  );
const changed = Object.keys(queue.days).filter(
  (d) => have.days[d] && canon(have.days[d]) !== canon(queue.days[d]),
);
console.log(`Target: ${envName} (${host})`);
console.log(
  `File: ${Object.keys(queue.days).length} day(s), ${queue.evergreen.length} evergreen. Database has ${Object.keys(have.days).length} day(s), ${have.evergreen.length} evergreen.`,
);
console.log(`To add: ${newDays.length} day(s), ${newGreen.length} evergreen.`);
if (changed.length)
  console.log(
    `Differ from the file and are kept as they are in the database: ${changed.join(", ")}`,
  );

if (!flag("apply")) {
  notice("Dry run: nothing written. Add --apply to write.");
} else {
  const saved = await saveWordWebQueue(db, queue);
  console.log(`Written: ${saved.daysAdded} day(s), ${saved.evergreenAdded} evergreen.`);
}
await db.$disconnect();
