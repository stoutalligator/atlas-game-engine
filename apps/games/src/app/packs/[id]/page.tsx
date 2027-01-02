import { getLatestPack, getPack } from "@stoutalligator/engine/catalog";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { type CardMode, GameCard } from "@/components/GameCard";
import { ArrowIcon } from "@/components/Icons";
import { PackCover } from "@/components/PackCover";
import { gamesOf, isAdmin, isPremium } from "@/lib/games";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const pack = getPack((await params).id);
  return pack ? { title: `${pack.title} | ATLAS Games`, description: pack.tagline } : {};
}

/** A pack and its games. The current pack plays free; an earlier one plays with the Games Pass. */
export default async function PackPage({ params }: { params: Promise<{ id: string }> }) {
  const [premium, admin] = await Promise.all([isPremium(), isAdmin()]);
  const pack = getPack((await params).id, { includeDraft: admin });
  if (!pack) notFound();
  const draft = pack.status === "draft";
  const current = pack.id === getLatestPack().id;
  const mode: CardMode = current ? "today" : premium || draft ? "open" : "locked";
  const games = gamesOf(pack);

  return (
    <>
      <p className="g-crumbs">
        <Link href="/packs">Packs</Link>
      </p>
      <header className="g-pack-head">
        <PackCover pack={pack} />
        <div>
          <div className="g-eyebrow">
            {draft ? "Unreleased · admins only" : current ? "Current release" : "Earlier pack"}
          </div>
          <h1 className="g-page-title">{pack.title}</h1>
          <p className="g-page-lede">
            {pack.tagline} {games.length} {games.length === 1 ? "game" : "games"}, a new puzzle for
            each every day.
          </p>
        </div>
      </header>
      {!current && !draft && !premium && (
        <div className="notice g-notice-row">
          <span>
            Earlier packs open with the Games Pass. Active ATLAS exam and course passes include it.
          </span>
          <Link href="/premium" className="g-btn g-btn-primary">
            Learn about the pass <ArrowIcon />
          </Link>
        </div>
      )}
      <div className="g-grid g-section" data-count={games.length}>
        {games.map((g) => (
          <GameCard key={g.id} game={g} mode={mode} lineup={games.map((x) => x.id)} />
        ))}
      </div>
    </>
  );
}
