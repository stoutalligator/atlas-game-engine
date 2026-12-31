import { DOMESTICATED_ANIMALS, FLIGHTLESS_BIRDS, OTHER_VENOMOUS } from "./curatedAnimals.js";
import {
  ARABIC_OFFICIAL,
  ENGLISH_OFFICIAL,
  FRENCH_OFFICIAL,
  MONARCHIES,
  NAMED_AFTER_PERSON_OR_PLACE,
  OLYMPIC_HOSTS,
  SPANISH_OFFICIAL,
  STATE_FACTS,
  type StateFacts,
  radioactive,
} from "./facts.js";
import {
  CARIBBEAN_COUNTRIES,
  LAND_NEIGHBORS,
  MEDITERRANEAN_COUNTRIES,
  PACIFIC_COUNTRIES,
} from "./geography.js";
// Black Swan question rules: each is a prompt and a filter over one bank. The
// game checks a typed answer against the rule while someone plays, and
// `npm run swan:build` saves each question's summary (count, tier cutoffs, the
// Black Swan), with tiers worked out relative to the question's own answers.
//
// The game finds a question's rule by slug: keep a slug once it's approved, and
// rebuild the question after changing its rule.
//
// Every question needs at least MIN_ANSWERS answers: narrow prompts ("borders
// Canada") have no tail to dig into, so the build refuses them.
//
// Filters read the attributes the bank fetched (see banks.ts). Where Wikidata
// is wrong or incomplete for a prompt, `include` adds and `exclude` drops
// answers by label — check with `npm run swan:review -- show <slug>`.
import { ANIMAL_GROUPS, LEAGUE_IDS } from "./ids.js";
import { listOf, mixSlug, trios } from "./mixes.js";

/** Fewest answers a question may have. */
export const MIN_ANSWERS = 25;

export interface QuestionRecipe {
  slug: string;
  bank: string;
  category: string;
  prompt: string;
  /** Which of the bank's entities answer it (omit for all of them). */
  where?: (e: Entity) => boolean;
  include?: string[];
  exclude?: string[];
  /** Below MIN_ANSWERS, for a set that is complete and well known (a sea's coast). */
  minAnswers?: number;
}

/** What a rule reads from a bank entity. */
export interface RuleEntity {
  label: string;
  aliases: string[];
  attributes: Record<string, unknown>;
}

// Each bank has its own facts, so rules read them untyped.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Entity = RuleEntity & { attributes: Record<string, any> };

const has = (list: unknown, value: string) => Array.isArray(list) && list.includes(value);
const continent = (name: string) => (e: Entity) =>
  has(e.attributes.continents, name) ||
  (name === "Oceania" && has(e.attributes.continents, "Insular Oceania"));
const member = (org: string) => (e: Entity) => has(e.attributes.memberOf, org);
const startsWith = (letter: string) => (e: Entity) => e.label.toUpperCase().startsWith(letter);
/** Any value of a list attribute matches (case-insensitive substring). */
const anyLike =
  (attr: string, ...needles: string[]) =>
  (e: Entity) =>
    Array.isArray(e.attributes[attr]) &&
    (e.attributes[attr] as string[]).some((v) =>
      needles.some((n) => v.toLowerCase().includes(n.toLowerCase())),
    );
const decade =
  (from: number, attr = "released") =>
  (e: Entity) =>
    typeof e.attributes[attr] === "number" &&
    e.attributes[attr] >= from &&
    e.attributes[attr] < from + 10;
/** Typed as an animated film; mixed live-action/animated films (Mary Poppins) don't count. */
const animated = (e: Entity) =>
  Array.isArray(e.attributes.kinds) &&
  (e.attributes.kinds as string[]).some((k) => /animated/i.test(k) && !/live-action/i.test(k));
/** A plain comedy genre. Wikidata tags thrillers and dramas as "black comedy" or
 * "comedy-drama" (Parasite, A Clockwork Orange), which players wouldn't call comedies. */
const comedy = (e: Entity) =>
  Array.isArray(e.attributes.genres) &&
  (e.attributes.genres as string[]).some(
    (g) =>
      /comedy/i.test(g) &&
      !/black comedy|dark comedy|comedy[- ]drama|comedy horror|tragicomedy|satir/i.test(g),
  );
/** The label without a year tag: "Superman (1978)" → "Superman". */
const title = (e: Entity) => e.label.replace(/ \(\d{4}\)$/, "");
const inLeague =
  (...leagues: Array<keyof typeof LEAGUE_IDS>) =>
  (e: Entity) =>
    leagues.some((l) => has(e.attributes.leagueIds, LEAGUE_IDS[l]));
/** Atomic numbers of nonmetals, metalloids and the elements whose class is unsettled
 * (astatine, tennessine, oganesson); Wikidata's element classes are too patchy to use. */
const NOT_METALS = new Set([
  1, 2, 5, 6, 7, 8, 9, 10, 14, 15, 16, 17, 18, 32, 33, 34, 35, 36, 51, 52, 53, 54, 85, 86, 117, 118,
]);
const NINTENDO_PLATFORMS = ["Nintendo", "Wii", "Game Boy", "GameCube", "Famicom"];

const inGroup =
  (...groups: Array<keyof typeof ANIMAL_GROUPS>) =>
  (e: Entity) =>
    groups.some((g) => has(e.attributes.groups, ANIMAL_GROUPS[g]));
const foundIn = (continent: string) => (e: Entity) => has(e.attributes.continents, continent);
const eats = (what: string) => (e: Entity) => has(e.attributes.diet, what);
const mainlyIn = (continent: string) => (e: Entity) => has(e.attributes.mainContinent, continent);
/** Lives in water: fish, sharks and rays, whales, seals and manatees. */
const aquatic = (e: Entity) =>
  anyLike("classes", "Actinopterygii", "fish")(e) ||
  inGroup("sharks", "whales", "seals", "manatees")(e);
const mammal = anyLike("classes", "mammal");
const bird = anyLike("classes", "bird");
const both =
  (...tests: Array<(e: Entity) => boolean>) =>
  (e: Entity) =>
    tests.every((test) => test(e));
const feeds = (where: string) => (e: Entity) => has(e.attributes.feeds, where);
const habitat = (name: string) => (e: Entity) => has(e.attributes.habitat, name);
/** Heavier (or lighter) than this many grams; unknown weights are neither. */
const over = (grams: number) => (e: Entity) => e.attributes.mass > grams;
const under = (grams: number) => (e: Entity) => e.attributes.mass > 0 && e.attributes.mass < grams;
/** On a hand-made list, by name or any alias. */
const named = (list: string[]) => {
  const wanted = new Set(list.map((n) => n.toLowerCase()));
  return (e: Entity) => [e.label, ...e.aliases].some((n) => wanted.has(n.toLowerCase()));
};
const flagHas = (color: string) => (e: Entity) => has(e.attributes.flagColors, color);
const inCountry = (name: string) => (e: Entity) => has(e.attributes.countries, name);
/**
 * The continent a city is on. A country spanning two gives all its cities both,
 * so those are settled here: Russia splits at the Urals, only Istanbul is in
 * both Europe and Asia, and the rest sit where their cities are.
 */
