import fs from "node:fs";
import path from "node:path";

import { LIBRARY as BOX_PLOT_LIBRARY, type ColorPicture as BoxPlotPicture } from "../library.js";
import { validateBoxPlotSource } from "../validate.js";

// Box Plot's sources: the engine's built-in library (every square that has
// ever been a daily puzzle) and shapes drawn for review, one JSON file each in
// content/box-plot/sources/ in this repo (reviewed in a pull request). No database here:
// `pnpm box-plot:check` uses this in CI.

/** Where the drawn sources live, relative to packages/engine. */
export const BOX_PLOT_SOURCE_DIR = path.join("content", "box-plot", "sources");

/** One source as the pipeline syncs it. */
export interface BoxPlotSourceInput {
  id: string;
  origin: "library" | "file";
  picture: BoxPlotPicture;
  provenance: { by: string; note?: string } | null;
}

export interface LoadedBoxPlotSources {
  sources: BoxPlotSourceInput[];
  /** "file: id: problem" lines for anything that failed validation. */
  errors: string[];
  /** Every file id found (valid or not), so an invalid file never counts as removed. Null if unreadable. */
  fileIds: Set<string> | null;
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** The engine library as sources: "lib-<size>-<name>", numbered when a size repeats a name. */
export function librarySources(): BoxPlotSourceInput[] {
  const seen = new Map<string, number>();
  return BOX_PLOT_LIBRARY.map((picture) => {
    const base = `lib-${picture.rows.length}-${slug(picture.name)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return {
      id: n === 1 ? base : `${base}-${n}`,
      origin: "library" as const,
      picture,
      provenance: null,
    };
  });
}

const ID = /^[a-z0-9][a-z0-9-]{1,60}$/;

/**
 * Reads every drawn source. A file holds `{ id, picture, provenance }` (or an
 * array of them); each must pass the engine's validator.
 */
export function loadBoxPlotSourceFiles(dir: string): LoadedBoxPlotSources {
  const sources: BoxPlotSourceInput[] = [];
  const errors: string[] = [];
  const fileIds = new Set<string>();
  const seen = new Map<string, string>();
  let files: string[] = [];
  try {
    files = fs.existsSync(dir)
      ? fs
          .readdirSync(dir)
          .filter((f) => f.endsWith(".json"))
          .sort()
      : [];
  } catch {
    return { sources, errors: [`${dir}: folder can't be read`], fileIds: null };
  }
  for (const file of files) {
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
    } catch (err) {
      errors.push(`${file}: invalid JSON (${(err as Error).message})`);
      fileIds.add(file.replace(/\.json$/, ""));
      continue;
    }
    for (const s of (Array.isArray(raw) ? raw : [raw]) as Array<Partial<BoxPlotSourceInput>>) {
      const id = typeof s?.id === "string" ? s.id : "";
      if (id) fileIds.add(id);
      if (!ID.test(id) || id.startsWith("lib-")) {
        errors.push(
          `${file}: ${id || "(no id)"}: ids are lowercase words and dashes, and never start with "lib-"`,
        );
        continue;
      }
      if (!s.picture || !Array.isArray(s.picture.rows)) {
        errors.push(`${file}: ${id}: no picture`);
        continue;
      }
      const by = (s.provenance as { by?: unknown } | null | undefined)?.by;
      if (typeof by !== "string" || !by.trim()) {
        errors.push(`${file}: ${id}: provenance.by (who drew it) is required`);
        continue;
      }
      const check = validateBoxPlotSource(s.picture);
      if (!check.ok) {
        errors.push(`${file}: ${id}: ${check.problems.join("; ")}`);
        continue;
      }
      const dup = seen.get(id);
      if (dup) {
        errors.push(`${file}: ${id}: duplicate id (also in ${dup})`);
        continue;
      }
      seen.set(id, file);
      sources.push({
        id,
        origin: "file",
        picture: s.picture,
        provenance: s.provenance as BoxPlotSourceInput["provenance"],
      });
    }
  }
  return { sources, errors, fileIds };
}
