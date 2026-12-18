import type { GamesDb } from "./client.js";
import type { PurchaseStatus } from "./generated/client.js";

// Games Pass bookkeeping, free of Stripe types so the engine needs no Stripe package: the site reads the
// session from Stripe and hands these functions plain values. Every function is safe to run twice for the
// same payment (Stripe retries webhooks, and the return page also fulfils).

/** The pass on sale: a one-time payment, like exam passes (no auto-renew). */
export const GAMES_PASS = { priceCents: 999, months: 12, name: "Games Pass" } as const;

export const formatPrice = (cents: number) => `$${(cents / 100).toFixed(2)}`;

function addMonths(date: Date, months: number): Date {
  const d = new Date(date);
  d.setMonth(d.getMonth() + months);
  return d;
}

/** Records the start of a checkout, so its payment can be matched later. */
export async function createGamesPassPurchase(
  db: GamesDb,
  input: {
    userId: string;
    email: string;
    amountCents: number;
    passMonths: number;
    checkoutSessionId: string;
  },
): Promise<void> {
  await db.gamesPassPurchase.create({
    data: {
      userId: input.userId,
      email: input.email,
      amountCents: input.amountCents,
      passMonths: input.passMonths,
      stripeCheckoutSession: input.checkoutSessionId,
    },
  });
}

/**
 * Marks a paid checkout's purchase PAID and extends the player's pass by its months (from its current end
 * if it is still running). Only one caller wins the PENDING -> PAID flip, so the months are added once.
 */
export async function fulfillGamesPassPurchase(
  db: GamesDb,
  paid: { checkoutSessionId: string; paymentIntentId: string | null; receiptUrl: string | null },
): Promise<"granted" | "already" | "unknown"> {
  const purchase = await db.gamesPassPurchase.findUnique({
    where: { stripeCheckoutSession: paid.checkoutSessionId },
  });
  if (!purchase) return "unknown";
  if (purchase.status !== "PENDING") return "already";

  return db.$transaction(async (tx) => {
    const now = new Date();
    const claimed = await tx.gamesPassPurchase.updateMany({
      where: { id: purchase.id, status: "PENDING" },
      data: {
        status: "PAID",
        paidAt: now,
        stripePaymentIntent: paid.paymentIntentId,
        receiptUrl: paid.receiptUrl,
      },
    });
    if (claimed.count === 0) return "already" as const;
    if (!purchase.userId) return "granted" as const; // account deleted mid-checkout; keep the record

    const existing = await tx.gamesPass.findUnique({ where: { userId: purchase.userId } });
    // An open-ended pass (admin-given) already covers this; do not shorten it.
    if (existing && existing.expiresAt === null) return "granted" as const;
    const base = existing?.expiresAt && existing.expiresAt > now ? existing.expiresAt : now;
    const expiresAt = addMonths(base, purchase.passMonths);
    await tx.gamesPass.upsert({
      where: { userId: purchase.userId },
      update: { expiresAt },
      create: { userId: purchase.userId, expiresAt },
    });
    await tx.gamesPassPurchase.update({
      where: { id: purchase.id },
      data: { accessExpiresAt: expiresAt },
    });
    return "granted" as const;
  });
}

/** The Games Pass purchase for a Stripe payment intent id, if it is one. */
export const findGamesPassPurchaseByPaymentIntent = (
  db: GamesDb,
  paymentIntentId: string | null,
) =>
  paymentIntentId
    ? db.gamesPassPurchase.findUnique({ where: { stripePaymentIntent: paymentIntentId } })
    : Promise.resolve(null);

/** Takes back the months a refunded (or lost-dispute) purchase added, never below now. */
export async function revokeGamesPassPurchase(
  db: GamesDb,
  purchaseId: string,
  status: PurchaseStatus,
): Promise<void> {
  await db.$transaction(async (tx) => {
    const purchase = await tx.gamesPassPurchase.findUnique({ where: { id: purchaseId } });
    if (!purchase || purchase.status === "REFUNDED") return;
    await tx.gamesPassPurchase.update({
      where: { id: purchase.id },
      data: { status, refundedAt: new Date() },
    });
    if (!purchase.userId) return;
    const pass = await tx.gamesPass.findUnique({ where: { userId: purchase.userId } });
    if (!pass?.expiresAt) return; // open-ended grants are not from this purchase
    const now = new Date();
    const back = addMonths(pass.expiresAt, -purchase.passMonths);
    await tx.gamesPass.update({
      where: { userId: purchase.userId },
      data: { expiresAt: back > now ? back : now },
    });
  });
}
