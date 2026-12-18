import type { GamePack } from "@stoutalligator/engine/catalog";
import { GameIcon } from "@stoutalligator/engine/catalog";
import Image from "next/image";
import Link from "next/link";

import { packCover } from "@/lib/siteArt";
import { ArrowIcon } from "./Icons";

/** A pack's cover art, or its games' icons on a plain card when it has none. */
export function PackCover({ pack, size = "md" }: { pack: GamePack; size?: "sm" | "md" }) {
  const cover = packCover(pack.id);
  return (
    <div className={`g-pack-cover g-pack-cover-${size}`}>
      {cover ? (
        <Image src={cover.src} alt={cover.alt} fill sizes="160px" />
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

/** The current pack and the Games Pass, side by side under today's games (stacked on phones). */
export function HomeFeatures({ pack, premium }: { pack: GamePack; premium: boolean }) {
  return (
    <section className="g-features" aria-label="Packs and the Games Pass">
      <div className="g-feature">
        <PackCover pack={pack} />
        <div className="g-feature-body">
          <div className="g-eyebrow">Current release</div>
          <h2 className="g-feature-title">{pack.title}</h2>
          <p>{pack.tagline} A fresh set of quick puzzles every day.</p>
          <Link href={`/packs/${pack.id}`} className="g-btn g-btn-outline">
            Explore pack <ArrowIcon />
          </Link>
        </div>
      </div>
      <div className="g-feature-divider" aria-hidden="true" />
      <div className="g-feature">
        <div className="g-pass-art">
          <Image src="/art/pass.png" alt="" width={78} height={74} />
        </div>
        <div className="g-feature-body">
          <h2 className="g-feature-title">Games Pass</h2>
          {premium ? (
            <>
              <p>You have the Games Pass: open earlier packs and replay past days.</p>
              <Link href="/packs" className="g-btn g-btn-primary">
                Browse packs <ArrowIcon />
              </Link>
            </>
          ) : (
            <>
              <p>
                Play earlier packs and past days, with more to come. Active ATLAS exam and course
                passes include it.
              </p>
              <Link href="/premium" className="g-btn g-btn-primary">
                Learn about the pass <ArrowIcon />
              </Link>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
