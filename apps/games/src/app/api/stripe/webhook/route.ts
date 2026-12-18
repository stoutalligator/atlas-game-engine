import { NextResponse } from "next/server";
import type Stripe from "stripe";

import {
  fulfillCheckoutSession,
  handleChargeRefunded,
  handleDisputeClosed,
  handleDisputeCreated,
} from "@/lib/gamesPassFlow";
import { getStripe, stripeEnabled } from "@/lib/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Stripe webhook for the games site: the only trusted source of "this Games Pass was paid / refunded /
 * disputed". Subscribe it to checkout.session.completed, checkout.session.async_payment_succeeded,
 * charge.refunded, charge.dispute.created and charge.dispute.closed. It handles only games-pass payments.
 */
export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripeEnabled() || !secret)
    return new NextResponse("Stripe is not configured", { status: 503 });
  const signature = req.headers.get("stripe-signature");
  if (!signature) return new NextResponse("Missing signature", { status: 400 });

  let event: Stripe.Event;
  try {
    // The raw body: re-serialized JSON would fail the signature check.
    event = getStripe().webhooks.constructEvent(await req.text(), signature, secret);
  } catch {
    return new NextResponse("Invalid signature", { status: 400 });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        await fulfillCheckoutSession(event.data.object.id);
        break;
      case "charge.refunded":
        await handleChargeRefunded(event.data.object);
        break;
      case "charge.dispute.created":
        await handleDisputeCreated(event.data.object);
        break;
      case "charge.dispute.closed":
        await handleDisputeClosed(event.data.object);
        break;
      default:
        break;
    }
  } catch (e) {
    console.error(`[stripe] webhook ${event.type} ${event.id} failed`, e);
    return new NextResponse("Webhook handler failed", { status: 500 }); // Stripe retries with backoff
  }
  return NextResponse.json({ received: true });
}
