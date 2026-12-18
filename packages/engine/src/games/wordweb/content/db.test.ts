import { describe, expect, it } from "vitest";

import type { GamesDb } from "../../../db/client.js";
import { HOUSEHOLD_PETS } from "../fixture.js";
import { loadWordWebQueue, saveWordWebQueue } from "./db.js";
import { wordWebPuzzlesFor } from "./files.js";

const asJson = (v: unknown) => JSON.parse(JSON.stringify(v));

// The built-in fixture has no date; give it a real one that falls on its weekday.
const DATE = (() => {
  const d = new Date("2027-01-03T00:00:00Z");
  while (d.getUTCDay() !== HOUSEHOLD_PETS.puzzle.weekday) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
})();
const DATED = { ...HOUSEHOLD_PETS, puzzle: { ...HOUSEHOLD_PETS.puzzle, date: DATE } };

/** Just enough of the Prisma client for the queue's two tables. */
function fakeDb(
  days: { puzzleDate: string; record: unknown }[] = [],
  greens: { id: string; record: unknown }[] = [],
) {
  const created: { days: unknown[]; evergreen: unknown[] } = { days: [], evergreen: [] };
  const db = {
    wordWebDay: {
      findMany: async () => days,
      createMany: async ({ data }: { data: unknown[] }) => {
        created.days = data;
        return { count: data.length };
      },
    },
    wordWebEvergreen: {
      findMany: async () => greens,
      createMany: async ({ data }: { data: unknown[] }) => {
        created.evergreen = data;
        return { count: data.length };
      },
    },
  };
  return { db: db as unknown as GamesDb, created };
}

describe("Word Web's queue in the database", () => {
  it("an empty database gives an empty queue, not an error", async () => {
    const { db } = fakeDb();
    const { queue, errors } = await loadWordWebQueue(db);
    expect(errors).toEqual([]);
    expect(queue.days).toEqual({});
    expect(queue.evergreen).toEqual([]);
  });

  it("reads a stored day and an evergreen puzzle back", async () => {
    const date = DATE;
    const { db } = fakeDb(
      [{ puzzleDate: date, record: asJson(DATED) }],
      [{ id: HOUSEHOLD_PETS.puzzle.id, record: asJson(HOUSEHOLD_PETS) }],
    );
    const { queue, errors } = await loadWordWebQueue(db);
    expect(errors).toEqual([]);
    expect(queue.days[date]?.puzzle.id).toBe(HOUSEHOLD_PETS.puzzle.id);
    expect(queue.evergreen).toHaveLength(1);
  });

  it("drops a bad day and says which, so the rest still serves", async () => {
    const { db } = fakeDb([{ puzzleDate: "2027-01-01", record: { nonsense: true } }]);
    const { queue, errors } = await loadWordWebQueue(db);
    expect(queue.days).toEqual({});
    expect(errors[0]).toContain("2027-01-01");
  });

  it("a day filed under the wrong date is refused", async () => {
    const { db } = fakeDb([{ puzzleDate: "2027-01-01", record: asJson(DATED) }]);
    const { queue, errors } = await loadWordWebQueue(db);
    expect(queue.days).toEqual({});
    expect(errors).toHaveLength(1);
  });

  it("serves the evergreen when nothing is scheduled", async () => {
    const { db } = fakeDb([], [{ id: HOUSEHOLD_PETS.puzzle.id, record: asJson(HOUSEHOLD_PETS) }]);
    const { queue } = await loadWordWebQueue(db);
    expect(wordWebPuzzlesFor(queue, new Date("2030-01-01T12:00:00Z")).length).toBeGreaterThan(0);
  });

  it("saving only adds (skipDuplicates), keyed by date and puzzle id", async () => {
    const { db, created } = fakeDb();
    const queue = {
      schemaVersion: 1,
      days: { [DATE]: DATED },
      evergreen: [HOUSEHOLD_PETS],
    };
    const saved = await saveWordWebQueue(db, queue as never);
    expect(saved).toEqual({ daysAdded: 1, evergreenAdded: 1 });
    expect(created.days).toEqual([{ puzzleDate: DATE, record: asJson(DATED) }]);
    expect(created.evergreen).toEqual([
      { id: HOUSEHOLD_PETS.puzzle.id, record: asJson(HOUSEHOLD_PETS) },
    ]);
  });
});
