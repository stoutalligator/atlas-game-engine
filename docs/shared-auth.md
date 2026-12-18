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
| Cookie | NextAuth's default name (`next-auth.session-token`, `__Secure-next-auth.session-token` over HTTPS). To be shared it must be set with `domain: ".study-atlas.com"` in both sites' `cookies` option. **ATLAS does not set this yet**; it must before the games site goes live. |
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

1. Add `cookies.sessionToken` with `domain: ".study-atlas.com"` (and the matching `__Secure-` name and
   `secure: true` in production) to ATLAS's `authOptions`, and test it on a staging subdomain first. Users
   signed in with the old host-only cookie stay signed in; they get the shared one on their next sign-in.
2. Confirm both sites use the same `NEXTAUTH_SECRET` per environment.
3. Add a test in the engine repo that decodes a session token made with ATLAS's configuration.
