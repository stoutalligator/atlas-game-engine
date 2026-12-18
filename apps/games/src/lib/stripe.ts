import Stripe from "stripe";

// Server-only (reads the secret key). Built on first use, so builds and environments without keys never touch it.
let client: Stripe | null = null;

export const stripeEnabled = () => Boolean(process.env.STRIPE_SECRET_KEY);

export function getStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
  client ??= new Stripe(key, { appInfo: { name: "ATLAS Games" } });
  return client;
}

/** The id of something Stripe sends either as an id or as the whole object. */
export const stripeId = (ref: string | { id: string } | null | undefined): string | null =>
  !ref ? null : typeof ref === "string" ? ref : ref.id;
