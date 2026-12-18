import { getServerSession } from "next-auth";
import Link from "next/link";

import { authOptions } from "@/lib/auth";
import { SignOutButton } from "./SignOutButton";

export async function SiteHeader() {
  const session = await getServerSession(authOptions);
  return (
    <header className="site-header">
      <Link href="/" className="brand">
        ATLAS Games
      </Link>
      <nav>
        {session?.user.role === "ADMIN" && <Link href="/admin">Admin</Link>}
        {session ? (
          <>
            <Link href="/account">Account</Link>
            <SignOutButton />
          </>
        ) : (
          <>
            <Link href="/login">Sign in</Link>
            <Link href="/signup" className="cta">
              Sign up free
            </Link>
          </>
        )}
      </nav>
    </header>
  );
}
