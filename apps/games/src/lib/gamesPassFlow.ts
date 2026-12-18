import {
  findGamesPassPurchaseByPaymentIntent,
  fulfillGamesPassPurchase,
  revokeGamesPassPurchase,
} from "@stoutalligator/engine/db";
import type Stripe from "stripe";

import { gamesDb } from "./db";
import { getStripe, stripeId } from "./stripe";

// The games site's side of a Games Pass payment. Exactly one Stripe endpoint may fulfil
// metadata.kind = "games-pass" (docs/phase-2-tasks.md, E.2): this site's. Everything here is safe to run twice.

export type FulfillResult = "granted" | "already" | "unpaid" | "unknown";

/**
 * Re-reads a Checkout Session from Stripe (so an id from a URL is not trusted) and, if it is a paid Games
 * Pass, grants it. Other kinds of checkout (exam passes) belong to the study site and are ignored.
 * With `expectUserId`, a session that belongs to someone else is ignored.
 */
export async function fulfillCheckoutSession(
  sessionId: string,
  expectUserId?: string,
): Promise<FulfillResult> {
  const session = await getStripe().checkout.sessions.retrieve(sessionId, {
    expand: ["payment_intent.latest_charge"],
  });
  if (session.metadata?.kind !== "games-pass") return "unknown";
  if (expectUserId && session.client_reference_id !== expectUserId) return "unknown";
  if (session.payment_status !== "paid") return "unpaid";
  const intent =
    session.payment_intent && typeof session.payment_intent !== "string"
      ? session.payment_intent
      : null;
  const charge =
    intent?.latest_charge && typeof intent.latest_charge !== "string" ? intent.latest_charge : null;
  return fulfillGamesPassPurchase(gamesDb, {
    checkoutSessionId: session.id,
    paymentIntentId: stripeId(session.payment_intent),
    receiptUrl: charge?.receipt_url ?? null,
  });
}

/** `charge.refunded`: a full refund ends the access it bought; a partial refund leaves it. */
export async function handleChargeRefunded(charge: Stripe.Charge) {
  if (!charge.refunded) return;
  const pass = await findGamesPassPurchaseByPaymentIntent(gamesDb, stripeId(charge.payment_intent));
  if (pass) await revokeGamesPassPurchase(gamesDb, pass.id, "REFUNDED");
}

/** `charge.dispute.created`: flag the purchase. Access stays until the dispute is decided. */
export async function handleDisputeCreated(dispute: Stripe.Dispute) {
  const pass = await findGamesPassPurchaseByPaymentIntent(
    gamesDb,
    stripeId(dispute.payment_intent),
  );
  if (pass?.status === "PAID") {
    await gamesDb.gamesPassPurchase.update({
      where: { id: pass.id },
      data: { status: "DISPUTED" },
    });
  }
}

/** `charge.dispute.closed`: won restores PAID; lost is treated like a refund. */
export async function handleDisputeClosed(dispute: Stripe.Dispute) {
  const pass = await findGamesPassPurchaseByPaymentIntent(
    gamesDb,
    stripeId(dispute.payment_intent),
  );
  if (pass?.status !== "DISPUTED") return;
  if (dispute.status === "won") {
    await gamesDb.gamesPassPurchase.update({ where: { id: pass.id }, data: { status: "PAID" } });
  } else if (dispute.status === "lost") {
    await revokeGamesPassPurchase(gamesDb, pass.id, "REFUNDED");
  }
}
