// Wikidata + Wikipedia helpers for the Black Swan pipeline.
//
// A recipe gives a SPARQL fragment that binds ?item; candidates() wraps it to
// fetch each item's English label, English aliases, English Wikipedia article
// and sitelink count (how many language Wikipedias cover it). popularity() adds a
// year of page views per item from the QRank file.
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebStream } from "node:stream/web";
import { createGunzip } from "node:zlib";

const UA = "AtlasBlackSwanPipeline/0.1 (question builder for a quiz game)";
const SPARQL = "https://query.wikidata.org/sparql";
const CACHE_DIR = join("scripts", "outlier", ".cache");

export interface Candidate {
  /** Wikidata id, e.g. "Q16". */
  qid: string;
  label: string;
  aliases: string[];
  /** English Wikipedia article title, if there is one. */
  article: string | null;
  sitelinks: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchRetry(url: string, init: RequestInit = {}, tries = 7): Promise<Response> {
  for (let i = 0; ; i++) {
    let res: Response;
    try {
      const got = await fetch(url, {
        ...init,
        headers: { "User-Agent": UA, ...(init.headers ?? {}) },
        signal: AbortSignal.timeout(90_000),
      });
      // Read the whole reply here, so a connection dropped partway through is retried too.
      res = new Response(await got.arrayBuffer(), { status: got.status, headers: got.headers });
    } catch (err) {
      if (i >= tries - 1) throw err;
      await sleep(1500 * 2 ** i);
      continue;
    }
    if (res.status !== 429 && res.status < 500) return res;
    if (i >= tries - 1) return res;
    const after = Number(res.headers.get("retry-after"));
    await sleep(after > 0 ? after * 1000 : 2000 * 2 ** i);
  }
}

export async function sparql(
  query: string,
  tries = 5,
): Promise<Array<Record<string, { value: string }>>> {
  for (let i = 0; ; i++) {
    const res = await fetchRetry(SPARQL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/sparql-results+json",
      },
      body: new URLSearchParams({ query }).toString(),
    });
    const text = await res.text();
    if (res.ok) {
      // A query that runs out of time can come back as a 200 cut off mid-stream.
      try {
        return (
          JSON.parse(text) as { results: { bindings: Array<Record<string, { value: string }>> } }
        ).results.bindings;
      } catch {
        if (i >= tries - 1) throw new Error(`SPARQL response cut off (${text.length} bytes)`);
      }
    } else if (i >= tries - 1 || (res.status < 500 && res.status !== 429)) {
      throw new Error(`SPARQL ${res.status}: ${text.slice(0, 400)}`);
    }
    await sleep(3000 * 2 ** i);
  }
}

/**
 * Runs one query per batch of ids, halving a batch that keeps failing (heavy
 * batches time out) until it fits or is a single id.
 */
export async function sparqlBatched(
  ids: string[],
  size: number,
  build: (values: string) => string,
  onBatch?: (done: number) => void,
): Promise<Array<Record<string, { value: string }>>> {
  const out: Array<Record<string, { value: string }>> = [];
  const run = async (chunk: string[]): Promise<void> => {
    try {
      out.push(...(await sparql(build(chunk.map((q) => `wd:${q}`).join(" ")), 3)));
    } catch (err) {
      if (chunk.length <= 1) throw err;
      const mid = Math.ceil(chunk.length / 2);
      await run(chunk.slice(0, mid));
      await run(chunk.slice(mid));
    }
  };
  for (let i = 0; i < ids.length; i += size) {
    await run(ids.slice(i, i + size));
    onBatch?.(Math.min(i + size, ids.length));
  }
  return out;
}

