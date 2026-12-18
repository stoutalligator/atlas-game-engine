import { GameIcon, getLatestPack } from "@stoutalligator/engine/catalog";
import Link from "next/link";

import { todaysGames } from "@/lib/games";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const games = todaysGames();
  return (
    <>
      <h1>Today&apos;s games</h1>
      <p className="lede">
        {getLatestPack().title}: a fresh set of quick puzzles every day. Play free, no account
        needed. Make an account to put your name on the leaderboards and keep your progress across
        devices.
      </p>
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
    </>
  );
}
