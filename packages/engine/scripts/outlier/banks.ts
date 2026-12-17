// Black Swan answer banks: each is one list of things fetched from Wikidata,
// with the facts that questions filter on. `pnpm --filter @stoutalligator/engine outlier:bank -- <slug>`
// fetches a bank into the database; questions.ts turns banks into prompts.
import { ANIMAL_GROUPS } from "../../src/games/black-swan/content/outlier/ids.js";
import { TEAM_COLORS } from "./data/teamColors.js";
import { birdLife } from "./lib/avonet.js";
import { COMMON_ANIMALS, type CommonAnimal } from "./lib/commonAnimals.js";
import { traits } from "./lib/eltontraits.js";
import { FLAG_COLORS } from "./lib/flags.js";
import { foundOn } from "./lib/gbif.js";
import { cities, countryInfo } from "./lib/geonames.js";
import type { RawEntity } from "./lib/store.js";
import {
  type AttributeSpec,
  type AttributeValue,
  type Candidate,
  itemsByTitle,
} from "./lib/wikidata.js";

/** What a recipe's `where` function can read: other banks' source ids. */
export interface BankContext {
  sourceIds: (bank: string) => Promise<string[]>;
}

/** Splits ids into VALUES lists of `size`, one SPARQL fragment each. */
const valuesChunks = (ids: string[], size: number, fragment: (values: string) => string) => {
  const out: string[] = [];
  for (let i = 0; i < ids.length; i += size)
    out.push(
      fragment(
        ids
          .slice(i, i + size)
          .map((q) => `wd:${q}`)
          .join(" "),
      ),
    );
  return out;
};

const ENWIKI = "?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> .";
/** Covered by at least `n` language Wikipedias: keeps big grains to the well-known set. */
const fame = (n: number) =>
  `?item wikibase:sitelinks ?sitelinkCount . FILTER(?sitelinkCount >= ${n})`;
// Thresholds chosen from counts (see the commit that added them); raise to shrink a grain.
const DEFUNCT_TEAMS = new Set([
  "Baltimore Bombers",
  "Memphis Hound Dogs",
  "Pennsylvania Keystoners",
  "St. Louis Stallions",
  "Arizona Coyotes",
  "Brooklyn Americans",
  "Società Ginnastica Andrea Doria",
]);
const LEAGUES = [
  "wd:Q1215884", // National Football League
  "wd:Q155223", // National Basketball Association
  "wd:Q1163715", // Major League Baseball
  "wd:Q1215892", // National Hockey League
  "wd:Q18543", // Major League Soccer
  "wd:Q2593221", // Women's National Basketball Association
  "wd:Q9448", // Premier League
  "wd:Q324867", // La Liga
  "wd:Q15804", // Serie A
  "wd:Q82595", // Bundesliga
  "wd:Q13394", // Ligue 1
].join(" ");
const ANIMAL_FAME = 15;
const PEOPLE_FAME = 25;

/** The everyday names among the animals, by Wikidata id (filled when the bank is fetched). */
const common = new Map<string, CommonAnimal>();

async function commonAnimals(): Promise<string> {
  const ids = await itemsByTitle(
    COMMON_ANIMALS.map((a) => a.title),
    "scripts/outlier/.cache/common-animal-ids.json",
  );
  const missing = COMMON_ANIMALS.filter((a) => !ids[a.title]);
  if (missing.length) console.log(`  ! no article: ${missing.map((a) => a.title).join(", ")}`);
  for (const a of COMMON_ANIMALS) if (ids[a.title]) common.set(ids[a.title]!, a);
  return `VALUES ?item { ${[...common.keys()].map((q) => `wd:${q}`).join(" ")} }`;
}

