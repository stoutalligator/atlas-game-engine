// Shared by the WordWeb scripts: the bank is read from content/wordweb/bank/, the queue from the database.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { loadWordWebQueue } from "../../src/games/wordweb/content/db.js";
import {
  type BankCategory,
  RECURRENCE_RULES,
  type RecurrenceRules,
  type WordWebQueue,
  emptyQueue,
  parseBank,
  parseWordWebQueue,
} from "../../src/games/wordweb/logic.js";
import { pickDatabase } from "../lib/env.js";

export const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "content", "wordweb");
export const BANK_DIR = join(DIR, "bank");
export const QUEUE = join(DIR, "queue.json");

/**
 * How soon content may repeat in ATLAS's queue. Wider than the engine's
 * defaults (30 / 14 days) now that the bank has ~100 categories.
 */
export const WORDWEB_RECURRENCE: RecurrenceRules = {
  ...RECURRENCE_RULES,
  categoryDays: 60,
  answerDays: 30,
};

/**
 * Bank files: one per category group, named after it (animals.json holds
 * every category with group "animals"). Throws, naming the file, on a
 * malformed one.
 */
export function readBankFiles(): {
  file: string;
  categories: BankCategory[];
}[] {
  return readdirSync(BANK_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((file) => {
      try {
        return {
          file,
          categories: parseBank(JSON.parse(readFileSync(join(BANK_DIR, file), "utf-8"))),
        };
      } catch (err) {
        throw new Error(`bank/${file}: ${(err as Error).message}`);
      }
    });
}

export const readBank = (): BankCategory[] => readBankFiles().flatMap((f) => f.categories);

/** The retired queue.json, read only by `wordweb:import` to load it into the database. */
export function readQueueFile(): { queue: WordWebQueue; errors: string[] } {
  if (!existsSync(QUEUE)) return { queue: emptyQueue(), errors: [] };
  return parseWordWebQueue(JSON.parse(readFileSync(QUEUE, "utf-8")));
}

/** Connects to the database named by DATABASE_URL (refusing production) and loads Word Web's queue. */
export async function openQueue() {
  const picked = pickDatabase("Word Web");
  const { queue, errors } = await loadWordWebQueue(picked.db);
  return { ...picked, queue, errors };
}

/** UTC calendar date: the scheduler's "today" doesn't depend on where it runs. */
export function todayKey(offsetDays = 0): string {
  return new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

export const arg = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
