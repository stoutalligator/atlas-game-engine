import fs from "node:fs";
import path from "node:path";

import { type DoodleSource, validateDoodleSource } from "../logic.js";

// Doodle's canonical sources live in the repo as small JSON files (vector
// geometry, provenance, human check), so every change is reviewed in a pull
// request. No database here: `pnpm doodle:check` uses this in CI.

/** Where the sources live, relative to packages/engine. */
export const DOODLE_SOURCE_DIR = path.join("content", "doodle", "sources");

export interface LoadedSources {
  sources: DoodleSource[];
  /** "file: id: problem" lines for anything that failed validation. */
  errors: string[];
  /** Every id found in the files, valid or not (so an invalid file never counts as removed). Null if the folder couldn't be read. */
  allIds: Set<string> | null;
}

/** Reads every source file (each holds one source or an array) and validates them. */
export function loadDoodleSourceFiles(dir: string): LoadedSources {
  const sources: DoodleSource[] = [];
  const errors: string[] = [];
  const allIds = new Set<string>();
  const seen = new Map<string, string>();
  let files: string[] = [];
  try {
    files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .sort();
  } catch {
    return { sources, errors: [`${dir}: folder not found`], allIds: null };
  }
  for (const file of files) {
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
    } catch (err) {
      errors.push(`${file}: invalid JSON (${(err as Error).message})`);
      allIds.add(file.replace(/\.json$/, "")); // unreadable: assume it's the file's id
      continue;
    }
    for (const s of (Array.isArray(raw) ? raw : [raw]) as DoodleSource[]) {
      if (typeof s?.id === "string") allIds.add(s.id);
      const check = validateDoodleSource(s);
      if (!check.ok) {
        errors.push(`${file}: ${s?.id ?? "(no id)"}: ${check.problems.join("; ")}`);
        continue;
      }
      const dup = seen.get(s.id);
      if (dup) {
        errors.push(`${file}: ${s.id}: duplicate id (also in ${dup})`);
        continue;
      }
      seen.set(s.id, file);
      sources.push(s);
    }
  }
  return { sources, errors, allIds };
}
