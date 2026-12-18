// "Name a city or town in France, Japan or Peru": many fixed combinations of one
// template, so the same prompt rarely comes round. A slug holds its combination
// ("cities-in-countries--france-japan-peru"); the part before "--" is the
// family, and a day takes at most one question from a family (blackSwanPlan.ts).

/** A stable shuffle: the same list and round always give the same order. */
function shuffled(items: string[], round: number): string[] {
  const rank = (text: string) => {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    return h >>> 0;
  };
  return [...items].sort((a, b) => rank(`${round}:${a}`) - rank(`${round}:${b}`));
}

/**
 * Splits the list into groups of three, `rounds` times over, so every item is
 * used equally often. More rounds add combinations and keep the earlier ones.
 */
export function trios(items: string[], rounds: number): Array<[string, string, string]> {
  const out = new Map<string, [string, string, string]>();
  for (let round = 0; round < rounds; round++) {
    const order = shuffled(items, round);
    for (let i = 0; i + 3 <= order.length; i += 3) {
      const set = order.slice(i, i + 3).sort() as [string, string, string];
      out.set(set.join("|"), set);
    }
  }
  return [...out.values()];
}

export const listOf = ([a, b, c]: [string, string, string]) => `${a}, ${b} or ${c}`;

export const mixSlug = (family: string, set: string[]) =>
  `${family}--${set.map((s) => s.toLowerCase().replace(/[^a-z]+/g, "-")).join("-")}`;
