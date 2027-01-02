import { getGameInfo, isGameId, listPacks } from "@stoutalligator/engine/catalog";
import type { Metadata } from "next";
import { getServerSession } from "next-auth";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { DayPicker } from "@/components/DayPicker";
import { GameBadge } from "@/components/GameBadge";
import { GamePlayer } from "@/components/GamePlayer";
import { GuestRoundPlayer } from "@/components/GuestRoundPlayer";
import { Leaderboard } from "@/components/Leaderboard";
import { PackSwitcher } from "@/components/PackSwitcher";
import { DoodlePlayer, OutlierPlayer } from "@/components/ServerScoredPlayers";
import { authOptions } from "@/lib/auth";
import {
  REPLAY_DAYS,
  gamesOf,
  isAdmin,
  isPremium,
  isReplayDate,
  isUnreleased,
  mayPlayGame,
  packsFor,
  replayDates,
  visiblePacks,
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
  const [session, premium, admin] = await Promise.all([
    getServerSession(authOptions),
    isPremium(),
    isAdmin(),
  ]);
  if (!mayPlayGame(game, premium, admin)) notFound();
  const unreleased = isUnreleased(game);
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

  // Newest pack first. Without Premium, earlier packs are shown but lead to the Games Pass.
  const open = new Set(visiblePacks(premium, admin).map((p) => p.id));
  const switcher = [...listPacks({ includeDraft: admin })].reverse().map((p) => ({
    id: p.id,
    title: p.title,
    unreleased: p.status === "draft",
    locked: !open.has(p.id),
    games: gamesOf(p).map((g) => ({ id: g.id, title: g.title })),
  }));

  return (
    <>
      <PackSwitcher key={game} packs={switcher} game={game} />
      <header
        className="g-play-head"
        style={{ "--accent": gameAccent(game) } as React.CSSProperties}
      >
        <span className="g-play-icon">
          <GameBadge game={game} first />
        </span>
        <div>
          <h1 className="g-page-title">{info.title}</h1>
          <p className="g-page-lede">{info.tagline}</p>
        </div>
      </header>

      <div className="g-play">
        <div className="g-play-main">
          {unreleased && (
            <div className="notice">
              <strong>Unreleased.</strong> Only admins can see this game. It has no leaderboard yet.
            </div>
          )}
          {replayDate && (
            <div className="notice">
              Replay of {replayDate}. It gets a tick on your calendar, but replays never count on
              leaderboards, streaks or your daily status.
            </div>
          )}
          {!replayDate && guestPractice && (
            <div className="notice">
              You are playing an earlier day&apos;s puzzle as a guest, and nothing is saved.{" "}
              <Link href={`/login?next=/play/${game}`}>Sign in</Link> or{" "}
              <Link href="/signup">sign up free</Link> to play today&apos;s and get on the
              leaderboard.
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
              <GuestRoundPlayer
                key={guestPractice.pass}
                start={guestPractice.start}
                pass={guestPractice.pass}
                replay={!!replayDate}
              />
            ) : game === "doodle" ? (
              <DoodlePlayer />
            ) : game === "black-swan" ? (
              <OutlierPlayer />
            ) : (
              <GamePlayer
                key={replayDate ?? "today"}
                game={game}
                packs={packs}
                signedIn={signedIn}
                replayDate={replayDate}
              />
            )}
          </div>
        </div>
        <aside className="g-play-side">
          <DayPicker
            game={game}
            premium={premium}
            replayable={replayDates()}
            replayDate={replayDate}
          />
          {!replayDate && !unreleased && <Leaderboard game={game} signedIn={signedIn} />}
          <section className="g-panel" aria-labelledby="how-heading">
            <h2 id="how-heading">How to play</h2>
            <ol className="g-how">
              {info.howToPlay.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </>
  );
}
