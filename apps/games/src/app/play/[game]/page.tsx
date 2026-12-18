import { GameIcon, getGameInfo, isGameId } from "@stoutalligator/engine/catalog";
import type { Metadata } from "next";
import { getServerSession } from "next-auth";
import Link from "next/link";
import { notFound } from "next/navigation";

import { guestRound } from "@/app/play/guestActions";
import { GamePlayer } from "@/components/GamePlayer";
import { GuestRoundPlayer } from "@/components/GuestRoundPlayer";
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

// Doodle and Outlier are scored on the server: a guest gets one practice round of an earlier day.
const SERVER_SCORED = new Set(["doodle", "black-swan"]);

export default async function PlayPage({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  if (!isGameId(game) || !isTodaysGame(game)) notFound();
  const info = getGameInfo(game);
  const session = await getServerSession(authOptions);
  const signedIn = !!session;
  const guestPractice = !signedIn && SERVER_SCORED.has(game) ? await guestRound(game) : null;
  const guestBlocked = !signedIn && SERVER_SCORED.has(game) && !guestPractice;
  const packs = SERVER_SCORED.has(game) ? [] : await packsFor(game);

  return (
    <>
      <p>
        <Link href="/">All games</Link>
      </p>
      <h1>
        <GameIcon game={game} /> {info.title}
      </h1>
      <p className="lede">{info.description}</p>
      {guestPractice && (
        <div className="notice">
          You are playing an earlier day&apos;s puzzle as a guest, and nothing is saved.{" "}
          <Link href={`/login?next=/play/${game}`}>Sign in</Link> or{" "}
          <Link href="/signup">sign up free</Link> to play today&apos;s and get on the leaderboard.
        </div>
      )}
      {guestBlocked ? (
        <div className="notice">
          <strong>{info.title}</strong> has no puzzle ready for guests yet.{" "}
          <Link href={`/login?next=/play/${game}`}>Sign in</Link> to play today&apos;s.
        </div>
      ) : guestPractice ? (
        <GuestRoundPlayer start={guestPractice.start} pass={guestPractice.pass} />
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
