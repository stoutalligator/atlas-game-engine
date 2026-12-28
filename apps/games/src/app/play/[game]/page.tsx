import { getGameInfo, isGameId } from "@stoutalligator/engine/catalog";
import type { Metadata } from "next";
import { getServerSession } from "next-auth";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { GameBadge } from "@/components/GameBadge";
import { GamePlayer } from "@/components/GamePlayer";
import { GuestRoundPlayer } from "@/components/GuestRoundPlayer";
import { Leaderboard } from "@/components/Leaderboard";
import { DoodlePlayer, OutlierPlayer } from "@/components/ServerScoredPlayers";
import { authOptions } from "@/lib/auth";
import { shortDate } from "@/lib/dayLabel";
import {
  REPLAY_DAYS,
  isPremium,
  isReplayDate,
  mayPlayGame,
  packsFor,
  replayDates,
} from "@/lib/games";
import { guestRound } from "@/lib/guestRound";
import { gameAccent } from "@/lib/siteArt";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: { params: Promise<{ game: string }> }): Promise<Metadata> {
  const { game } = await params;
  if (!isGameId(game) || !mayPlayGame(game, false)) return {};
  const info = getGameInfo(game);
  return { title: `${info.title}: free daily puzzle | ATLAS Games`, description: info.tagline };
}

// Doodle and Outlier are scored on the server: a visitor without an account gets one practice round of an
// earlier day, never saved.
const SERVER_SCORED = new Set(["doodle", "black-swan"]);

export default async function PlayPage({
  params,
  searchParams,
}: {
  params: Promise<{ game: string }>;
  searchParams: Promise<{ date?: string }>;
}) {
  const [{ game }, { date }] = await Promise.all([params, searchParams]);
  if (!isGameId(game)) notFound();
  const [session, premium] = await Promise.all([getServerSession(authOptions), isPremium()]);
  if (!mayPlayGame(game, premium)) notFound();
  const info = getGameInfo(game);
  const signedIn = !!session;
  const serverScored = SERVER_SCORED.has(game);

  // An earlier day is Games Premium only; anyone else asking for one gets today's.
  if (date !== undefined && !(premium && isReplayDate(date))) redirect(`/play/${game}`);
  const replayDate = date;

  const guestPractice =
    serverScored && (replayDate || !signedIn) ? await guestRound(game, replayDate) : null;
  const unavailable = serverScored && (replayDate || !signedIn) && !guestPractice;
  const packs = serverScored ? [] : await packsFor(game, replayDate ? REPLAY_DAYS + 2 : 1);

  return (
    <>
      <p className="g-crumbs">
        <Link href="/">Today</Link>
      </p>
      <header
        className="g-play-head"
        style={{ "--accent": gameAccent(game) } as React.CSSProperties}
      >
        <span className="g-play-icon">
          <GameBadge game={game} first />
        </span>
        <div>
          <h1 className="g-page-title">{info.title}</h1>
          <p className="g-page-lede">{info.description}</p>
        </div>
      </header>

      {premium && (
        <nav className="g-days" aria-label="Play another day">
          <span className="g-days-label">Play another day</span>
          <ul>
            <li>
              <Link
                href={`/play/${game}`}
                className="g-day"
                aria-current={replayDate ? undefined : "page"}
              >
                Today
              </Link>
            </li>
            {replayDates()
              .slice(0, 7)
              .map((d) => (
                <li key={d}>
                  <Link
                    href={`/play/${game}?date=${d}`}
                    className="g-day"
                    aria-current={d === replayDate ? "page" : undefined}
                  >
                    {shortDate(d)}
                  </Link>
                </li>
              ))}
          </ul>
        </nav>
      )}
      {replayDate && (
        <div className="notice">
          Replay of {replayDate}. It is just for fun: replays never count on leaderboards, streaks
          or your daily status.
        </div>
      )}
      {!replayDate && guestPractice && (
        <div className="notice">
          You are playing an earlier day&apos;s puzzle as a guest, and nothing is saved.{" "}
          <Link href={`/login?next=/play/${game}`}>Sign in</Link> or{" "}
          <Link href="/signup">sign up free</Link> to play today&apos;s and get on the leaderboard.
        </div>
      )}
      <div className="g-stage">
        {unavailable ? (
          <div className="notice">
            <strong>{info.title}</strong> has no puzzle ready for that{" "}
            {replayDate ? "day" : "guest round"} yet.
            {!replayDate && !signedIn && (
              <>
                {" "}
                <Link href={`/login?next=/play/${game}`}>Sign in</Link> to play today&apos;s.
              </>
            )}
          </div>
        ) : guestPractice ? (
          <GuestRoundPlayer start={guestPractice.start} pass={guestPractice.pass} />
        ) : game === "doodle" ? (
          <DoodlePlayer />
        ) : game === "black-swan" ? (
          <OutlierPlayer />
        ) : (
          <GamePlayer game={game} packs={packs} signedIn={signedIn} replayDate={replayDate} />
        )}
      </div>
      {!replayDate && <Leaderboard game={game} signedIn={signedIn} />}
    </>
  );
}
