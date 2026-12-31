import type { GamesDb } from "../../src/db/client.js";
import { Prisma } from "../../src/db/generated/client.js";
/**
 * Fetches Black Swan answer banks from Wikidata into the database.
 *
 *   pnpm --filter @stoutalligator/engine outlier:bank                       # banks and what's stored
 *   pnpm --filter @stoutalligator/engine outlier:bank -- countries films    # fetch / refresh these banks
 *   pnpm --filter @stoutalligator/engine outlier:bank -- --all
 *   pnpm --filter @stoutalligator/engine outlier:bank -- countries --dry    # fetch and summarise, write nothing
 *   pnpm --filter @stoutalligator/engine outlier:bank -- countries --env staging   # default develop
 *
 * Each entity gets its English Wikipedia title as its label (Wikidata label and
 * aliases become aliases), a familiarity score (incoming links × page views,
 * geometric mean; cached in scripts/outlier/.cache) and the attributes its
 * bank recipe lists. Then run `pnpm --filter @stoutalligator/engine outlier:build` to (re)build the questions.
 */
import { withExtraAliases } from "../../src/games/black-swan/content/outlier/extraAliases.js";
import { BANKS, type BankRecipe, bankBySlug, stripParens } from "./banks.js";

import {
  type RawEntity,
  cleanEntities,
  connect,
  loadBank,
  resummarize,
  saveBank,
} from "./lib/store.js";
import { attributes, candidates, familiarity } from "./lib/wikidata.js";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const value = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const envName = value("env") ?? "develop";
const slugs = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--env");

async function fetchBank(recipe: BankRecipe, db: GamesDb): Promise<RawEntity[]> {
  if (recipe.fetch) return recipe.fetch();
  const where =
    typeof recipe.where === "function"
      ? await recipe.where({
          sourceIds: async (bank) =>
            (
              await db.blackSwanEntity.findMany({
                where: { bankId: bank },
                select: { sourceId: true },
              })
            ).flatMap((e) => (e.sourceId ? [e.sourceId] : [])),
        })
      : recipe.where;
  if (!where.length) throw new Error("nothing to fetch (is the bank it builds on fetched yet?)");
  const found = (await candidates(where)).filter(
    // An item whose English article is a list page isn't really an answer.
    (c) => !c.article?.startsWith("List of") && (!recipe.keep || recipe.keep(c)),
  );
  console.log(`  ${found.length} items from Wikidata`);
  const fam = await familiarity(found);
  const attrs = await attributes(
    found.map((c) => c.qid),
    recipe.attributes,
  );
  await recipe.derive?.(attrs);
  return found.map((c) => {
    // Article titles are the common names ("China", "Gold"); Wikidata labels can be
    // formal ("People's Republic of China") or lower-case ("gold").
    const base = c.article ? stripParens(c.article) : c.label;
    const label = recipe.label ? recipe.label(base, c) : base;
    return {
      label,
      aliases: [c.label, c.article ?? "", ...c.aliases].filter((s) => s && s !== label),
      familiarity: fam.score.get(c.qid) ?? 0,
      sourceId: c.qid,
      // _signals: the raw inputs to familiarity, shown by --dry when a tier looks odd (not stored).
      attributes: {
        ...(recipe.enrich
          ? recipe.enrich(label, attrs.get(c.qid) ?? {})
          : (attrs.get(c.qid) ?? {})),
        _signals: fam.signals.get(c.qid),
      },
    };
  });
}

/** Rule-based questions keep a summary of their answers, which a refresh changes. */
async function refreshSummaries(db: GamesDb, bank: string) {
  const questions = await db.blackSwanQuestion.findMany({
    where: { bankId: bank, summary: { not: Prisma.AnyNull } },
    select: { id: true, slug: true, summary: true },
  });
  if (!questions.length) return;
  const entities = await loadBank(db, bank);
  let done = 0;
  for (const q of questions) {
    try {
      await resummarize(db, q, entities);
      done++;
    } catch (err) {
      console.error(`  ✖ ${q.slug}: ${(err as Error).message}`);
    }
  }
  console.log(`  updated the summaries of ${done} question(s)`);
}

async function main() {
  const { db, host } = connect(envName);
  try {
    if (!slugs.length && !flag("all")) {
      const stored = await db.blackSwanBank.findMany({
        include: { _count: { select: { entities: true, questions: true } } },
      });
      console.log(`Banks (${envName} · ${host}):`);
      for (const b of BANKS) {
        const s = stored.find((x) => x.slug === b.slug);
        console.log(
          `  ${b.slug.padEnd(22)} ${s ? `${s._count.entities} entities · ${s._count.questions} questions · refreshed ${s.refreshedAt?.toISOString().slice(0, 10)}` : "not fetched"}`,
        );
      }
      return;
    }
    const todo = flag("all")
      ? BANKS
      : slugs.map((s) => bankBySlug(s) ?? (console.error(`Unknown bank "${s}"`), process.exit(1)));
    for (const recipe of todo) {
      console.log(`\n▸ ${recipe.slug} (${envName} · ${host})${flag("dry") ? " — dry run" : ""}`);
      try {
        const { entities, merged, split } = cleanEntities(
          await fetchBank(recipe, db),
          recipe.disambiguate,
          recipe.bestKeepsName,
        );
        if (split)
          console.log(
            `  told apart ${split} same-named entities, e.g. "Title (year)" or "Title (state)"`,
          );
        if (merged.length)
          console.log(
            `  merged ${merged.length} duplicate label(s), e.g. ${merged.slice(0, 3).join("; ")}`,
          );
        const top = [...entities].sort((a, b) => b.familiarity - a.familiarity);
        console.log(
          `  best known: ${top
            .slice(0, 8)
            .map((e) => e.label)
            .join(", ")}`,
        );
        console.log(
          `  example attributes (${top[0]?.label}): ${JSON.stringify(top[0]?.attributes).slice(0, 300)}`,
        );
        for (const e of entities) e.aliases = withExtraAliases(recipe.slug, e.label, e.aliases);
        if (flag("dry")) continue;
        const r = await saveBank(
          db,
          { slug: recipe.slug, name: recipe.name, source: recipe.fetch ? "geonames" : "wikidata" },
          entities,
        );
        console.log(
          `  saved ${entities.length} entities: ${r.added} new, ${r.updated} refreshed, ${r.unchanged} unchanged, ${r.removed} removed`,
        );
        await refreshSummaries(db, recipe.slug);
        if (r.removed)
          console.log(
            "  some entities were removed: rebuild this bank's older questions (pnpm --filter @stoutalligator/engine outlier:build -- --bank " +
              recipe.slug +
              ")",
          );
      } catch (err) {
        console.error(`  ✖ ${(err as Error).message}`);
      }
    }
  } finally {
    await db.$disconnect();
  }
}

main();
