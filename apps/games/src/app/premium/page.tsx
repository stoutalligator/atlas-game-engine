import Link from "next/link";

import { isPremium } from "@/lib/games";

export const dynamic = "force-dynamic";

export default async function PremiumPage() {
  const premium = await isPremium();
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
        Replays are for fun: they never count on leaderboards, streaks or daily status.
      </p>
      {premium ? (
        <div className="notice">
          You have the Games Pass. Open <Link href="/">the packs</Link> to switch.
        </div>
      ) : (
        <div className="notice">
          Buying the pass on this site is coming soon. An active ATLAS exam or course pass already
          includes it: <Link href="/login">sign in</Link> with that account.
        </div>
      )}
    </>
  );
}
