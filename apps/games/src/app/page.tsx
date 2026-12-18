import { GameIcon } from "@stoutalligator/engine/catalog";
import Link from "next/link";

import { gamesOf, isPremium, resolvePack, visiblePacks } from "@/lib/games";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: { searchParams: Promise<{ pack?: string }> }) {
  const [{ pack: requested }, premium] = await Promise.all([searchParams, isPremium()]);
  const pack = resolvePack(requested, premium);
  const packs = visiblePacks(premium);
  const games = gamesOf(pack);
  return (
    <>
      <h1>{pack.title}</h1>
      <p className="lede">
        {pack.tagline} A fresh set of quick puzzles every day. Play free, no account needed. Make an
        account to put your name on the leaderboards and keep your progress across devices.
      </p>
      {packs.length > 1 && (
        <p>
          Packs:{" "}
          {packs.map((p) => (
            <span key={p.id}>
              {p.id === pack.id ? (
                <strong>{p.title}</strong>
              ) : (
                <Link href={`/?pack=${p.id}`}>{p.title}</Link>
              )}{" "}
            </span>
          ))}
        </p>
      )}
      <div className="grid">
        {games.map((g) => (
          <Link key={g.id} href={`/play/${g.id}`} className="tile">
            <GameIcon game={g.id} />
            <h3>{g.title}</h3>
            <p>{g.tagline}</p>
            <p className="muted">{g.minutes}</p>
          </Link>
        ))}
      </div>
      {!premium && (
        <section className="panel">
          <h2>Games Pass</h2>
          <p>
            Play earlier packs and past days, with more to come. Active ATLAS exam and course passes
            include it.
          </p>
          <p className="muted">
            <Link href="/premium">What the pass unlocks</Link>
          </p>
        </section>
      )}
    </>
  );
}
