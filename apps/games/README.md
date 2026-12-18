# apps/games: the ATLAS Games site

The Next.js app for `games.study-atlas.com`. Players play every game in the latest live pack with or
without an account. Games Premium opens earlier packs and past days. Admins review content at `/admin`.

The full guide covers how it works, where things are, its look, adding pages and deploying:
**[docs/games-site.md](../../docs/games-site.md)**.

## Run it

```bash
cp .env.example .env.local     # DEVELOP DATABASE_URL and its NEXTAUTH_SECRET; NEXTAUTH_URL=http://localhost:3100
pnpm --filter @stoutalligator/engine build
pnpm --filter games dev -p 3100
```
