/**
 * Builds Doodle geography sources from Natural Earth (public domain) using the
 * recipes in content/doodle/recipes/geo.json, so every map source can be
 * rebuilt and traced to its data. Geometry is projected (equirectangular,
 * scaled by the cosine of the middle latitude), fitted to the 1000-wide
 * canvas and simplified to about 140 points (rivers are framed on the river,
 * with neighbouring borders as clipped, unscored guides, and the neighbours' names as labels).
 *
 *   # Download the GeoJSON once (https://github.com/nvkelso/natural-earth-vector/tree/master/geojson):
 *   #   ne_50m_admin_0_countries, ne_50m_admin_1_states_provinces_lakes, ne_50m_rivers_lake_centerlines
 *   npm run doodle:geo -- --ne-dir /path/to/geojson [--only geo-montana] --checked-by "Your Name"
 *
 * Writes content/doodle/sources/<id>.json for each recipe. Review the result
 * (npm run doodle:check -- --verbose) before committing.
 */
import fs from "node:fs";
import path from "node:path";

import {
  type DoodleLabel,
  type DoodlePath,
  type DoodleSource,
  clipStrokes,
  eraseStrokes,
  simplifyPath,
  validateDoodleSource,
} from "../../src/games/doodle/logic.js";

import { fail, value } from "../lib/env.js";

type Pos = [number, number];
type Match = Record<string, string>;
interface Layer {
  file: string;
  match: Match;
  /** polygon: outer rings; line: stitched river lines. */
  as?: "polygon" | "line";
  /** Keep rings at least this share of the largest (default 1 = only the largest). */
  minShare?: number;
  /** Take the Nth largest ring instead (2 = second largest: Hokkaido, Tasmania, Sicily…). */
  pick?: number;
}
/** Context drawn from a whole layer: every feature whose outline overlaps the frame. */
interface AutoGuides {
  file: string;
  /** Only features matching all of these (e.g. { admin: "United States of America" }). */
  match?: Match;
  /** Skip features matching any of these (e.g. the US and Canada among countries, when their states and provinces are labelled). */
  except?: Match[];
}
interface Recipe {
  id: string;
  type: "shape" | "line";
  category: string;
  title: string;
  prompt?: string;
  scored: Layer[];
  guides?: Layer[];
  /** Neighbouring outlines around a river or lake, found automatically and labelled by name. */
  autoGuides?: AutoGuides | AutoGuides[];
  /** Context around the scored geometry: a share of its size plus a margin in degrees (default 0.18 and 0.3). */
  context?: { share?: number; degrees?: number };
  /** Most neighbour labels offered (default 9; the board shows at most 6 that fit outside the drawing area). */
  maxLabels?: number;
  /** Max points for the scored geometry (default 220). */
  maxPoints?: number;
  notes?: string;
}

const neDir = value("ne-dir");
const checkedBy = value("checked-by");
const only = value("only");
if (!neDir) fail("--ne-dir is required (folder with the Natural Earth GeoJSON files).");
if (!checkedBy) fail("--checked-by is required (who checked these shapes).");

const recipes: Recipe[] = JSON.parse(
  fs.readFileSync(path.join("content", "doodle", "recipes", "geo.json"), "utf8"),
);
const cache = new Map<
  string,
  {
    features: Array<{
      properties: Record<string, unknown>;
      geometry: { type: string; coordinates: unknown };
    }>;
  }
>();
const load = (file: string) => {
  if (!cache.has(file))
    cache.set(file, JSON.parse(fs.readFileSync(path.join(neDir, file), "utf8")));
  return cache.get(file) as NonNullable<ReturnType<typeof cache.get>>;
};

const ringArea = (r: Pos[]) => {
  let a = 0;
  for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
  return Math.abs(a / 2);
};

function features(layer: Layer) {
  const out = load(layer.file).features.filter((f) =>
    Object.entries(layer.match).every(([k, v]) => String(f.properties[k] ?? "") === v),
  );
  if (!out.length) fail(`No feature in ${layer.file} matches ${JSON.stringify(layer.match)}`);
  return out;
}

