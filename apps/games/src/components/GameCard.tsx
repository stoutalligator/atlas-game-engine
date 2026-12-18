import type { GameInfo } from "@stoutalligator/engine/catalog";
import { GameIcon } from "@stoutalligator/engine/catalog";
import Image from "next/image";
import Link from "next/link";

import { gameAccent, gameArt } from "@/lib/siteArt";
import { GameStatusChip } from "./GameStatusChip";
import { ChevronIcon, ClockIcon, LockIcon } from "./Icons";

export type CardMode =
  /** Today's game: status chip and "Play today". */
  | "today"
  /** An earlier pack the player may open (Games Pass): "Play". */
  | "open"
  /** An earlier pack without the pass: shown, but leads to the pass page. */
  | "locked";

/** One game: art, name, description, play time and the way in. The whole card is the link. */
export function GameCard({
  game,
  mode = "today",
  span = 2,
}: {
  game: GameInfo;
  mode?: CardMode;
  /** Columns of the six-column grid this card takes on wide screens. */
  span?: number;
}) {
  const art = gameArt(game.id);
  const href = mode === "locked" ? "/premium" : `/play/${game.id}`;
  const action = mode === "today" ? "Play today" : mode === "open" ? "Play" : "Games Pass";
  return (
    <Link
      href={href}
      className="g-card"
      data-span={span}
      style={{ "--accent": gameAccent(game.id) } as React.CSSProperties}
    >
      <div className="g-card-art">
        {art ? (
          <Image
            src={art.src}
            alt=""
            fill
            sizes="(max-width: 640px) 120px, (max-width: 1024px) 50vw, 33vw"
          />
        ) : (
          <span className="g-card-art-icon">
            <GameIcon game={game.id} />
          </span>
        )}
      </div>
      <div className="g-card-body">
        <h3 className="g-card-title">{game.title}</h3>
        <p className="g-card-desc">{game.tagline}</p>
        <div className="g-card-foot">
          <span className="g-card-time">
            <ClockIcon />
            {game.minutes}
          </span>
          <span className="g-card-cta" aria-hidden="true">
            {mode === "locked" && <LockIcon />}
            {action}
            <ChevronIcon />
          </span>
        </div>
      </div>
      <span className="g-card-chip">
        {mode === "today" ? (
          <GameStatusChip game={game.id} />
        ) : mode === "locked" ? (
          <span className="g-chip g-chip-muted">Pass</span>
        ) : null}
      </span>
      <ChevronIcon className="g-card-chevron" />
    </Link>
  );
}
