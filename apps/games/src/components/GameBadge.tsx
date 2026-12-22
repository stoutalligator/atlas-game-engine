import { GameIcon, type GameId } from "@stoutalligator/engine/catalog";
import Image from "next/image";

import { gameArt } from "@/lib/siteArt";

/** A game's picture for a round badge, or its engine icon when it has none. */
export function GameBadge({ game }: { game: GameId }) {
  const art = gameArt(game);
  return art ? <Image src={art.src} alt="" fill sizes="80px" /> : <GameIcon game={game} />;
}