/** Outer rings (lon/lat), largest first, keeping those ≥ minShare of the largest. */
function polygonRings(layer: Layer): Pos[][] {
  const rings: Pos[][] = [];
  for (const f of features(layer)) {
    const g = f.geometry;
    const polys = (g.type === "Polygon" ? [g.coordinates] : g.coordinates) as Pos[][][];
    for (const p of polys) rings.push(p[0]);
  }
  rings.sort((a, b) => ringArea(b) - ringArea(a));
  if (layer.pick) {
    const ring = rings[layer.pick - 1];
    if (!ring) fail(`${JSON.stringify(layer.match)} has no ring #${layer.pick}`);
    return [ring];
  }
  const share = layer.minShare ?? 1;
  return rings.filter((r, i) => i === 0 || ringArea(r) >= ringArea(rings[0]) * share);
}

/** River pieces stitched end to end; returns the longest chain. */
function riverLine(layer: Layer): Pos[][] {
  const segs: Pos[][] = [];
  for (const f of features(layer)) {
    const g = f.geometry;
    const lines = (g.type === "LineString" ? [g.coordinates] : g.coordinates) as Pos[][];
    segs.push(...lines.map((l) => [...l]));
  }
  const d = (a: Pos, b: Pos) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const chains: Pos[][] = [];
  const left = [...segs];
  while (left.length) {
    let chain = left.shift() as Pos[];
    let grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < left.length; i++) {
        const s = left[i];
        const [cs, ce, ss, se] = [chain[0], chain[chain.length - 1], s[0], s[s.length - 1]];
        const tol = 0.02;
        if (d(ce, ss) < tol) chain = [...chain, ...s.slice(1)];
        else if (d(ce, se) < tol) chain = [...chain, ...[...s].reverse().slice(1)];
        else if (d(cs, se) < tol) chain = [...s, ...chain.slice(1)];
        else if (d(cs, ss) < tol) chain = [...[...s].reverse(), ...chain.slice(1)];
        else continue;
        left.splice(i, 1);
        grew = true;
        break;
      }
    }
    chains.push(chain);
  }
  const len = (c: Pos[]) => c.slice(1).reduce((n, p, i) => n + d(p, c[i]), 0);
  chains.sort((a, b) => len(b) - len(a));
  return [chains[0]];
}

/** The scored geometry's bounding box grown by `by` on each side, as a ring. */
function expand(rings: Pos[][], by: number, min = 0.3): Pos[][] {
  const xs = rings.flat().map((p) => p[0]);
  const ys = rings.flat().map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const dx = (x1 - x0) * by + min;
  const dy = (y1 - y0) * by + min;
  return [
    [
      [x0 - dx, y0 - dy],
      [x1 + dx, y1 + dy],
    ],
  ];
}

const geom = (layer: Layer) => (layer.as === "line" ? riverLine(layer) : polygonRings(layer));

interface Neighbour {
  name: string;
  /** A shorter name to try when the full one doesn't fit (postal code, abbreviation). */
  short?: string;
  rings: Pos[][];
}

const matches = (props: Record<string, unknown>, m: Match) =>
  Object.entries(m).every(([k, v]) => String(props[k] ?? "") === v);

/** Every feature of the layers whose outline overlaps a lon/lat box: its name and outer rings there. */
function neighboursNear(autos: AutoGuides[], box: [number, number, number, number]): Neighbour[] {
  const [x0, x1, y0, y1] = box;
  const out: Neighbour[] = [];
  for (const auto of autos) {
    for (const f of load(auto.file).features) {
      if (auto.match && !matches(f.properties, auto.match)) continue;
      if (auto.except?.some((m) => matches(f.properties, m))) continue;
      const g = f.geometry;
      if (g.type !== "Polygon" && g.type !== "MultiPolygon") continue;
      const polys = (g.type === "Polygon" ? [g.coordinates] : g.coordinates) as Pos[][][];
      // Bounding boxes overlap (a state can surround a small lake with no corner inside the frame).
      const overlaps = (ring: Pos[]) => {
        const xs = ring.map((q) => q[0]);
        const ys = ring.map((q) => q[1]);
        return (
          Math.min(...xs) <= x1 &&
          Math.max(...xs) >= x0 &&
          Math.min(...ys) <= y1 &&
          Math.max(...ys) >= y0
        );
      };
      const rings = polys.map((p) => p[0]).filter(overlaps);
      // Countries carry NAME ("Dem. Rep. Congo"), states and provinces carry name.
      const name = String(f.properties.NAME ?? f.properties.name ?? "");
      const short = String(f.properties.postal ?? "") || undefined; // US states and Canadian provinces only (country abbreviations read poorly)
      if (rings.length && name)
        out.push({ name, short: short !== name ? short : undefined, rings });
    }
  }
  return out;
}