export interface BankRecipe {
  slug: string;
  name: string;
  /**
   * SPARQL binding ?item: one fragment, several (queried separately and combined,
   * to keep each under Wikidata's time limit), or a function that builds them
   * from what's already stored (e.g. players of the teams in another bank).
   */
  where: string | string[] | ((ctx: BankContext) => Promise<string[]>);
  /** Drop candidates that don't belong. */
  keep?: (c: Candidate) => boolean;
  /** Rewrite a label (it starts as the English Wikipedia title, qualifiers removed). */
  label?: (label: string, c: Candidate) => string;
  attributes: Record<string, AttributeSpec>;
  /** Builds the whole list from another source; `where` and `attributes` are then unused. */
  fetch?: () => Promise<RawEntity[]>;
  /** Adds attributes that come from somewhere other than Wikidata, by Wikidata id. */
  derive?: (attributes: Map<string, Record<string, AttributeValue>>) => Promise<void>;
  /** Adds or overrides attributes after the fetch (e.g. curated team colors), by final label. */
  enrich?: (label: string, attributes: Record<string, unknown>) => Record<string, unknown>;
  /** Tells apart entities with the same label, e.g. by year: "Superman (1978)". */
  disambiguate?: (e: { attributes: Record<string, unknown> }) => string | null;
  /** With `disambiguate`: the best known keeps the plain name ("Paris"), only the others are tagged. */
  bestKeepsName?: boolean;
}

/** "(Texas)": the state or province, else the country. */
const byPlace = (e: { attributes: Record<string, unknown> }) => {
  const first = (v: unknown) => (Array.isArray(v) && typeof v[0] === "string" ? v[0] : null);
  return first(e.attributes.region) ?? first(e.attributes.countries);
};

/** "(1978)" from a `released` year attribute. */
const byYear = (e: { attributes: Record<string, unknown> }) =>
  typeof e.attributes.released === "number" ? String(e.attributes.released) : null;

