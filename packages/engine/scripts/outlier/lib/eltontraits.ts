// What birds and mammals eat, and whether they're active at night, from
// EltonTraits 1.0 (Wilman et al. 2014, public domain). Two files, downloaded
// once; species are matched by scientific name.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const UA = "AtlasBlackSwanPipeline/0.1 (question builder for a quiz game)";
const DIR = join("scripts", "outlier", ".cache", "eltontraits");
const FILES = { "BirdFuncDat.txt": "5631081", "MamFuncDat.txt": "5631084" } as const;

export interface Traits {
  /** What it mostly eats: "plants", "meat", "fish", "insects", "fruit", "seeds", "nectar", "carrion". */
  diet: string[];
  nocturnal: boolean;
  /** Body mass in grams. */
  mass: number | null;
  /** Where it feeds: "water", "sea", "trees", "ground", "air". */
  feeds: string[];
}

async function read(name: keyof typeof FILES): Promise<Array<Record<string, string>>> {
  const file = join(DIR, name);
  if (!existsSync(file)) {
    console.log(`  downloading ${name}`);
    const res = await fetch(`https://ndownloader.figshare.com/files/${FILES[name]}`, {
      headers: { "User-Agent": UA },
    });
    if (!res.ok) throw new Error(`EltonTraits download ${res.status}`);
    mkdirSync(DIR, { recursive: true });
    writeFileSync(`${file}.part`, Buffer.from(await res.arrayBuffer()));
    renameSync(`${file}.part`, file);
  }
  const [head, ...rows] = readFileSync(file, "latin1").split(/\r?\n/);
  const columns = head.split("\t");
  return rows.map((row) => Object.fromEntries(row.split("\t").map((v, i) => [columns[i], v])));
}

/** The file gives each diet as percentages adding to 100. */
function dietOf(row: Record<string, string>): string[] {
  const n = (...cols: string[]) =>
    cols.reduce((sum, c) => sum + (Number(row[`Diet-${c}`]) || 0), 0);
  const eats: Array<[string, boolean]> = [
    ["plants", n("Fruit", "Nect", "Seed", "PlantO") >= 70],
    ["meat", n("Vend", "Vect", "Vfish", "Vunk", "Scav") >= 70],
    ["fish", n("Vfish") >= 50],
    ["insects", n("Inv") >= 70],
    ["fruit", n("Fruit") >= 50],
    ["seeds", n("Seed") >= 50],
    ["nectar", n("Nect") >= 50],
    ["carrion", n("Scav") >= 50],
  ];
  return eats.filter(([, is]) => is).map(([what]) => what);
}

const mass = (row: Record<string, string>) => Number(row["BodyMass-Value"]) || null;

/** Birds: the share of feeding, in percent, at each level. */
function birdFeeds(row: Record<string, string>): string[] {
  const n = (...cols: string[]) =>
    cols.reduce((sum, c) => sum + (Number(row[`ForStrat-${c}`]) || 0), 0);
  const where: Array<[string, boolean]> = [
    ["water", n("watbelowsurf", "wataroundsurf") >= 50],
    ["sea", row.PelagicSpecialist === "1"],
    ["trees", n("midhigh", "canopy") >= 50],
    ["ground", n("ground") >= 70],
    ["air", n("aerial") >= 50],
  ];
  return where.filter(([, is]) => is).map(([w]) => w);
}

/** Mammals: one code. M marine, G ground, S climbs, Ar in trees, A in the air. */
const MAMMAL_FEEDS: Record<string, string> = { M: "sea", G: "ground", Ar: "trees", A: "air" };

/** Traits by scientific name, lower-cased. */
export async function traits(): Promise<Map<string, Traits>> {
  const out = new Map<string, Traits>();
  for (const row of await read("BirdFuncDat.txt"))
    if (row.Scientific)
      out.set(row.Scientific.toLowerCase(), {
        diet: dietOf(row),
        nocturnal: row.Nocturnal === "1",
        mass: mass(row),
        feeds: birdFeeds(row),
      });
  for (const row of await read("MamFuncDat.txt"))
    if (row.Scientific)
      out.set(row.Scientific.toLowerCase(), {
        diet: dietOf(row),
        // Night only: many mammals are recorded as active both day and night.
        nocturnal: row["Activity-Nocturnal"] === "1" && row["Activity-Diurnal"] !== "1",
        mass: mass(row),
        feeds: MAMMAL_FEEDS[row["ForStrat-Value"]] ? [MAMMAL_FEEDS[row["ForStrat-Value"]]] : [],
      });
  return out;
}