const inside = (pt: Pos, ring: DoodlePath) => {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const segDist = (p: Pos, a: Pos, b: Pos) => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
const distTo = (p: Pos, paths: DoodlePath[]) => {
  let best = Number.POSITIVE_INFINITY;
  for (const q of paths)
    for (let i = 1; i < q.length; i++) best = Math.min(best, segDist(p, q[i - 1], q[i]));
  return best;
};

/**
 * Names neighbouring states or countries, each placed where its label fits
 * best: inside the outline, on the canvas, clear of the scored geometry and of
 * the other labels. Bigger neighbours (more of the frame) go first.
 */
function placeLabels(
  neighbours: Array<{ name: string; short?: string; rings: DoodlePath[] }>,
  scored: DoodlePath[],
  height: number,
  max: number,
  preferShort = false,
): DoodleLabel[] {
  const STEP = 14;
  const CHAR = 19; // label width per character at the board's 34px bold
  const placed: Array<{ x0: number; x1: number; y0: number; y1: number }> = [];
  const labels: DoodleLabel[] = [];
  const ranked = neighbours
    .map((n) => {
      const cells: Pos[] = [];
      for (let y = STEP / 2; y < height; y += STEP)
        for (let x = STEP / 2; x < 1000; x += STEP)
          if (n.rings.some((r) => inside([x, y], r))) cells.push([x, y]);
      return { ...n, cells };
    })
    // Neighbours that border the river or lake first, then the biggest; tiny slivers of far ones are skipped.
    .map((n) => ({ ...n, borders: n.rings.some((r) => r.some((p) => distTo(p, scored) < 30)) }))
    .filter((n) => n.cells.length >= (1000 / STEP) * (height / STEP) * (n.borders ? 0.004 : 0.015))
    .sort((a, b) => Number(b.borders) - Number(a.borders) || b.cells.length - a.cells.length);
  // Every spot where the label fits, best first, thinned so spots are apart:
  // the board uses the first one outside the drawing area.
  const spots = (n: (typeof ranked)[number], text: string) => {
    const w = text.length * CHAR;
    const found: Array<{ x: number; y: number; score: number }> = [];
    for (const [cx, cy] of n.cells) {
      const box = { x0: cx - w / 2, x1: cx + w / 2, y0: cy - 28, y1: cy + 8 };
      if (box.x0 < 8 || box.x1 > 992 || box.y0 < 8 || box.y1 > height - 8) continue;
      const probes: Pos[] = [];
      for (let k = 0; k <= 4; k++) {
        const px = box.x0 + (w * k) / 4;
        probes.push([px, box.y0], [px, box.y1]);
      }
      if (!probes.every((p) => n.rings.some((r) => inside(p, r)))) continue;
      const clear = Math.min(...probes.map((p) => distTo(p, scored)));
      if (clear < 24) continue;
      const edge = Math.min(...probes.map((p) => distTo(p, n.rings)));
      found.push({ x: cx, y: cy, score: Math.min(edge, clear * 0.5) });
    }
    found.sort((p, q) => q.score - p.score);
    const kept: typeof found = [];
    for (const f of found) {
      if (kept.length >= 10) break;
      if (kept.every((k) => Math.hypot(k.x - f.x, k.y - f.y) >= 50)) kept.push(f);
    }
    return kept.map((k) => ({ ...k, w, text }));
  };
  const hits = (x: number, y: number, w: number) =>
    placed.some(
      (o) =>
        x - w / 2 < o.x1 + 12 && x + w / 2 > o.x0 - 12 && y - 28 < o.y1 + 8 && y + 8 > o.y0 - 8,
    );
  for (const n of ranked) {
    if (labels.length >= max) break;
    let options = preferShort && n.short ? spots(n, n.short) : spots(n, n.name);
    if (!options.length && n.short && !preferShort) options = spots(n, n.short);
    const free = options.filter((o) => !hits(o.x, o.y, o.w));
    if (!free.length) continue;
    const [first, ...rest] = [...free, ...options.filter((o) => !free.includes(o))];
    placed.push({
      x0: first.x - first.w / 2,
      x1: first.x + first.w / 2,
      y0: first.y - 28,
      y1: first.y + 8,
    });
    labels.push({
      x: Math.round(first.x),
      y: Math.round(first.y),
      text: first.text,
      anchor: "middle",
      ...(rest.length
        ? { alt: rest.map((o) => [Math.round(o.x), Math.round(o.y)] as [number, number]) }
        : {}),
    });
  }
  return labels;
}

function build(r: Recipe): DoodleSource {
  const scored = r.scored.flatMap(geom);
  const frameOf = (rings: Pos[][]) =>
    expand(rings, r.context?.share ?? 0.18, r.context?.degrees ?? 0.3);
  let guides = (r.guides ?? []).flatMap(geom);
  const autos = r.autoGuides ? (Array.isArray(r.autoGuides) ? r.autoGuides : [r.autoGuides]) : [];
  // Frame on the scored geometry (a river, not the countries around it), with
  // some room for context; guides are clipped to the frame.
  const all = r.type === "line" || r.autoGuides ? frameOf(scored) : [...scored, ...guides];
  const lons = all.flat().map((p) => p[0]);
  const lats = all.flat().map((p) => p[1]);
  const [lon0, lon1, lat0, lat1] = [
    Math.min(...lons),
    Math.max(...lons),
    Math.min(...lats),
    Math.max(...lats),
  ];
  const k = Math.cos((((lat0 + lat1) / 2) * Math.PI) / 180);
  const wRaw = (lon1 - lon0) * k;
  const hRaw = lat1 - lat0;
  const pad = 70;
  let scale = (1000 - 2 * pad) / wRaw;
  let height = Math.round(hRaw * scale + 2 * pad);
  if (height > 1000) {
    scale = (1000 - 2 * pad) / hRaw;
    height = 1000;
  }
  height = Math.max(420, height);
  const offX = (1000 - wRaw * scale) / 2;
  const offY = (height - hRaw * scale) / 2;
  const project = (ring: Pos[]): DoodlePath =>
    ring.map(([lon, lat]) => [offX + (lon - lon0) * k * scale, offY + (lat1 - lat) * scale]);

  // Neighbours are found over the whole canvas, not just the frame: a tall
  // river leaves wide margins left and right (a wide one, above and below),
  // and states there must be drawn too or the country reads as half a map.
  let neighbours: Neighbour[] = [];
  if (autos.length) {
    const canvas: [number, number, number, number] = [
      lon0 - offX / (k * scale),
      lon0 + (1000 - offX) / (k * scale),
      lat1 - (height - offY) / scale,
      lat1 + offY / scale,
    ];
    neighbours = neighboursNear(autos, canvas);
    guides = [...guides, ...neighbours.flatMap((n) => n.rings)];
  }

  const fit = (rings: Pos[][], maxPoints: number) => {
    const projected = rings.map(project);
    for (let eps = 1; eps < 200; eps *= 1.25) {
      const out = projected.map((p) => {
        const s = simplifyPath(p, eps).map(
          ([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10] as [number, number],
        );
        // Keep closed rings closed.
        if (p.length > 2 && p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1])
          s[s.length - 1] = s[0];
        return s;
      });
      if (out.reduce((n, p) => n + p.length, 0) <= maxPoints) return out;
    }
    throw new Error(`${r.id}: can't simplify to ${maxPoints} points`);
  };

  const paths = fit(scored, r.maxPoints ?? 140);
  const labelled = neighbours.map((n) => ({
    name: n.name,
    short: n.short,
    rings: n.rings.map((ring) => simplifyPath(project(ring), 1.5)),
  }));
  let labels = placeLabels(labelled, paths, height, r.maxLabels ?? 9);
  // One style per map: once any state needs its postal code, every state uses
  // its postal code (MN, IA, WI…, never "Iowa" beside "MN"). Countries have no short form.
  const shorts = new Set(labelled.map((n) => n.short).filter(Boolean));
  if (labels.some((l) => shorts.has(l.text)))
    labels = placeLabels(labelled, paths, height, r.maxLabels ?? 9, true);
  const files = [...new Set([...r.scored, ...(r.guides ?? []), ...autos].map((l) => l.file))];
  return {
    id: r.id,
    type: r.type,
    category: r.category,
    title: r.title,
    ...(r.prompt ? { prompt: r.prompt } : {}),
    height,
    paths,
    ...(guides.length
      ? {
          guides: contextLines(guides.map(project), paths, height),
        }
      : {}),
    ...(labels.length ? { labels } : {}),
    provenance: {
      method: "public-domain",
      source: `Natural Earth (${files.join(", ")})`,
      license: "Public domain",
      url: "https://www.naturalearthdata.com/",
      attribution: "Made with Natural Earth (public domain)",
      checkedBy,
      notes: `Built by scripts/doodle/import-geo.ts from content/doodle/recipes/geo.json; equirectangular, simplified.${r.notes ? ` ${r.notes}` : ""}`,
    },
  };
}

/**
 * Neighbouring borders as clean context lines: clipped to the canvas before
 * any simplifying (so the point budget is spent on what's visible), with
 * shorelines the scored geometry already draws removed (no second, rougher
 * copy beside the real one), each shared border drawn once, crumbs dropped,
 * then simplified only as much as the source's point budget needs.
 */
function contextLines(projected: DoodlePath[], scored: DoodlePath[], height: number): DoodlePath[] {
  const len = (p: DoodlePath) =>
    p.slice(1).reduce((n, q, i) => n + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);
  let lines = clipStrokes(
    projected.map((p) => simplifyPath(p, 0.4)),
    [{ x: 0, y: 0, w: 1000, h: height }],
  ).map((p) => simplifyPath(p, 0.8));
  for (const river of scored) lines = eraseStrokes(lines, river, 16);
  const kept: DoodlePath[] = [];
  for (const line of lines) {
    let pieces = [line];
    for (const k of kept) pieces = eraseStrokes(pieces, k, 6);
    kept.push(...pieces.filter((p) => len(p) >= 30));
  }
  const budget = 880 - scored.reduce((n, p) => n + p.length, 0);
  for (let eps = 1.2; eps < 50; eps *= 1.2) {
    const out = kept.map((p) =>
      simplifyPath(p, eps).map(([x, y]) => [Math.round(x), Math.round(y)] as [number, number]),
    );
    if (out.reduce((n, p) => n + p.length, 0) <= budget) return out;
  }
  return kept;
}

let wrote = 0;
for (const r of recipes) {
  if (only && r.id !== only) continue;
  let s: DoodleSource;
  try {
    s = build(r);
  } catch (err) {
    console.error(`✖ ${r.id}: ${(err as Error).message}`);
    continue;
  }
  const check = validateDoodleSource(s);
  if (!check.ok) {
    console.error(`✖ ${r.id}: ${check.problems.join("; ")}`);
    continue;
  }
  const out = path.join("content", "doodle", "sources", `${r.id}.json`);
  fs.writeFileSync(out, `${JSON.stringify(s)}\n`);
  wrote++;
  console.log(
    `✔ ${r.id.padEnd(28)} ${s.paths.reduce((n, p) => n + p.length, 0)} pts, height ${s.height}`,
  );
}
console.log(`\n${wrote} source(s) written. Next: npm run doodle:check -- --verbose`);
