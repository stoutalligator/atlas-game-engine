/**
 * Review Black Swan questions in the database.
 *
 *   pnpm --filter @stoutalligator/engine outlier:review                                   # every question: status, size, tiers, swan
 *   pnpm --filter @stoutalligator/engine outlier:review -- show countries                 # a sample of each tier + the swan
 *   pnpm --filter @stoutalligator/engine outlier:review -- show countries --tier tail --limit 50
 *   pnpm --filter @stoutalligator/engine outlier:review -- approve countries              # validate and approve as is
 *   pnpm --filter @stoutalligator/engine outlier:review -- approve cities-in-states--     # every draft of that family
 *   pnpm --filter @stoutalligator/engine outlier:review -- approve countries --swan "Comoros" --fact "Its flag…"
 *   pnpm --filter @stoutalligator/engine outlier:review -- set-tier countries "Norway" expected
 *   pnpm --filter @stoutalligator/engine outlier:review -- retire countries
 *   pnpm --filter @stoutalligator/engine outlier:review -- ... --env staging              # default develop
 *
 * Only approved questions are ever scheduled. Approving checks the question the
 * way the game will load it (exactly one Black Swan, no alias matching two answers).
 */
import { BLACK_SWAN_TIER_KEYS, parseBlackSwanQuestions } from "../../src/games/black-swan/logic.js";

import { dedupeAliases } from "../../src/games/black-swan/content/aliases.js";
import { questionBySlug } from "../../src/games/black-swan/content/outlier/questions.js";
import {
  type QuestionSummary,
  keptChoices,
  summarize,
} from "../../src/games/black-swan/content/outlier/summary.js";
import { fail } from "../lib/env.js";
import { answersOf, connect, loadBank, resummarize } from "./lib/store.js";

