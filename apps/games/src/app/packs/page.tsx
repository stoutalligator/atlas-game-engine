import { getLatestPack, listPacks } from "@stoutalligator/engine/catalog";
import { getGameInfo } from "@stoutalligator/engine/catalog";
import type { Metadata } from "next";
import Link from "next/link";

import { ArrowIcon, LockIcon } from "@/components/Icons";
import { PackCover } from "@/components/PackCover";
import { isAdmin, isPremium } from "@/lib/games";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Packs | ATLAS Games" };

/** Every live pack, newest first. The current one is free; earlier ones open with the Games Pass. Admins also see unreleased ones. */
export default async function PacksPage() {
  const [premium, admin] = await Promise.all([isPremium(), isAdmin()]);
  const latest = getLatestPack();
  const packs = [...listPacks({ includeDraft: admin })].reverse();
  return (
    <>
      <header className="g-page-head">
        <h1 className="g-page-title">Packs</h1>
        <p className="g-page-lede">
          Games arrive in packs, each a set of daily puzzles. Everyone plays the current pack free.
          {premium
            ? " Your Games Pass opens every pack."
            : " Earlier packs open with the Games Pass."}
        </p>
      </header>
      <ul className="g-pack-list">
        {packs.map((p) => {
          const current = p.id === latest.id;
          const draft = p.status === "draft";
          const open = current || premium || draft;
          return (
            <li key={p.id}>
              <Link href={`/packs/${p.id}`} className="g-pack-row">
                <PackCover pack={p} size="sm" />
                <div className="g-pack-row-body">
                  <div className="g-eyebrow">
                    {draft
                      ? "Unreleased · admins only"
                      : current
                        ? "Current release"
                        : open
                          ? "Earlier pack"
                          : "Earlier pack · Games Pass"}
                  </div>
                  <h2 className="g-feature-title">{p.title}</h2>
                  <p>{p.tagline}</p>
                  <p className="g-pack-row-games">
                    {p.games.map((g) => getGameInfo(g).title).join(" · ")}
                  </p>
                </div>
                <span className="g-pack-row-go" aria-hidden="true">
                  {!open && <LockIcon />}
                  <ArrowIcon />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
