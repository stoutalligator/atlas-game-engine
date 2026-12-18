/**
 * The Putty feedback digest: how each kind of hole is reviewed, why holes are rejected, and
 * every open bug report. Use it to plan the next generator change in packages/engine/src/games/putty.
 *
 *   DATABASE_URL=… pnpm --filter @stoutalligator/engine putty:feedback
 *   DATABASE_URL=… pnpm --filter @stoutalligator/engine putty:feedback -- --out feedback.md
 */
import { writeFileSync } from "node:fs";

import { puttyFeedbackDigest } from "../../src/games/putty/content/pipeline.js";
import { pickDatabase, value } from "../lib/env.js";

const { envName, host, db } = pickDatabase("Putty");

async function main() {
  const digest = `${await puttyFeedbackDigest(db)}\n\n_From ${envName} (${host})._\n`;
  const out = value("out");
  if (out) {
    writeFileSync(out, digest);
    console.log(`Wrote ${out}`);
  } else console.log(digest);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
