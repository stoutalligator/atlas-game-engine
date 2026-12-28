import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GamesDb } from "../../../db/client.js";
import { AUTO_REVIEWER, approvePuttyHoles } from "./pipeline.js";

const DAY = "2027-01-05";
const hole = (variant: number, botMean: number, status = "draft", puzzleDate = DAY) => ({
  id: `${puzzleDate}~${variant}`,
  puzzleDate,
  variant,
  status,
  botMean,
  par: 4,
});

const run = async (holes: ReturnType<typeof hole>[], planned: object[] = [], days = 1) => {
  const updateMany = vi.fn();
  const db = {
    puttyHole: { findMany: async () => holes, updateMany },
    puttySchedule: { findMany: async () => planned },
  } as unknown as GamesDb;
  return { ids: await approvePuttyHoles(db, { days }), updateMany };
};

describe("Approving Putty holes without a review", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2027-01-03T12:00:00Z") });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("takes the fairest suggestion for each of the day's three holes", async () => {
    const { ids, updateMany } = await run([
      hole(0, 4.6),
      hole(3, 4.1),
      hole(12, 3.9),
      hole(14, 3),
      hole(24, 4.5),
    ]);
    expect(ids).toEqual([`${DAY}~3`, `${DAY}~12`, `${DAY}~24`]);
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: { in: ids }, status: "draft" },
      data: { status: "approved", reviewedBy: AUTO_REVIEWER },
    });
  });

  it("leaves places an admin approved, or already planned, as they are", async () => {
    const { ids } = await run(
      [hole(0, 4), hole(1, 5, "approved"), hole(12, 4), hole(24, 4)],
      [{ puzzleDate: DAY, holeId: `${DAY}~1`, secondId: `${DAY}~13`, thirdId: null }],
    );
    expect(ids).toEqual([`${DAY}~24`]);
  });

  it("writes nothing when there is nothing to approve", async () => {
    const { ids, updateMany } = await run([]);
    expect(ids).toEqual([]);
    expect(updateMany).not.toHaveBeenCalled();
  });
});
