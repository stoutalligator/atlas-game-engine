# Shared login with the games site

ATLAS (`www.study-atlas.com`) and the games site (`games.study-atlas.com`, in the
`atlas-game-engine` repo) share one `User` table and one login. Each repo keeps **its own copy** of
the auth setup: nothing is shared as a package, and ATLAS takes no new dependency for it. The copies
only work together while they agree on everything below. This file is mirrored in the engine repo as
`docs/shared-auth.md`; change both together.

## What must match

| Requirement | ATLAS today (`src/lib/auth.ts`) |
|---|---|
| Library | NextAuth v4, `session.strategy: "jwt"` |
| Secret | `NEXTAUTH_SECRET`: the same value in both projects, per environment (develop, staging, production) |
| Session length | `maxAge` 90 days |
| Cookie | **Production only**: set `AUTH_COOKIE_DOMAIN=.study-atlas.com`. ATLAS then names the session cookie `__Secure-atlas.session-token` (`src/lib/authCookies.ts`: httpOnly, secure, `sameSite: lax`, `path: /`, that domain). The games site must use the identical name and attributes. With the variable unset (develop, staging, local) NextAuth keeps its host-only default, so the dev and staging sites never share a cookie with each other or with production. The new name is deliberate: an old host-only `next-auth` cookie in a browser is ignored (people sign in once more) instead of shadowing the shared one and surviving sign-out. |
| Token claims | `sub` (the `User.id`), `email`, `role` (`USER`, `PROFESSOR` or `ADMIN`) |
| Role freshness | The `jwt` callback re-reads `role` and `email` from the database on every session read, so a demoted admin loses access at once. The games site must do the same. |
| Providers | Email and password (`CredentialsProvider`). The same list on both sites, or a user could sign in on one and not the other. |
| Password hashing | `bcryptjs`, compared against `User.passwordHash`. A different hash on one site breaks login there. |
| Adapter | `@next-auth/prisma-adapter` on the `public` schema's `User`, `Account` and `VerificationToken` tables |
| Sign-in page | Each site has its own `/login`. Sign-out on one clears the shared cookie, so it signs out of both. |

## Rules for the games site

- It reads and writes the same `public."User"` row. It must not add columns the study site would then
  have to know about; game-only user data goes in the `games` schema.
- A user created on the games site is a normal ATLAS user (role `USER`, no passes, no study data).
- Games-site-only users must be able to create an account without an ATLAS profile.
- Changing a password hash, the secret, the cookie name or domain, or the role claim on one site is a
  change to both. Test the login on both after any deployment that touches it.

## Before the games site goes live

1. In the production Vercel project set `AUTH_COOKIE_DOMAIN=.study-atlas.com` (the code is in ATLAS already). After that deploy everyone signs in once more. Leave it unset on develop and staging.
2. Confirm both sites use the same `NEXTAUTH_SECRET` per environment.
3. ~~Add a test in the engine repo that decodes a session token made with ATLAS's configuration.~~ Done: `packages/engine/src/auth/sharedSession.test.ts` (it also holds the cookie name and attributes the games site copies, `sharedSession.ts`).
