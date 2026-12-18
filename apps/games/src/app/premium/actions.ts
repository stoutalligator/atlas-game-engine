"use server";

import { GAMES_PASS, createGamesPassPurchase, gamesEntitlement } from "@stoutalligator/engine/db";
import { getServerSession } from "next-auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { authOptions } from "@/lib/auth";
import { gamesDb } from "@/lib/db";
import { checkSharedRateLimit } from "@/lib/rateLimit";
import { getStripe, stripeEnabled } from "@/lib/stripe";

/**
 * Starts a Stripe Checkout for the Games Pass (one payment; the price is set here, never taken from the
 * page). Fulfilled by the webhook and by the /premium?paid= return, whichever comes first.
 */
export async function startGamesPassCheckout(): Promise<{ error: string }> {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login?next=/premium");
  if (!stripeEnabled()) return { error: "Payments aren't available yet. Check back soon." };
  const userId = session.user.id;
  if (!(await checkSharedRateLimit(`checkout:${userId}`, 10))) {
    return { error: "Too many checkout attempts. Try again in a few minutes." };
  }
  const email = session.user.email;
  if (!email) return { error: "Your account needs an email address before checkout." };

  // Already premium through an exam pass or as staff: nothing to buy. A running Games Pass can be extended.
  const status = await gamesEntitlement(gamesDb, userId);
  if (status.premium && status.source !== "pass") redirect("/");

  // The site the player is on (preview deployments have no fixed NEXTAUTH_URL).
  const host = (await headers()).get("host");
  const base = `${process.env.NEXTAUTH_URL ?? `https://${host}`}/premium`;
  const metadata = { kind: "games-pass", userId, passMonths: String(GAMES_PASS.months) };
  const checkout = await getStripe().checkout.sessions.create({
    mode: "payment",
    allowed_payment_method_types: ["card"],
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: GAMES_PASS.priceCents,
          product_data: { name: `ATLAS ${GAMES_PASS.name}: ${GAMES_PASS.months}-month pass` },
        },
      },
    ],
    customer_email: email,
    client_reference_id: userId,
    metadata,
    payment_intent_data: { metadata },
    success_url: `${base}?paid={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}?cancelled=1`,
  });
  if (!checkout.url) return { error: "Could not start checkout. Please try again." };
  await createGamesPassPurchase(gamesDb, {
    userId,
    email,
    amountCents: checkout.amount_total ?? GAMES_PASS.priceCents,
    passMonths: GAMES_PASS.months,
    checkoutSessionId: checkout.id,
  });
  redirect(checkout.url);
}