const cityOn =
  (name: "Africa" | "Asia" | "Europe" | "North America" | "South America") => (e: Entity) => {
    const a = e.attributes;
    if (has(a.countries, "Russia")) return name === (a.longitude < 60 ? "Europe" : "Asia");
    if (has(a.countries, "Turkey"))
      return name === "Asia" || (name === "Europe" && e.label === "Istanbul");
    if (has(a.countries, "Egypt")) return name === "Africa";
    if (
      ["Kazakhstan", "Georgia", "Azerbaijan", "Armenia", "Cyprus", "Indonesia"].some((c) =>
        has(a.countries, c),
      )
    )
      return name === "Asia";
    return has(a.continents, name);
  };

const neighbors = (min: number) => (e: Entity) => (LAND_NEIGHBORS[e.label] ?? 0) >= min;
const onCoast = (list: string[]) => (e: Entity) => list.includes(e.label);

// Countries and U.S. states with plenty of well-known cities and towns. A
// country's name here is what players see; the cities bank may call it
// something longer.
const CITY_COUNTRIES = [
  "Argentina",
  "Australia",
  "Belgium",
  "Brazil",
  "Canada",
  "Chile",
  "China",
  "Egypt",
  "France",
  "Germany",
  "Greece",
  "India",
  "Iran",
  "Israel",
  "Italy",
  "Japan",
  "Mexico",
  "the Netherlands",
  "Poland",
  "Romania",
  "Russia",
  "Spain",
  "Sweden",
  "Switzerland",
  "Turkey",
  "Ukraine",
  "the United Kingdom",
];
const CITY_COUNTRY_NAMES: Record<string, string> = {
  "the Netherlands": "Netherlands",
  "the United Kingdom": "United Kingdom",
};
const CITY_STATES = [
  "Arizona",
  "California",
  "Colorado",
  "Connecticut",
  "Florida",
  "Georgia",
  "Illinois",
  "Indiana",
  "Maryland",
  "Massachusetts",
  "Michigan",
  "Minnesota",
  "Missouri",
  "New Jersey",
  "New York",
  "North Carolina",
  "Ohio",
  "Oregon",
  "Pennsylvania",
  "Tennessee",
  "Texas",
  "Virginia",
  "Washington",
  "Wisconsin",
];

const inSet = (list: Set<string>) => (e: Entity) => list.has(e.label);
const stateIs = (test: (facts: StateFacts) => boolean) => (e: Entity) => {
  const facts = STATE_FACTS[e.label];
  return !!facts && test(facts);
};

/** A question whose rule reads facts.ts. A set under MIN_ANSWERS is complete and well known. */
const fact = (
  bank: "countries" | "us-states" | "chemical-elements",
  slug: string,
  prompt: string,
  where: QuestionRecipe["where"],
  minAnswers?: number,
): QuestionRecipe => ({
  slug,
  bank,
  category: bank === "chemical-elements" ? "science" : "geography",
  prompt,
  where,
  ...(minAnswers ? { minAnswers } : {}),
});

const factQuestions: QuestionRecipe[] = [
  fact(
    "countries",
    "english-speaking-countries",
    "Name a country where English is an official language",
    inSet(ENGLISH_OFFICIAL),
  ),
  fact(
    "countries",
    "french-speaking-countries",
    "Name a country where French is an official language",
    inSet(FRENCH_OFFICIAL),
  ),
  fact(
    "countries",
    "spanish-speaking-countries",
    "Name a country where Spanish is the national language",
    inSet(SPANISH_OFFICIAL),
    20,
  ),
  fact(
    "countries",
    "arabic-speaking-countries",
    "Name a country where Arabic is an official language",
    inSet(ARABIC_OFFICIAL),
    20,
  ),
  fact(
    "countries",
    "monarchies",
    "Name a country with a king, queen or other monarch",
    inSet(MONARCHIES),
  ),
  fact(
    "countries",
    "olympic-host-countries",
    "Name a country that has hosted the Olympics",
    inSet(OLYMPIC_HOSTS),
    20,
  ),
  fact(
    "countries",
    "schengen-countries",
    "Name a country in Europe's Schengen Area",
    (e) => member("Schengen Area")(e) || e.label === "Netherlands" || e.label === "Denmark",
  ),
  fact(
    "countries",
    "oecd-countries",
    "Name a member of the OECD",
    (e) =>
      member("Organization for Economic Cooperation and Development")(e) ||
      e.label === "Netherlands" ||
      e.label === "Denmark",
  ),
  fact(
    "us-states",
    "states-east-of-mississippi",
    "Name a U.S. state east of the Mississippi River",
    stateIs((s) => s.side === "east" || s.side === "both"),
  ),
  fact(
    "us-states",
    "states-west-of-mississippi",
    "Name a U.S. state west of the Mississippi River",
    stateIs((s) => s.side === "west" || s.side === "both"),
    20,
  ),
  fact(
    "us-states",
    "states-no-ocean",
    "Name a U.S. state with no ocean coast",
    stateIs((s) => !s.ocean),
  ),
  fact(
    "us-states",
    "states-4-neighbors",
    "Name a U.S. state that borders at least 4 other states",
    stateIs((s) => s.borders >= 4),
  ),
  fact(
    "us-states",
    "states-joined-before-1850",
    "Name a state that joined the Union before 1850",
    stateIs((s) => s.joined < 1850),
  ),
  fact(
    "us-states",
    "states-capital-not-largest",
    "Name a U.S. state whose capital is not its biggest city",
    stateIs((s) => !s.capitalLargest),
  ),
  fact(
    "us-states",
    "states-ending-in-a",
    'Name a U.S. state whose name ends in "a"',
    (e) => e.label.endsWith("a"),
    20,
  ),
  fact(
    "chemical-elements",
    "elements-ending-in-ium",
    'Name an element whose name ends in "-ium"',
    (e) => /ium$/i.test(e.label),
  ),
  fact(
    "chemical-elements",
    "elements-named-after-person-or-place",
    "Name an element named after a person or place",
    (e) => NAMED_AFTER_PERSON_OR_PLACE.has(e.attributes.atomicNumber),
  ),
  fact(
    "chemical-elements",
    "radioactive-elements",
    "Name an element with no stable form (they're all radioactive)",
    (e) => radioactive(e.attributes.atomicNumber ?? 0),
  ),
  fact(
    "chemical-elements",
    "elements-discovered-since-1800",
    "Name an element discovered in 1800 or later",
    (e) => typeof e.attributes.discovered === "number" && e.attributes.discovered >= 1800,
  ),
];

const cityMixes: QuestionRecipe[] = [
  ...trios(CITY_COUNTRIES, 3).map((set) => ({
    slug: mixSlug(
      "cities-in-countries",
      set.map((c) => c.replace(/^the /, "")),
    ),
    bank: "cities",
    category: "geography",
    prompt: `Name a city or town in ${listOf(set)}`,
    where: (e: Entity) => set.some((c) => inCountry(CITY_COUNTRY_NAMES[c] ?? c)(e)),
  })),
  ...trios(CITY_STATES, 2).map((set) => ({
    slug: mixSlug("cities-in-states", set),
    bank: "cities",
    category: "geography",
    prompt: `Name a city or town in ${listOf(set)}`,
    where: (e: Entity) =>
      inCountry("United States")(e) && set.some((s) => has(e.attributes.region, s)),
  })),
];

