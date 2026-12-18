/**
 * The session the games site shares with ATLAS (docs/shared-auth.md). The games site keeps its own
 * copy of these values, and they must equal ATLAS's `src/lib/authCookies.ts` and `authOptions`.
 * The test next to this file proves a token made the way ATLAS makes it reads here.
 *
 * Not exported from the package: the games site app copies it until that app lives in this repo.
 */

/** The cookie both sites read and write. Its own name, so an old host-only next-auth cookie is ignored. */
export const SHARED_SESSION_COOKIE = "__Secure-atlas.session-token";

/** ATLAS's `session.maxAge`: 90 days, in seconds. */
export const SESSION_MAX_AGE_SECONDS = 90 * 24 * 60 * 60;

export type SharedRole = "USER" | "PROFESSOR" | "ADMIN";

/** What a session token carries: `sub` is the `User.id`. The role is re-read from the database on each read. */
export interface SharedSessionClaims {
  sub: string;
  email: string;
  role: SharedRole;
}

/** The NextAuth `cookies` option. Domain only in production (`AUTH_COOKIE_DOMAIN=.study-atlas.com`). */
export function sharedSessionCookies(domain: string | undefined) {
  const d = domain?.trim();
  if (!d) return undefined;
  return {
    sessionToken: {
      name: SHARED_SESSION_COOKIE,
      options: { httpOnly: true, sameSite: "lax" as const, path: "/", secure: true, domain: d },
    },
  };
}
