# packages/db — Neon Postgres access

Database: **Neon** (Lakebase Postgres), project linked by `neon init` (`.neon`, git-ignored).
Connection strings live only in `.env.local` (git-ignored), written by `neon deploy` / `neon env pull`.

| Variable | Use |
|---|---|
| `DATABASE_URL` | pooled (`-pooler`) — app queries, serverless, GitHub Actions jobs |
| `DATABASE_URL_UNPOOLED` | direct — schema migrations, `pg_dump`, `LISTEN/NOTIFY` |

Driver: `node-postgres` (`pg`) — works on Vercel (Fluid compute), Neon Functions, and Cloudflare (via Hyperdrive).

```bash
npm run db:check     # connectivity + PostGIS availability; prints no secrets
```

## Login roles

`rifs_ingest`, `rifs_api` and `rifs_admin` are NOLOGIN group roles. Create login roles for apps and people
in SQL, for example `create role <name> login password '...' in role rifs_api;` (or `rifs_ingest` /
`rifs_admin`). Do not create them through the Neon Console, CLI or API: roles created there are made
members of `neon_superuser` (per Neon docs; verify before Phase C), which bypasses these grants and RLS.

### Forecast writer (`rifs_forecast`, revision 0006)

`rifs_forecast` is a NOLOGIN group role created by revision 0006. It may write `fc.*` and read
`api.reservoir_daily`, nothing more. The planned login role is `rifs_forecast_worker in role rifs_forecast`;
the user creates it in SQL with their own password (`create role rifs_forecast_worker login password '<your password>' in role rifs_forecast;`).
Its connection string goes only into the GitHub Actions secret `FORECAST_DATABASE_URL`. Neither exists yet,
and 0006 is not applied anywhere.

## Migrations (Alembic, raw SQL, forward-only)

Revisions live in `migrations/versions/NNNN_*.py`; each runs a pinned `migrations/sql/NNNN_*.sql`
(SHA-256 in the revision, one transaction per revision, advisory lock). No downgrades: rollback means
restoring a Neon branch. Migrations read `DATABASE_URL_UNPOOLED` from `.env.local`; the URL is never printed.

Workflow, always branch first:

1. **Branch:** create a throwaway Neon branch from `production` and export its direct URL as
   `TEST_DATABASE_URL` in your shell (never write it to a file or log).
2. **Migrate and test:** `python packages/db/tests/test_schema.py` applies `alembic upgrade head -x test=1`
   to the branch and checks roles, views, append-only behaviour and failed-revision atomicity
   (without `TEST_DATABASE_URL` every test skips). `python packages/db/tests/test_migrations.py` needs no database.
3. **Review SQL:** `npm run db:migrate:sql` prints the SQL of all revisions without connecting.
4. **Production:** `npm run db:migrate`, then `npm run db:check`. Delete the test branch.

A new change is a new revision (never edit an applied `.sql`): write `sql/NNNN_name.sql`, pin its hash with
`sqlfile.sha256`, add `versions/NNNN_name.py` with `down_revision` set to the previous id.
