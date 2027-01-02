import { describe, expect, it } from "vitest";

import { GAME_IDS, getGameInfo } from "../catalog.js";
import {
  GAME_PACKS,
  type GamePack,
  PACK_SIZE,
  gamesInPack,
  getLatestPack,
  getPack,
  latestLivePack,
  listPacks,
  packsForGame,
  unpackagedGames,
  visiblePacks,
} from "../packs.js";

const pack = (over: Partial<GamePack>): GamePack => ({
  id: "x",
  title: "X",
  tagline: "x",
  order: 0,
  status: "live",
  games: ["risk-pool", "putty", "doodle"],
  ...over,
});

describe("the packs we ship", () => {
  it("each has a unique id and a unique, increasing order", () => {
    const ids = GAME_PACKS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    const orders = GAME_PACKS.map((p) => p.order);
    expect(new Set(orders).size).toBe(orders.length);
    expect(orders).toEqual([...orders].sort((a, b) => a - b));
    for (const p of GAME_PACKS) expect(p.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it("each holds 3 to 5 games once live, with no repeats, all in the catalog", () => {
    for (const p of GAME_PACKS) {
      expect(p.games.length, p.id).toBeGreaterThanOrEqual(p.status === "live" ? PACK_SIZE.min : 1);
      expect(p.games.length, p.id).toBeLessThanOrEqual(PACK_SIZE.max);
      expect(new Set(p.games).size, p.id).toBe(p.games.length);
      for (const g of p.games) expect(GAME_IDS, `${p.id}: ${g}`).toContain(g);
    }
  });

  it("Archive and Pack 1 are the games we agreed", () => {
    expect(getPack("archive")?.games).toEqual(["box-plot", "cube-rush", "assumption-drift"]);
    expect(getPack("pack-1")?.games).toEqual([
      "putty",
      "doodle",
      "black-swan",
      "risk-pool",
      "wordweb",
    ]);
  });

  it("no game is in two live packs", () => {
    for (const id of GAME_IDS) expect(packsForGame(id).length, id).toBeLessThanOrEqual(1);
  });

  it("Seafarer is the only game in no pack", () => {
    expect(unpackagedGames()).toEqual(["seafarer"]);
    expect(packsForGame("seafarer")).toEqual([]);
  });

  it("the latest pack is Pack 1, and gamesInPack gives catalog entries in the pack's order", () => {
    expect(getLatestPack().id).toBe("pack-1");
    expect(gamesInPack("pack-1").map((g) => g.id)).toEqual(getLatestPack().games);
    expect(gamesInPack("pack-1")[0]).toEqual(getGameInfo("putty"));
    expect(gamesInPack("nope")).toEqual([]);
  });

  it("Pack 2 is unreleased: only those who ask for drafts see it", () => {
    expect(listPacks({ includeDraft: true }).map((p) => p.id)).toEqual([
      "archive",
      "pack-1",
      "pack-2",
    ]);
    expect(getPack("pack-2")).toBeUndefined();
    expect(getPack("pack-2", { includeDraft: true })?.games).toEqual(["sleight"]);
    expect(packsForGame("sleight")).toEqual([]);
  });

  it("listPacks is oldest first", () => {
    expect(listPacks().map((p) => p.id)).toEqual(["archive", "pack-1"]);
  });
});

describe("draft and live", () => {
  const live1 = pack({ id: "a", order: 0 });
  const live2 = pack({ id: "b", order: 1 });
  const draft = pack({ id: "c", order: 2, status: "draft" });

  it("a draft pack is never the latest, even with the highest order", () => {
    expect(latestLivePack([live1, live2, draft])?.id).toBe("b");
  });

  it("drafts are hidden unless asked for", () => {
    expect(visiblePacks([draft, live2, live1]).map((p) => p.id)).toEqual(["a", "b"]);
    expect(visiblePacks([draft, live2, live1], true).map((p) => p.id)).toEqual(["a", "b", "c"]);
  });

  it("the latest is the highest order, whatever order the list is in", () => {
    expect(latestLivePack([live2, live1])?.id).toBe("b");
  });

  it("no live pack means no latest", () => {
    expect(latestLivePack([draft])).toBeUndefined();
    expect(latestLivePack([])).toBeUndefined();
  });

  it("does not reorder or change the list it is given", () => {
    const input = [live2, live1];
    visiblePacks(input);
    expect(input.map((p) => p.id)).toEqual(["b", "a"]);
  });
});
