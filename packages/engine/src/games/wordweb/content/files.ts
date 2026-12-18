import fs from "node:fs";
import path from "node:path";

import { addDays } from "../../../db/content.js";
import { recordForDate } from "../queue.js";
import { parseWordWebQueue } from "../schema.js";
import type { WordWebPuzzle, WordWebQueue } from "../types.js";

/** Where Word Web's content lives, relative to the engine package: bank/*.json and queue.json. */
export const WORDWEB_DIR = path.join("content", "wordweb");
const QUEUE_FILE = "queue.json";

/** Reads and validates the queue in `dir`. A bad day is dropped (and listed in `errors`) so the rest still serves. */
export function readWordWebQueue(dir: string): { queue: WordWebQueue; errors: string[] } {
  let raw: unknown = {};
  try {
    raw = JSON.parse(fs.readFileSync(path.join(dir, QUEUE_FILE), "utf-8"));
  } catch (err) {
    console.error("[wordweb] queue unavailable, serving fallbacks:", (err as Error).message);
  }
  return parseWordWebQueue(raw);
}

/**
 * The puzzles a player could need right now. Puzzle dates are the player's local date, so this
 * covers UTC yesterday, today and tomorrow; the game picks its own date from these. Days without a
 * scheduled puzzle get a validated evergreen one (or the built-in fixture), never anything unvalidated.
 */
export function wordWebPuzzlesFor(
  queue: WordWebQueue,
  now = new Date(),
  daysBack = 1,
): WordWebPuzzle[] {
  const today = now.toISOString().slice(0, 10);
  const byId = new Map<string, WordWebPuzzle>();
  for (let offset = -daysBack; offset <= 1; offset++) {
    const { record } = recordForDate(queue, addDays(today, offset));
    byId.set(record.puzzle.id, record.puzzle);
  }
  return [...byId.values()];
}

/** How far ahead the queue runs. */
export function wordWebQueueStatus(queue: WordWebQueue, errors: string[] = [], now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  const ahead = Object.keys(queue.days)
    .filter((d) => d >= today)
    .sort();
  return {
    daysAhead: ahead.length,
    through: ahead.at(-1) ?? null,
    evergreen: queue.evergreen.length,
    errors,
  };
}
