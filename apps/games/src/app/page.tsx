import { getLatestPack } from "@stoutalligator/engine/catalog";
import Link from "next/link";

import { DailyProgress } from "@/components/DailyProgress";
import { EventTile } from "@/components/EventTile";
import { GameCard } from "@/components/GameCard";
import { ArrowIcon, LayersIcon } from "@/components/Icons";
import { PackCover } from "@/components/PackCover";
import { PlayTodayButton } from "@/components/PlayTodayButton";
import { EVENTS, eventState } from "@/lib/events";
import { gamesOf } from "@/lib/games";

const COUNT_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight"];

export const dynamic = "force-dynamic";

/** Today's games: the latest live pack, one puzzle per game per day, for everyone. */
export default function HomePage() {
  const pack = getLatestPack();
  const games = gamesOf(pack);
  const lineup = games.map((g) => g.id);
  const events = EVENTS.filter((e) => eventState(e) !== "ended");

  return (
    <>
      <section className="g-hero" aria-labelledby="pack-heading">
        <div className="g-hero-inner">
          <div className="g-hero-copy">
            <div className="g-eyebrow g-eyebrow-accent">Current release</div>
            <h1 id="pack-heading" className="g-hero-title">
              {pack.title}
            </h1>
            <p className="g-hero-lede">
              {COUNT_WORDS[games.length] ?? games.length} games. New puzzles daily.
            </p>
          </div>
          <div className="g-hero-pack">
            <PackCover pack={pack} size="hero" priority />
          </div>
          <div className="g-hero-actions">
            <PlayTodayButton games={lineup} />
            <Link href="/packs" className="g-btn g-btn-outline">
              Browse packs
            </Link>
          </div>
        </div>
      </section>

      <section id="today" aria-labelledby="today-heading" className="g-today">
        <div className="g-today-head">
          <h2 id="today-heading" className="g-today-title">
            Today’s puzzles
          </h2>
          <span className="g-today-pack">Inside {pack.title}</span>
          <DailyProgress games={games.map((g) => ({ id: g.id, title: g.title }))} />
        </div>
        <div className="g-grid" data-count={games.length}>
          {games.map((g) => (
            <GameCard key={g.id} game={g} lineup={lineup} />
          ))}
        </div>
      </section>

      {events.length > 0 && (
        <section className="g-section" aria-labelledby="events-heading">
          <h2 id="events-heading" className="g-today-title">
            Events
          </h2>
          {events.map((e) => (
            <EventTile key={e.id} event={e} />
          ))}
        </section>
      )}

      <div className="g-archive">
        <Link href="/packs" className="g-btn g-btn-outline">
          <LayersIcon /> Pack archive <ArrowIcon />
        </Link>
      </div>
    </>
  );
}
