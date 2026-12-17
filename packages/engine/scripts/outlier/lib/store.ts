// Database side of the Black Swan pipeline: banks of entities, and questions
// that are rules over a bank, each with a saved summary of its tiers.
import { createHash } from "node:crypto";
import { BLACK_SWAN_TIER_KEYS, normalizeGuess } from "../../../src/games/black-swan/logic.js";

import type { GamesDb } from "../../../src/db/client.js";
import { formKeys } from "../../../src/games/black-swan/content/outlier/play.js";
import {
  type QuestionRecipe,
  isAnswer,
  questionBySlug,
} from "../../../src/games/black-swan/content/outlier/questions.js";
import {
  type QuestionSummary,
  type SummaryChoices,
  keptChoices,
  summarize,
} from "../../../src/games/black-swan/content/outlier/summary.js";
import { pickDatabase } from "../../lib/env.js";

/** Connects to the database named by DATABASE_URL (production is refused). `--env` only labels the run. */
export function connect(_envName?: string): { db: GamesDb; host: string } {
  const { db, host } = pickDatabase("Outlier");
  return { db, host };
}

const key = (s: string) => normalizeGuess(s).replace(/ /g, "");
const shortHash = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 16);

export interface RawEntity {
  label: string;
  aliases: string[];
  familiarity: number;
  sourceId: string;
  attributes: Record<string, unknown>;
}

/**
 * Cleans a bank's entities:
 * - entities with the same label are told apart by `disambiguate` (e.g. the
 *   release year: "Superman (1978)", "Superman (2025)"), each keeping the plain
 *   title as an alias; without it, or if that doesn't separate them, they are
 *   merged into the best-known one;
 * - an alias that is another entity's label is dropped (labels always win);
 *   aliases shared between entities are fine — each question gives a shared
 *   alias to its best-known answer (src/lib/blackSwanAliases.ts);
 * - empty, very long, duplicate and code-like (≤ 3 characters) aliases are removed.
 */
export function cleanEntities(
  raw: RawEntity[],
  disambiguate?: (e: RawEntity) => string | null,
  bestKeepsName = false,
): { entities: RawEntity[]; merged: string[]; split: number } {
  const merged: string[] = [];
  let split = 0;
  const sorted = [...raw]
    .filter((e) => key(e.label))
    .sort((a, b) => b.familiarity - a.familiarity || a.label.localeCompare(b.label));
  const groups = new Map<string, RawEntity[]>();
  for (const e of sorted)
    groups.set(key(e.label), [
      ...(groups.get(key(e.label)) ?? []),
      { ...e, aliases: [...e.aliases] },
    ]);
  const byLabel = new Map<string, RawEntity>();
  const add = (e: RawEntity) => {
    const kept = byLabel.get(key(e.label));
    if (kept) {
      kept.aliases.push(e.label, ...e.aliases);
      merged.push(`"${e.label}" (${e.sourceId}) into "${kept.label}" (${kept.sourceId})`);
    } else byLabel.set(key(e.label), e);
  };
  for (const group of groups.values()) {
    if (group.length === 1 || !disambiguate) {
      group.forEach(add);
      continue;
    }
    // Each group is in familiarity order.
    for (const [rank, e] of group.entries()) {
      const tag = bestKeepsName && rank === 0 ? null : disambiguate(e);
      if (!tag) {
        add(e);
        continue;
      }
      split++;
      add({ ...e, label: `${e.label} (${tag})`, aliases: [e.label, ...e.aliases] });
    }
  }
  const entities = [...byLabel.values()];
  const labels = new Map(entities.map((e) => [key(e.label), e.label]));
  for (const e of entities) {
    const seen = new Set([key(e.label)]);
    e.aliases = e.aliases.filter((alias) => {
      const k = key(alias);
      if (!k || alias.length > 80 || seen.has(k)) return false;
      // Codes ("by", "SK", "KOS") would let a player type two letters for an answer.
      if (alias.trim().length <= 3 && !SHORT_ALIASES.has(alias.trim().toUpperCase())) return false;
      const other = labels.get(k);
      if (other && other !== e.label) return false;
      seen.add(k);
      return true;
    });
  }
  return { entities, merged, split };
}

/** Short forms people really say; every other alias of 3 characters or fewer is dropped. */
const SHORT_ALIASES = new Set([
  "UK",
  "US",
  "USA",
  "UAE",
  "DRC",
  "PRC",
  "ROC",
  "CAR",
  "PNG",
  "NZ",
  "COW",
]);

/** Entity ids come from the bank and source id, so they're stable across rebuilds and environments. */
export const entityId = (bank: string, e: { sourceId: string; label: string }) =>
  `${bank}_${shortHash(e.sourceId || e.label)}`;