export const BANKS: BankRecipe[] = [
  {
    slug: "countries",
    name: "Countries",
    // Wikidata's sovereign states include the Kingdom of the Netherlands and the
    // Danish Realm; players say Netherlands and Denmark.
    where: `{ ?item wdt:P31 wd:Q3624078 . FILTER NOT EXISTS { ?item wdt:P576 [] }
      FILTER(?item NOT IN (wd:Q29999, wd:Q756617)) } UNION { VALUES ?item { wd:Q55 wd:Q35 } }`,
    label: (l) => ({ "Republic of Ireland": "Ireland" })[l] ?? l,
    enrich: (label, a) => ({ ...a, flagColors: FLAG_COLORS[label] ?? [] }),
    // Area and currency come from GeoNames, joined on the two-letter code.
    derive: async (all) => {
      const info = await countryInfo();
      for (const a of all.values()) {
        const found = info.get(Array.isArray(a.iso) ? (a.iso[0] ?? "") : "");
        a.area = found?.area ?? null;
        // Bulgaria adopted the euro in 2026; GeoNames may still list the lev.
        const currency =
          a.iso && Array.isArray(a.iso) && a.iso[0] === "BG" ? "EUR" : found?.currency;
        a.currency = currency ? [currency] : [];
      }
    },
    attributes: {
      continents: { kind: "labels", pattern: "?item wdt:P30 ?v ." },
      landlocked: { kind: "flag", pattern: "?item wdt:P31 wd:Q123480 ." },
      island: { kind: "flag", pattern: "?item wdt:P31 wd:Q112099 ." },
      population: { kind: "number", pattern: "?item wdt:P1082 ?v ." },
      capital: { kind: "labels", pattern: "?item wdt:P36 ?v ." },
      // Current memberships only (no end date): the UK isn't in the EU.
      memberOf: {
        kind: "labels",
        pattern: "?item p:P463 ?st . ?st ps:P463 ?v . FILTER NOT EXISTS { ?st pq:P582 [] }",
      },
      drivesLeft: { kind: "flag", pattern: "?item wdt:P1622 wd:Q11920728 ." },
      borders: { kind: "labels", pattern: "?item wdt:P47 ?v . ?v wdt:P31 wd:Q3624078 ." },
      iso: { kind: "values", pattern: "?item wdt:P297 ?v ." },
    },
  },
  {
    slug: "us-states",
    name: "U.S. states",
    where: "?item wdt:P31 wd:Q35657 .",
    attributes: {
      bordersCanada: { kind: "flag", pattern: "?item wdt:P47 ?c . ?c wdt:P17 wd:Q16 ." },
      bordersMexico: { kind: "flag", pattern: "?item wdt:P47 ?c . ?c wdt:P17 wd:Q96 ." },
      population: { kind: "number", pattern: "?item wdt:P1082 ?v ." },
      capital: { kind: "labels", pattern: "?item wdt:P36 ?v ." },
      waters: { kind: "labels", pattern: "?item wdt:P206 ?v ." },
    },
  },
  {
    slug: "chemical-elements",
    name: "Chemical elements",
    where: "?item wdt:P31 wd:Q11344 ; wdt:P1086 ?z . FILTER(?z >= 1 && ?z <= 118)",
    attributes: {
      atomicNumber: { kind: "number", pattern: "?item wdt:P1086 ?v ." },
      symbol: { kind: "values", pattern: "?item wdt:P246 ?v ." },
      classes: { kind: "labels", pattern: "?item wdt:P279 ?v ." },
      discovered: { kind: "year", pattern: "?item wdt:P575 ?v ." },
    },
  },
  {
    slug: "moons",
    name: "Moons of the solar system",
    where: `?item wdt:P31 wd:Q2537 ; wdt:P397 ?planet .
      VALUES ?planet { wd:Q308 wd:Q313 wd:Q2 wd:Q111 wd:Q319 wd:Q193 wd:Q324 wd:Q332 wd:Q339 }`,
    // Provisional designations ("S/2004 S 12") aren't names anyone would type.
    keep: (c) => !/^S\/\d/.test(c.label),
    attributes: { planet: { kind: "labels", pattern: "?item wdt:P397 ?v ." } },
  },
  {
    slug: "nobel-physics",
    name: "Nobel Prize in Physics laureates",
    where: "?item wdt:P166 wd:Q38104 .",
    attributes: {
      citizenship: { kind: "labels", pattern: "?item wdt:P27 ?v ." },
      born: { kind: "year", pattern: "?item wdt:P569 ?v ." },
    },
  },
  {
    slug: "dog-breeds",
    name: "Dog breeds",
    where: "?item wdt:P31 wd:Q39367 .",
    attributes: { origin: { kind: "labels", pattern: "?item wdt:P495 ?v ." } },
  },
  {
    slug: "programming-languages",
    name: "Programming languages",
    where: `?item wdt:P31 wd:Q9143 . ${ENWIKI}`,
    attributes: { created: { kind: "year", pattern: "?item wdt:P571 ?v ." } },
  },
  {
    slug: "cities",
    name: "Cities and towns",
    // Every place over 5,000 people, from a GeoNames file rather than Wikidata.
    fetch: cities,
    where: [],
    attributes: {},
    // Same-named places are told apart by state or country; the best known keeps the plain name.
    disambiguate: byPlace,
    bestKeepsName: true,
  },
  // ── grains fetched by type + fame ────────────────────────────────────────
  // Membership is "this kind of thing, with an English article, covered by at
  // least N language Wikipedias", so the list is the well-known set with a deep
  // tail. Attributes are stored as English labels; questions filter on the
  // label text (e.g. leagues includes "National Hockey League"), so no ids to
  // look up or get wrong.
  {
    slug: "video-games",
    name: "Video games",
    disambiguate: byYear,
    where: `?item wdt:P31 wd:Q7889 . ${ENWIKI} ${fame(15)}`,
    attributes: {
      developers: { kind: "labels", pattern: "?item wdt:P178 ?v ." },
      publishers: { kind: "labels", pattern: "?item wdt:P123 ?v ." },
      platforms: { kind: "labels", pattern: "?item wdt:P400 ?v ." },
      series: { kind: "labels", pattern: "?item wdt:P179 ?v ." },
      genres: { kind: "labels", pattern: "?item wdt:P136 ?v ." },
      modes: { kind: "labels", pattern: "?item wdt:P404 ?v ." },
      released: { kind: "year", pattern: "?item wdt:P577 ?v ." },
    },
  },
  {
    slug: "films",
    name: "Films",
    disambiguate: byYear,
    // Fame bands keep each id response small enough not to be cut off.
    where: [
      [15, 22],
      [22, 35],
      [35, 100000],
    ].map(
      // Animated films (Toy Story, Frozen) are typed "animated film" / "animated
      // feature film", not "film"; mixed live-action/animated ones have their own type.
      ([lo, hi]) =>
        `VALUES ?type { wd:Q11424 wd:Q202866 wd:Q29168811 wd:Q25110269 } ?item wdt:P31 ?type ; wikibase:sitelinks ?sl . FILTER(?sl >= ${lo} && ?sl < ${hi}) ${ENWIKI}`,
    ),
    attributes: {
      kinds: { kind: "labels", pattern: "?item wdt:P31 ?v ." },
      studios: { kind: "labels", pattern: "?item wdt:P272 ?v ." },
      directors: { kind: "labels", pattern: "?item wdt:P57 ?v ." },
      genres: { kind: "labels", pattern: "?item wdt:P136 ?v ." },
      series: { kind: "labels", pattern: "?item wdt:P179 ?v ." },
      universe: { kind: "labels", pattern: "?item wdt:P1434 ?v ." },
      franchise: { kind: "labels", pattern: "?item wdt:P8345 ?v ." },
      awards: { kind: "labels", pattern: "?item wdt:P166 ?v ." },
      nominations: { kind: "labels", pattern: "?item wdt:P1411 ?v ." },
      countries: { kind: "labels", pattern: "?item wdt:P495 ?v ." },
      released: { kind: "year", pattern: "?item wdt:P577 ?v ." },
    },
  },
  {
    slug: "sports-teams",
    name: "Sports teams and clubs",
    // Anything that plays in a league (cheaper for Wikidata than "any kind of team").
    // The teams currently in these leagues (ids checked against their English
    // Wikipedia articles): NFL, NBA, MLB, NHL, MLS, WNBA, Premier League,
    // La Liga, Serie A, Bundesliga, Ligue 1. Add a league by adding its id.
    // Football clubs are typed as clubs, not "sports teams", hence the type list.
    // "Manchester United F.C." → "Manchester United" (the full name stays an alias).
    label: (l) => l.replace(/\s+(A\.F\.C\.|F\.C\.|CF)$/, "").trim(),
    // Defunct or never-played franchises Wikidata still lists in the league.
    keep: (c) => !DEFUNCT_TEAMS.has(c.label),
    // Wikidata has colors for about a quarter of these teams; the curated list wins.
    enrich: (label, a) =>
      TEAM_COLORS[label] ? { ...a, colors: TEAM_COLORS[label], colorsWikidata: a.colors } : a,
    where: `VALUES ?lg { ${LEAGUES} }
      ?item p:P118 ?st . ?st ps:P118 ?lg . FILTER NOT EXISTS { ?st pq:P582 [] }
      FILTER NOT EXISTS { ?item wdt:P576 [] } FILTER NOT EXISTS { ?item wdt:P31 wd:Q5 }
      ?item wdt:P31/wdt:P279* ?type . VALUES ?type { wd:Q12973014 wd:Q476028 wd:Q847017 }`,
    attributes: {
      // Current leagues only (no end date).
      leagues: {
        kind: "labels",
        pattern: "?item p:P118 ?st . ?st ps:P118 ?v . FILTER NOT EXISTS { ?st pq:P582 [] }",
      },
      // Ids too: some leagues (NHL, Serie A, Bundesliga) have no plain English label.
      leagueIds: {
        kind: "values",
        pattern:
          '?item p:P118 ?st . ?st ps:P118 ?u . FILTER NOT EXISTS { ?st pq:P582 [] } BIND(STRAFTER(STR(?u), "entity/") AS ?v)',
      },
      sports: { kind: "labels", pattern: "?item wdt:P641 ?v ." },
      countries: { kind: "labels", pattern: "?item wdt:P17 ?v ." },
      city: { kind: "labels", pattern: "?item wdt:P159 ?v ." },
      colors: { kind: "labels", pattern: "?item wdt:P6364 ?v ." },
      founded: { kind: "year", pattern: "?item wdt:P571 ?v ." },
    },
  },
  {
    slug: "animals",
    name: "Animals",
    // Species with an English article; the article title is usually the common
    // name ("Lion"), and the scientific name stays as an alias.
    // One query per class keeps each under the time limit. Subspecies count:
    // the horse, the dog and the Bengal tiger are subspecies in Wikidata.
    // Mammals, birds, reptiles, amphibians, ray-finned fish, sharks and rays. (Insects are too
    // big a family tree for Wikidata to walk within its time limit.)
    // Everyday names that aren't species come from a list (lib/commonAnimals.ts).
    where: async () => [
      ...["wd:Q7377", "wd:Q5113", "wd:Q10811", "wd:Q10908", "wd:Q127282", "wd:Q25371"].map(
        (cls) =>
          `?item wdt:P171+ ${cls} ; wdt:P105 ?rank . VALUES ?rank { wd:Q7432 wd:Q68947 } ${fame(ANIMAL_FAME)} ${ENWIKI}`,
      ),
      await commonAnimals(),
    ],
    label: (l, c) => common.get(c.qid)?.name ?? l,
    attributes: {
      // Mammal Q7377, bird Q5113, reptile Q10811, ray-finned fish Q127282, insect Q1390, amphibian Q10908.
      classes: {
        kind: "labels",
        pattern:
          "?item wdt:P171* ?v . VALUES ?v { wd:Q7377 wd:Q5113 wd:Q10811 wd:Q127282 wd:Q1390 wd:Q10908 }",
      },
      groups: {
        kind: "values",
        pattern: `?item wdt:P171* ?g . VALUES ?g { ${Object.values(ANIMAL_GROUPS)
          .map((id) => `wd:${id}`)
          .join(" ")} } BIND(STRAFTER(STR(?g), "entity/") AS ?v)`,
      },
      gbif: { kind: "values", pattern: "?item wdt:P846 ?v ." },
      status: { kind: "labels", pattern: "?item wdt:P141 ?v ." },
      scientific: { kind: "values", pattern: "?item wdt:P225 ?v ." },
    },
    // Where it lives (from GBIF sightings) and what it eats (EltonTraits, birds
    // and mammals only). Wikidata barely records either.
    derive: async (all) => {
      const taxon = (a: Record<string, AttributeValue>) =>
        Array.isArray(a.gbif) ? a.gbif[0] : undefined;
      // A three-word scientific name is a subspecies.
      const subspecies = [...all.values()].filter(
        (a) => Array.isArray(a.scientific) && a.scientific[0]?.split(" ").length === 3,
      );
      const on = await foundOn(
        [...all.values()].flatMap((a) => taxon(a) ?? []),
        new Set(subspecies.flatMap((a) => taxon(a) ?? [])),
      );
      const nowhere = { continents: [], countries: [], mainContinent: [], mainCountry: [] };
      const known = await traits();
      const birds = await birdLife();
      for (const a of all.values()) {
        Object.assign(a, on.get(taxon(a) ?? "") ?? nowhere);
        const name = Array.isArray(a.scientific) ? a.scientific[0]?.toLowerCase() : undefined;
        const t = known.get(name ?? "");
        a.diet = t?.diet ?? [];
        a.nocturnal = t?.nocturnal ?? false;
        a.mass = t?.mass ?? null;
        a.feeds = t?.feeds ?? [];
        const bird = birds.get(name ?? "");
        a.habitat = bird?.habitat ? [bird.habitat] : [];
        a.migratory = bird?.migratory ?? false;
      }
      // Everyday names: their class, range, diet and group are set by hand where
      // the sources have nothing for a name that isn't one species.
      const labels: Record<string, string> = {
        mammal: "mammal",
        bird: "bird",
        reptile: "reptile",
        amphibian: "amphibian",
        fish: "fish",
      };
      for (const [qid, entry] of common) {
        const a = all.get(qid);
        if (!a) continue;
        if (labels[entry.kind]) a.classes = [labels[entry.kind]];
        if (entry.continents.length) a.continents = entry.continents;
        if (entry.diet.length) a.diet = entry.diet;
        const group = ANIMAL_GROUPS[entry.group as keyof typeof ANIMAL_GROUPS];
        if (group) a.groups = [group];
      }
    },
  },
  {
    slug: "people",
    name: "People",
    // Filled one occupation at a time; athletes first (any occupation that's a
    // kind of athlete). Occupation is an attribute, so later intakes (actors,
    // musicians, …) join the same grain.
    // Athletes: anyone who has played for a team in the sports-teams bank (fetch
    // that first), plus tennis players (Q847), golfers (Q5377) and gymnasts (Q43450).
    where: async (ctx) => [
      ...valuesChunks(
        await ctx.sourceIds("sports-teams"),
        150,
        (teams) =>
          `VALUES ?team { ${teams} } ?item wdt:P54 ?team ; wdt:P31 wd:Q5 . ${fame(PEOPLE_FAME)} ${ENWIKI}`,
      ),
      `VALUES ?sport { wd:Q847 wd:Q5377 wd:Q43450 } ?item wdt:P641 ?sport ; wdt:P31 wd:Q5 . ${fame(PEOPLE_FAME)} ${ENWIKI}`,
    ],
    attributes: {
      occupations: { kind: "labels", pattern: "?item wdt:P106 ?v ." },
      sports: { kind: "labels", pattern: "?item wdt:P641 ?v ." },
      teams: { kind: "labels", pattern: "?item wdt:P54 ?v ." },
      positions: { kind: "labels", pattern: "?item wdt:P413 ?v ." },
      nationality: { kind: "labels", pattern: "?item wdt:P27 ?v ." },
      sex: { kind: "labels", pattern: "?item wdt:P21 ?v ." },
      awards: { kind: "labels", pattern: "?item wdt:P166 ?v ." },
      born: { kind: "year", pattern: "?item wdt:P569 ?v ." },
    },
  },
  {
    slug: "statisticians",
    name: "Statisticians",
    where: `?item wdt:P31 wd:Q5 ; wdt:P106 wd:Q2732142 . ${ENWIKI}`,
    attributes: {
      citizenship: { kind: "labels", pattern: "?item wdt:P27 ?v ." },
      born: { kind: "year", pattern: "?item wdt:P569 ?v ." },
    },
  },
  {
    slug: "mathematicians",
    name: "Mathematicians",
    where: `?item wdt:P31 wd:Q5 ; wdt:P106 wd:Q170790 . ${ENWIKI}`,
    attributes: {
      citizenship: { kind: "labels", pattern: "?item wdt:P27 ?v ." },
      born: { kind: "year", pattern: "?item wdt:P569 ?v ." },
    },
  },
];

export const bankBySlug = (slug: string) => BANKS.find((b) => b.slug === slug);

/** "Io (moon)" → "Io". */
export const stripParens = (s: string) => s.replace(/\s*\([^)]*\)\s*$/, "").trim();
