import { GAMES_PASS, formatPrice } from "@stoutalligator/engine/db";
import { getServerSession } from "next-auth";
import Link from "next/link";

import { BuyButton } from "@/components/BuyButton";
import { authOptions } from "@/lib/auth";
import { isPremium } from "@/lib/games";
import { fulfillCheckoutSession } from "@/lib/gamesPassFlow";
import { stripeEnabled } from "@/lib/stripe";

export const dynamic = "force-dynamic";

export default async function PremiumPage({
  searchParams,
}: { searchParams: Promise<{ paid?: string; cancelled?: string }> }) {
  const { paid, cancelled } = await searchParams;
  const session = await getServerSession(authOptions);
  // Back from Stripe: fulfil now rather than wait for the webhook (whichever comes first wins; both are safe).
  let outcome: string | null = null;
  if (paid && session && stripeEnabled()) {
    outcome = await fulfillCheckoutSession(paid, session.user.id).catch(() => "error");
  }
  const premium = await isPremium();
  const price = `${formatPrice(GAMES_PASS.priceCents)} for ${GAMES_PASS.months} months, one payment, no auto-renew`;

  return (
    <>
      <h1>Games Pass</h1>
      <p className="lede">Everyone plays the latest pack free. The pass opens up the rest.</p>
      <ul>
        <li>Switch between earlier packs</li>
        <li>Play past days, and several days in a row</li>
        <li>Unlimited play, game by game, as it arrives</li>
      </ul>
      <p className="muted">
        Replays are for fun: they never count on leaderboards, streaks or daily status. The pass doesn&apos;t
        change anyone&apos;s puzzles, items, scores, odds or badges.
      </p>
      {cancelled && <p className="muted">Checkout cancelled. You were not charged.</p>}
      {outcome === "granted" || outcome === "already" ? (
        <div className="notice">
          Thanks! Your Games Pass is active. Open <Link href="/">the packs</Link> to switch.
        </div>
      ) : outcome === "unpaid" ? (
        <div className="notice">
          Your payment is still processing. This page updates once it clears.
        </div>
      ) : null}
      {premium ? (
        <div className="notice">
          You have Games Premium. Open <Link href="/">the packs</Link> to switch.
        </div>
      ) : !session ? (
        <div className="notice">
          <Link href="/login?next=/premium">Sign in</Link> or{" "}
          <Link href="/signup">sign up free</Link> to get the pass ({price}). An active ATLAS exam
          or course pass already includes it.
        </div>
      ) : (
        <div className="panel">
          <p>
            <strong>{formatPrice(GAMES_PASS.priceCents)}</strong>: {GAMES_PASS.months} months, one
            payment, no auto-renew. An active ATLAS exam or course pass already includes it.
          </p>
          <BuyButton label={`Get the Games Pass (${formatPrice(GAMES_PASS.priceCents)})`} />
        </div>
      )}
    </>
  );
}
