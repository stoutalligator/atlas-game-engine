# Promotion: develop, staging, production

The engine repo owns the `games` schema in the same Neon database as the study site, so it has its own
three environments and its own way of moving changes forward. The study site's flow
(`docs/RELEASING.md` in that repo) is untouched; the two never write to each other's schema.

| Branch | Database | What a push does |
|---|---|---|
| `develop` | develop | migrates the `games` schema |
| `staging` | staging | migrates, then copies develop's content in |
| `main` | production | migrates, then copies staging's content in |

Pull requests go `develop` → `staging` → `main`, as on the study site. Content is made on develop (the
pipelines write drafts there, admins review, the schedule is planned) and travels forward by merging.

## Two kinds of change

**Schema** (`packages/engine/prisma/migrations`) is applied by `prisma migrate deploy` over Neon's direct
connection with `?schema=games`, so Prisma's history lives in `games._prisma_migrations` and never touches
the study site's `public._prisma_migrations`. Every migration is written to be safe in any order and to
run twice; none drops data.

**Content** (the rows) is copied by `pnpm --filter @stoutalligator/engine promote -- <from> <to>`:

- It compares only the content tables (`CONTENT_TABLES` in `scripts/lib/promote.ts`): Putty holes and
  admins' hole reports, Box Plot and Doodle sources and variants, Outlier banks, entities, questions and
  answers, Word Web days and evergreens, and the schedules.
- Player and account data (`PLAYER_TABLES`: plays, saves, Doodle submissions, Outlier guesses, Seafarer
  voyages, settings, Games Passes and purchases) is never read or written. The study site's `public`
  tables (users included) are outside the `games` schema and never touched.
- A test (`scripts/lib/promote.test.ts`) reads `prisma/schema.prisma` and fails if any table is in
  neither list, or in both. A new table must be classified before CI passes.
- Rows match by primary key. The target ends up with the source's rows: new inserted, changed updated,
  missing deleted.
- A dry run (the default) writes the SQL to `content-releases/` and changes nothing. `--apply` runs it as
  one transaction that refuses to start if any row it updates or deletes changed after the file was made.
  Applying to production also needs `--confirm-production`.
- **Each database owns the days that are already playable.** Schedule rows dated today, tomorrow or
  earlier are never inserted, changed or deleted, so a day someone has played can't change under them.
- **Rows still in use are kept.** A hole on a played day, or a question with guesses, would block the
  delete (and the whole promotion), so it stays and the run says so.
- Both databases must be on the same `games` migrations to apply. A dry run may compare against a target
  that is only behind (a preview before a release); it leaves out tables whose columns the pending
  migrations change.

## What the workflows do

- `ci.yml`: lint, typecheck, test, build on every branch. On a push to `develop`, `staging` or `main` it
  then runs `migrate`, and on `staging` and `main`, `promote`. Each uses a GitHub environment (`develop`,
  `staging`, `production`); add required reviewers to `production` to hold the last step for approval.
- `promote-preview.yml`: on a pull request into `staging` or `main`, comments with what merging will
  promote.
- `pipelines.yml`: daily Putty, Box Plot and Doodle pipelines against develop. Alerts are printed as
  workflow warnings; sending email stays the host's job. Putty holes need no review: the pipeline approves
  and schedules the fairest one its bot can play in about par. Box Plot and Doodle drafts wait for an admin.
- `wordweb-queue.yml`: Mondays, fills Word Web's six-week queue in develop's `games.WordWebDay`. Like
  other content, it reaches staging and production by promotion.

## Secrets and the switch

Repository secrets: `DATABASE_URL_DEVELOP`, `DATABASE_URL_STAGING`, `DATABASE_URL_PROD` (the pooled app
URLs are fine; the workflows swap in the direct host for migrations and promotion).

**Every database workflow is off unless the repository variable `GAMES_DB_AUTOMATION` is `on`.** It has
been `on` since 2026-12-18. The `production` environment requires an approval from the repo owner, so a push
to `main` waits at the migrate step until someone approves it in the Actions tab. Set the variable to
anything else to pause every database workflow at once.

History: during the split it was kept off until the study site's matching release was ready: the first `games` migration on an environment moves the
games' tables out of `public`, which the previous study-site release still reads. Turn it on per release,
develop first, as that environment's study-site release goes out. (Develop's database already has Putty in
`games`, from the Stage 0 prototype.)

## First run on each environment

1. The study-site release that no longer touches the moved tables is deployed there, or about to be.
2. Turn `GAMES_DB_AUTOMATION` on and push (or re-run `ci.yml`): `migrate` moves the tables, keeping every
   row, and creates what is missing.
3. On staging and production, `promote` then copies content from the environment below. The first copy is
   large (Outlier's banks have tens of thousands of rows) but runs in batches.

Rollback for a table move is `ALTER TABLE "games"."X" SET SCHEMA "public"` for each moved table. Take a
Neon branch or backup first, as with any migration.