/** Items matching `where` (a SPARQL fragment binding ?item), with labels, aliases, article and sitelinks. */
export async function candidates(where: string | string[]): Promise<Candidate[]> {
  // Two steps: the ids alone (cheap), then details in batches pinned with VALUES.
  // One combined query makes Wikidata's optimizer scan labels and time out.
  // Several fragments are queried one by one and their ids combined.
  const parts = Array.isArray(where) ? where : [where];
  const idSet = new Set<string>();
  for (const [n, part] of parts.entries()) {
    for (const r of await sparql(`SELECT DISTINCT ?item WHERE { ${part} }`))
      idSet.add(r.item.value.replace(/^.*\//, ""));
    if (parts.length > 3 && n % 10 === 9)
      process.stdout.write(`  ids ${n + 1}/${parts.length} queries · ${idSet.size} found
`);
  }
  const ids = [...idSet];
  const rows = await sparqlBatched(
    ids,
    400,
    (values) => `
        SELECT ?item ?label ?article ?sitelinks (GROUP_CONCAT(DISTINCT ?alt; separator="|~|") AS ?alts) WHERE {
          VALUES ?item { ${values} }
          # Many items now keep their name only as a "mul" (all-languages) label.
          OPTIONAL { ?item rdfs:label ?en . FILTER(LANG(?en) = "en") }
          OPTIONAL { ?item rdfs:label ?mul . FILTER(LANG(?mul) = "mul") }
          BIND(COALESCE(?en, ?mul) AS ?label)
          FILTER(BOUND(?label))
          OPTIONAL { ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> . }
          OPTIONAL { ?item wikibase:sitelinks ?sitelinks . }
          OPTIONAL { ?item skos:altLabel ?alt . FILTER(LANG(?alt) = "en" || LANG(?alt) = "mul") }
        } GROUP BY ?item ?label ?article ?sitelinks`,
    (done) =>
      ids.length > 400 &&
      process.stdout.write(`  details ${done}/${ids.length}
`),
  );
  const byQid = new Map<string, Candidate>();
  for (const r of rows) {
    const qid = r.item.value.replace(/^.*\//, "");
    if (byQid.has(qid)) continue;
    const article = r.article
      ? decodeURIComponent(r.article.value.replace("https://en.wikipedia.org/wiki/", "")).replace(
          /_/g,
          " ",
        )
      : null;
    byQid.set(qid, {
      qid,
      label: r.label.value,
      aliases: r.alts?.value ? r.alts.value.split("|~|") : [],
      article,
      sitelinks: Number(r.sitelinks?.value ?? 0),
    });
  }
  return [...byQid.values()];
}

// ── popularity ─────────────────────────────────────────────────────────────
// QRank (https://qrank.toolforge.org) is one file with a year of page views,
// summed over all Wikimedia projects, for every Wikidata item. It is downloaded
// once, so no page views are fetched per article. Delete it to get a newer one.

const QRANK_URL = "https://qrank.toolforge.org/download/qrank.csv.gz";
const QRANK_FILE = join(CACHE_DIR, "qrank", "qrank.csv.gz");

async function downloadQRank(): Promise<void> {
  console.log("  downloading QRank (about 130 MB)");
  mkdirSync(join(CACHE_DIR, "qrank"), { recursive: true });
  const res = await fetch(QRANK_URL, { headers: { "User-Agent": UA } });
  if (!res.ok || !res.body) throw new Error(`QRank download ${res.status}`);
  // Written under another name first, so a cut-off download is never used.
  const part = `${QRANK_FILE}.part`;
  await pipeline(Readable.fromWeb(res.body as WebStream), createWriteStream(part));
  renameSync(part, QRANK_FILE);
}

/** A year of page views per Wikidata id; ids QRank doesn't list are left out. */
export async function popularity(qids: string[]): Promise<Map<string, number>> {
  if (!existsSync(QRANK_FILE)) await downloadQRank();
  console.log(
    `  page views from QRank of ${statSync(QRANK_FILE).mtime.toISOString().slice(0, 10)}`,
  );
  const wanted = new Set(qids);
  const out = new Map<string, number>();
  const lines = createInterface({
    input: createReadStream(QRANK_FILE).pipe(createGunzip()),
    crlfDelay: Number.POSITIVE_INFINITY,
  });
  let header = true;
  for await (const line of lines) {
    if (header) {
      if (line !== "Entity,QRank") throw new Error(`unexpected QRank header: ${line}`);
      header = false;
      continue;
    }
    const comma = line.indexOf(",");
    const qid = line.slice(0, comma);
    if (wanted.has(qid)) out.set(qid, Number(line.slice(comma + 1)));
  }
  return out;
}

// ── incoming links ─────────────────────────────────────────────────────────
// How many other English Wikipedia articles link to each article (from the
// search index, 50 titles per request). A better stand-in for "would people
// think of it" than pageviews, which follow the news and idle curiosity.

const IL_CACHE = join(CACHE_DIR, "incoming-links.json");
let ilCache: Record<string, number | null> | null = null;

/** Incoming links per article title; null where the index has no count. */
export async function incomingLinks(titles: string[]): Promise<Map<string, number | null>> {
  if (!ilCache) ilCache = existsSync(IL_CACHE) ? JSON.parse(readFileSync(IL_CACHE, "utf-8")) : {};
  const cache = ilCache as Record<string, number | null>;
  const day = `v3-${new Date().toISOString().slice(0, 7)}`; // refresh monthly
  const out = new Map<string, number | null>();
  const todo = [...new Set(titles)].filter((t) => {
    const k = `${day}|${t}`;
    if (k in cache) out.set(t, cache[k]);
    return !(k in cache);
  });
  for (let i = 0; i < todo.length; i += 50) {
    const batch = todo.slice(i, i + 50);
    if (i > 0) await sleep(400);
    const res = await fetchRetry(
      `https://en.wikipedia.org/w/api.php?${new URLSearchParams({
        action: "query",
        prop: "cirrusdoc",
        // Only the count; full documents overflow the API's response limit and
        // come back silently truncated.
        cdincludes: "incoming_links",
        redirects: "1",
        format: "json",
        formatversion: "2",
        maxlag: "5",
        titles: batch.join("|"),
      })}`,
    );
    if (!res.ok) throw new Error(`incoming links ${res.status}`);
    const json = (await res.json()) as {
      query?: {
        normalized?: Array<{ from: string; to: string }>;
        redirects?: Array<{ from: string; to: string }>;
        pages: Array<{
          title: string;
          cirrusdoc?: Array<{ source?: { incoming_links?: number } }>;
        }>;
      };
    };
    if (!json.query) throw new Error("incoming links: no result");
    // No count comes back both for the most-linked pages and for unlinked ones;
    // familiarity() estimates those from page views.
    const links = new Map(
      json.query.pages.map((p) => {
        const src = p.cirrusdoc?.[0]?.source;
        return [p.title, src?.incoming_links ?? null] as const;
      }),
    );
    const follow = (t: string) => {
      let x = t;
      for (const m of [json.query?.normalized ?? [], json.query?.redirects ?? []])
        x = m.find((n) => n.from === x)?.to ?? x;
      return x;
    };
    for (const t of batch) {
      const v = links.get(follow(t)) ?? null;
      cache[`${day}|${t}`] = v;
      out.set(t, v);
    }
    if (todo.length > 500 && (i / 50) % 10 === 9)
      process.stdout.write(`  incoming links ${i + 50}/${todo.length}\n`);
  }
  if (todo.length) {
    mkdirSync(CACHE_DIR, { recursive: true });
    writeFileSync(IL_CACHE, JSON.stringify(cache));
  }
  return out;
}

/** The Wikidata item of each English article title, for links that come without one. */
export async function itemsByTitle(
  titles: string[],
  cacheFile: string,
): Promise<Record<string, string | null>> {
  const cache: Record<string, string | null> = existsSync(cacheFile)
    ? (JSON.parse(readFileSync(cacheFile, "utf-8")) as Record<string, string | null>)
    : {};
  const todo = [...new Set(titles)].filter((t) => !(t in cache));
  for (let i = 0; i < todo.length; i += 300) {
    const batch = todo.slice(i, i + 300);
    const found = await sparql(`SELECT ?name ?item WHERE {
      VALUES ?name { ${batch.map((t) => `${JSON.stringify(t)}@en`).join(" ")} }
      ?article schema:name ?name ; schema:isPartOf <https://en.wikipedia.org/> ; schema:about ?item .
    }`);
    for (const t of batch) cache[t] = null;
    for (const r of found) cache[r.name.value] = r.item.value.replace(/^.*\//, "");
    if (i % 3000 === 2700 || i + 300 >= todo.length) {
      console.log(`  article ids ${Math.min(i + 300, todo.length)}/${todo.length}`);
      writeFileSync(cacheFile, JSON.stringify(cache)); // keep progress if the run is stopped
    }
  }
  return cache;
}

// ── familiarity ────────────────────────────────────────────────────────────

/** The raw signals behind a familiarity score, kept for review. */
export interface Signals {
  links: number | null;
  views: number | null;
  sitelinks: number;
}

/**
 * How well known each candidate is, from three signals:
 * - incoming links from other English Wikipedia articles (how embedded it is
 *   in general knowledge — but a navbox template can inflate it hugely);
 * - page views over a year, from QRank (how much people look it up);
 * - sitelinks, the number of language Wikipedias covering it (slow-moving and
 *   hard to game).
 * Links and views are capped at the list's 99th percentile so one inflated
 * value can't dominate, then combined with sitelinks (counted twice) as a
 * geometric mean. A missing link count is estimated from views with the list's
 * median links-per-view, and missing views from links the same way. No English
 * article → 0.
 */
export async function familiarity(
  cands: Candidate[],
): Promise<{ score: Map<string, number>; signals: Map<string, Signals> }> {
  const titles = cands.flatMap((c) => (c.article ? [c.article] : []));
  const links = await incomingLinks(titles);
  const byQid = await popularity(cands.map((c) => c.qid));
  const views = new Map(
    cands.flatMap((c) =>
      c.article && byQid.has(c.qid) ? [[c.article, byQid.get(c.qid)!] as const] : [],
    ),
  );
  const ratios = titles
    .map((t) => [links.get(t), views.get(t) ?? 0] as const)
    .filter(([l, v]) => l !== null && l !== undefined && l > 0 && v > 0)
    .map(([l, v]) => (l as number) / v)
    .sort((a, b) => a - b);
  const ratio = ratios.length ? ratios[Math.floor(ratios.length / 2)] : 0.05;
  const p99 = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    return s.length
      ? s[Math.min(s.length - 1, Math.floor(s.length * 0.99))]
      : Number.POSITIVE_INFINITY;
  };
  const linkCap = p99(titles.map((t) => links.get(t) ?? 0));
  const viewCap = p99(titles.map((t) => views.get(t) ?? 0));
  const score = new Map<string, number>();
  const signals = new Map<string, Signals>();
  for (const c of cands) {
    const vRaw = c.article ? views.get(c.article) : undefined;
    const l = c.article ? (links.get(c.article) ?? null) : null;
    // Views can be missing when QRank doesn't list the item; estimate them
    // from links (the inverse of the links-from-views estimate) rather than score 0.
    const v = vRaw ?? (l !== null && ratio > 0 ? l / ratio : 0);
    signals.set(c.qid, {
      links: l,
      views: vRaw === undefined ? null : vRaw,
      sitelinks: c.sitelinks,
    });
    if (!c.article) {
      score.set(c.qid, 0);
      continue;
    }
    const lc = Math.min(l ?? v * ratio, linkCap);
    const vc = Math.min(v, viewCap);
    score.set(c.qid, (Math.max(0, lc) * vc * c.sitelinks ** 2) ** 0.25);
  }
  return { score, signals };
}

// ── attributes ─────────────────────────────────────────────────────────────

/**
 * A fact to fetch for every entity in a bank. `pattern` is SPARQL using ?item
 * (and ?v for the value):
 * - labels: English labels of the items ?v points at (e.g. "wdt:P30 ?v" → continents)
 * - values: literal values of ?v (e.g. a chemical symbol)
 * - flag:   true when the pattern matches at all (e.g. "?item wdt:P31 wd:Q123480")
 * - number: the largest numeric ?v (e.g. population)
 * - year:   the earliest year of a date ?v
 */
export interface AttributeSpec {
  kind: "labels" | "values" | "flag" | "number" | "year";
  pattern: string;
}

export type AttributeValue = string[] | boolean | number | null;

export async function attributes(
  qids: string[],
  specs: Record<string, AttributeSpec>,
): Promise<Map<string, Record<string, AttributeValue>>> {
  const out = new Map<string, Record<string, AttributeValue>>(qids.map((q) => [q, {}]));
  for (const [name, spec] of Object.entries(specs)) {
    for (const q of qids) {
      const rec = out.get(q) as Record<string, AttributeValue>;
      rec[name] =
        spec.kind === "flag" ? false : spec.kind === "labels" || spec.kind === "values" ? [] : null;
    }
    const query = (values: string) => {
      const head = `VALUES ?item { ${values} } ${spec.pattern}`;
      return spec.kind === "labels"
        ? // English label, else the "mul" (all-languages) label many items now use.
          `SELECT ?item ?x WHERE { ${head} OPTIONAL { ?v rdfs:label ?en . FILTER(LANG(?en) = "en") } OPTIONAL { ?v rdfs:label ?mul . FILTER(LANG(?mul) = "mul") } BIND(COALESCE(?en, ?mul) AS ?x) FILTER(BOUND(?x)) }`
        : spec.kind === "values"
          ? `SELECT ?item (STR(?v) AS ?x) WHERE { ${head} }`
          : spec.kind === "flag"
            ? `SELECT DISTINCT ?item WHERE { ${head} }`
            : spec.kind === "number"
              ? `SELECT ?item (MAX(?v) AS ?x) WHERE { ${head} } GROUP BY ?item`
              : `SELECT ?item (MIN(YEAR(?v)) AS ?x) WHERE { ${head} } GROUP BY ?item`;
    };
    for (const r of await sparqlBatched(qids, 300, query)) {
      const rec = out.get(r.item.value.replace(/^.*\//, ""));
      if (!rec) continue;
      if (spec.kind === "flag") rec[name] = true;
      else if (spec.kind === "labels" || spec.kind === "values") {
        const list = rec[name] as string[];
        if (r.x && !list.includes(r.x.value)) list.push(r.x.value);
      } else if (r.x) rec[name] = Number(r.x.value);
    }
    if (qids.length > 1000)
      process.stdout.write(`  attribute ${name} done
`);
  }
  return out;
}
