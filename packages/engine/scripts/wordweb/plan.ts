/**
 * Fills WordWeb's validated queue:
 *
 *   pnpm --filter @stoutalligator/engine wordweb:plan                     # yesterday through 14 days ahead (UTC)
 *   pnpm --filter @stoutalligator/engine wordweb:plan -- --days=21 --attempts=20
 *
 * Runs the engine's pipeline (generator → normalize → safety → layout →
 * unlock tree → difficulty → every hard validator → recurrence) for each date
 * that has no puzzle yet. Dates that already have one are never changed, so
 * running it twice is safe. Also keeps one validated evergreen fallback per
 * weekday. The queue is read from and added to in the database (DATABASE_URL, `--env develop`).
 * The generator is the local bank (content/wordweb/bank/); see
 * content/README.md for plugging in another one.
 */
import {
  HOUSEHOLD_PETS,
  QUEUE_DEFAULTS,
  type WordWebRecord,
  createBankGenerator,
  futureDays,
  generateForDate,
  planQueue,
  toEvergreen,
} from "../../src/games/wordweb/logic.js";

import { saveWordWebQueue } from "../../src/games/wordweb/content/db.js";
import { WORDWEB_RECURRENCE, arg, openQueue, readBank, todayKey } from "./content";

async function main() {
  // Players behind UTC are still on yesterday, so start there (it's kept if already queued).
  const from = arg("from") ?? todayKey(-1);
  const days = Number(arg("days") ?? QUEUE_DEFAULTS.targetFutureDays + 1);
  const maxAttempts = Number(arg("attempts") ?? 12);
  const generator = createBankGenerator(readBank());

  const { db, envName, host, queue, errors } = await openQueue();
  console.log(`Word Web queue: ${envName} (${host})`);
  if (errors.length) {
    console.error("The queue has invalid days; fix or remove them first:");
    for (const e of errors) console.error(`  ${e}`);
    process.exit(1);
  }

  const res = await planQueue({
    queue,
    from,
    days,
    generator,
    maxAttempts,
    recurrence: WORDWEB_RECURRENCE,
  });
  const next = res.queue;

  // Evergreen fallbacks: the canonical puzzle, then one validated puzzle per
  // weekday, generated for a fixed past week so they never collide with real dates.
  if (!next.evergreen.some((r) => r.puzzle.id === HOUSEHOLD_PETS.puzzle.id))
    next.evergreen.push(HOUSEHOLD_PETS);
  const anchor = "2025-01-05"; // a Sunday
  for (let wd = 0; wd < 7; wd++) {
    if (
      next.evergreen.some(
        (r) => r.puzzle.weekday === wd && r.puzzle.id !== HOUSEHOLD_PETS.puzzle.id,
      )
    )
      continue;
    const date = new Date(Date.parse(`${anchor}T00:00:00Z`) + wd * 86_400_000)
      .toISOString()
      .slice(0, 10);
    // Steer each evergreen puzzle away from the categories the others use.
    const dayBefore = new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000)
      .toISOString()
      .slice(0, 10);
    const history = next.evergreen.map((r: WordWebRecord) => ({
      date: dayBefore,
      categoryId: r.categoryId,
      group: "",
      actuarial: false,
      answers: [],
    }));
    const { record } = await generateForDate({
      date,
      generator,
      history,
      maxAttempts,
    });
    if (record) next.evergreen.push(toEvergreen(record));
  }

  // Adds only what is missing: a date that already has a puzzle is never changed.
  const saved = await saveWordWebQueue(db, next);
  console.log(`Saved ${saved.daysAdded} day(s) and ${saved.evergreenAdded} evergreen puzzle(s).`);
  for (const d of res.added) {
    const p = next.days[d].puzzle;
    console.log(
      `+ ${d}  ${p.difficulty.padEnd(13)} ${String(p.difficultyScore).padStart(5)}  ${p.category} (${p.answers.length} answers)`,
    );
  }
  for (const f of res.failed)
    console.warn(
      `! ${f.date}: no puzzle after ${maxAttempts} attempts (serves an evergreen)\n    ${f.reasons.slice(0, 4).join("\n    ")}`,
    );
  const ahead = futureDays(next, todayKey());
  console.log(
    `${res.added.length} day(s) added. ${ahead.length} validated day(s) from today, through ${ahead.at(-1) ?? "—"}; ${next.evergreen.length} evergreen fallback(s).`,
  );
  if (ahead.length < QUEUE_DEFAULTS.minFutureDays) {
    console.error(`Fewer than ${QUEUE_DEFAULTS.minFutureDays} future days are queued.`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
