/**
 * One-off clean-up of Black Swan data saved before questions were rules:
 *
 *   npx tsx scripts/outlier/convert.ts                  # check only, write nothing
 *   npx tsx scripts/outlier/convert.ts --apply          # write (default develop)
 *   npx tsx scripts/outlier/convert.ts --env staging
 *
 * 1. Questions that list every answer (BlackSwanQuestionAnswer) become a rule plus a summary. They
 *    keep their status, Black Swan and every answer's tier. A question whose rule gives different
 *    answers or tiers is left as it is and reported.
 * 2. Entities drop the facts that aren't stored any more (storedAttributes in lib/store.ts). Every
 *    rule is run on the old and new facts first; any difference stops the script.
 *
 * Production gets the result through content promotion.
 */
import {
  type BlackSwanTierKey,
  parseBlackSwanQuestions,
  scoreGuess,
} from "../../src/games/black-swan/logic.js";

import { dedupeAliases } from "../../src/games/black-swan/content/aliases.js";
import { QUESTIONS, questionBySlug } from "../../src/games/black-swan/content/outlier/questions.js";
import { placeOf, summarize } from "../../src/games/black-swan/content/outlier/summary.js";
import { fail } from "../lib/env.js";
import {
  type BankEntity,
  answersOf,
  connect,
  ensureKeys,
  loadBank,
  storedAttributes,
} from "./lib/store.js";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const envName = args.includes("--env") ? args[args.indexOf("--env") + 1] : "develop";
const { db, host } = connect(envName);

const banks = new Map<string, BankEntity[]>();
async function bankOf(slug: string) {
  if (!banks.has(slug)) banks.set(slug, await loadBank(db, slug));
  return banks.get(slug)!;
}

async function convertQuestions() {
  const questions = await db.blackSwanQuestion.findMany({
    where: { answers: { some: {} } },
    orderBy: { slug: "asc" },
  });
  let converted = 0;
  let rows = 0;
  let kept = 0;
  let worst = { shift: 0, at: "" };
  for (const q of questions) {
    const skip = (why: string) => console.log(`  ✖ ${q.slug}: ${why}; left as it is`);
    const recipe = questionBySlug(q.slug);
    if (!recipe) {
      skip("no rule");
      continue;
    }
    const bank = await bankOf(q.bankId);
    const byId = new Map(bank.map((e) => [e.id, e]));
    const stored = await db.blackSwanQuestionAnswer.findMany({ where: { questionId: q.id } });
    const answers = answersOf(recipe, bank);
    const tierOf = new Map(stored.map((a) => [a.entityId, a.tier as BlackSwanTierKey]));
    if (answers.length !== stored.length || !answers.every((a) => tierOf.has(a.id))) {
      skip(`the rule gives ${answers.length} answers, ${stored.length} are stored`);
      continue;
    }
    const swanRow = stored.find((a) => a.tier === "swan");
    const swan = swanRow && byId.get(swanRow.entityId)!;
    if (!swan) {
      skip("no Black Swan");
      continue;
    }
    const plain = summarize(answers, { swan: swan.label, fact: swanRow.fact });
    const overrides = Object.fromEntries(
      plain.tiered.filter((a) => a.tier !== tierOf.get(a.id)).map((a) => [a.id, tierOf.get(a.id)!]),
    );
    const { summary } = summarize(answers, { swan: swan.label, fact: swanRow.fact, overrides });
    // As the game loads each form: the engine on the full list, and the saved summary.
    const [listed] = parseBlackSwanQuestions([
      {
        id: q.id,
        category: q.category,
        prompt: q.prompt,
        answers: dedupeAliases(answers).map((a) => ({
          label: a.label,
          aliases: a.aliases,
          tier: tierOf.get(a.id),
          familiarity: a.familiarity,
          ...(a.id === swan.id && swanRow.fact ? { fact: swanRow.fact } : {}),
        })),
      },
    ]);
    // Every answer when there are few; an even sample of the long lists (scoreGuess ranks the whole list).
    const step = Math.max(1, Math.floor(answers.length / 400));
    const wrong: string[] = [];
    answers.forEach((a, i) => {
      const place = placeOf(summary, a);
      if (place.tier !== tierOf.get(a.id)) wrong.push(a.label);
      if (i % step) return;
      const was = scoreGuess(listed, a.label, a.label, {});
      const shift = Math.abs((was.p ?? 0) - place.p);
      if (was.tier !== place.tier) wrong.push(a.label);
      if (shift > worst.shift) worst = { shift, at: `${q.slug}: ${a.label}` };
    });
    if (wrong.length) {
      skip(`${wrong.length} answers would change tier (${wrong.slice(0, 3).join(", ")})`);
      continue;
    }
    if (apply)
      await db.$transaction([
        db.blackSwanQuestion.update({ where: { id: q.id }, data: { summary: summary as object } }),
        db.blackSwanQuestionAnswer.deleteMany({ where: { questionId: q.id } }),
      ]);
    converted++;
    rows += stored.length;
    kept += Object.keys(overrides).length;
  }
  console.log(
    `${apply ? "Converted" : "Would convert"} ${converted} of ${questions.length} question(s): ${rows} answer rows, ${kept} tiers kept by hand.`,
  );
  console.log(
    `Largest change in a rarity position (0 to 1): ${worst.shift.toFixed(4)}${worst.at ? ` (${worst.at})` : ""}`,
  );
}

async function trimEntities() {
  for (const { id: slug } of await db.blackSwanBank.findMany({
    select: { id: true },
    orderBy: { id: "asc" },
  })) {
    const bank = await bankOf(slug);
    const slim = bank.map((e) => ({ ...e, attributes: storedAttributes(e.attributes) }));
    const rules = QUESTIONS.filter((r) => r.bank === slug);
    for (const r of rules) {
      const ids = (list: BankEntity[]) =>
        answersOf(r, list)
          .map((e) => e.id)
          .join();
      if (ids(bank) !== ids(slim))
        fail(
          `${r.slug} would get different answers without the empty facts; nothing trimmed in ${slug}.`,
        );
    }
    const changed = slim.filter(
      (e, i) => Object.keys(e.attributes).length !== Object.keys(bank[i].attributes).length,
    );
    if (apply) {
      await ensureKeys(db, slug);
      for (let i = 0; i < changed.length; i += 2000) {
        const batch = JSON.stringify(
          changed.slice(i, i + 2000).map((e) => ({ id: e.id, attributes: e.attributes })),
        );
        await db.$executeRaw`
          UPDATE "games"."BlackSwanEntity" e SET "attributes" = r."attributes"
          FROM jsonb_to_recordset(${batch}::jsonb) AS r("id" text, "attributes" jsonb)
          WHERE e."id" = r."id"`;
      }
    }
    console.log(
      `  ${slug}: ${rules.length} rules give the same answers; ${apply ? "trimmed" : "would trim"} ${changed.length} of ${bank.length} entities`,
    );
  }
}

async function main() {
  console.log(`${envName} (${host})${apply ? "" : " — check only"}\n`);
  await convertQuestions();
  console.log();
  await trimEntities();
}

main()
  .catch((err) => fail((err as Error).message))
  .finally(() => db.$disconnect());
