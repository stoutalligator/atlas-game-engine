"use client";

import { signOut } from "next-auth/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useState } from "react";

import { CloseIcon, MenuIcon, UserIcon } from "./Icons";

const SECTIONS = [
  { href: "/", label: "Daily Games" },
  { href: "/packs", label: "Packs" },
  { href: "/how-to-play", label: "How to Play" },
] as const;

function isActive(path: string, href: string) {
  if (href === "/") return path === "/" || path.startsWith("/play");
  return path === href || path.startsWith(`${href}/`);
}

/** The three sections, shown in the header on wide screens. */
export function MainNav() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="g-nav">
      {SECTIONS.map((s) => (
        <Link
          key={s.href}
          href={s.href}
          className="g-nav-link"
          aria-current={isActive(path, s.href) ? "page" : undefined}
        >
          {s.label}
        </Link>
      ))}
    </nav>
  );
}

function AccountLinks({ signedIn, admin }: { signedIn: boolean; admin: boolean }) {
  if (!signedIn)
    return (
      <>
        <Link href="/login" className="g-btn g-btn-ghost">
          Sign in
        </Link>
        <Link href="/signup" className="g-btn g-btn-primary">
          Sign up
        </Link>
      </>
    );
  return (
    <>
      {admin && (
        <Link href="/admin" className="g-btn g-btn-ghost">
          Admin
        </Link>
      )}
      <Link href="/account" className="g-btn g-btn-ghost">
        <UserIcon /> Profile
      </Link>
      <button
        type="button"
        className="g-btn g-btn-ghost"
        onClick={() => signOut({ callbackUrl: "/" })}
      >
        Sign out
      </button>
    </>
  );
}

/** Account actions on wide screens; on phones, a menu button that opens the sections and account actions. */
export function MobileMenu({ signedIn, admin }: { signedIn: boolean; admin: boolean }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const panelId = useId();
  // A link was followed: close the menu.
  // biome-ignore lint/correctness/useExhaustiveDependencies: closes on every route change
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <div className="g-account">
        <AccountLinks signedIn={signedIn} admin={admin} />
      </div>
      <button
        type="button"
        className="g-menu-button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? <CloseIcon /> : <MenuIcon />}
      </button>
      <div id={panelId} className="g-menu-panel" hidden={!open}>
        <nav aria-label="Menu">
          {SECTIONS.map((s) => (
            <Link
              key={s.href}
              href={s.href}
              className="g-menu-link"
              aria-current={isActive(path, s.href) ? "page" : undefined}
            >
              {s.label}
            </Link>
          ))}
        </nav>
        <div className="g-menu-account">
          <AccountLinks signedIn={signedIn} admin={admin} />
        </div>
      </div>
    </>
  );
}
