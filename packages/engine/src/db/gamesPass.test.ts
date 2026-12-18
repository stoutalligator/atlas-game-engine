import { describe, expect, it } from "vitest";

import type { GamesDb } from "./client.js";
import { fulfillGamesPassPurchase, revokeGamesPassPurchase } from "./gamesPass.js";

type Row = Record<string, unknown>;

// A small in-memory stand-in for the two tables the pass touches.
function fakeDb(purchase: Row | null, pass: Row | null) {
  const state: { purchase: Row | null; pass: Row | null } = {
    purchase: purchase ? { ...purchase } : null,
    pass: pass ? { ...pass } : null,
  };
  const tx = {
    gamesPassPurchase: {
      findUnique: async () => state.purchase,
      updateMany: async ({ where, data }: { where: { status: string }; data: Row }) => {
        if (!state.purchase || state.purchase.status !== where.status) return { count: 0 };
        Object.assign(state.purchase, data);
        return { count: 1 };
      },
      update: async ({ data }: { data: Row }) => Object.assign(state.purchase ?? {}, data),
    },
    gamesPass: {
      findUnique: async () => state.pass,
      upsert: async ({ update, create }: { update: Row; create: Row }) => {
        state.pass = state.pass ? Object.assign(state.pass, update) : { ...create };
      },
      update: async ({ data }: { data: Row }) => Object.assign(state.pass ?? {}, data),
    },
  };
  const db = {
    ...tx,
    $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx),
  } as unknown as GamesDb;
  return { db, state };
}

const base = { id: "p1", userId: "u1", status: "PENDING", passMonths: 12 };
const paid = { checkoutSessionId: "cs_1", paymentIntentId: "pi_1", receiptUrl: null };
const DAY = 86_400_000;

describe("games pass fulfilment", () => {
  it("grants the months once, even if fulfilled twice", async () => {
    const { db, state } = fakeDb(base, null);
    expect(await fulfillGamesPassPurchase(db, paid)).toBe("granted");
    const first = state.pass?.expiresAt as Date;
    expect(first.getTime()).toBeGreaterThan(Date.now() + 300 * DAY);
    expect(await fulfillGamesPassPurchase(db, paid)).toBe("already");
    expect(state.pass?.expiresAt).toBe(first);
  });

  it("extends from the current end, and never shortens an open-ended pass", async () => {
    const end = new Date(Date.now() + 100 * DAY);
    const a = fakeDb(base, { userId: "u1", expiresAt: end });
    await fulfillGamesPassPurchase(a.db, paid);
    expect((a.state.pass?.expiresAt as Date).getTime()).toBeGreaterThan(end.getTime() + 300 * DAY);
    const b = fakeDb(base, { userId: "u1", expiresAt: null });
    await fulfillGamesPassPurchase(b.db, paid);
    expect(b.state.pass?.expiresAt).toBeNull();
  });

  it("takes the months back on a refund, once", async () => {
    const { db, state } = fakeDb(base, null);
    await fulfillGamesPassPurchase(db, paid);
    await revokeGamesPassPurchase(db, "p1", "REFUNDED");
    expect((state.pass?.expiresAt as Date).getTime()).toBeLessThan(Date.now() + 5 * DAY);
    const after = state.pass?.expiresAt;
    await revokeGamesPassPurchase(db, "p1", "REFUNDED");
    expect(state.pass?.expiresAt).toBe(after);
  });

  it("does nothing for an unknown checkout", async () => {
    const { db } = fakeDb(null, null);
    expect(await fulfillGamesPassPurchase(db, paid)).toBe("unknown");
  });
});
