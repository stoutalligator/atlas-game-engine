// Where an animal is found, from GBIF (gbif.org), the open database of wildlife
// records: how many human sightings each species has on each continent and in
// each country. Asked the other way round, one country (or continent) at a time
// for every species seen there: a few hundred requests rather than one for each
// of 20,000 species, which GBIF's rate limit stretches into hours.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const UA = "AtlasBlackSwanPipeline/0.1 (question builder for a quiz game)";
const CACHE_DIR = join("scripts", "outlier", ".cache");
const CACHE = join(CACHE_DIR, "gbif-places.json");
const PLACE_CACHE = join(CACHE_DIR, "gbif-by-place.json");
const API = "https://api.gbif.org/v1";
/** Animals with a backbone: every class in the animals bank. */
const CHORDATA = "44";
/** Most species GBIF lists in one reply, and how far it pages. */
const PAGE = 1000;
const LAST_OFFSET = 10_000;

const CONTINENTS: Record<string, string> = {
  AFRICA: "Africa",
  ANTARCTICA: "Antarctica",
  ASIA: "Asia",
  EUROPE: "Europe",
  NORTH_AMERICA: "North America",
  OCEANIA: "Oceania",
  SOUTH_AMERICA: "South America",
};

// A place is where an animal is "mainly" seen with this share of its sightings.
const MAIN_SHARE = 0.5;
// A continent or country counts with at least this many sightings and this share of all of
// them, so zoo animals and mislabelled records don't put lions in Europe.
const MIN_SIGHTINGS = 20;
const MIN_SHARE = 0.01;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Tally = Record<string, number>;
interface Sightings {
  continent: Tally;
  country: Tally;
}

/** A GBIF reply, waiting and retrying as needed. */
async function get<T>(url: string): Promise<T> {
  for (let failures = 0, waits = 0; ; ) {
    const res = await fetch(url, {
      headers: { "User-Agent": UA },
      signal: AbortSignal.timeout(120_000),
    }).catch(() => null);
    if (res?.ok) return (await res.json()) as T;
    // "Too many requests" says how long to wait (a few seconds). It's the normal
    // way GBIF paces a long run, so it isn't counted as a failure.
    if (res?.status === 429 && waits++ < 500) {
      await sleep(1000 * (Number(res.headers.get("retry-after")) || 3));
      continue;
    }
    if (failures >= 5) throw new Error(`GBIF ${res?.status ?? "unreachable"}: ${url}`);
    await sleep(2000 * 2 ** failures++);
  }
}

interface Facets {
  facets: Array<{ field: string; counts: Array<{ name: string; count: number }> }>;
}

const search = (params: Record<string, string>, facets: string[]) =>
  get<Facets>(
    `${API}/occurrence/search?${new URLSearchParams([
      ...Object.entries(params),
      ["limit", "0"],
      ["basisOfRecord", "HUMAN_OBSERVATION"],
      ["occurrenceStatus", "PRESENT"],
      ...facets.map((f) => ["facet", f]),
    ])}`,
  );

const tally = (reply: Facets, field: string): Tally =>
  Object.fromEntries(
    (reply.facets.find((f) => f.field === field)?.counts ?? []).map((c) => [c.name, c.count]),
  );

/** One subspecies (the Bengal tiger, the dog), which the lists by place roll into its species. */
async function counts(taxon: string): Promise<Sightings> {
  const reply = await search(
    { taxonKey: taxon, "continent.facetLimit": "10", "country.facetLimit": "300" },
    ["continent", "country"],
  );
  return { continent: tally(reply, "CONTINENT"), country: tally(reply, "COUNTRY") };
}

/** Sightings of every species seen often enough in one continent or country. */
async function speciesIn(param: "continent" | "country", value: string): Promise<Tally> {
  const all: Tally = {};
  for (let offset = 0; offset <= LAST_OFFSET; offset += PAGE) {
    const reply = await search(
      {
        [param]: value,
        taxonKey: CHORDATA,
        facetLimit: String(PAGE),
        facetOffset: String(offset),
        facetMincount: String(MIN_SIGHTINGS),
      },
      ["speciesKey"],
    );
    const page = tally(reply, "SPECIES_KEY");
    Object.assign(all, page);
    if (Object.keys(page).length < PAGE) break;
  }
  return all;
}

function readCache<T>(file: string): Record<string, T> {
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf-8")) as Record<string, T>) : {};
}
function writeCache(file: string, cache: unknown) {
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(file, JSON.stringify(cache));
}

/** Sightings of each wanted species, gathered from every continent's and country's list. */
async function byPlace(taxa: string[]): Promise<Map<string, Sightings>> {
  const cache = readCache<Tally>(PLACE_CACHE);
  const countries = (await get<Array<{ iso2: string }>>(`${API}/enumeration/country`)).map(
    (c) => c.iso2,
  );
  const asks: Array<["continent" | "country", string]> = [
    ...Object.keys(CONTINENTS).map((c): ["continent", string] => ["continent", c]),
    ...countries.map((c): ["country", string] => ["country", c]),
  ];
  const out = new Map<string, Sightings>(taxa.map((t) => [t, { continent: {}, country: {} }]));
  for (const [i, [param, value]] of asks.entries()) {
    const key = `${param}:${value}`;
    if (!cache[key]) {
      cache[key] = await speciesIn(param, value);
      writeCache(PLACE_CACHE, cache); // keep progress if the run is stopped
    }
    for (const [taxon, n] of Object.entries(cache[key])) {
      const seen = out.get(taxon);
      if (seen) seen[param][value] = n;
    }
    if (i % 25 === 24) console.log(`  places ${i + 1}/${asks.length}`);
  }
  return out;
}

export interface Places {
  continents: string[];
  countries: string[];
  /** Where at least half of all sightings are, if anywhere. */
  mainContinent: string[];
  mainCountry: string[];
}

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
const countryName = (code: string) => (/^[A-Z]{2}$/.test(code) ? regionNames.of(code) : undefined);

function places(tally: Tally, name: (key: string) => string | undefined) {
  const total = Object.values(tally).reduce((a, b) => a + b, 0);
  const seen = Object.entries(tally).filter(([, n]) => n >= MIN_SIGHTINGS);
  const named = (min: number) =>
    seen.filter(([, n]) => n >= total * min).flatMap(([k]) => name(k) ?? []);
  return { all: named(MIN_SHARE), main: named(MAIN_SHARE) };
}

/**
 * Where each GBIF taxon id is found. `alone` are the ids to ask about one by
 * one (subspecies); the rest come from the lists by place. Cached on disk.
 */
export async function foundOn(
  taxa: string[],
  alone: Set<string> = new Set(),
): Promise<Map<string, Places>> {
  const sightings = await byPlace(taxa.filter((t) => !alone.has(t)));
  const cache = readCache<Sightings>(CACHE);
  const todo = [...alone].filter((t) => !cache[t]);
  for (const [i, t] of todo.entries()) {
    cache[t] = await counts(t);
    if (i % 100 === 99 || i === todo.length - 1) {
      console.log(`  subspecies ${i + 1}/${todo.length}`);
      writeCache(CACHE, cache);
    }
  }
  return new Map(
    taxa.map((t) => {
      const seen = alone.has(t) ? cache[t] : sightings.get(t);
      const continents = places(seen?.continent ?? {}, (k) => CONTINENTS[k]);
      const countries = places(seen?.country ?? {}, countryName);
      return [
        t,
        {
          continents: continents.all,
          countries: countries.all,
          mainContinent: continents.main,
          mainCountry: countries.main,
        },
      ];
    }),
  );
}
