import type { GamePack } from "@stoutalligator/engine/catalog";
import { GameIcon } from "@stoutalligator/engine/catalog";
import Image from "next/image";

import { packCover } from "@/lib/siteArt";

const SIZES = { sm: "88px", md: "136px", hero: "(max-width: 700px) 130px, 270px" };

/** A pack's cover art, or its games' icons on a plain card when it has none. */
export function PackCover({
  pack,
  size = "md",
  priority = false,
}: { pack: GamePack; size?: keyof typeof SIZES; priority?: boolean }) {
  const cover = packCover(pack.id);
  return (
    <div className={`g-pack-cover g-pack-cover-${size}`} data-art={cover ? "" : undefined}>
      {cover ? (
        <Image src={cover.src} alt={cover.alt} fill sizes={SIZES[size]} priority={priority} />
      ) : (
        <div className="g-pack-cover-blank">
          <span className="g-pack-cover-name">{pack.title}</span>
          <span className="g-pack-cover-icons">
            {pack.games.map((g) => (
              <GameIcon key={g} game={g} />
            ))}
          </span>
        </div>
      )}
    </div>
  );
}
