import { GameIcon, getGameInfo, isGameId } from "@stoutalligator/engine/catalog";
import type { Metadata } from "next";
import { getServerSession } from "next-auth";
import Link from "next/link";
import { notFound } from "next/navigation";

import { GamePlayer } from "@/components/GamePlayer";
import { Leaderboard } from "@/components/Leaderboard";
import { DoodlePlayer, OutlierPlayer } from "@/components/ServerScoredPlayers";
import { authOptions } from "@/lib/auth";
import { isTodaysGame, packsFor } from "@/lib/games";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: { params: Promise<{ game: string }> }): Promise<Metadata> {
  const { game } = await params;
  if (!isGameId(game) || !isTodaysGame(game)) return {};
  const info = getGameInfo(game);
  return { title: `${info.title}: free daily puzzle | ATLAS Games`, description: info.tagline };
}

// Doodle and Outlier are scored on the server and need an account for now; the others play as a guest.
const NEEDS_ACCOUNT = new Set(["doodle", "black-swan"]);

export default async function PlayPage({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  if (!isGameId(game) || !isTodaysGame(game)) notFound();
  const info = getGameInfo(game);
  const session = await getServerSession(authOptions);
  const signedIn = !!session;
  const blocked = !signedIn && NEEDS_ACCOUNT.has(game);
  const packs = blocked ? [] : await packsFor(game);

  return (
    <>
      <p>
        <Link href="/">All games</Link>
      </p>
      <h1>
        <GameIcon game={game} /> {info.title}
      </h1>
      <p className="lede">{info.description}</p>
      {blocked ? (
        <div className="notice">
          <strong>{info.title} needs a free account</strong> so your answer can be scored fairly.{" "}
          <Link href={`/login?next=/play/${game}`}>Sign in</Link> or{" "}
          <Link href="/signup">sign up free</Link>.
        </div>
      ) : game === "doodle" ? (
        <DoodlePlayer />
      ) : game === "black-swan" ? (
        <OutlierPlayer />
      ) : (
        <GamePlayer game={game} packs={packs} signedIn={signedIn} />
      )}
      <Leaderboard game={game} signedIn={signedIn} />
    </>
  );
}
