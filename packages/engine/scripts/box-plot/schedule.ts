/**
 * Shows or fills the Box Plot schedule.
 *
 *   pnpm --filter @stoutalligator/engine box-plot:schedule                  # fill 14 days from the day after tomorrow (develop)
 *   pnpm --filter @stoutalligator/engine box-plot:schedule -- --show        # list what's planned, change nothing
 *
 * Planned days never change. The week: Mon 5×5, Tue 7×7/8×8, Wed shaped
 * (easier), Thu 10×10, Fri shaped (harder), Sat 12×12, Sun the hardest of any
 * kind; a picture rests 180 days; boards with a 0 corner go last.
 */
import { utcToday } from "../../src/db/content.js";
import { scheduleBoxPlots } from "../../src/games/box-plot/content/pipeline.js";
import { flag, pickDatabase, value } from "../lib/env.js";

const { envName, host, db } = pickDatabase("Box Plot");

async function main() {
  console.log(`Box Plot schedule → ${envName} (${host})\n`);
  if (!flag("show")) {
    const r = await scheduleBoxPlots(db, {
      days: Number(value("days") ?? 14),
      start: value("start"),
    });
    console.log(`${r.added.length} day(s) added; planned through ${r.through ?? "—"}.`);
    for (const w of r.warnings) console.log(`⚠ ${w}`);
  }
  const rows = await db.boxPlotSchedule.findMany({
    where: { puzzleDate: { gte: utcToday() } },
    orderBy: { puzzleDate: "asc" },
    include: {
      variant: {
        select: {
          kind: true,
          difficulty: true,
          size: true,
          effort: true,
          source: { select: { name: true } },
        },
      },
    },
  });
  for (const r of rows) {
    const wd = new Date(`${r.puzzleDate}T00:00:00Z`).toLocaleDateString("en-US", {
      weekday: "short",
      timeZone: "UTC",
    });
    const v = r.variant;
    console.log(
      `${r.puzzleDate} ${wd}  ${v.kind.padEnd(10)} ${String(v.size).padStart(2)}  ${v.difficulty.padEnd(6)} ${String(v.effort).padStart(3)}  ${v.source.name}`,
    );
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
