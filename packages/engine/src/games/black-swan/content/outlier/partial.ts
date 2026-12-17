// Guesses that name only part of an answer: "revenge of the sith" for "Star Wars: Episode III –
// Revenge of the Sith", or "monkey" for the best-known monkey on the list. They are only ever
// suggested, so the player confirms before anything counts.
import { normalizeGuess } from "../../logic.js";

/** Too common to mean anything by themselves. */
const FILLER = new Set(
  "a an and are at by for from her his in into is it its my no of on or our that the their this to with you your".split(
    " ",
  ),
);
const ROMAN: Record<string, string> = {
  ii: "2",
  iii: "3",
  iv: "4",
  v: "5",
  vi: "6",
  vii: "7",
  viii: "8",
  ix: "9",
  x: "10",
  xi: "11",
  xii: "12",
  xiii: "13",
};

/** monkeys → monkey, wolves stays: only the plain endings, applied to both sides. */
const singular = (w: string) =>
  w.length < 5 || /(ss|us|is)$/.test(w)
    ? w
    : w.endsWith("ies")
      ? `${w.slice(0, -3)}y`
      : w.endsWith("s")
        ? w.slice(0, -1)
        : w;

const wordsOf = (s: string) =>
  normalizeGuess(s)
    .split(" ")
    .filter((w) => w && w !== "the" && w !== "a" && w !== "an")
    .map((w) => ROMAN[w] ?? singular(w));

/** The words to look for, or null when the guess is too vague to go on. `kinds`: short ones like "owl" count. */
export function partialWords(input: string, kinds = false): string[] | null {
  const words = wordsOf(input);
  return words.some((w) => w.length >= (kinds ? 3 : 4) && !FILLER.has(w) && !/^\d+$/.test(w))
    ? words
    : null;
}

/** Parts of the words that every stored form must contain (plurals and numerals are settled later). */
export const searchStems = (words: string[]) =>
  words
    .filter((w) => w.length >= 3 && !/^\d+$/.test(w))
    .map((w) => (w.endsWith("y") ? w.slice(0, -1) : w));

/**
 * How well the words name a form, 0 best, or null if any is missing. Names end in what a thing is
 * ("rhesus monkey"), so ending in the words beats starting with them ("monkey-eating eagle").
 */
export function partialRank(words: string[], form: string): number | null {
  const have = wordsOf(form.replace(/\s*\([^)]*\)\s*$/, ""));
  for (let at = have.length - words.length; at >= 0; at--) {
    if (words.every((w, i) => have[at + i] === w))
      return at + words.length === have.length ? 0 : at === 0 ? 1 : 2;
  }
  return words.every((w) => have.includes(w)) ? 3 : null;
}

/**
 * The answer a partial guess most likely means: the best known one. With `kinds` (animals), the one
 * best named by the words comes first, and its own name counts for more than another name it has.
 */
export function bestPartial<T extends { label: string; aliases: string[]; familiarity: number }>(
  words: string[],
  answers: readonly T[],
  kinds = false,
): T | null {
  let best: { answer: T; rank: number } | null = null;
  for (const answer of answers) {
    const ranks = [answer.label, ...answer.aliases].flatMap((form, i) => {
      const rank = partialRank(words, form);
      return rank === null ? [] : [kinds ? rank + (i ? 0.5 : 0) : rank === 3 ? 1 : 0];
    });
    if (!ranks.length) continue;
    const rank = Math.min(...ranks);
    if (
      !best ||
      rank < best.rank ||
      (rank === best.rank && answer.familiarity > best.answer.familiarity)
    )
      best = { answer, rank };
  }
  return best?.answer ?? null;
}
