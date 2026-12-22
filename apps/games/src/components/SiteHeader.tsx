import { getServerSession } from "next-auth";
import Image from "next/image";
import Link from "next/link";

import { authOptions } from "@/lib/auth";
import { avatarHex, initials } from "@/lib/avatar";
import { gamesDb } from "@/lib/db";
import { AccountMenu, MainNav, MobileMenu } from "./SiteNav";

/** The signed-in player's initials and colour for the profile button. The header never fails over it. */
async function badgeOf(userId: string, fallback: string) {
  let row: { name: string | null; color: string | null } | undefined;
  try {
    [row] = await gamesDb.$queryRaw<{ name: string | null; color: string | null }[]>`
      SELECT "name", "avatarColor" AS "color" FROM public."User" WHERE "id" = ${userId} LIMIT 1`;
  } catch (err) {
    console.error("[header] profile lookup failed", err);
  }
  return {
    initials: initials(row?.name || fallback),
    color: avatarHex(row?.color, userId),
  };
}

/** The site header: brand at left, sections and account at right (one menu on phones). */
export async function SiteHeader() {
  const session = await getServerSession(authOptions);
  const account = session
    ? { signedIn: true, admin: session.user.role === "ADMIN" }
    : { signedIn: false, admin: false };
  const badge = session
    ? await badgeOf(session.user.id, session.user.name || session.user.email || "Player")
    : null;
  return (
    <header className="g-header">
      <div className="g-header-inner">
        <Link href="/" className="g-brand" aria-label="ATLAS Games home">
          <Image
            src="/brand/helm-logo.png"
            alt=""
            width={40}
            height={40}
            priority
            className="g-brand-mark"
          />
          <span className="g-brand-word">ATLAS Games</span>
        </Link>
        <MainNav />
        <AccountMenu {...account} badge={badge} />
        <MobileMenu {...account} />
      </div>
    </header>
  );
}

/** A quiet footer: brand, legal links and the study site. */
export function SiteFooter() {
  return (
    <footer className="g-footer">
      <div className="g-footer-inner">
        <Link href="/" className="g-brand g-brand-small" aria-label="ATLAS Games home">
          <Image
            src="/brand/helm-logo.png"
            alt=""
            width={24}
            height={24}
            className="g-brand-mark"
          />
          <span className="g-brand-word">ATLAS Games</span>
        </Link>
        <nav aria-label="Footer" className="g-footer-links">
          <Link href="/premium">Games Pass</Link>
          <a href="https://study-atlas.com/terms">Terms</a>
          <a href="https://study-atlas.com/privacy">Privacy</a>
          <a href="https://study-atlas.com">ATLAS study site</a>
        </nav>
      </div>
    </footer>
  );
}
