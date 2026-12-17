// Every city and town with more than 5,000 people, from GeoNames (geonames.org,
// CC BY 4.0: credited on the Licenses page), with its country, state or
// province, population and capital status. GeoNames' own list of links ties each
// place to its English Wikipedia article and Wikidata item; those give the name
// people use and (through QRank) how well known it is.
import {
  closeSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebStream } from "node:stream/web";
import { createInflateRaw, inflateRawSync } from "node:zlib";

import { coastline } from "./coast.js";
import type { RawEntity } from "./store.js";
import { itemsByTitle, popularity, sparql } from "./wikidata.js";

const UA = "AtlasBlackSwanPipeline/0.1 (question builder for a quiz game)";
const DIR = join("scripts", "outlier", ".cache", "geonames");
const LINKS_DIR = join("scripts", "outlier", ".cache", "geonames-links");
const LINKS_ZIP = join(LINKS_DIR, "alternateNamesV2.zip");
const TITLE_CACHE = join(LINKS_DIR, "title-ids.json");
const FALLBACK_POPULATION = 20_000;

const CONTINENTS: Record<string, string> = {
  AF: "Africa",
  AN: "Antarctica",
  AS: "Asia",
  EU: "Europe",
  NA: "North America",
  OC: "Oceania",
  SA: "South America",
};
/** GeoNames' country names where the countries bank says it differently. */
const COUNTRY_NAMES: Record<string, string> = {
  "The Netherlands": "Netherlands",
  Czechia: "Czech Republic",
  "Timor Leste": "Timor-Leste",
  "Palestinian Territory": "Palestine",
};
/** Parts of a city, and places that are gone. */
const NOT_A_TOWN = new Set(["PPLX", "PPLQ", "PPLH", "PPLW", "PPLCH"]);

async function download(name: string): Promise<Buffer> {
  const file = join(DIR, name);
  if (!existsSync(file)) {
    console.log(`  downloading ${name}`);
    const res = await fetch(`https://download.geonames.org/export/dump/${name}`, {
      headers: { "User-Agent": UA },
    });
    if (!res.ok) throw new Error(`GeoNames download ${res.status}`);
    mkdirSync(DIR, { recursive: true });
    writeFileSync(`${file}.part`, Buffer.from(await res.arrayBuffer()));
    renameSync(`${file}.part`, file);
  }
  return readFileSync(file);
}

/** The text of the one file inside a GeoNames zip. */
function unzip(zip: Buffer): string {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error("not a zip file");
  const entry = zip.readUInt32LE(end + 16);
  const size = zip.readUInt32LE(entry + 20);
  const local = zip.readUInt32LE(entry + 42);
  const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const data = zip.subarray(start, start + size);
  return (zip.readUInt16LE(entry + 10) === 8 ? inflateRawSync(data) : data).toString("utf-8");
}

const rows = (text: string) =>
  text
    .split("\n")
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => line.split("\t"));

interface Link {
  /** English Wikipedia article title. */
  title?: string;
  /** Wikidata id. */
  qid?: string;
}

/** A big file inside a zip, as a stream (the links unpack to most of a gigabyte). */
function entryStream(zip: string, name: string) {
  const read = (at: number, length: number) => {
    const buffer = Buffer.alloc(length);
    const file = openSync(zip, "r");
    try {
      readSync(file, buffer, 0, length, at);
    } finally {
      closeSync(file);
    }
    return buffer;
  };
  const size = statSync(zip).size;
  const tail = read(Math.max(0, size - 65_557), Math.min(size, 65_557));
  const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error("not a zip file");
  const directory = read(tail.readUInt32LE(end + 16), tail.readUInt32LE(end + 12));
  for (let at = 0; at + 46 <= directory.length; ) {
    const nameLength = directory.readUInt16LE(at + 28);
    if (directory.toString("utf-8", at + 46, at + 46 + nameLength) === name) {
      const compressed = directory.readUInt32LE(at + 20);
      const local = directory.readUInt32LE(at + 42);
      const header = read(local, 30);
      const start = local + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
      return createReadStream(zip, { start, end: start + compressed - 1 }).pipe(createInflateRaw());
    }
    at += 46 + nameLength + directory.readUInt16LE(at + 30) + directory.readUInt16LE(at + 32);
  }
  throw new Error(`${name} isn't in ${zip}`);
}

