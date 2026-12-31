import { describe, expect, it } from "vitest";

import { withExtraAliases } from "./extraAliases.js";
import { STATE_FACTS } from "./facts.js";
import { MIN_ANSWERS, questionBySlug } from "./questions.js";

const states = Object.entries(STATE_FACTS);
const matching = (slug: string) => {
  const recipe = questionBySlug(slug)!;
  return states.filter(([label]) => recipe.where!({ label, aliases: [], attributes: {} })).length;
};

describe("state facts", () => {
  it("covers all 50 states", () => expect(states).toHaveLength(50));

  it.each([
    ["states-east-of-mississippi", 28],
    ["states-west-of-mississippi", 24],
    ["states-no-ocean", 27],
    ["states-joined-before-1850", 30],
    ["states-capital-not-largest", 33],
    ["states-ending-in-a", 21],
  ])("%s has %i answers", (slug, count) => {
    expect(matching(slug)).toBe(count);
    expect(count).toBeGreaterThanOrEqual(questionBySlug(slug)!.minAnswers ?? MIN_ANSWERS);
  });
});

describe("extra aliases", () => {
  it("adds a name once", () => {
    expect(withExtraAliases("cities", "Mumbai", ["bombay"])).toEqual(["bombay"]);
    expect(withExtraAliases("cities", "Mumbai", [])).toEqual(["Bombay"]);
    expect(withExtraAliases("cities", "Paris", ["Paname"])).toEqual(["Paname"]);
  });
});
