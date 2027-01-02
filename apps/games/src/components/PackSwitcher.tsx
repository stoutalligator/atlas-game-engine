"use client";

import { GameIcon, type GameId } from "@stoutalligator/engine/catalog";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { isDone, useDailyStatuses } from "@/lib/dailyStatus";
import { gameAccent, gameArt } from "@/lib/siteArt";
import { CheckIcon } from "./Icons";

export interface SwitcherPack {
  id: string;
  title: string;
  /** Needs Games Premium: its games lead to the Games Pass instead. */
  locked: boolean;
  /** A draft pack, which only admins are shown. */
  unreleased?: boolean;
  games: { id: GameId; title: string }[];
}

/** Every pack as a button, and the chosen pack's games as tiles, ticked for today. */
export function PackSwitcher({ packs, game }: { packs: SwitcherPack[]; game: GameId }) {
  const home = packs.find((p) => p.games.some((g) => g.id === game)) ?? packs[0];
  const [packId, setPackId] = useState(home.id);
  const pack = packs.find((p) => p.id === packId) ?? home;
  const data = useDailyStatuses(pack.games.map((g) => g.id));
  const row = useRef<HTMLUListElement>(null);

  // On a phone the tiles scroll sideways; bring the one being played into view.
  useEffect(() => {
    const el = row.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (row.current && el)
      row.current.scrollLeft = el.offsetLeft - (row.current.clientWidth - el.offsetWidth) / 2;
  }, []);

  return (
    <nav className="g-packbar" aria-label="Games">
      <div className="g-packbar-packs">
        {packs.map((p) => (
          <button
            key={p.id}
            type="button"
            className="g-packbar-pack"
            aria-pressed={p.id === pack.id}
            onClick={() => setPackId(p.id)}
          >
            {p.title}
            {p.locked && <small>Premium</small>}
            {p.unreleased && <small>Unreleased</small>}
          </button>
        ))}
      </div>
      <ul className="g-packbar-games" ref={row}>
        {pack.games.map((g, i) => {
          const art = gameArt(g.id);
          const status = data?.status[i] ?? "new";
          return (
            <li key={g.id}>
              <Link
                href={pack.locked ? "/premium" : `/play/${g.id}`}
                className="g-tile"
                aria-current={g.id === game ? "page" : undefined}
                style={{ "--accent": gameAccent(g.id) } as React.CSSProperties}
              >
                <span className="g-tile-art">
                  {art ? (
                    <Image src={art.src} alt="" fill sizes="220px" />
                  ) : (
                    <GameIcon game={g.id} />
                  )}
                </span>
                <span className="g-tile-name">{g.title}</span>
                {!pack.locked && (isDone(status) || status === "in-progress") && (
                  <span className="g-tile-badge" data-state={status}>
                    {isDone(status) ? <CheckIcon /> : "…"}
                    <span className="g-sr">{isDone(status) ? "played today" : "started"}</span>
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
