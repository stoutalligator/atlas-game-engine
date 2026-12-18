import type { GamesDb } from "../../../../db/client.js";
// Playing a rule-based question: nothing is loaded up front. A typed answer is
// looked up in the question's bank, checked against the question's rule, and
// tiered from the saved summary.
import { Prisma } from "../../../../db/generated/client.js";
import { type GuessMatch, matchGuess } from "../../logic.js";

import { dedupeAliases, formKey } from "../aliases.js";
import { bestPartial, partialWords, searchStems } from "./partial.js";
import { type QuestionRecipe, isAnswer, questionBySlug } from "./questions.js";
import { type QuestionSummary, type ScoredAnswer, placeOf, scoreFromSummary } from "./summary.js";

export const formKeys = (label: string, aliases: readonly string[]) =>
  [...new Set([label, ...aliases].map(formKey))].filter(Boolean);

interface Row {
  id: string;
  label: string;
  aliases: string[];
  familiarity: number | null;
  attributes: unknown;
}

type Answer = ScoredAnswer & { aliases: string[] };

/** The rows that answer the question. */
const answersAmong = (recipe: QuestionRecipe, rows: Row[]): Answer[] =>
  rows
    .map((r) => ({
      id: r.id,
      label: r.label,
      aliases: r.aliases,
      familiarity: r.familiarity ?? 0,
      attributes: (r.attributes ?? {}) as Record<string, unknown>,
    }))
    .filter((e) => isAnswer(recipe, e));

const withExactKey = (db: GamesDb, bankId: string, key: string) => db.$queryRaw<Row[]>`
  SELECT "id", "label", "aliases", "familiarity", "attributes" FROM "games"."BlackSwanEntity"
  WHERE "keys" && ARRAY[${key}]::text[] AND "bankId" = ${bankId}`;

/** Anything within the typos the game allows: 2 for long names, 1 from five letters. */
const withCloseKey = (db: GamesDb, bankId: string, key: string) => db.$queryRaw<Row[]>`
  SELECT "id", "label", "aliases", "familiarity", "attributes" FROM "games"."BlackSwanEntity" e
  WHERE e."bankId" = ${bankId} AND EXISTS (
    SELECT 1 FROM unnest(e."keys") k
    WHERE length(k) BETWEEN ${key.length - 2}::int AND ${key.length + 2}::int
      AND public.levenshtein_less_equal(k, ${key}, 2) <= CASE WHEN length(k) >= 9 THEN 2 WHEN length(k) >= 5 THEN 1 ELSE 0 END
  )`;

/** Entities with one form that contains every stem, best known first. */
const withStems = (db: GamesDb, bankId: string, stems: string[]) => db.$queryRaw<Row[]>`
  SELECT "id", "label", "aliases", "familiarity", "attributes" FROM "games"."BlackSwanEntity" e
  WHERE e."bankId" = ${bankId} AND EXISTS (
    SELECT 1 FROM unnest(e."keys") k WHERE ${Prisma.join(
      stems.map((s) => Prisma.sql`strpos(k, ${s}) > 0`),
      " AND ",
    )}
  )
  ORDER BY "familiarity" DESC NULLS LAST`;

/** The answer a guess names only part of, for the player to confirm. */
async function partialMatch(
  db: GamesDb,
  recipe: QuestionRecipe,
  bankId: string,
  input: string,
): Promise<GuessMatch | null> {
  const kinds = recipe.category === "nature";
  const words = partialWords(input, kinds);
  if (!words) return null;
  const best = bestPartial(
    words,
    answersAmong(recipe, await withStems(db, bankId, searchStems(words))),
    kinds,
  );
  return best && { kind: "suggest", label: best.label };
}

export interface RuleQuestion {
  id: string;
  slug: string;
  bankId: string;
  category: string;
  prompt: string;
  summary: QuestionSummary;
}

/**
 * The engine's matchGuess over only the answers that could match, so typos and
 * shared aliases are settled exactly as they are for a fully loaded question. A
 * guess that only names part of an answer is suggested last.
 */
export async function matchRuleGuess(
  db: GamesDb,
  q: RuleQuestion,
  input: string,
): Promise<GuessMatch | null> {
  const recipe = questionBySlug(q.slug);
  const key = formKey(input);
  if (!recipe || !key || key.length > 100) return null;
  let found = answersAmong(recipe, await withExactKey(db, q.bankId, key));
  if (!found.length) found = answersAmong(recipe, await withCloseKey(db, q.bankId, key));
  if (!found.length) return partialMatch(db, recipe, q.bankId, input);
  const answers = dedupeAliases(found).map((a) => ({
    label: a.label,
    aliases: a.aliases,
    familiarity: a.familiarity,
    tier: placeOf(q.summary, a).tier,
  }));
  return (
    matchGuess({ id: q.id, category: q.category, prompt: q.prompt, answers }, input) ??
    partialMatch(db, recipe, q.bankId, input)
  );
}

/** Scores a locked-in label (null for a miss) against how often each answer has been picked. */
export async function scoreRuleGuess(
  db: GamesDb,
  q: RuleQuestion,
  label: string | null,
  input: string,
  counts: Readonly<Record<string, number>> = {},
) {
  const recipe = questionBySlug(q.slug);
  const labels = [...new Set([...Object.keys(counts), ...(label ? [label] : [])])];
  const rows =
    recipe && labels.length
      ? await db.blackSwanEntity.findMany({
          where: { bankId: q.bankId, label: { in: labels } },
          select: { id: true, label: true, aliases: true, familiarity: true, attributes: true },
        })
      : [];
  const byLabel = new Map((recipe ? answersAmong(recipe, rows) : []).map((a) => [a.label, a]));
  const picked = Object.entries(counts).flatMap(([l, picks]) => {
    const answer = byLabel.get(l);
    return answer ? [{ answer, picks }] : [];
  });
  return scoreFromSummary(q.summary, q.id, (label && byLabel.get(label)) || null, input, picked);
}
