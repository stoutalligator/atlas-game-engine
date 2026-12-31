import { describe, expect, it } from "vitest";
import type { GamesDb } from "../db/client.js";
import { parseGameSaveKey, recordReplay, replayMarks } from "../db/saves.js";

/** Just the save table, in memory. */
function fakeDb(): { db: GamesDb; rows: Map<string, unknown> } {
  const rows = new Map<string, unknown>();
  const db = {
    dailyGameSave: {
      findUnique: async ({ where }: { where: { userId_key: { key: string } } }) => {
        const value = rows.get(where.userId_key.key);
        return value === undefined ? null : { value };
      },
      upsert: async ({
        where,
        create,
      }: { where: { userId_key: { key: string } }; create: { value: unknown } }) => {
        rows.set(where.userId_key.key, create.value);
      },
      findMany: async () => [...rows].map(([key, value]) => ({ key, value })),
    },
  } as unknown as GamesDb;
  return { db, rows };
}

describe("replay ticks", () => {
  it("keeps every replayed day, apart from the history save", async () => {
    const { db, rows } = fakeDb();
    expect(await recordReplay(db, "u1", "risk-pool", "2026-12-20")).toBe(true);
    expect(await recordReplay(db, "u1", "risk-pool", "2026-12-22")).toBe(true);
    expect([...rows.keys()]).toEqual(["atlas-games:v3:risk-pool:replays"]);
    expect(await replayMarks(db, "u1")).toEqual({
      "risk-pool": ["2026-12-20", "2026-12-22"],
    });
  });

  it("refuses unknown games and bad dates", async () => {
    const { db, rows } = fakeDb();
    expect(await recordReplay(db, "u1", "chess", "2026-12-20")).toBe(false);
    expect(await recordReplay(db, "u1", "risk-pool", "yesterday")).toBe(false);
    expect(rows.size).toBe(0);
  });

  it("is never treated as a day save, so it is never pruned", () => {
    expect(parseGameSaveKey("atlas-games:v3:putty:replays")).toMatchObject({
      replays: true,
      history: false,
      date: null,
    });
  });
});
