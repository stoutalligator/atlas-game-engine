/**
 * Plans which approved Black Swan questions run on which days.
 *
 *   pnpm --filter @stoutalligator/engine outlier:schedule                       # show what's planned from today
 *   pnpm --filter @stoutalligator/engine outlier:schedule -- --days 30          # plan 30 days from today (keeps planned days)
 *   pnpm --filter @stoutalligator/engine outlier:schedule -- --days 30 --start 2026-12-01
 *   pnpm --filter @stoutalligator/engine outlier:schedule -- --days 30 --env staging   # default develop
 *
 * Seven prompts a day, the ones that ran longest ago first, with no category
 * crowding a day (src/lib/blackSwanPlan.ts). Days already planned are kept, and
 * today and earlier are never changed. Unplanned days still play: the game
 * plans each one the same way the first time it's played.
 */
import { BLACK_SWAN_PROMPTS } from "../../src/games/black-swan/logic.js";

import { planDay, shiftDate } from "../../src/games/black-swan/content/plan.js";
import { fail } from "../lib/env.js";
import { connect } from "./lib/store.js";

const args = process.argv.slice(2);
const value = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const today = new Date().toISOString().slice(0, 10);
const { db, host } = connect(value("env") ?? "develop");

async function main() {
  const days = Number(value("days") ?? 0);
  const rows = await db.blackSwanSchedule.findMany({
    orderBy: [{ puzzleDate: "asc" }, { slot: "asc" }],
  });
  const existing: Record<string, string[]> = {};
  for (const r of rows) (existing[r.puzzleDate] ??= []).push(r.questionId);

  if (days > 0) {
    const pool = await db.blackSwanQuestion.findMany({
      where: { status: "approved" },
      select: { id: true, slug: true, category: true, prompt: true },
    });
    if (pool.length < BLACK_SWAN_PROMPTS)
      fail(`Only ${pool.length} approved question(s); a day needs ${BLACK_SWAN_PROMPTS}.`);
    const start = value("start") ?? today;
    const uses = rows.map((r) => ({ date: r.puzzleDate, questionId: r.questionId }));
    const added: Array<[string, string[]]> = [];
    for (let i = 0; i < days; i++) {
      const date = shiftDate(start, i);
      // Never reshuffle a day that may already be in play.
      if (date <= today || existing[date]?.length) continue;
      const ids = planDay(date, BLACK_SWAN_PROMPTS, pool, uses);
      uses.push(...ids.map((questionId) => ({ date, questionId })));
      added.push([date, ids]);
    }
    await db.blackSwanSchedule.createMany({
      data: added.flatMap(([puzzleDate, ids]) =>
        ids.map((questionId, slot) => ({ puzzleDate, slot, questionId })),
      ),
      skipDuplicates: true,
    });
    console.log(`Planned ${added.length} new day(s) on ${host}.`);
  }

  const upcoming = await db.blackSwanSchedule.findMany({
    where: { puzzleDate: { gte: today } },
    orderBy: [{ puzzleDate: "asc" }, { slot: "asc" }],
    include: { question: { select: { slug: true, status: true } } },
  });
  const byDay = new Map<string, string[]>();
  for (const r of upcoming)
    (byDay.get(r.puzzleDate) ?? byDay.set(r.puzzleDate, []).get(r.puzzleDate))?.push(
      r.question.status === "approved"
        ? r.question.slug
        : `${r.question.slug} (${r.question.status}!)`,
    );
  console.log(
    byDay.size
      ? `Planned from ${today}:`
      : `Nothing planned from ${today}; days are picked automatically.`,
  );
  for (const [d, slugs] of byDay) console.log(`  ${d}  ${slugs.join(", ")}`);
}

main()
  .catch((err) => fail((err as Error).message))
  .finally(() => db.$disconnect());
