// Rates Putty's courses for a range of dates with the bots and writes their
// pars for the sandbox (the bots are too slow to run on a phone). Each day is
// three courses of the day's sport; a course that fails the check
// (unfinishable, or too hard) is replaced by the next candidate, as the real
// pipeline will do:
//   cd packages/engine && npx tsx ../../apps/playground/scripts/putty-pars.ts 2026-12-07 60 [out.json]
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { addDays } from "../../../packages/engine/src/core/daily.js";
import {
  courseAccepted,
  courseFor,
  rateCourse,
} from "../../../packages/engine/src/games/putty/courses.js";
import {
  HOLES_PER_DAY,
  type Sport,
  dayPlan,
} from "../../../packages/engine/src/games/putty/day.js";

const start = process.argv[2] ?? "2026-12-07";
const days = Number(process.argv[3] ?? 60);
const MAX_VARIANTS = 8;
type Course = { par: number; mean: number; variant: number };
const out: Record<string, { sport: Sport; courses: Course[] }> = {};
for (let k = 0; k < days; k++) {
  const date = addDays(start, k);
  const plan = dayPlan(date);
  const courses: Course[] = [];
  for (let i = 0; i < HOLES_PER_DAY; i++) {
    for (let variant = 0; variant < MAX_VARIANTS; variant++) {
      const hole = courseFor(plan.sport, date, i, plan.level, variant);
      const r = rateCourse(plan.sport, hole);
      const ok = courseAccepted(plan.sport, r);
      console.log(
        date,
        plan.sport,
        `#${i + 1}`,
        `v${variant}`,
        `par ${r.par}`,
        `mean ${r.mean.toFixed(2)}`,
        ok ? "ok" : "rejected",
      );
      if (ok || variant === MAX_VARIANTS - 1) {
        courses.push({ par: r.par || 4, mean: Math.round(r.mean * 100) / 100, variant });
        break;
      }
    }
  }
  out[date] = { sport: plan.sport, courses };
}
// An optional output path lets several ranges run side by side, to be merged after.
const target = process.argv[4] ?? resolve(import.meta.dirname, "../src/putty/pars.json");
writeFileSync(target, `${JSON.stringify(out, null, 1)}\n`);