/** Facts only the fetch needs: the inputs to familiarity, and the id GBIF places are looked up by. */
const FETCH_ONLY = new Set(["_signals", "gbif"]);

/**
 * An entity's facts as stored: without fetch-only ones, and without empty ones (null, false, []).
 * Rules must read a missing fact as "no" (`!e.attributes.landlocked`, never `=== false`).
 */
export const storedAttributes = (attributes: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(attributes).filter(
      ([k, v]) =>
        !FETCH_ONLY.has(k) &&
        v !== null &&
        v !== undefined &&
        v !== false &&
        !(Array.isArray(v) && !v.length),
    ),
  );

/** JSON with sorted keys, to compare with what Postgres hands back (jsonb reorders keys). */
const canonical = (v: unknown): string =>
  JSON.stringify(v, (_, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x as object).sort(([a], [b]) => (a < b ? -1 : 1)))
      : x,
  );

/**
 * Replaces a bank's entities with a fresh fetch. Entities that are still there
 * keep their ids (so question answers keep pointing at them); ones that are
 * gone are removed, along with their place in any question. Unchanged ones
 * aren't written: rewriting a whole bank bloats its indexes.
 */
export async function saveBank(
  db: GamesDb,
  bank: { slug: string; name: string; source: string },
  entities: RawEntity[],
): Promise<{ added: number; updated: number; unchanged: number; removed: number }> {
  const rows = entities.map((e) => ({
    id: entityId(bank.slug, e),
    bankId: bank.slug,
    label: e.label,
    aliases: e.aliases,
    keys: formKeys(e.label, e.aliases),
    familiarity: e.familiarity,
    sourceId: e.sourceId,
    attributes: storedAttributes(e.attributes) as object,
  }));
  return db.$transaction(
    async (tx) => {
      await tx.blackSwanBank.upsert({
        where: { id: bank.slug },
        create: {
          id: bank.slug,
          slug: bank.slug,
          name: bank.name,
          source: bank.source,
          refreshedAt: new Date(),
        },
        update: { name: bank.name, source: bank.source, refreshedAt: new Date() },
      });
      const existing = new Map(
        (await tx.blackSwanEntity.findMany({ where: { bankId: bank.slug } })).map((r) => [r.id, r]),
      );
      const keep = new Set(rows.map((r) => r.id));
      const gone = [...existing.keys()].filter((id) => !keep.has(id));
      if (gone.length) await tx.blackSwanEntity.deleteMany({ where: { id: { in: gone } } });
      const same = (r: (typeof rows)[number]) => {
        const old = existing.get(r.id);
        return !!old && canonical(r) === canonical({ ...r, ...old });
      };
      const updates = rows.filter((r) => existing.has(r.id) && !same(r));
      const inserts = rows.filter((r) => !existing.has(r.id));
      // A label can move from one entity to another on a refresh. Park the old
      // labels first so rewriting rows in place never trips (bankId, label) uniqueness.
      const renamed = updates.filter((r) => existing.get(r.id)?.label !== r.label).map((r) => r.id);
      if (renamed.length)
        await tx.$executeRaw`UPDATE "games"."BlackSwanEntity" SET "label" = '__refresh__' || "id" WHERE "id" = ANY(${renamed})`;
      // In batches: one statement per entity takes too long for tens of thousands.
      for (let i = 0; i < updates.length; i += 1000) {
        const batch = JSON.stringify(updates.slice(i, i + 1000));
        await tx.$executeRaw`
          UPDATE "games"."BlackSwanEntity" e SET
            "label" = r."label",
            "aliases" = ARRAY(SELECT jsonb_array_elements_text(r."aliases")),
            "keys" = ARRAY(SELECT jsonb_array_elements_text(r."keys")),
            "familiarity" = r."familiarity",
            "sourceId" = r."sourceId",
            "attributes" = r."attributes"
          FROM jsonb_to_recordset(${batch}::jsonb) AS r(
            "id" text, "label" text, "aliases" jsonb, "keys" jsonb,
            "familiarity" double precision, "sourceId" text, "attributes" jsonb
          )
          WHERE e."id" = r."id"`;
      }
      for (let i = 0; i < inserts.length; i += 1000)
        await tx.blackSwanEntity.createMany({ data: inserts.slice(i, i + 1000) });
      return {
        added: inserts.length,
        updated: updates.length,
        unchanged: rows.length - inserts.length - updates.length,
        removed: gone.length,
      };
    },
    { timeout: 600_000, maxWait: 30_000 },
  );
}

export interface BankEntity {
  id: string;
  label: string;
  aliases: string[];
  familiarity: number;
  attributes: Record<string, unknown>;
}

