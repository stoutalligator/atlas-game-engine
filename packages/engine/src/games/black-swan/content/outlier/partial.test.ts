import { expect, test } from "vitest";

import { bestPartial, partialRank, partialWords } from "./partial.js";

const a = (label: string, familiarity: number, ...aliases: string[]) => ({
  label,
  familiarity,
  aliases,
});
const find = (input: string, list: ReturnType<typeof a>[], kinds = false) => {
  const words = partialWords(input, kinds);
  return words ? (bestPartial(words, list, kinds)?.label ?? null) : null;
};

test("a subtitle or a numeral is enough for a film", () => {
  const sith = "Star Wars: Episode III – Revenge of the Sith";
  const films = [a(sith, 900), a("Star Wars: Episode IV – A New Hope", 950)];
  for (const g of ["revenge of the sith", "Star Wars episode 3 revenge of the sith", "star wars 3"])
    expect(find(g, films)).toBe(sith);
});

test("a common name finds the best-known animal of that kind", () => {
  const animals = [
    a("Philippine eagle", 1038, "monkey-eating eagle"),
    a("Proboscis monkey", 900),
    a("Vervet monkey", 500),
    a("Rhesus macaque", 1174, "rhesus monkey"),
    a("Barn owl", 700),
  ];
  expect(find("monkey", animals, true)).toBe("Proboscis monkey");
  expect(find("Monkeys", animals, true)).toBe("Proboscis monkey");
  expect(find("owl", animals, true)).toBe("Barn owl");
  expect(find("eagle", animals, true)).toBe("Philippine eagle");
});

test("for titles the best-known match wins", () => {
  expect(
    find("potter", [a("Miss Potter", 90), a("Harry Potter and the Goblet of Fire", 800)]),
  ).toBe("Harry Potter and the Goblet of Fire");
});

test("only whole words count, and vague guesses find nothing", () => {
  expect(partialRank(["cat"], "Caterpillar")).toBe(null);
  for (const g of ["the", "of the", "3", "that", "", "cat"]) expect(partialWords(g)).toBe(null);
});
