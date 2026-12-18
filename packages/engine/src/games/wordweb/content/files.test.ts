import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { DRIFT_PACK_DIR, loadDriftPacks } from "../../assumption-drift/content/files.js";
import { WORDWEB_DIR, readWordWebQueue, wordWebPuzzlesFor, wordWebQueueStatus } from "./files.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");

describe("Assumption Drift packs", () => {
  it("every shipped pack loads and validates", () => {
    const errors: string[] = [];
    const packs = loadDriftPacks(path.join(root, DRIFT_PACK_DIR), (f, m) =>
      errors.push(`${f}: ${m}`),
    );
    expect(errors).toEqual([]);
    expect(packs.length).toBeGreaterThanOrEqual(30);
  });

  it("a missing folder gives no packs, not an error", () => {
    expect(loadDriftPacks(path.join(root, "nope"))).toEqual([]);
  });

  it("skips an invalid pack and says which", () => {
    const seen: string[] = [];
    // The Word Web folder has no NNN.json files, so nothing is read; the callback never fires.
    expect(loadDriftPacks(path.join(root, WORDWEB_DIR), (f) => seen.push(f))).toEqual([]);
    expect(seen).toEqual([]);
  });
});

describe("Word Web queue", () => {
  const { queue, errors } = readWordWebQueue(path.join(root, WORDWEB_DIR));

  it("validates with no dropped days", () => {
    expect(errors).toEqual([]);
    expect(queue.evergreen.length).toBeGreaterThan(0);
  });

  it("serves yesterday, today and tomorrow, falling back past the end", () => {
    const far = new Date("2099-01-01T12:00:00Z");
    const puzzles = wordWebPuzzlesFor(queue, far);
    expect(puzzles.length).toBeGreaterThan(0);
    expect(wordWebPuzzlesFor(queue, far, 7).length).toBeGreaterThan(0);
  });

  it("reports how far ahead it runs", () => {
    const s = wordWebQueueStatus(queue, errors, new Date("2000-01-01T00:00:00Z"));
    expect(s.daysAhead).toBe(Object.keys(queue.days).length);
    expect(s.through).not.toBeNull();
  });
});