export async function loadBank(db: GamesDb, slug: string): Promise<BankEntity[]> {
  const rows = await db.blackSwanEntity.findMany({
    where: { bankId: slug },
    select: { id: true, label: true, aliases: true, familiarity: true, attributes: true },
  });
  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    aliases: r.aliases,
    familiarity: r.familiarity ?? 0,
    attributes: (r.attributes ?? {}) as Record<string, unknown>,
  }));
}

/** Fills in the lookup keys of entities saved before there were any. */
export async function ensureKeys(db: GamesDb, bank: string): Promise<number> {
  const rows = await db.blackSwanEntity.findMany({
    where: { bankId: bank, keys: { isEmpty: true } },
    select: { id: true, label: true, aliases: true },
  });
  for (let i = 0; i < rows.length; i += 2000) {
    const batch = JSON.stringify(
      rows.slice(i, i + 2000).map((r) => ({ id: r.id, keys: formKeys(r.label, r.aliases) })),
    );
    await db.$executeRaw`
      UPDATE "games"."BlackSwanEntity" e SET "keys" = ARRAY(SELECT jsonb_array_elements_text(r."keys"))
      FROM jsonb_to_recordset(${batch}::jsonb) AS r("id" text, "keys" jsonb)
      WHERE e."id" = r."id"`;
  }
  return rows.length;
}

/** The entities of a bank that answer a question. */
export const answersOf = (recipe: QuestionRecipe, bank: BankEntity[]) =>
  bank.filter((e) => isAnswer(recipe, e));

/**
 * Works a rule-based question's summary out again from the bank as it is now,
 * keeping hand-made choices (and applying new ones), and saves it.
 */
export async function resummarize(
  db: GamesDb,
  question: { id: string; slug: string; summary: unknown },
  bank: BankEntity[],
  choices: SummaryChoices = {},
): Promise<QuestionSummary> {
  const recipe = questionBySlug(question.slug);
  if (!recipe)
    throw new Error(
      `no rule for ${question.slug} (src/games/black-swan/content/outlier/questions.ts)`,
    );
  const answers = answersOf(recipe, bank);
  const kept = keptChoices(question.summary as QuestionSummary | null, answers);
  const { summary } = summarize(answers, {
    ...kept,
    ...choices,
    overrides: { ...kept.overrides, ...choices.overrides },
  });
  await db.blackSwanQuestion.update({
    where: { id: question.id },
    data: { summary: summary as object },
  });
  return summary;
}

export interface QuestionMeta {
  slug: string;
  bank: string;
  category: string;
  prompt: string;
}

export interface SaveQuestionResult {
  count: number;
  tiers: Record<string, number>;
  swan: string;
  sample: Record<string, string[]>;
  skipped?: string;
}

/**
 * Tiers a question's answers relative to each other and saves the question as a
 * draft with its summary. Approved questions are left alone unless `force`.
 */
export async function saveQuestion(
  db: GamesDb,
  meta: QuestionMeta,
  answers: BankEntity[],
  opts: { force?: boolean; dryRun?: boolean; swan?: string } = {},
): Promise<SaveQuestionResult> {
  const existing = await db.blackSwanQuestion.findUnique({
    where: { slug: meta.slug },
    select: { status: true, summary: true },
  });
  const kept = keptChoices((existing?.summary ?? null) as QuestionSummary | null, answers);
  const { summary, tiered } = summarize(
    answers,
    opts.swan ? { ...kept, swan: opts.swan, fact: null } : kept,
  );
  const sample = Object.fromEntries(
    BLACK_SWAN_TIER_KEYS.map((k) => [
      k,
      tiered
        .filter((a) => a.tier === k)
        .slice(0, 6)
        .map((a) => a.label),
    ]),
  );
  const result = {
    count: summary.count,
    tiers: summary.tierCounts,
    swan: summary.swan.label,
    sample,
  };
  if (opts.dryRun) return result;
  if (existing?.status === "approved" && !opts.force)
    return { ...result, skipped: "already approved (--force rebuilds it as a draft)" };

  await db.$transaction(
    async (tx) => {
      const data = {
        bankId: meta.bank,
        category: meta.category,
        prompt: meta.prompt,
        source: `bank:${meta.bank}`,
        summary: summary as object,
      };
      const q = await tx.blackSwanQuestion.upsert({
        where: { slug: meta.slug },
        create: { slug: meta.slug, ...data, status: "draft" },
        update: { ...data, status: "draft", approvedAt: null },
      });
      // A question built the old way listed its answers; the summary replaces that.
      await tx.blackSwanQuestionAnswer.deleteMany({ where: { questionId: q.id } });
    },
    { timeout: 300_000, maxWait: 30_000 },
  );
  return result;
}
