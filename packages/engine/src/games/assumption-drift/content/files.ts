import fs from "node:fs";
import path from "node:path";

import { parseAssumptionDriftPack } from "../pack.js";

/** Where Assumption Drift's packs live, relative to the engine package: one shared pool, not tied to an exam. */
export const DRIFT_PACK_DIR = path.join("content", "assumption-drift");

/**
 * Raw Assumption Drift packs from `dir`/NNN.json in numeric order. Invalid packs are skipped (and
 * reported through `onError`) so one typo doesn't take the game down.
 */
export function loadDriftPacks(
  dir: string,
  onError: (file: string, message: string) => void = (f, m) =>
    console.error(`[assumption-drift] skipping pack ${f}:`, m),
): unknown[] {
  let files: string[];
  try {
    files = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return files
    .filter((f) => /^\d+\.json$/.test(f))
    .sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10))
    .flatMap((f) => {
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(dir, f), "utf-8"));
        parseAssumptionDriftPack(raw);
        return [raw];
      } catch (err) {
        onError(f, (err as Error).message);
        return [];
      }
    });
}
