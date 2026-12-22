import type { GameInfo } from "@stoutalligator/engine/catalog";
import { GameIcon } from "@stoutalligator/engine/catalog";
import Image from "next/image";
import Link from "next/link";

import { gameAccent, gameArt } from "@/lib/siteArt";
import { GameStatusChip } from "./GameStatusChip";
import { ClockIcon, LockIcon } from "./Icons";

export type CardMode =
  /** Today's game: with its status chip. */
  | "today"
  /** An earlier pack the player may open (Games Pass). */
  | "open"
  /** An earlier pack without the pass: shown, but leads to the pass page. */
  | "locked";

/** One game: art, name, description, play time and the way in. The whole card is the link. */
export function GameCard({
  game,
  mode = "today",
  lineup = [game.id],
}: {
  game: GameInfo;
  mode?: CardMode;
  /** Every game shown with this one, in order: decides which is "Next up". */
  lineup?: string[];
}) {
  const art = gameArt(game.id);
  const href = mode === "locked" ? "/premium" : `/play/${game.id}`;
  return (
    <Link
      href={href}
      className="g-card"
      style={{ "--accent": gameAccent(game.id) } as React.CSSProperties}
    >
      <div className="g-card-art">
        {art ? (
          <Image
            src={art.src}
            alt=""
            fill
            sizes="(max-width: 700px) 140px, (max-width: 1100px) 33vw, 400px"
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
          {mode === "locked" && (
            <span className="g-card-cta">
              <LockIcon /> Games Pass
            </span>
          )}
        </div>
      </div>
      <span className="g-card-chip">
        {mode === "today" ? (
          <GameStatusChip game={game.id} lineup={lineup} />
        ) : mode === "locked" ? (
          <span className="g-chip g-chip-muted">Pass</span>
        ) : null}
      </span>
    </Link>
  );
}
