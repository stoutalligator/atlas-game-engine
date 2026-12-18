# apps/games: the ATLAS Games site

Next.js app for `games.study-atlas.com`. It plays the latest live pack's games, with or without an account.

- **Guests** play the self-contained games (Putty, Risk Pool, Word Web) with the engine's browser storage.
  Doodle and Outlier are scored on the server and need an account for now.
- **Accounts** are normal ATLAS `User` rows (`public."User"`), so one login works on both sites
  (`docs/shared-auth.md`). Sign-up sends no email. Sign-in is rate limited in the shared `RateLimit` table.
- **Data** goes through the engine's `/db` entry (`games` schema). Raw SQL against the study site's tables
  must say `public.`.
- Leaderboards are global only. Replays never count (none exist yet; premium play is Stage D).

## Run it

```
cp .env.example .env.local   # fill in a develop or staging DATABASE_URL and its NEXTAUTH_SECRET
pnpm --filter @stoutalligator/engine build
pnpm --filter games dev      # http://localhost:3100 (set NEXTAUTH_URL to match)
```

Vercel: Root Directory `apps/games`, "include source files outside root", build command `pnpm build`
(builds the engine first), env vars per environment as in `.env.example`, `GH_TOKEN` at build.
