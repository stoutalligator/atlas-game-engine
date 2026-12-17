import { normalizeGuess } from "../logic.js";

// Shared by the game server and the Black Swan pipeline (scripts/black-swan/).
//
// Entities in a bank may share an alias: two films called "Superman" are stored
// as "Superman (1978)" and "Superman (2025)", both with the alias "Superman".
// Within one question every typed form must point at a single answer, so each
// question decides: the best-known answer that has the alias keeps it, and a
// form that is another answer's label always belongs to that answer.

/** A typed form as stored in BlackSwanEntity.keys: the game's matching form, without spaces. */
export const formKey = (s: string) => normalizeGuess(s).replace(/ /g, "");

export function dedupeAliases<
  T extends { label: string; aliases: string[]; familiarity?: number | null },
>(answers: readonly T[]): T[] {
  const owner = new Map<string, string>();
  for (const a of answers) owner.set(formKey(a.label), a.label);
  const byFame = [...answers].sort(
    (a, b) => (b.familiarity ?? 0) - (a.familiarity ?? 0) || a.label.localeCompare(b.label),
  );
  const kept = new Map<string, string[]>();
  for (const a of byFame) {
    const mine: string[] = [];
    for (const alias of a.aliases) {
      const k = formKey(alias);
      if (!k) continue;
      const claimed = owner.get(k);
      if (claimed && claimed !== a.label) continue;
      owner.set(k, a.label);
      if (!mine.includes(alias)) mine.push(alias);
    }
    kept.set(a.label, mine);
  }
  return answers.map((a) => ({ ...a, aliases: kept.get(a.label) ?? [] }));
}
