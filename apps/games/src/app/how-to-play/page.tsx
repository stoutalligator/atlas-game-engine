import { getLatestPack } from "@stoutalligator/engine/catalog";
import type { Metadata } from "next";
import Link from "next/link";

import { GameBadge } from "@/components/GameBadge";
import { ClockIcon } from "@/components/Icons";
import { gamesOf } from "@/lib/games";
import { gameAccent } from "@/lib/siteArt";

export const metadata: Metadata = { title: "How to play | ATLAS Games" };

/** The daily format in a few lines, then each of today's games' rules (from the engine catalog). */
export default function HowToPlayPage() {
  const pack = getLatestPack();
  const games = gamesOf(pack);
  return (
    <>
      <header className="g-page-head">
        <h1 className="g-page-title">How to play</h1>
        <p className="g-page-lede">
          Every day each game in {pack.title} gets a fresh puzzle. Everyone gets the same one, and
          it changes at midnight where you are.
        </p>
      </header>

      <section className="g-steps" aria-label="The daily format">
        <div className="g-step">
          <span className="g-step-num">1</span>
          <h2 className="g-step-title">Play today&apos;s puzzles</h2>
          <p>No account needed. Your progress and streaks stay in this browser.</p>
        </div>
        <div className="g-step">
          <span className="g-step-num">2</span>
          <h2 className="g-step-title">Make a free account</h2>
          <p>
            Put your name on the leaderboards and keep your progress on every device. The same
            account works on the ATLAS study site.
          </p>
        </div>
        <div className="g-step">
          <span className="g-step-num">3</span>
          <h2 className="g-step-title">Go further with the Games Pass</h2>
          <p>
            Open earlier packs and replay past days. Replays are just for fun: they never count on
            leaderboards or streaks. <Link href="/premium">About the pass</Link>
          </p>
        </div>
      </section>

      <section aria-label="The games" className="g-section g-rules">
        {games.map((g) => (
          <article
            key={g.id}
            id={g.id}
            className="g-rule-card"
            style={{ "--accent": gameAccent(g.id) } as React.CSSProperties}
          >
            <header className="g-rule-head">
              <span className="g-rule-icon">
                <GameBadge game={g.id} />
              </span>
              <div>
                <h2 className="g-card-title">{g.title}</h2>
                <p className="g-card-desc">{g.tagline}</p>
              </div>
              <span className="g-card-time">
                <ClockIcon />
                {g.minutes}
              </span>
            </header>
            <ul className="g-rule-list">
              {g.howToPlay.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <Link href={`/play/${g.id}`} className="g-btn g-btn-primary g-btn-small">
              Play today&apos;s {g.title}
            </Link>
          </article>
        ))}
      </section>
    </>
  );
}
