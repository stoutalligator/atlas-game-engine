// Quick read check a host would make: the schedule through the engine, and the inventory status.
import { boxPlotDaysFor, boxPlotStatus } from "../../src/games/box-plot/content/rules.js";
import { pickDatabase } from "../lib/env.js";

const { db } = pickDatabase("Box Plot");
try {
  const days = await boxPlotDaysFor(db, new Date("2026-12-18"), 1);
  console.log("daysFor", days.map((d) => `${d.date} ${d.picture.name}`).join(", "));
  const s = await boxPlotStatus(db, "2026-12-17");
  console.log(
    "status",
    JSON.stringify({
      level: s.level,
      reserve: s.reserve,
      daysAhead: s.daysAhead,
      pending: s.pending,
    }),
  );
} finally {
  await db.$disconnect();
}