/** The article and item GeoNames links each of these places to. */
async function links(names: Map<string, string[]>): Promise<Map<string, Link>> {
  if (!existsSync(LINKS_ZIP)) {
    console.log("  downloading GeoNames' links (about 210 MB)");
    const res = await fetch("https://download.geonames.org/export/dump/alternateNamesV2.zip", {
      headers: { "User-Agent": UA },
    });
    if (!res.ok || !res.body) throw new Error(`GeoNames download ${res.status}`);
    mkdirSync(LINKS_DIR, { recursive: true });
    await pipeline(Readable.fromWeb(res.body as WebStream), createWriteStream(`${LINKS_ZIP}.part`));
    renameSync(`${LINKS_ZIP}.part`, LINKS_ZIP);
  }
  console.log("  reading GeoNames' links");
  const out = new Map<string, Link>();
  // How good each place's title is so far: GeoNames lists old names too.
  const rank = new Map<string, number>();
  const lines = createInterface({
    input: entryStream(LINKS_ZIP, "alternateNamesV2.txt"),
    crlfDelay: Number.POSITIVE_INFINITY,
  });
  for await (const line of lines) {
    const [, id, kind, value, preferred, , , historic] = line.split("\t");
    const wanted = names.get(id);
    if ((kind !== "link" && kind !== "wkdt") || !wanted || historic === "1") continue;
    const link = out.get(id) ?? {};
    if (kind === "wkdt") link.qid ??= value;
    else {
      const article = /\/\/en\.wikipedia\.org\/wiki\/([^#?]+)/.exec(value)?.[1];
      if (!article) continue;
      let title = article;
      try {
        title = decodeURIComponent(article);
      } catch {
        // A badly encoded link: keep it as written.
      }
      title = title.replace(/_/g, " ");
      const score = (preferred === "1" ? 2 : 0) + (wanted.includes(bare(plain(title))) ? 1 : 0);
      if (score > (rank.get(id) ?? -1)) {
        link.title = title;
        rank.set(id, score);
      }
    }
    out.set(id, link);
  }
  return out;
}

/** Accents and punctuation off, for comparing names. */
const bare = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toLowerCase();

/** The article of the Wikidata item carrying a place's GeoNames id, if named like the place. */
async function itemsById(places: string[][]): Promise<Map<string, { title: string; qid: string }>> {
  const names = new Map(places.map((p) => [p[0], [bare(p[1]), bare(p[2])]]));
  const ids = [...names.keys()];
  const out = new Map<string, { title: string; qid: string }>();
  for (let i = 0; i < ids.length; i += 300) {
    const found = await sparql(`SELECT ?gn ?item ?name WHERE {
      VALUES ?gn { ${ids
        .slice(i, i + 300)
        .map((id) => `"${id}"`)
        .join(" ")} }
      ?item wdt:P1566 ?gn .
      ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?name .
    }`);
    for (const r of found) {
      const title = r.name.value;
      if (names.get(r.gn.value)?.includes(bare(plain(title))))
        out.set(r.gn.value, { title, qid: r.item.value.replace(/^.*\//, "") });
    }
  }
  console.log(`  ${out.size} of ${ids.length} unlinked larger places found by GeoNames id`);
  return out;
}

/** "Cambridge, Massachusetts" → "Cambridge". */
const plain = (title: string) =>
  title === "Washington, D.C."
    ? title
    : title
        .replace(/\s*\([^)]*\)\s*$/, "")
        .replace(/,.*$/, "")
        .trim();

/** GeoNames' facts about each country, by two-letter code. */
export async function countryInfo() {
  return new Map(
    rows((await download("countryInfo.txt")).toString("utf-8")).map((c) => [
      c[0],
      {
        name: COUNTRY_NAMES[c[4]] ?? c[4],
        continent: CONTINENTS[c[8]],
        /** Square kilometres. */
        area: Number(c[6]) || null,
        currency: c[10],
      },
    ]),
  );
}

/** A coastal place is within this many km of the sea; big cities reach further. */
const COAST_KM = 10;
const BIG_CITY_COAST_KM = 25;

export async function cities(): Promise<RawEntity[]> {
  const countries = await countryInfo();
  const nearSea = await coastline();
  const regions = new Map(
    rows((await download("admin1CodesASCII.txt")).toString("utf-8")).map((r) => [r[0], r[1]]),
  );
  // Biggest first, so a shared Wikidata item goes to the place most likely meant.
  const places = rows(unzip(await download("cities5000.zip")))
    .filter((p) => !NOT_A_TOWN.has(p[7]) && countries.has(p[8]))
    .sort((a, b) => Number(b[14]) - Number(a[14]));
  console.log(`  ${places.length} places from GeoNames`);
  const linked = await links(new Map(places.map((p) => [p[0], [bare(p[1]), bare(p[2])]])));
  const byTitle = await itemsByTitle(
    [...linked.values()].flatMap((l) => l.title ?? []),
    TITLE_CACHE,
  );
  const known: Record<string, { title?: string; qid: string } | undefined> = {};
  for (const [id, link] of linked) {
    const qid = (link.title ? byTitle[link.title] : null) ?? link.qid;
    if (qid) known[id] = { title: link.title, qid };
  }
  // A few larger places have no link. Wikidata's own GeoNames ids find most, but
  // are sometimes on the wrong thing, so the article's name has to agree.
  const unlinked = places.filter((p) => !known[p[0]] && Number(p[14]) >= FALLBACK_POPULATION);
  for (const [id, found] of await itemsById(unlinked)) known[id] = found;
  const views = await popularity(places.flatMap((p) => known[p[0]]?.qid ?? []));
  const taken = new Set<string>();
  return places.map((p) => {
    const [id, name, ascii, , latitude, longitude, , code, countryCode] = p;
    const population = Number(p[14]);
    const country = countries.get(countryCode)!;
    const match = known[id];
    const item = match && !taken.has(match.qid) ? match : null;
    if (item) taken.add(item.qid);
    const label = plain(item?.title ?? name);
    const region = regions.get(`${countryCode}.${p[10]}`);
    const seen = item ? (views.get(item.qid) ?? 0) : 0;
    return {
      label,
      aliases: [name, ascii, item?.title ?? ""].filter((s) => s && s !== label),
      // A place with no article ranks below every one with one, by size.
      familiarity: seen > 0 ? Math.sqrt(seen) : Math.min(1, population / 1e7),
      sourceId: item?.qid ?? `gn:${id}`,
      attributes: {
        countries: [country.name],
        continents: country.continent ? [country.continent] : [],
        region: region ? [region] : [],
        latitude: Number(latitude),
        longitude: Number(longitude),
        // Metres: the surveyed height, or GeoNames' terrain model where there is none.
        elevation: Number(p[15] || p[16]),
        coastal: nearSea(
          Number(latitude),
          Number(longitude),
          population >= 1e6 ? BIG_CITY_COAST_KM : COAST_KM,
        ),
        // The seat of a state, province or region (national capitals are separate).
        stateCapital: code === "PPLA",
        population,
        nationalCapital: code === "PPLC",
        _signals: { views: seen },
      },
    };
  });
}
