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
Its connection string goes only into the GitHub Actions secret `FORECAST_DATABASE_URL`. Both exist and the forecast
runs daily.

`rifs_forecast` can read `fc.run`, insert into all `fc.*` tables, and update only `fc.run` rows whose status is
not `ok` (RLS `using (status <> 'ok')`): an ok run is final. It cannot read the child tables back.

### Rain, range and evaporation (revision 0009)

Go-live order. The Worker reads the 0009 views, so it must not be deployed before the migration. Steps 1 to 3 were done
on 2026-12-20; 4 and 5 are open.

1. Apply 0009 (test branch first, then production), then run `npm run db:check`.
2. Deploy the Worker.
3. Run the forecast workflow by hand inside its window. It writes the HRES forecast (fc-1.1), the lake evaporation of
   the last days and, when the ensemble is out, the range (ens-1.0). The 14:30 UTC run is there for the ensemble;
   the main forecast skips itself then.
4. Backfill evaporation once: `cd models && python -m koyna_model.evaporation --since 2017-01-02`
   (needs `FORECAST_DATABASE_URL`).
5. Deploy the website. Until steps 1 to 4 are done it says which parts are not available yet.

### Forecast live gate (Task 8 runbook)

1. **Deploy order.** Slice 1 must be live first: 0005 applied and the FFS ingest running, so that
   `api.reservoir_daily` has rows up to yesterday. Without them the first forecast run fails `no_cwc_level`.
   Then apply 0006 (test branch first, then production), create `rifs_forecast_worker`, set the secret.
2. **Run window.** `.github/workflows/forecast.yml` fires at 04:30, 08:30, 10:30, 12:30 and 14:30 UTC, often
   hours late; the Worker also starts it at 08:20, 11:20 and 12:20 UTC (`GITHUB_DISPATCH_TOKEN`). The runner always uses
   the 00 UTC run and asks for it by name when Open-Meteo already serves a newer one, so a late trigger or a manual
   dispatch works until about 06:00 UTC the next morning. After that the day is lost (`stale_model_run`, no
   `fc.run` row) and `/api/v1/forecast/latest` reports `stale: true` until the next good run.
3. **First run is a cold start.** It needs at least 180 contiguous complete archive days ending at the newest
   archive day (else `archive_short`).
4. **Scheduled workflows go dormant.** GitHub disables scheduled workflows in a public repository after 60 days
   without repository activity (likely between monsoons on a solo project). Watch for GitHub's warning email and
   re-enable the workflow in the Actions tab, or push a commit.
5. **Verify live** (skipped offline): `python packages/db/tests/test_schema.py` on the test branch, including
   `test_forecast_role_cannot_update_ok_runs`; then one dispatched run, then a second dispatch that must print
   `skipped`.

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
