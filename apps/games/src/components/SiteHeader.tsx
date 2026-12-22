import { getServerSession } from "next-auth";
import Image from "next/image";
import Link from "next/link";

import { authOptions } from "@/lib/auth";
import { AccountMenu, MainNav, MobileMenu } from "./SiteNav";

/** The site header: brand at left, sections and account at right (one menu on phones). */
export async function SiteHeader() {
  const session = await getServerSession(authOptions);
  const account = session
    ? { signedIn: true, admin: session.user.role === "ADMIN" }
    : { signedIn: false, admin: false };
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
        <AccountMenu {...account} />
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
