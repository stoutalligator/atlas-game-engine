/**
 * Shows or fills the Doodle schedule.
 *
 *   DATABASE_URL=… pnpm --filter @stoutalligator/engine doodle:schedule                # fill the next 14 days
 *   … doodle:schedule -- --days 30         # further ahead
 *   … doodle:schedule -- --show            # list what's planned, change nothing
 *
 * Planned days are never changed. Rules: weekday difficulty (Mon/Tue easy,
 * Wed easy|medium, Thu/Fri medium, Sat medium|hard, Sun hard), never repeat a
 * variant, 120 days between uses of a source, spread categories and types,
 * older approvals first.
 */
import { utcToday } from "../../src/db/content.js";
import { scheduleDoodles } from "../../src/games/doodle/content/pipeline.js";
import { flag, pickDatabase, value } from "../lib/env.js";

const { envName, host, db } = pickDatabase("Doodle");

async function main() {
  console.log(`Doodle schedule → ${envName} (${host})\n`);
  if (!flag("show")) {
    const r = await scheduleDoodles(db, {
      days: Number(value("days") ?? 14),
      start: value("start"),
    });
    console.log(`${r.added.length} day(s) added; planned through ${r.through ?? "—"}.`);
    for (const w of r.warnings) console.log(`⚠ ${w}`);
  }
  const rows = await db.doodleSchedule.findMany({
    where: { puzzleDate: { gte: utcToday() } },
    orderBy: { puzzleDate: "asc" },
    include: {
      variant: { include: { source: { select: { title: true, category: true, type: true } } } },
    },
  });
  for (const r of rows) {
    const wd = new Date(`${r.puzzleDate}T00:00:00Z`).toLocaleDateString("en-US", {
      weekday: "short",
      timeZone: "UTC",
    });
    console.log(
      `${r.puzzleDate} ${wd}  ${r.variant.difficulty.padEnd(6)}  ${r.variant.source.type.padEnd(5)}  ${r.variant.source.category.padEnd(12)}  ${r.variant.source.title}`,
    );
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
