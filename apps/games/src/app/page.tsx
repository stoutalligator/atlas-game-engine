import { getLatestPack } from "@stoutalligator/engine/catalog";
import Image from "next/image";

import { DailyProgress } from "@/components/DailyProgress";
import { GameCard } from "@/components/GameCard";
import { HomeFeatures } from "@/components/HomeFeatures";
import { gamesOf, isPremium } from "@/lib/games";
import { HERO_ART, cardSpans, gameAccent } from "@/lib/siteArt";

export const dynamic = "force-dynamic";

const COUNT_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight"];

/** Today's games: the latest live pack, one puzzle per game per day, for everyone. */
export default async function HomePage() {
  const pack = getLatestPack();
  const games = gamesOf(pack);
  const premium = await isPremium();
  const spans = cardSpans(games.length);
  // "Five daily games: golf, doodles, …" → "golf, doodles, …", for the hero line.
  const themes = pack.tagline.includes(":")
    ? pack.tagline.split(":")[1].trim().replace(/\.$/, "")
    : null;

  return (
    <>
      <section className="g-hero">
        <div className="g-hero-art" aria-hidden="true">
          <Image
            src={HERO_ART.src}
            alt={HERO_ART.alt}
            fill
            priority
            sizes="(max-width: 640px) 100vw, 60vw"
          />
        </div>
        <div className="g-hero-copy">
          <h1 className="g-hero-title">
            A fresh set of games.
            <br />
            Every day.
          </h1>
          <p className="g-hero-lede">
            {COUNT_WORDS[games.length] ?? games.length} daily puzzles{themes ? ` (${themes})` : ""}.
            A new challenge for each game, every day. Play free, no account needed.
          </p>
        </div>
      </section>

      <DailyProgress
        games={games.map((g) => ({ id: g.id, title: g.title, accent: gameAccent(g.id) }))}
      />

      <section aria-labelledby="today-heading" className="g-section">
        <h2 id="today-heading" className="g-sr">
          Today&apos;s games
        </h2>
        <div className="g-grid">
          {games.map((g, i) => (
            <GameCard key={g.id} game={g} span={spans[i]} />
          ))}
        </div>
      </section>

      <HomeFeatures pack={pack} premium={premium} />
    </>
  );
}
