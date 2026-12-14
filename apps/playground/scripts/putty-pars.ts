// Rates Putty's mini golf hole for a range of dates with the bot and writes
// their pars for the sandbox (the bot is too slow to run on a phone). A hole
// that fails the check (unfinishable, or too hard) is replaced by the next
// candidate for that day, as the real pipeline will do:
//   pnpm --filter @stoutalligator/engine exec tsx ../../apps/playground/scripts/putty-pars.ts 2026-12-07 60
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { addDays, weekday } from "../../../packages/engine/src/core/daily.js";
import { holeAccepted, ratePar } from "../../../packages/engine/src/games/putty/bot.js";
import {
  levelForWeekday,
  miniHoleForDate,
} from "../../../packages/engine/src/games/putty/course.js";

const start = process.argv[2] ?? "2026-12-07";
const days = Number(process.argv[3] ?? 60);
const out: Record<string, { par: number; mean: number; variant: number }> = {};
for (let k = 0; k < days; k++) {
  const date = addDays(start, k);
  const level = levelForWeekday(weekday(date));
  for (let variant = 0; variant < 8; variant++) {
    const hole = miniHoleForDate(date, level, variant);
    const r = ratePar(hole);
    const ok = holeAccepted(r);
    console.log(
      date,
      `v${variant}`,
      hole.theme,
      `par ${r.par}`,
      `mean ${r.mean.toFixed(2)}`,
      ok ? "ok" : "rejected",
    );
    if (ok || variant === 7) {
      out[date] = { par: r.par || 5, mean: Math.round(r.mean * 100) / 100, variant };
      break;
    }
  }
}
writeFileSync(
  resolve(import.meta.dirname, "../src/putty/pars.json"),
  `${JSON.stringify(out, null, 1)}\n`,
);