const args = process.argv.slice(2);
const value = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const positional = args.filter((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
const [command = "list", slug, ...rest] = positional;
const { db, host } = connect(value("env") ?? "develop");

type ReviewAnswer = {
  entityId: string;
  label: string;
  aliases: string[];
  familiarity: number | null;
  tier: string;
  fact: string | null;
};

async function question(s: string | undefined) {
  if (!s) fail("Which question? Pass its slug.");
  const q = await db.blackSwanQuestion.findUnique({ where: { slug: s } });
  if (!q) fail(`No question "${s}".`);
  return { ...q, answers: q.summary ? await ruleAnswers(q) : await listedAnswers(q.id) };
}

/** A rule-based question's answers: the bank entities that pass, tiered as the game tiers them. */
async function ruleAnswers(q: { slug: string; bankId: string; summary: unknown }): Promise<
  ReviewAnswer[]
> {
  const recipe = questionBySlug(q.slug);
  if (!recipe) fail(`No rule for "${q.slug}" (src/games/black-swan/content/outlier/questions.ts).`);
  const answers = answersOf(recipe, await loadBank(db, q.bankId));
  const summary = q.summary as QuestionSummary;
  return summarize(answers, keptChoices(summary, answers)).tiered.map((a) => ({
    entityId: a.id,
    label: a.label,
    aliases: a.aliases,
    familiarity: a.familiarity,
    tier: a.tier,
    fact: a.tier === "swan" ? summary.swan.fact : null,
  }));
}

/** An older question's answers: each one's entity plus this question's tier. */
async function listedAnswers(questionId: string): Promise<ReviewAnswer[]> {
  const rows = await db.blackSwanQuestionAnswer.findMany({
    where: { questionId },
    include: { entity: { select: { label: true, aliases: true, familiarity: true } } },
  });
  return rows.map((a) => ({ entityId: a.entityId, tier: a.tier, fact: a.fact, ...a.entity }));
}

const tierCounts = (answers: Array<{ tier: string }>) =>
  BLACK_SWAN_TIER_KEYS.map((k) => `${k} ${answers.filter((a) => a.tier === k).length}`).join(" · ");

async function list() {
  const qs = await db.blackSwanQuestion.findMany({
    orderBy: [{ status: "asc" }, { category: "asc" }, { slug: "asc" }],
    include: {
      answers: { select: { tier: true, fact: true, entity: { select: { label: true } } } },
    },
  });
  console.log(`${qs.length} question(s) on ${host}\n`);
  for (const q of qs) {
    const summary = q.summary as QuestionSummary | null;
    const swanRow = q.answers.find((a) => a.tier === "swan");
    const swan = summary
      ? summary.swan
      : swanRow && { label: swanRow.entity.label, fact: swanRow.fact };
    const count = summary?.count ?? q.answers.length;
    console.log(
      `${q.status.padEnd(9)} ${q.slug.padEnd(24)} ${q.category.padEnd(10)} ${String(count).padStart(6)} answers  "${q.prompt}"`,
    );
    const counts = summary
      ? BLACK_SWAN_TIER_KEYS.map((k) => `${k} ${summary.tierCounts[k]}`).join(" · ")
      : tierCounts(q.answers);
    console.log(
      `          ${counts} · swan: ${swan?.label ?? "—"}${swan?.fact ? " (has fact)" : ""}`,
    );
  }
}

async function show() {
  const q = await question(slug);
  const tier = value("tier");
  const limit = Number(value("limit") ?? (tier ? 40 : 12));
  console.log(
    `${q.slug} · ${q.status} · "${q.prompt}" · ${q.answers.length} answers\n${tierCounts(q.answers)}\n`,
  );
  for (const k of tier ? [tier] : BLACK_SWAN_TIER_KEYS) {
    const list = q.answers
      .filter((a) => a.tier === k)
      .sort((a, b) => (b.familiarity ?? 0) - (a.familiarity ?? 0));
    console.log(`${k.toUpperCase()} (${list.length})`);
    for (const a of list.slice(0, limit))
      console.log(
        `  ${a.label}${a.aliases.length ? `  [${a.aliases.slice(0, 4).join(", ")}${a.aliases.length > 4 ? ", …" : ""}]` : ""}  ${Math.round(a.familiarity ?? 0)}${a.fact ? `\n    fact: ${a.fact}` : ""}`,
      );
    if (list.length > limit) console.log(`  … ${list.length - limit} more`);
  }
}

/** One question, or every draft of a family: `approve cities-in-states--`. */
async function approve() {
  if (!slug?.endsWith("--")) return approveOne(slug);
  if (value("swan") || value("fact") !== undefined)
    fail("--swan and --fact belong to one question.");
  const drafts = await db.blackSwanQuestion.findMany({
    where: { slug: { startsWith: slug }, status: "draft" },
    select: { slug: true },
    orderBy: { slug: "asc" },
  });
  if (!drafts.length) fail(`No drafts start with "${slug}".`);
  for (const d of drafts) await approveOne(d.slug);
}

async function approveOne(one: string | undefined) {
  const q = await question(one);
  const swanLabel = value("swan");
  const fact = value("fact");
  const target = swanLabel
    ? q.answers.find((a) => a.label.toLowerCase() === swanLabel.toLowerCase())
    : undefined;
  if (swanLabel && !target)
    fail(
      `"${swanLabel}" isn't an answer to ${q.slug}. Try: pnpm --filter @stoutalligator/engine outlier:review -- show ${q.slug} --tier tail`,
    );
  const approved = { status: "approved", approvedAt: new Date() };

  if (q.summary) {
    // Choosing a new Black Swan drops the old one's fact.
    const choices = {
      ...(target ? { swan: target.label, fact: null } : {}),
      ...(fact !== undefined
        ? { fact, swan: target?.label ?? (q.summary as unknown as QuestionSummary).swan.label }
        : {}),
    };
    const summary = await resummarize(db, q, await loadBank(db, q.bankId), choices);
    await db.blackSwanQuestion.update({ where: { id: q.id }, data: approved });
    console.log(
      `Approved ${q.slug} on ${host}. Black Swan: ${summary.swan.label}${summary.swan.fact ? ` — ${summary.swan.fact}` : " (no fact)"}`,
    );
    return;
  }

  await db.$transaction(async (tx) => {
    if (target) {
      // The old swan was the least familiar answer, so it drops back to Tail.
      await tx.blackSwanQuestionAnswer.updateMany({
        where: { questionId: q.id, tier: "swan" },
        data: { tier: "tail", fact: null },
      });
      await tx.blackSwanQuestionAnswer.update({
        where: { questionId_entityId: { questionId: q.id, entityId: target.entityId } },
        data: { tier: "swan" },
      });
    }
    if (fact !== undefined)
      await tx.blackSwanQuestionAnswer.updateMany({
        where: { questionId: q.id, tier: "swan" },
        data: { fact },
      });
    const fresh = (
      await tx.blackSwanQuestionAnswer.findMany({
        where: { questionId: q.id },
        include: { entity: { select: { label: true, aliases: true, familiarity: true } } },
      })
    ).map((a) => ({ tier: a.tier, fact: a.fact, ...a.entity }));
    // Validate exactly what the game loads: aliases shared by two answers go to the
    // better-known one (src/lib/blackSwan.ts runs the same dedupe).
    const loaded = dedupeAliases(fresh);
    parseBlackSwanQuestions([
      {
        id: q.id,
        category: q.category,
        prompt: q.prompt,
        answers: loaded.map((a) => ({
          label: a.label,
          aliases: a.aliases,
          tier: a.tier,
          ...(a.fact ? { fact: a.fact } : {}),
        })),
      },
    ]);
    await tx.blackSwanQuestion.update({ where: { id: q.id }, data: approved });
    const swan = fresh.find((a) => a.tier === "swan");
    console.log(
      `Approved ${q.slug} on ${host}. Black Swan: ${swan?.label}${swan?.fact ? ` — ${swan.fact}` : " (no fact)"}`,
    );
  });
}

async function setTier() {
  const q = await question(slug);
  const [label, tier] = rest;
  if (!label || !tier || !BLACK_SWAN_TIER_KEYS.includes(tier as never))
    fail(`Usage: set-tier <slug> "<answer>" <${BLACK_SWAN_TIER_KEYS.join("|")}>`);
  if (tier === "swan") fail('Use approve --swan "<answer>" to choose the Black Swan.');
  const target = q.answers.find((a) => a.label.toLowerCase() === label.toLowerCase());
  if (!target) fail(`"${label}" isn't an answer to ${q.slug}.`);
  if (target.tier === "swan")
    fail('That\'s the Black Swan; pick another with approve --swan "<answer>" first.');
  if (q.summary)
    await resummarize(db, q, await loadBank(db, q.bankId), {
      overrides: { [target.entityId]: tier as never },
    });
  else
    await db.blackSwanQuestionAnswer.update({
      where: { questionId_entityId: { questionId: q.id, entityId: target.entityId } },
      data: { tier },
    });
  console.log(`${target.label}: ${target.tier} → ${tier}`);
}

async function retire() {
  const q = await question(slug);
  await db.blackSwanQuestion.update({ where: { id: q.id }, data: { status: "retired" } });
  console.log(`Retired ${q.slug}; it won't be scheduled again.`);
}

const commands: Record<string, () => Promise<void>> = {
  list,
  show,
  approve,
  "set-tier": setTier,
  retire,
};
(
  commands[command] ??
  (() => fail(`Unknown command "${command}". Use: ${Object.keys(commands).join(", ")}`))
)()
  .catch((err) => fail((err as Error).message))
  .finally(() => db.$disconnect());