export const QUESTIONS: QuestionRecipe[] = [
  ...factQuestions,
  // ── cities and towns ──
  { slug: "cities", bank: "cities", category: "geography", prompt: "Name a city or town" },
  {
    slug: "capital-cities",
    bank: "cities",
    category: "geography",
    prompt: "Name a national capital city",
    where: (e) => e.attributes.nationalCapital,
  },
  {
    slug: "european-cities",
    bank: "cities",
    category: "geography",
    prompt: "Name a city in Europe",
    where: cityOn("Europe"),
  },
  {
    slug: "asian-cities",
    bank: "cities",
    category: "geography",
    prompt: "Name a city in Asia",
    where: cityOn("Asia"),
  },
  {
    slug: "african-cities",
    bank: "cities",
    category: "geography",
    prompt: "Name a city in Africa",
    where: cityOn("Africa"),
  },
  {
    slug: "south-american-cities",
    bank: "cities",
    category: "geography",
    prompt: "Name a city in South America",
    where: cityOn("South America"),
  },
  {
    slug: "us-cities",
    bank: "cities",
    category: "geography",
    prompt: "Name a U.S. city or town",
    where: inCountry("United States"),
  },
  {
    slug: "california-or-texas-cities",
    bank: "cities",
    category: "geography",
    prompt: "Name a city in California or Texas",
    where: (e) => has(e.attributes.region, "California") || has(e.attributes.region, "Texas"),
  },
  {
    slug: "english-cities",
    bank: "cities",
    category: "geography",
    prompt: "Name a city or town in England",
    where: (e) => has(e.attributes.region, "England"),
  },
  {
    slug: "chinese-cities",
    bank: "cities",
    category: "geography",
    prompt: "Name a city in China",
    where: inCountry("China"),
  },
  {
    slug: "indian-cities",
    bank: "cities",
    category: "geography",
    prompt: "Name a city in India",
    where: inCountry("India"),
  },
  {
    slug: "japanese-cities",
    bank: "cities",
    category: "geography",
    prompt: "Name a city in Japan",
    where: inCountry("Japan"),
  },
  {
    slug: "italian-cities",
    bank: "cities",
    category: "geography",
    prompt: "Name a city or town in Italy",
    where: inCountry("Italy"),
  },
  {
    slug: "german-cities",
    bank: "cities",
    category: "geography",
    prompt: "Name a city in Germany",
    where: inCountry("Germany"),
  },
  {
    slug: "french-cities",
    bank: "cities",
    category: "geography",
    prompt: "Name a city or town in France",
    where: inCountry("France"),
  },
  {
    slug: "british-cities",
    bank: "cities",
    category: "geography",
    prompt: "Name a city or town in the United Kingdom",
    where: inCountry("United Kingdom"),
    exclude: ["Gibraltar", "Road Town", "Cockburn Town"],
  },
  {
    slug: "cities-over-5m",
    bank: "cities",
    category: "geography",
    prompt: "Name a city with more than 5 million people",
    where: (e) => e.attributes.population >= 5e6,
  },
  {
    slug: "cities-starting-with-s",
    bank: "cities",
    category: "geography",
    prompt: "Name a city or town that starts with S",
    where: startsWith("S"),
  },

  {
    slug: "high-cities",
    bank: "cities",
    category: "geography",
    prompt: "Name a city more than 1,500 metres above sea level",
    where: (e) => e.attributes.elevation > 1500,
  },
  {
    slug: "southern-hemisphere-cities",
    bank: "cities",
    category: "geography",
    prompt: "Name a city south of the equator",
    where: (e) => e.attributes.latitude < 0,
  },
  {
    slug: "us-state-capitals",
    bank: "cities",
    category: "geography",
    prompt: "Name a U.S. state capital",
    where: (e) => inCountry("United States")(e) && e.attributes.stateCapital,
  },
  {
    slug: "state-capitals",
    bank: "cities",
    category: "geography",
    prompt: "Name a state or provincial capital",
    where: (e) => e.attributes.stateCapital,
  },
  {
    slug: "coastal-cities",
    bank: "cities",
    category: "geography",
    prompt: "Name a coastal city",
    where: (e) => e.attributes.coastal,
  },
  {
    slug: "coastal-cities-us",
    bank: "cities",
    category: "geography",
    prompt: "Name a coastal city or town in the United States",
    where: (e) => inCountry("United States")(e) && e.attributes.coastal,
  },
  {
    slug: "coastal-cities-spain",
    bank: "cities",
    category: "geography",
    prompt: "Name a coastal city or town in Spain",
    where: (e) => inCountry("Spain")(e) && e.attributes.coastal,
  },
  {
    slug: "coastal-cities-italy",
    bank: "cities",
    category: "geography",
    prompt: "Name a coastal city or town in Italy",
    where: (e) => inCountry("Italy")(e) && e.attributes.coastal,
  },
  {
    slug: "coastal-cities-japan",
    bank: "cities",
    category: "geography",
    prompt: "Name a coastal city or town in Japan",
    where: (e) => inCountry("Japan")(e) && e.attributes.coastal,
  },
  {
    slug: "coastal-cities-uk",
    bank: "cities",
    category: "geography",
    prompt: "Name a coastal city or town in the United Kingdom",
    where: (e) => inCountry("United Kingdom")(e) && e.attributes.coastal,
  },

  // ── countries ──
  { slug: "countries", bank: "countries", category: "geography", prompt: "Name a country" },
  {
    slug: "landlocked-countries",
    bank: "countries",
    category: "geography",
    prompt: "Name a landlocked country",
    where: (e) => e.attributes.landlocked,
  },
  {
    slug: "island-countries",
    bank: "countries",
    category: "geography",
    prompt: "Name an island country",
    where: (e) => e.attributes.island,
  },
  {
    slug: "african-countries",
    bank: "countries",
    category: "geography",
    prompt: "Name a country in Africa",
    where: continent("Africa"),
  },
  {
    slug: "european-countries",
    bank: "countries",
    category: "geography",
    prompt: "Name a country in Europe",
    where: continent("Europe"),
  },
  {
    slug: "asian-countries",
    bank: "countries",
    category: "geography",
    prompt: "Name a country in Asia",
    where: continent("Asia"),
  },
  {
    slug: "americas-countries",
    bank: "countries",
    category: "geography",
    prompt: "Name a country in North or South America",
    where: (e) => continent("North America")(e) || continent("South America")(e),
  },
  {
    slug: "eu-countries",
    bank: "countries",
    category: "geography",
    prompt: "Name a member of the European Union",
    where: member("European Union"),
    include: ["Netherlands", "Denmark"],
  },
  {
    slug: "nato-countries",
    bank: "countries",
    category: "geography",
    prompt: "Name a NATO member country",
    where: member("NATO"),
    include: ["Netherlands", "Denmark"],
  },
  {
    slug: "commonwealth-countries",
    bank: "countries",
    category: "geography",
    prompt: "Name a member of the Commonwealth of Nations",
    where: member("Commonwealth of Nations"),
  },
  {
    slug: "drive-left-countries",
    bank: "countries",
    category: "geography",
    prompt: "Name a country where people drive on the left",
    where: (e) => e.attributes.drivesLeft,
  },
  {
    slug: "countries-under-1m",
    bank: "countries",
    category: "geography",
    prompt: "Name a country with fewer than 1 million people",
    where: (e) => e.attributes.population > 0 && e.attributes.population < 1e6,
  },
  {
    slug: "countries-starting-with-s",
    bank: "countries",
    category: "geography",
    prompt: "Name a country that starts with S",
    where: startsWith("S"),
  },
  {
    slug: "countries-ending-in-ia",
    bank: "countries",
    category: "geography",
    prompt: 'Name a country whose name ends in "-ia"',
    where: (e) => /ia$/i.test(e.label),
  },
  {
    slug: "countries-africa-or-south-america",
    bank: "countries",
    category: "geography",
    prompt: "Name a country in Africa or South America",
    where: (e) => continent("Africa")(e) || continent("South America")(e),
  },
  {
    slug: "coastal-countries",
    bank: "countries",
    category: "geography",
    prompt: "Name a country with a coastline",
    where: (e) => !e.attributes.landlocked,
  },
  {
    slug: "countries-over-50m",
    bank: "countries",
    category: "geography",
    prompt: "Name a country with more than 50 million people",
    where: (e) => e.attributes.population >= 5e7,
  },
  {
    slug: "countries-asia-or-oceania",
    bank: "countries",
    category: "geography",
    prompt: "Name a country in Asia or Oceania",
    where: (e) => continent("Asia")(e) || continent("Oceania")(e),
  },
  {
    slug: "countries-multi-word",
    bank: "countries",
    category: "geography",
    prompt: "Name a country whose name is more than one word",
    where: (e) => e.label.trim().includes(" "),
  },
  {
    slug: "countries-starting-with-vowel",
    bank: "countries",
    category: "geography",
    prompt: "Name a country that starts with a vowel",
    where: (e) => /^[AEIOU]/i.test(e.label),
  },

  {
    slug: "countries-3-neighbors",
    bank: "countries",
    category: "geography",
    prompt: "Name a country that borders at least 3 others by land",
    where: neighbors(3),
  },
  {
    slug: "countries-5-neighbors",
    bank: "countries",
    category: "geography",
    prompt: "Name a country that borders at least 5 others by land",
    where: neighbors(5),
  },
  {
    slug: "countries-6-neighbors",
    bank: "countries",
    category: "geography",
    prompt: "Name a country that borders at least 6 others by land",
    where: neighbors(6),
  },
  {
    slug: "countries-pacific",
    bank: "countries",
    category: "geography",
    prompt: "Name a country with a Pacific coast",
    where: onCoast(PACIFIC_COUNTRIES),
  },
  {
    slug: "countries-mediterranean",
    bank: "countries",
    category: "geography",
    prompt: "Name a country on the Mediterranean Sea",
    where: onCoast(MEDITERRANEAN_COUNTRIES),
    minAnswers: 20,
  },
  {
    slug: "countries-caribbean",
    bank: "countries",
    category: "geography",
    prompt: "Name a country on the Caribbean Sea",
    where: onCoast(CARIBBEAN_COUNTRIES),
    minAnswers: 20,
  },

  {
    slug: "euro-countries",
    bank: "countries",
    category: "geography",
    prompt: "Name a country that uses the euro",
    where: (e) => has(e.attributes.currency, "EUR"),
  },
  {
    slug: "countries-bigger-than-france",
    bank: "countries",
    category: "geography",
    prompt: "Name a country with more land than France",
    where: (e) => e.attributes.area > 547030,
  },
  {
    slug: "small-countries",
    bank: "countries",
    category: "geography",
    prompt: "Name a country smaller than 25,000 square kilometres",
    where: (e) => e.attributes.area > 0 && e.attributes.area < 25000,
  },
  {
    slug: "flags-with-green",
    bank: "countries",
    category: "geography",
    prompt: "Name a country with green in its flag",
    where: flagHas("green"),
  },
  {
    slug: "flags-with-blue",
    bank: "countries",
    category: "geography",
    prompt: "Name a country with blue in its flag",
    where: flagHas("blue"),
  },
  {
    slug: "flags-with-yellow",
    bank: "countries",
    category: "geography",
    prompt: "Name a country with yellow in its flag",
    where: flagHas("yellow"),
  },
  {
    slug: "flags-with-black",
    bank: "countries",
    category: "geography",
    prompt: "Name a country with black in its flag",
    where: flagHas("black"),
  },
  {
    slug: "flags-without-red",
    bank: "countries",
    category: "geography",
    prompt: "Name a country with no red in its flag",
    where: (e) => e.attributes.flagColors?.length > 0 && !flagHas("red")(e),
  },
  {
    slug: "flags-red-white-blue",
    bank: "countries",
    category: "geography",
    prompt: "Name a country whose flag is just red, white and blue",
    where: (e) =>
      e.attributes.flagColors?.length === 3 && ["red", "white", "blue"].every((c) => flagHas(c)(e)),
  },

  // ── U.S. states ──
  { slug: "us-states", bank: "us-states", category: "geography", prompt: "Name a U.S. state" },
  {
    slug: "states-under-5m",
    bank: "us-states",
    category: "geography",
    prompt: "Name a U.S. state with fewer than 5 million people",
    where: (e) => e.attributes.population > 0 && e.attributes.population < 5e6,
  },
  {
    slug: "states-over-5m",
    bank: "us-states",
    category: "geography",
    prompt: "Name a U.S. state with more than 5 million people",
    where: (e) => e.attributes.population >= 5e6,
  },
  {
    slug: "states-on-big-water",
    bank: "us-states",
    category: "geography",
    prompt: "Name a U.S. state on an ocean, the Gulf of Mexico or a Great Lake",
    where: (e) =>
      anyLike(
        "waters",
        "Ocean",
        "Gulf of Mexico",
        "Lake Superior",
        "Lake Michigan",
        "Lake Huron",
        "Lake Erie",
        "Lake Ontario",
      )(e),
  },
  {
    slug: "states-one-word",
    bank: "us-states",
    category: "geography",
    prompt: "Name a U.S. state with a one-word name",
    where: (e) => !e.label.includes(" "),
  },

  // ── chemical elements ──
  {
    slug: "chemical-elements",
    bank: "chemical-elements",
    category: "science",
    prompt: "Name a chemical element",
  },
  {
    slug: "elements-heavier-than-uranium",
    bank: "chemical-elements",
    category: "science",
    prompt: "Name an element heavier than uranium",
    where: (e) => e.attributes.atomicNumber > 92,
  },
  {
    slug: "metal-elements",
    bank: "chemical-elements",
    category: "science",
    prompt: "Name a metal",
    where: (e) => e.attributes.atomicNumber > 0 && !NOT_METALS.has(e.attributes.atomicNumber),
  },
  {
    slug: "transition-metals",
    bank: "chemical-elements",
    category: "science",
    prompt: "Name a transition metal",
    where: anyLike("classes", "d-block"),
  },
  {
    slug: "lanthanides-actinides",
    bank: "chemical-elements",
    category: "science",
    prompt: "Name a lanthanide or actinide",
    where: anyLike("classes", "lanthanide", "actinide"),
  },
  {
    slug: "elements-known-before-1800",
    bank: "chemical-elements",
    category: "science",
    prompt: "Name an element discovered before 1800",
    where: (e) => typeof e.attributes.discovered === "number" && e.attributes.discovered < 1800,
  },
  {
    slug: "elements-first-four-rows",
    bank: "chemical-elements",
    category: "science",
    prompt: "Name an element in the first four rows of the periodic table (hydrogen to krypton)",
    where: (e) => e.attributes.atomicNumber > 0 && e.attributes.atomicNumber <= 36,
  },

  // ── video games ──
  { slug: "video-games", bank: "video-games", category: "games", prompt: "Name a video game" },
  {
    slug: "nintendo-published-games",
    bank: "video-games",
    category: "games",
    prompt: "Name a game published by Nintendo",
    where: anyLike("publishers", "Nintendo"),
  },
  {
    slug: "sony-or-microsoft-games",
    bank: "video-games",
    category: "games",
    prompt: "Name a game published by Sony or Microsoft",
    where: anyLike("publishers", "Sony", "Microsoft", "Xbox Game Studios"),
  },
  {
    slug: "ea-games",
    bank: "video-games",
    category: "games",
    prompt: "Name a game published by Electronic Arts",
    where: anyLike("publishers", "Electronic Arts", "EA Sports"),
  },
  {
    slug: "playstation-games",
    bank: "video-games",
    category: "games",
    prompt: "Name a game released on a PlayStation console",
    where: anyLike("platforms", "PlayStation"),
  },
  {
    slug: "xbox-games",
    bank: "video-games",
    category: "games",
    prompt: "Name a game released on an Xbox console",
    where: anyLike("platforms", "Xbox"),
  },
  {
    slug: "nintendo-console-games",
    bank: "video-games",
    category: "games",
    prompt: "Name a game released on a Nintendo console",
    where: anyLike("platforms", ...NINTENDO_PLATFORMS),
  },
  {
    slug: "games-1980s",
    bank: "video-games",
    category: "games",
    prompt: "Name a video game from the 1980s",
    where: decade(1980),
  },
  {
    slug: "games-1990s",
    bank: "video-games",
    category: "games",
    prompt: "Name a video game from the 1990s",
    where: decade(1990),
  },
  {
    slug: "games-2010s",
    bank: "video-games",
    category: "games",
    prompt: "Name a video game from the 2010s",
    where: decade(2010),
  },
  {
    slug: "rpg-games",
    bank: "video-games",
    category: "games",
    prompt: "Name a role-playing video game",
    where: anyLike("genres", "role-playing"),
  },
  {
    slug: "shooter-games",
    bank: "video-games",
    category: "games",
    prompt: "Name a shooter video game",
    where: anyLike("genres", "shooter"),
  },
  {
    slug: "racing-games",
    bank: "video-games",
    category: "games",
    prompt: "Name a racing video game",
    where: anyLike("genres", "racing"),
  },
  {
    slug: "sports-games",
    bank: "video-games",
    category: "games",
    prompt: "Name a sports video game",
    where: anyLike(
      "genres",
      "sports",
      "football",
      "basketball",
      "golf",
      "tennis",
      "hockey",
      "baseball",
      "wrestling",
    ),
  },
  {
    slug: "horror-games",
    bank: "video-games",
    category: "games",
    prompt: "Name a horror video game",
    where: anyLike("genres", "horror"),
  },
  {
    slug: "mario-zelda-pokemon-games",
    bank: "video-games",
    category: "games",
    prompt: "Name a Mario, Zelda or Pokémon game",
    where: (e) =>
      anyLike("series", "Mario", "Zelda", "Pokémon")(e) || /mario|zelda|pok[eé]mon/i.test(title(e)),
  },
  {
    slug: "games-with-numbers",
    bank: "video-games",
    category: "games",
    prompt: "Name a video game with a number in its title",
    where: (e) => /\d/.test(title(e)),
  },
  {
    slug: "co-op-games",
    bank: "video-games",
    category: "games",
    prompt: "Name a video game with a co-op mode",
    where: anyLike("modes", "co-op"),
  },
  {
    slug: "multiplayer-games",
    bank: "video-games",
    category: "games",
    prompt: "Name a video game with multiplayer",
    where: anyLike("modes", "multiplayer", "co-op", "player versus player"),
  },
  {
    slug: "capcom-or-konami-games",
    bank: "video-games",
    category: "games",
    prompt: "Name a game developed by Capcom or Konami",
    where: anyLike("developers", "Capcom", "Konami"),
  },
  {
    slug: "square-enix-games",
    bank: "video-games",
    category: "games",
    prompt: "Name a game developed by Square, Enix or Square Enix",
    where: (e) =>
      (e.attributes.developers as string[] | undefined)?.some((d) => /^(square|enix)\b/i.test(d)) ??
      false,
  },
  {
    slug: "ubisoft-games",
    bank: "video-games",
    category: "games",
    prompt: "Name a game developed by Ubisoft",
    where: anyLike("developers", "Ubisoft"),
  },

  // ── sports teams ──
  {
    slug: "big-four-teams",
    bank: "sports-teams",
    category: "sports",
    prompt: "Name an NFL, NBA, MLB or NHL team",
    where: inLeague("nfl", "nba", "mlb", "nhl"),
  },
  {
    slug: "nfl-teams",
    bank: "sports-teams",
    category: "sports",
    prompt: "Name an NFL team",
    where: inLeague("nfl"),
  },
  {
    slug: "nba-teams",
    bank: "sports-teams",
    category: "sports",
    prompt: "Name an NBA team",
    where: inLeague("nba"),
  },
  {
    slug: "mlb-teams",
    bank: "sports-teams",
    category: "sports",
    prompt: "Name an MLB team",
    where: inLeague("mlb"),
  },
  {
    slug: "nhl-teams",
    bank: "sports-teams",
    category: "sports",
    prompt: "Name an NHL team",
    where: inLeague("nhl"),
  },
  {
    slug: "mls-teams",
    bank: "sports-teams",
    category: "sports",
    prompt: "Name an MLS team",
    where: inLeague("mls"),
  },
  {
    slug: "european-football-clubs",
    bank: "sports-teams",
    category: "sports",
    prompt: "Name a club in the Premier League, La Liga, Serie A, Bundesliga or Ligue 1",
    where: inLeague("premierLeague", "laLiga", "serieA", "bundesliga", "ligue1"),
  },
  {
    slug: "us-sports-teams",
    bank: "sports-teams",
    category: "sports",
    prompt: "Name a U.S.-based professional sports team",
    where: (e) => has(e.attributes.countries, "United States"),
  },
  {
    slug: "teams-red",
    bank: "sports-teams",
    category: "sports",
    prompt: "Name a professional sports team whose colors include red",
    where: anyLike("colors", "red"),
  },
  {
    slug: "teams-blue",
    bank: "sports-teams",
    category: "sports",
    prompt: "Name a professional sports team whose colors include blue",
    where: anyLike("colors", "blue"),
  },
  {
    slug: "teams-green",
    bank: "sports-teams",
    category: "sports",
    prompt: "Name a professional sports team whose colors include green",
    where: anyLike("colors", "green"),
  },
  {
    slug: "teams-gold-yellow",
    bank: "sports-teams",
    category: "sports",
    prompt: "Name a professional sports team whose colors include gold or yellow",
    where: anyLike("colors", "gold", "yellow"),
  },
  {
    slug: "teams-orange-purple",
    bank: "sports-teams",
    category: "sports",
    prompt: "Name a professional sports team whose colors include orange or purple",
    where: anyLike("colors", "orange", "purple"),
  },
  {
    slug: "teams-founded-before-1900",
    bank: "sports-teams",
    category: "sports",
    prompt: "Name a professional sports team founded before 1900",
    where: (e) => typeof e.attributes.founded === "number" && e.attributes.founded < 1900,
  },
  {
    slug: "teams-black",
    bank: "sports-teams",
    category: "sports",
    prompt: "Name a professional sports team whose colors include black",
    where: anyLike("colors", "black"),
  },
  {
    slug: "nba-or-wnba-teams",
    bank: "sports-teams",
    category: "sports",
    prompt: "Name an NBA or WNBA team",
    where: inLeague("nba", "wnba"),
  },
  {
    slug: "nba-or-nhl-teams",
    bank: "sports-teams",
    category: "sports",
    prompt: "Name an NBA or NHL team",
    where: inLeague("nba", "nhl"),
  },
  {
    slug: "premier-league-or-la-liga",
    bank: "sports-teams",
    category: "sports",
    prompt: "Name a Premier League or La Liga club",
    where: inLeague("premierLeague", "laLiga"),
  },
  {
    slug: "teams-canada-or-uk",
    bank: "sports-teams",
    category: "sports",
    prompt: "Name a professional sports team based in Canada or the United Kingdom",
    where: (e) =>
      has(e.attributes.countries, "Canada") || has(e.attributes.countries, "United Kingdom"),
  },
  {
    slug: "teams-founded-since-1990",
    bank: "sports-teams",
    category: "sports",
    prompt: "Name a professional sports team founded in 1990 or later",
    where: (e) => typeof e.attributes.founded === "number" && e.attributes.founded >= 1990,
  },

  // ── films ──
  { slug: "films", bank: "films", category: "film", prompt: "Name a film" },
  {
    slug: "disney-pixar-dreamworks-films",
    bank: "films",
    category: "film",
    prompt: "Name a Disney, Pixar or DreamWorks animated film",
    where: anyLike("studios", "Pixar", "Walt Disney Animation", "DreamWorks Animation"),
  },
  {
    slug: "marvel-or-dc-films",
    bank: "films",
    category: "film",
    prompt: "Name a Marvel or DC film",
    where: (e) =>
      anyLike("universe", "Marvel", "DC ")(e) ||
      anyLike("studios", "Marvel Studios", "DC Studios", "DC Films", "DC Entertainment")(e) ||
      anyLike("franchise", "Marvel", "DC Universe")(e),
  },
  {
    slug: "star-wars-harry-potter-lotr-films",
    bank: "films",
    category: "film",
    prompt: "Name a Star Wars, Harry Potter or Lord of the Rings film",
    where: (e) =>
      anyLike("franchise", "Star Wars")(e) ||
      /harry potter|lord of the rings|hobbit|fantastic beasts/i.test(title(e)),
  },
  {
    slug: "films-1970s",
    bank: "films",
    category: "film",
    prompt: "Name a film from the 1970s",
    where: decade(1970),
  },
  {
    slug: "films-1980s",
    bank: "films",
    category: "film",
    prompt: "Name a film from the 1980s",
    where: decade(1980),
  },
  {
    slug: "films-1990s",
    bank: "films",
    category: "film",
    prompt: "Name a film from the 1990s",
    where: decade(1990),
  },
  {
    slug: "films-2000s",
    bank: "films",
    category: "film",
    prompt: "Name a film from the 2000s",
    where: decade(2000),
  },
  {
    slug: "horror-films",
    bank: "films",
    category: "film",
    prompt: "Name a horror film",
    where: anyLike("genres", "horror"),
  },
  {
    slug: "sci-fi-films",
    bank: "films",
    category: "film",
    prompt: "Name a science fiction film",
    where: anyLike("genres", "science fiction"),
  },
  {
    slug: "animated-films",
    bank: "films",
    category: "film",
    prompt: "Name an animated film",
    where: animated,
  },
  {
    slug: "comedy-films",
    bank: "films",
    category: "film",
    prompt: "Name a comedy film",
    where: comedy,
  },
  {
    slug: "best-picture-films",
    bank: "films",
    category: "film",
    prompt: "Name a film nominated for the Academy Award for Best Picture",
    where: (e) =>
      anyLike("awards", "Academy Award for Best Picture")(e) ||
      anyLike("nominations", "Academy Award for Best Picture")(e),
  },
  {
    slug: "big-director-films",
    bank: "films",
    category: "film",
    prompt:
      "Name a film directed by Steven Spielberg, Christopher Nolan, Martin Scorsese or Quentin Tarantino",
    where: anyLike(
      "directors",
      "Steven Spielberg",
      "Christopher Nolan",
      "Martin Scorsese",
      "Quentin Tarantino",
    ),
  },
  {
    slug: "films-with-numbers",
    bank: "films",
    category: "film",
    prompt: "Name a film with a number in its title",
    where: (e) => /\d/.test(title(e)),
  },
  {
    slug: "films-from-france",
    bank: "films",
    category: "film",
    prompt: "Name a film made in France (co-productions count)",
    where: (e) => has(e.attributes.countries, "France"),
  },
  {
    slug: "films-from-germany",
    bank: "films",
    category: "film",
    prompt: "Name a film made in Germany (co-productions count)",
    where: (e) => has(e.attributes.countries, "Germany"),
  },
  {
    slug: "films-from-italy",
    bank: "films",
    category: "film",
    prompt: "Name a film made in Italy (co-productions count)",
    where: (e) => has(e.attributes.countries, "Italy"),
  },
  {
    slug: "films-from-spain",
    bank: "films",
    category: "film",
    prompt: "Name a film made in Spain (co-productions count)",
    where: (e) => has(e.attributes.countries, "Spain"),
  },
  {
    slug: "films-from-japan",
    bank: "films",
    category: "film",
    prompt: "Name a film made in Japan (co-productions count)",
    where: (e) => has(e.attributes.countries, "Japan"),
  },
  {
    slug: "films-from-india",
    bank: "films",
    category: "film",
    prompt: "Name a film made in India (co-productions count)",
    where: (e) => has(e.attributes.countries, "India"),
  },
  {
    slug: "films-from-canada",
    bank: "films",
    category: "film",
    prompt: "Name a film made in Canada (co-productions count)",
    where: (e) => has(e.attributes.countries, "Canada"),
  },
  {
    slug: "films-from-uk",
    bank: "films",
    category: "film",
    prompt: "Name a film made in the United Kingdom (co-productions count)",
    where: (e) => has(e.attributes.countries, "United Kingdom"),
  },
  {
    slug: "james-bond-films",
    bank: "films",
    category: "film",
    prompt: "Name a James Bond film",
    where: anyLike("series", "James Bond"),
  },

  // ── animals ──
  { slug: "animals", bank: "animals", category: "nature", prompt: "Name an animal" },
  {
    slug: "mammals",
    bank: "animals",
    category: "nature",
    prompt: "Name a mammal",
    where: anyLike("classes", "mammal"),
  },
  {
    slug: "birds",
    bank: "animals",
    category: "nature",
    prompt: "Name a bird",
    where: anyLike("classes", "bird"),
    exclude: ["Bird"],
  },
  // Wikidata counts birds as reptiles; players don't.
  {
    slug: "reptiles-amphibians",
    bank: "animals",
    category: "nature",
    prompt: "Name a reptile or amphibian",
    where: (e) => anyLike("classes", "reptile", "amphibian")(e) && !anyLike("classes", "bird")(e),
  },
  {
    slug: "fish",
    bank: "animals",
    category: "nature",
    prompt: "Name a fish",
    where: anyLike("classes", "Actinopterygii", "fish"),
    exclude: ["Fish"],
  },
  {
    slug: "endangered-animals",
    bank: "animals",
    category: "nature",
    prompt: "Name an endangered animal",
    where: (e) => anyLike("status", "Endangered")(e),
  },
  {
    slug: "extinct-animals",
    bank: "animals",
    category: "nature",
    prompt: "Name an extinct animal",
    where: (e) =>
      (e.attributes.status as string[] | undefined)?.some((v) => /^extinct/i.test(v)) ?? false,
  },
  {
    slug: "animals-two-words",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal with a two-word name",
    where: (e) => e.label.trim().split(/\s+/).length === 2,
  },
  {
    slug: "animals-starting-with-b",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal that starts with B",
    where: startsWith("B"),
  },
  // kinds of animal
  {
    slug: "owls",
    bank: "animals",
    category: "nature",
    prompt: "Name a kind of owl",
    where: inGroup("owls"),
    exclude: ["Owl"],
  },
  {
    slug: "parrots",
    bank: "animals",
    category: "nature",
    prompt: "Name a kind of parrot",
    where: inGroup("parrots"),
    exclude: ["Parrot"],
  },
  {
    slug: "waterfowl",
    bank: "animals",
    category: "nature",
    prompt: "Name a kind of duck, goose or swan",
    where: inGroup("waterfowl"),
    exclude: ["Duck", "Goose", "Swan"],
  },
  {
    slug: "birds-of-prey",
    bank: "animals",
    category: "nature",
    prompt: "Name a bird of prey",
    where: inGroup("hawks", "falcons", "owls"),
  },
  {
    slug: "songbirds",
    bank: "animals",
    category: "nature",
    prompt: "Name a songbird",
    where: inGroup("songbirds"),
  },
  {
    slug: "wild-cats",
    bank: "animals",
    category: "nature",
    prompt: "Name a member of the cat family",
    where: inGroup("cats"),
  },
  {
    slug: "dog-family",
    bank: "animals",
    category: "nature",
    prompt: "Name a member of the dog family",
    where: inGroup("dogs"),
  },
  {
    slug: "primates",
    bank: "animals",
    category: "nature",
    prompt: "Name a primate",
    where: inGroup("primates"),
  },
  {
    slug: "rodents",
    bank: "animals",
    category: "nature",
    prompt: "Name a rodent",
    where: inGroup("rodents"),
  },
  {
    slug: "bats",
    bank: "animals",
    category: "nature",
    prompt: "Name a kind of bat",
    where: inGroup("bats"),
    exclude: ["Bat"],
  },
  {
    slug: "whales-and-dolphins",
    bank: "animals",
    category: "nature",
    prompt: "Name a whale, dolphin or porpoise",
    where: inGroup("whales"),
    exclude: ["Whale", "Dolphin", "Porpoise"],
  },
  {
    slug: "snakes",
    bank: "animals",
    category: "nature",
    prompt: "Name a kind of snake",
    where: inGroup("snakes"),
    exclude: ["Snake"],
  },
  {
    slug: "turtles",
    bank: "animals",
    category: "nature",
    prompt: "Name a kind of turtle or tortoise",
    where: inGroup("turtles"),
    exclude: ["Turtle", "Tortoise"],
  },
  {
    slug: "sharks-and-rays",
    bank: "animals",
    category: "nature",
    prompt: "Name a shark or ray",
    where: inGroup("sharks"),
    exclude: ["Shark", "Stingray"],
  },
  // where they're found
  {
    slug: "african-animals",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal found in Africa",
    where: foundIn("Africa"),
  },
  {
    slug: "asian-animals",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal found in Asia",
    where: foundIn("Asia"),
  },
  {
    slug: "european-animals",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal found in Europe",
    where: foundIn("Europe"),
  },
  {
    slug: "north-american-animals",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal found in North America",
    where: foundIn("North America"),
  },
  {
    slug: "south-american-animals",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal found in South America",
    where: foundIn("South America"),
  },
  {
    slug: "oceania-animals",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal found in Australia or Oceania",
    where: foundIn("Oceania"),
  },
  {
    slug: "african-birds",
    bank: "animals",
    category: "nature",
    prompt: "Name a bird found in Africa",
    where: (e) => anyLike("classes", "bird")(e) && foundIn("Africa")(e),
  },
  {
    slug: "european-birds",
    bank: "animals",
    category: "nature",
    prompt: "Name a bird found in Europe",
    where: (e) => anyLike("classes", "bird")(e) && foundIn("Europe")(e),
  },
  {
    slug: "north-american-birds",
    bank: "animals",
    category: "nature",
    prompt: "Name a bird found in North America",
    where: (e) => anyLike("classes", "bird")(e) && foundIn("North America")(e),
  },
  {
    slug: "african-mammals",
    bank: "animals",
    category: "nature",
    prompt: "Name a mammal found in Africa",
    where: (e) => anyLike("classes", "mammal")(e) && foundIn("Africa")(e),
  },

  // what they eat (birds and mammals only) and when they're up
  {
    slug: "plant-eating-mammals",
    bank: "animals",
    category: "nature",
    prompt: "Name a mammal that mostly eats plants",
    where: both(mammal, eats("plants")),
  },
  {
    slug: "meat-eating-mammals",
    bank: "animals",
    category: "nature",
    prompt: "Name a mammal that mostly eats meat",
    where: both(mammal, eats("meat")),
  },
  {
    slug: "fish-eating-birds",
    bank: "animals",
    category: "nature",
    prompt: "Name a bird that mostly eats fish",
    where: both(bird, eats("fish")),
  },
  {
    slug: "fruit-eating-birds",
    bank: "animals",
    category: "nature",
    prompt: "Name a bird that mostly eats fruit",
    where: both(bird, eats("fruit")),
  },
  {
    slug: "seed-eating-birds",
    bank: "animals",
    category: "nature",
    prompt: "Name a bird that mostly eats seeds",
    where: both(bird, eats("seeds")),
  },
  {
    slug: "insect-eating-animals",
    bank: "animals",
    category: "nature",
    prompt: "Name a bird or mammal that mostly eats insects",
    where: eats("insects"),
  },
  {
    slug: "nocturnal-mammals",
    bank: "animals",
    category: "nature",
    prompt: "Name a nocturnal mammal",
    where: both(mammal, (e) => e.attributes.nocturnal),
  },
  {
    slug: "nocturnal-birds",
    bank: "animals",
    category: "nature",
    prompt: "Name a nocturnal bird",
    where: both(bird, (e) => e.attributes.nocturnal),
  },
  // water
  {
    slug: "aquatic-animals",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal that lives in water",
    where: aquatic,
  },
  {
    slug: "aquatic-mammals",
    bank: "animals",
    category: "nature",
    prompt: "Name a mammal that lives in water",
    where: inGroup("whales", "seals", "manatees"),
  },
  // where they're mostly seen, and single countries
  {
    slug: "animals-mainly-africa",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal mainly found in Africa",
    where: mainlyIn("Africa"),
  },
  {
    slug: "animals-mainly-asia",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal mainly found in Asia",
    where: mainlyIn("Asia"),
  },
  {
    slug: "animals-mainly-south-america",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal mainly found in South America",
    where: mainlyIn("South America"),
  },
  {
    slug: "animals-mainly-oceania",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal mainly found in Australia or Oceania",
    where: mainlyIn("Oceania"),
  },
  {
    slug: "animals-in-australia",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal found in Australia",
    where: (e) => has(e.attributes.countries, "Australia"),
  },
  {
    slug: "animals-in-india",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal found in India",
    where: (e) => has(e.attributes.countries, "India"),
  },
  {
    slug: "animals-in-brazil",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal found in Brazil",
    where: (e) => has(e.attributes.countries, "Brazil"),
  },
  {
    slug: "animals-in-madagascar",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal found in Madagascar",
    where: (e) => has(e.attributes.countries, "Madagascar"),
  },
  {
    slug: "animals-in-mexico",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal found in Mexico",
    where: (e) => has(e.attributes.countries, "Mexico"),
  },
  {
    slug: "birds-in-australia",
    bank: "animals",
    category: "nature",
    prompt: "Name a bird found in Australia",
    where: both(bird, (e) => has(e.attributes.countries, "Australia")),
  },
  {
    slug: "animals-mainly-australia",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal mainly found in Australia",
    where: (e) => has(e.attributes.mainCountry, "Australia"),
  },
  {
    slug: "animals-mainly-brazil",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal mainly found in Brazil",
    where: (e) => has(e.attributes.mainCountry, "Brazil"),
  },
  {
    slug: "animals-mainly-south-africa",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal found in South Africa",
    where: (e) => has(e.attributes.countries, "South Africa"),
  },
  {
    slug: "animals-mainly-india",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal mainly found in India",
    where: (e) => has(e.attributes.mainCountry, "India"),
  },
  {
    slug: "animals-mainly-indonesia",
    bank: "animals",
    category: "nature",
    prompt: "Name an animal found in Indonesia",
    where: (e) => has(e.attributes.countries, "Indonesia"),
  },
  {
    slug: "endangered-birds",
    bank: "animals",
    category: "nature",
    prompt: "Name an endangered bird",
    where: both(bird, anyLike("status", "Endangered")),
  },
  {
    slug: "endangered-mammals",
    bank: "animals",
    category: "nature",
    prompt: "Name an endangered mammal",
    where: both(mammal, anyLike("status", "Endangered")),
  },

  // how big they are, where they feed and live (birds and mammals only)
  {
    slug: "heavy-mammals",
    bank: "animals",
    category: "nature",
    prompt: "Name a mammal heavier than a grown person",
    where: both(mammal, over(80_000)),
  },
  {
    slug: "tiny-mammals",
    bank: "animals",
    category: "nature",
    prompt: "Name a mammal that weighs less than 100 grams",
    where: both(mammal, under(100)),
  },
  {
    slug: "heavy-birds",
    bank: "animals",
    category: "nature",
    prompt: "Name a bird that weighs more than 5 kilograms",
    where: both(bird, over(5_000)),
  },
  {
    slug: "seabirds",
    bank: "animals",
    category: "nature",
    prompt: "Name a seabird",
    where: both(bird, (e) => feeds("sea")(e) || habitat("marine")(e)),
  },
  {
    slug: "diving-birds",
    bank: "animals",
    category: "nature",
    prompt: "Name a bird that feeds in the water",
    where: both(bird, feeds("water")),
  },
  {
    slug: "tree-mammals",
    bank: "animals",
    category: "nature",
    prompt: "Name a tree-dwelling mammal",
    where: both(mammal, feeds("trees")),
  },
  {
    slug: "migratory-birds",
    bank: "animals",
    category: "nature",
    prompt: "Name a migratory bird",
    where: both(bird, (e) => e.attributes.migratory),
  },
  {
    slug: "forest-birds",
    bank: "animals",
    category: "nature",
    prompt: "Name a forest bird",
    where: both(bird, habitat("forest")),
  },
  {
    slug: "desert-birds",
    bank: "animals",
    category: "nature",
    prompt: "Name a desert bird",
    where: both(bird, habitat("desert")),
  },
  {
    slug: "grassland-birds",
    bank: "animals",
    category: "nature",
    prompt: "Name a grassland bird",
    where: both(bird, habitat("grassland")),
  },
  {
    slug: "flightless-birds",
    bank: "animals",
    category: "nature",
    prompt: "Name a flightless bird",
    where: named(FLIGHTLESS_BIRDS),
  },
  {
    slug: "domesticated-animals",
    bank: "animals",
    category: "nature",
    prompt: "Name a domesticated animal",
    where: named(DOMESTICATED_ANIMALS),
  },
  {
    slug: "venomous-snakes",
    bank: "animals",
    category: "nature",
    prompt: "Name a venomous snake",
    where: inGroup("elapids", "vipers"),
  },
  {
    slug: "venomous-animals",
    bank: "animals",
    category: "nature",
    prompt: "Name a venomous animal",
    where: (e) => inGroup("elapids", "vipers")(e) || named(OTHER_VENOMOUS)(e),
  },

  // ── people: athletes ──
  { slug: "athletes", bank: "people", category: "sports", prompt: "Name a professional athlete" },
  {
    slug: "soccer-players",
    bank: "people",
    category: "sports",
    prompt: "Name a soccer (association football) player",
    where: anyLike("occupations", "association football player"),
  },
  {
    slug: "basketball-players",
    bank: "people",
    category: "sports",
    prompt: "Name a basketball player",
    where: anyLike("occupations", "basketball player"),
  },
  {
    slug: "nfl-players",
    bank: "people",
    category: "sports",
    prompt: "Name an American football player",
    where: anyLike("occupations", "American football player"),
  },
  {
    slug: "baseball-players",
    bank: "people",
    category: "sports",
    prompt: "Name a baseball player",
    where: anyLike("occupations", "baseball player"),
  },
  {
    slug: "hockey-players",
    bank: "people",
    category: "sports",
    prompt: "Name an ice hockey player",
    where: anyLike("occupations", "ice hockey player"),
  },
  {
    slug: "tennis-players",
    bank: "people",
    category: "sports",
    prompt: "Name a tennis player",
    where: anyLike("occupations", "tennis player"),
  },
  {
    slug: "female-athletes",
    bank: "people",
    category: "sports",
    prompt: "Name a female athlete",
    where: anyLike("sex", "female"),
  },
  {
    slug: "quarterbacks",
    bank: "people",
    category: "sports",
    prompt: "Name an NFL quarterback",
    where: anyLike("positions", "quarterback"),
  },
  {
    slug: "lakers-yankees-cowboys",
    bank: "people",
    category: "sports",
    prompt: "Name someone who has played for the Lakers, Yankees or Cowboys",
    where: anyLike("teams", "Los Angeles Lakers", "New York Yankees", "Dallas Cowboys"),
  },
  {
    slug: "athletes-born-1990s",
    bank: "people",
    category: "sports",
    prompt: "Name an athlete born in the 1990s",
    where: decade(1990, "born"),
  },
  {
    slug: "olympic-gold-medalists",
    bank: "people",
    category: "sports",
    prompt: "Name an Olympic gold medalist",
    where: anyLike("awards", "Olympic gold medal"),
  },

  // ── mixed sets of countries and states ──
  ...cityMixes,
];

export const questionBySlug = (slug: string) => QUESTIONS.find((q) => q.slug === slug);

const loweredLists = new WeakMap<string[], Set<string>>();
const lowered = (list: string[]) => {
  let set = loweredLists.get(list);
  if (!set) loweredLists.set(list, (set = new Set(list.map((l) => l.toLowerCase()))));
  return set;
};

/** Does this entity of the question's bank answer it? */
export function isAnswer(recipe: QuestionRecipe, e: RuleEntity): boolean {
  const label = e.label.toLowerCase();
  if (recipe.exclude && lowered(recipe.exclude).has(label)) return false;
  if (recipe.include && lowered(recipe.include).has(label)) return true;
  return !recipe.where || !!recipe.where(e);
}
