import {
  MIN_ANSWERS,
  QUESTIONS,
  type QuestionRecipe,
  questionBySlug,
} from "../../src/games/black-swan/content/outlier/questions.js";
/**
 * Builds Black Swan questions from the banks stored in the database.
 *
 *   pnpm --filter @stoutalligator/engine outlier:build                          # every question recipe and its status
 *   pnpm --filter @stoutalligator/engine outlier:build -- --all                 # build them all
 *   pnpm --filter @stoutalligator/engine outlier:build -- --bank countries      # every question over one bank
 *   pnpm --filter @stoutalligator/engine outlier:build -- landlocked-countries  # just these
 *   pnpm --filter @stoutalligator/engine outlier:build -- ... --dry             # show tiers and samples, write nothing
 *   pnpm --filter @stoutalligator/engine outlier:build -- ... --force           # rebuild approved ones too (back to draft)
 *   pnpm --filter @stoutalligator/engine outlier:build -- ... --env staging     # default develop
 *
 * Fetch banks first with `pnpm --filter @stoutalligator/engine outlier:bank`. Tiers are worked out relative to
 * each question's own answers (src/games/black-swan/content/outlier/tiers.ts). New and rebuilt questions are
 * drafts; review and approve them with `pnpm --filter @stoutalligator/engine outlier:review`.
 */
import {
  type BankEntity,
  answersOf,
  connect,
  ensureKeys,
  loadBank,
  saveQuestion,
} from "./lib/store.js";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const value = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const envName = value("env") ?? "develop";
const slugs = args.filter(
  (a, i) => !a.startsWith("--") && !["--env", "--bank"].includes(args[i - 1]),
);

function answersFor(
  recipe: QuestionRecipe,
  bank: BankEntity[],
): { answers: BankEntity[]; missing: string[] } {
  const lower = (s: string) => s.toLowerCase();
  const answers = answersOf(recipe, bank);
  const missing = (recipe.include ?? []).filter(
    (l) => !bank.some((e) => lower(e.label) === lower(l)),
  );
  return { answers, missing };
}

async function main() {
  const { db, host } = connect(envName);
  try {
    if (!slugs.length && !flag("all") && !value("bank")) {
      const stored = await db.blackSwanQuestion.findMany({
        select: { slug: true, status: true, summary: true, _count: { select: { answers: true } } },
      });
      console.log(`Question recipes (${envName} · ${host}):`);
      for (const r of QUESTIONS) {
        const q = stored.find((x) => x.slug === r.slug);
        console.log(
          `  ${r.slug.padEnd(36)} ${r.bank.padEnd(18)} ${q ? `${q.status} · ${(q.summary as { count?: number } | null)?.count ?? q._count.answers} answers` : "not built"}`,
        );
      }
      return;
    }
    const todo = flag("all")
      ? QUESTIONS
      : value("bank")
        ? QUESTIONS.filter((q) => q.bank === value("bank"))
        : slugs.map(
            (s) => questionBySlug(s) ?? (console.error(`Unknown question "${s}"`), process.exit(1)),
          );
    const banks = new Map<string, BankEntity[]>();
    console.log(
      `Building ${todo.length} question(s) on ${envName} (${host})${flag("dry") ? " — dry run" : ""}`,
    );
    for (const recipe of todo) {
      if (!banks.has(recipe.bank)) {
        const filled = flag("dry") ? 0 : await ensureKeys(db, recipe.bank);
        if (filled) console.log(`  added lookup keys to ${filled} ${recipe.bank} entities`);
        banks.set(recipe.bank, await loadBank(db, recipe.bank));
      }
      const bank = banks.get(recipe.bank) as BankEntity[];
      console.log(`\n▸ ${recipe.slug}: ${recipe.prompt}`);
      if (!bank.length) {
        console.log(
          `  ✖ bank "${recipe.bank}" is empty — run pnpm --filter @stoutalligator/engine outlier:bank -- ${recipe.bank}`,
        );
        continue;
      }
      const { answers, missing } = answersFor(recipe, bank);
      if (missing.length) console.log(`  ! include names not in the bank: ${missing.join(", ")}`);
      const min = recipe.minAnswers ?? MIN_ANSWERS;
      if (answers.length < min) {
        console.log(`  ✖ only ${answers.length} answers; a question needs at least ${min}`);
        continue;
      }
      try {
        const r = await saveQuestion(
          db,
          {
            slug: recipe.slug,
            bank: recipe.bank,
            category: recipe.category,
            prompt: recipe.prompt,
          },
          answers,
          { force: flag("force"), dryRun: flag("dry") },
        );
        const t = r.tiers;
        console.log(
          `  ${r.skipped ? `skipped: ${r.skipped}` : flag("dry") ? "would save" : "saved draft"} · ${r.count} answers · mode ${t.mode} / expected ${t.expected} / σ ${t.sigma} / tail ${t.tail} · swan "${r.swan}"`,
        );
        for (const k of ["mode", "expected", "sigma", "tail"])
          console.log(`    ${k.padEnd(8)} ${r.sample[k].join(", ")}`);
      } catch (err) {
        console.error(`  ✖ ${(err as Error).message}`);
      }
    }
  } finally {
    await db.$disconnect();
  }
}

main();
