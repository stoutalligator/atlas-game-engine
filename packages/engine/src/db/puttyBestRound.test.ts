import { describe, expect, it, vi } from "vitest";
import type { GamesDb } from "./client.js";
import { puttyBestRound } from "./leaderboards.js";

const NOW = new Date("2026-12-24T18:00:00Z");
const ROUND = { kit: 4, log: [] };

/** A database where the viewer's play is `mine` and the top round is `top`. */
function fake(mine: { completedAt: Date | null } | null, top?: object) {
  const query = vi.fn(async () => (top ? [top] : []));
  const db = {
    dailyGamePlay: { findUnique: vi.fn(async () => mine) },
    $queryRaw: query,
  } as unknown as GamesDb;
  return { db, query };
}
const ask = (db: GamesDb, date = "2026-12-24", viewer = "me") =>
  puttyBestRound(db, date, viewer, { view: "global", circle: [viewer] });

describe("the best round to watch", () => {
  const top = { userId: "them", name: "Jordan Kim", moves: 2, round: ROUND };

  it("stays hidden until the viewer has finished the day's hole", async () => {
    for (const mine of [null, { completedAt: null }]) {
      const { db, query } = fake(mine, top);
      expect(await ask(db)).toBeNull();
      expect(query).not.toHaveBeenCalled();
    }
    const guest = fake({ completedAt: NOW }, top);
    expect(await ask(guest.db, "2026-12-24", "")).toBeNull();
    expect(guest.query).not.toHaveBeenCalled();
  });

  it("is shown after that, named as the leaderboard names them", async () => {
    const { db } = fake({ completedAt: NOW }, top);
    expect(await ask(db)).toEqual({
      name: "Jordan K.",
      mine: false,
      strokes: 2,
      holes: [{ strokes: 2, ...ROUND }],
    });
    const holes = [3, 4, 5].map((strokes) => ({ strokes, ...ROUND }));
    const three = fake({ completedAt: NOW }, { ...top, moves: 12, round: { holes, whole: true } });
    expect(await ask(three.db)).toMatchObject({ strokes: 12, holes });
    const own = fake({ completedAt: NOW }, { ...top, userId: "me" });
    expect((await ask(own.db))?.mine).toBe(true);
    expect(await ask(fake({ completedAt: NOW }).db)).toBeNull();
  });

  it("stays hidden on a past day the viewer never finished", async () => {
    expect(await ask(fake(null, top).db, "2026-11-22")).toBeNull();
    expect((await ask(fake({ completedAt: NOW }, top).db, "2026-11-22"))?.strokes).toBe(2);
  });
});
