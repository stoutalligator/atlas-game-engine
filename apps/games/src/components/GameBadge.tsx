import { GameIcon, type GameId } from "@stoutalligator/engine/catalog";
import Image from "next/image";

import { gameArt } from "@/lib/siteArt";

/** A game's picture for a round badge, or its engine icon when it has none. `first`: it's at the top of the page. */
export function GameBadge({ game, first = false }: { game: GameId; first?: boolean }) {
  const art = gameArt(game);
  return art ? (
    <Image src={art.src} alt="" fill sizes="80px" loading={first ? "eager" : "lazy"} />
  ) : (
    <GameIcon game={game} />
  );
}
