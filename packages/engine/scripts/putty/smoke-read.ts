// Quick read check a host would make: today's schedule through the engine, and the review status.
import { createGamesDb } from "../../src/db/client.js";
import { puttyDaysFor, puttyStatus } from "../../src/games/putty/content/rules.js";
import { pickPuttyDatabase } from "./env.js";

const db = createGamesDb({ connectionString: pickPuttyDatabase().connectionString, max: 1 });
try {
  console.log("daysFor", JSON.stringify(await puttyDaysFor(db, new Date("2026-12-18"), 1)));
  console.log("status", JSON.stringify(await puttyStatus(db, "2026-12-17")));
} finally {
  await db.$disconnect();
}
