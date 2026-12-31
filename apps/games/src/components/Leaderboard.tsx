"use client";

import { localDateKey } from "@stoutalligator/engine/catalog";
import type { LeaderRow, LeaderboardData } from "@stoutalligator/engine/db";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { getGameLeaderboard } from "@/app/play/actions";
import { GAME_SUBMITTED_EVENT } from "@/lib/dailyStatus";
import { Avatar } from "./Avatar";
import { TrophyIcon } from "./Icons";

const MEDAL = ["gold", "silver", "bronze"] as const;

function Row({ r, gap }: { r: LeaderRow; gap?: boolean }) {
  const medal = r.rank <= 3 ? MEDAL[r.rank - 1] : undefined;
  return (
    <li className="g-lb-row" data-me={r.isMe || undefined} data-gap={gap || undefined}>
      <span className="g-lb-rank" data-medal={medal}>
        <span className="g-sr">Rank </span>
        {r.rank}
      </span>
      <Avatar name={r.name} color={r.avatarColor} seed={r.userId} size="sm" />
      <span className="g-lb-name">
        <span className="g-lb-name-text">{r.name}</span>
        {r.isMe && <span className="g-lb-you">You</span>}
      </span>
      <span className="g-lb-score">
        <span className="g-lb-primary">{r.primary}</span>
        {r.secondary && <span className="g-lb-secondary">{r.secondary}</span>}
      </span>
    </li>
  );
}

/** Today's global board for a game (refreshes when the player finishes). */
export function Leaderboard({ game, signedIn }: { game: string; signedIn: boolean }) {
  const [data, setData] = useState<LeaderboardData | null>(null);
  const load = useCallback(() => {
    getGameLeaderboard(game, localDateKey())
      .then(setData)
      .catch(() => {});
  }, [game]);
  useEffect(() => {
    load();
    window.addEventListener(GAME_SUBMITTED_EVENT, load);
    return () => window.removeEventListener(GAME_SUBMITTED_EVENT, load);
  }, [load]);

  return <LeaderboardView data={data} signedIn={signedIn} />;
}

/** The board itself; `data` null while loading. */
export function LeaderboardView({
  data,
  signedIn,
  title = data?.kind === "allTime" ? "All-time leaderboard" : "Today's leaderboard",
}: { data: LeaderboardData | null; signedIn: boolean; title?: string }) {
  return (
    <section className="g-lb" aria-labelledby="lb-heading" aria-busy={!data}>
      <header className="g-lb-head">
        <span className="g-lb-icon">
          <TrophyIcon />
        </span>
        <div>
          <h2 id="lb-heading">{title}</h2>
          {data && data.players > 0 && (
            <p className="g-lb-count">
              {data.players} {data.players === 1 ? "player" : "players"} ranked
            </p>
          )}
        </div>
      </header>

      {!data ? (
        <ol className="g-lb-list" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <li key={i} className="g-lb-row g-lb-skeleton" />
          ))}
        </ol>
      ) : data.rows.length === 0 && !data.me ? (
        <p className="g-lb-empty">No one is on the board yet. Be the first.</p>
      ) : (
        <ol className="g-lb-list">
          {data.rows.map((r) => (
            <Row key={r.userId} r={r} />
          ))}
          {data.me && <Row r={data.me} gap />}
        </ol>
      )}

      {data && !signedIn && (
        <p className="g-lb-foot">
          <Link href="/signup">Make a free account</Link> to put your name on the board.
        </p>
      )}
      {data && signedIn && data.hidden && (
        <p className="g-lb-foot">
          You&apos;re hidden from others. Change it on your <Link href="/account">profile</Link>.
        </p>
      )}
      {data?.note && signedIn && <p className="g-lb-foot">{data.note}</p>}
    </section>
  );
}
