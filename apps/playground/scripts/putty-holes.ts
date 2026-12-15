// Checks Putty's daily holes for a range of dates with the bot and writes
// which candidate each day uses, for the sandbox (the bot is too slow to run
// on a phone). A hole the bot can't finish in about par is replaced by the
// next candidate, as the real pipeline will do:
//   cd packages/engine && pnpm exec tsx ../../apps/playground/scripts/putty-holes.ts 2026-12-15 60 [out.json]
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { addDays } from "../../../packages/engine/src/core/daily.js";
import { checkHole } from "../../../packages/engine/src/games/putty/bot.js";
import { holeFor } from "../../../packages/engine/src/games/putty/day.js";

const start = process.argv[2] ?? "2026-12-15";
const days = Number(process.argv[3] ?? 60);
const MAX_VARIANTS = 10;
const out: Record<string, { variant: number; best: number; mean: number }> = {};
for (let k = 0; k < days; k++) {
  const date = addDays(start, k);
  let pick = { variant: 0, best: 9, mean: 9 };
  for (let v = 0; v < MAX_VARIANTS; v++) {
    const c = checkHole(holeFor(date, v));
    pick = { variant: v, best: c.best, mean: Math.round(c.mean * 10) / 10 };
    if (c.ok) break;
  }
  out[date] = pick;
  console.log(date, pick);
}
const file = resolve(process.argv[4] ?? resolve(import.meta.dirname, "../src/putty/holes.json"));
writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
