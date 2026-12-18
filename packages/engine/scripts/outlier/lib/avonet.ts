// How birds live, from AVONET (Tobias et al. 2022, CC BY 4.0: credited on the
// Licenses page): habitat and whether they migrate. A spreadsheet downloaded
// once; species are matched by scientific name.
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import ExcelJS from "exceljs";

const UA = "AtlasBlackSwanPipeline/0.1 (question builder for a quiz game)";
const DIR = join("scripts", "outlier", ".cache", "avonet");
const FILE = join(DIR, "avonet.xlsx");

export interface BirdLife {
  /** AVONET's habitat, lower-cased: "forest", "desert", "grassland", "marine", … */
  habitat: string;
  /** Whether most of the species migrates. */
  migratory: boolean;
}

/** Bird life by scientific name, lower-cased. */
export async function birdLife(): Promise<Map<string, BirdLife>> {
  if (!existsSync(FILE)) {
    console.log("  downloading AVONET (about 22 MB)");
    const res = await fetch("https://ndownloader.figshare.com/files/34480856", {
      headers: { "User-Agent": UA },
    });
    if (!res.ok) throw new Error(`AVONET download ${res.status}`);
    mkdirSync(DIR, { recursive: true });
    writeFileSync(`${FILE}.part`, Buffer.from(await res.arrayBuffer()));
    renameSync(`${FILE}.part`, FILE);
  }
  const out = new Map<string, BirdLife>();
  const book = new ExcelJS.stream.xlsx.WorkbookReader(FILE, {
    sharedStrings: "cache",
    worksheets: "emit",
  });
  for await (const sheet of book) {
    if ((sheet as unknown as { name: string }).name !== "AVONET1_BirdLife") {
      for await (const row of sheet) void row; // a skipped sheet still has to be read
      continue;
    }
    let columns: unknown[] = [];
    for await (const row of sheet) {
      const values = row.values as unknown[];
      if (!columns.length) columns = values;
      else {
        const cell = (name: string) => String(values[columns.indexOf(name)] ?? "");
        out.set(cell("Species1").toLowerCase(), {
          habitat: cell("Habitat").toLowerCase(),
          migratory: cell("Migration") === "3",
        });
      }
    }
    break;
  }
  if (!out.size) throw new Error("AVONET: no birds read");
  return out;
}
