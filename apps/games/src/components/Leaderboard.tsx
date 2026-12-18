"use client";

import { localDateKey } from "@stoutalligator/engine";
import type { LeaderboardData } from "@stoutalligator/engine/db";
import { useCallback, useEffect, useState } from "react";

import { getGameLeaderboard } from "@/app/play/actions";
import { GAME_SUBMITTED_EVENT } from "./GamePlayer";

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

  if (!data) return null;
  const rows = data.me ? [...data.rows, data.me] : data.rows;
  return (
    <section className="panel">
      <h2>Today&apos;s leaderboard</h2>
      {rows.length === 0 ? (
        <p className="muted">No one has finished yet. Be the first.</p>
      ) : (
        <ol className="board">
          {rows.map((r) => (
            <li key={r.userId} className={r.isMe ? "me" : undefined}>
              <span className="rank">{r.rank}</span>
              <span className="name">{r.isMe ? `${r.name} (you)` : r.name}</span>
              <span className="score">
                {r.primary} {r.secondary && <span className="muted">{r.secondary}</span>}
              </span>
            </li>
          ))}
        </ol>
      )}
      {!signedIn && (
        <p className="muted">
          <a href="/signup">Make a free account</a> to put your name on the board.
        </p>
      )}
      {data.note && signedIn && <p className="muted">{data.note}</p>}
    </section>
  );
}
