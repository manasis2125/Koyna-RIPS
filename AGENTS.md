# AGENTS.md — Koyna RIFS operating brief

**Read this first, then `docs/PROJECT_CONTEXT.md`.** If a request conflicts with these files, stop and ask the user instead of guessing. Do not silently expand scope.

## Mission

Build **Koyna RIFS**, a public-interest, mass-conserving reservoir monitoring and forecasting platform for Koyna (Shivsagar) Dam, Maharashtra. It is an **academic project** and a **transparency tool for the public and journalists** covering Koyna as critical infrastructure. CWC FFS is the ground truth for what enters and leaves the reservoir. The public story is flood absorption: how much monsoon water the reservoir holds back and how releases are managed.

## Non-negotiable rules

1. **CWC FFS is truth.** Never invent, interpolate-and-present-as-observed, or fake hydrology data. Missing data stays missing.
2. **Label every number** as `measured` (CWC), `derived` (our water balance), or `forecast` (model). Never mix them on one axis without explicit labels.
3. **Mass balance must close.** A step that does not close fails the run; never clip or correct silently. Negative inflow is flagged, not hidden.
4. **Provenance on every public figure:** source code (`HHS`/`FIN`/`FOL`/`STR`/`MPS`), timestamp, QC flag, method/curve version.
5. **No cherry-picking.** Show all 19 sub-basins, all years, all flags. (The user asked to show only high-saturation basins; that is **pending approval** — do not implement hiding until confirmed.)
6. **Vercel hosts the frontend, plus one small CWC relay** (`apps/relay`, Mumbai; stores nothing, no database access). Heavy compute (ingestion, forecast, GIS) runs on Cloudflare Worker cron or GitHub Actions and writes to Neon Postgres (+ R2 for rasters/tiles).
7. **Public forecasts are not official warnings.** Always show the disclaimer and link to the authority.
8. **Security is server-side.** Roles enforced with Postgres RLS on Neon + Neon Auth sessions + Next.js middleware + server checks. Never rely on hidden UI. No public signup; CWC and Maharashtra WRD `gov.in` officials enter read only, everyone else is admin-invited.
9. **Never commit raw CWC data, secrets, or `clientIpAddress`.** `data/` is git-ignored except `data/reference/`.
10. **The public 3D map exists** (decision 2026-12-20): terrain, lake level, rain, what-if stream flooding (HAND). Do not tie HAND to a discharge or a forecast day until the 19-unit model gives stream heights. HEC-RAS is **dropped** (2026-12-11): the project models hydrology (GR4J) and reservoir hydraulics (level-pool routing); downstream inundation is out of scope.
11. **Solo academic project.** Prefer the smallest thing that works and is defensible. Ask before adding a major feature.
12. **Update memory.** When a decision is made or reversed, append to `docs/DECISIONS.md` and update the status in `docs/PROJECT_CONTEXT.md`.

## Current reality (do not contradict)

- Water-balance inflow is validated against CWC `FIN`: monsoon NSE **0.87 daily / 0.95 on 3-day means**.
- Mass-consistent reservoir curve exists (`data/reference/koyna_reservoir_curve.csv`).
- GR4J engine exists with strict mass-closure tests. **Lumped daily GR4J calibrated** on ECMWF IFS × rain multiplier m = 1.49 (`models/koyna_model/calibrate.py`): validation monsoons 2025–2026 KGE 0.76, NSE 0.79 (3-day 0.86) vs back-calculated inflow. Semi-distributed (19 units) and hourly not yet done.
- ECMWF IFS rain alone is too low (runoff ratio 1.09–1.48); the calibrated multiplier is the documented bias correction. IMD gridded rain (imdlib) has good timing (r 0.85) but only 22–42% of gauge volume on this orographic catchment; not used for volume.
- Forecast rain is bias-corrected per model and lead day (`models/koyna_model/forecast_bias.py`, factors in `data/model/forecast_rain_factors.json`): ECMWF IFS primary (k ≈ 1.5–1.8; since fc-1.1 the HRES 9 km factors 1.49–1.60, fitted on monsoon 2026 only), GFS secondary (k 2.5–3.6, weak NSE). Forecast backend built (Slice 2A: `models/koyna_model/forecast_*.py`, revision 0006, `/api/v1/forecast/latest` and `/skill`, `.github/workflows/forecast.yml`), **live**: it runs daily in GitHub Actions and writes to Neon (fc-1.1 since 2026-12-20). Level scenarios are what-if levels with all gates closed, never operator predictions. Forecast factors and band are in-sample and fitted on a shorter lead than the live one (optimistic; refit before monsoon 2027). Cron 04:30/08:30/10:30/12:30/14:30 UTC, often started hours late by GitHub, so the Worker's hourly job also starts it at 08:20/11:20/12:20 UTC (`apps/api/src/cron.ts`; live since 2026-12-31; needs a valid Worker secret `GITHUB_DISPATCH_TOKEN`); a run always uses the 00 UTC weather run and can succeed until ~06:00 UTC the next morning (manual dispatch included), but a late day has no ensemble range. Live-gate runbook: `packages/db/README.md` → "Forecast live gate".
- Alerts: `scripts/health-check.ts` (`.github/workflows/health.yml`) reads the public API and keeps one open issue with the label `alert` while the level is older than 50 h, the fetch stopped, a day has no forecast or range, or the API is down. The Worker starts it at 03:20/09:20/13:20/21:20 UTC; runbook `docs/operations/alerts.md`.
- Western powerhouse draw is not in `FOL`; CEA daily hydro-reservoir report (Sub-Report-6) gives Koyna cumulative generation and can be converted to a derived draw (~1.43 MU/MCM). Not yet ingested.
- Reservoir hydraulics hyd-1.0 (spillway rating, outlet capacity, powerhouse draw, level-pool routing) exists in TypeScript (authoritative) with a Python port held equal by a golden fixture; the spillway rating is **derived, design-based, unvalidated** (no gate-opening records), the powerhouse draw needs the CEA ingest, and the routing back-test is deferred.
- Slice 1 (live reservoir) is **live**. The Worker `koyna-rifs-edge` (https://koyna-rifs-edge.koyna-api.workers.dev) runs the FFS ingest (`packages/ingest`, insert-if-changed into `obs.reading`, run counts in `ops.ingest_run`) and the derived inflow wb-1.0 (`der.inflow`) every hour (cron `20 * * * *`, 10-day window). CWC does not answer Cloudflare, so it asks `apps/relay` on Vercel (Mumbai). `npm run backfill:ffs` is the local one-time backfill.
- Database: Neon production is at Alembic revision **0010** (0009 and 0010 applied 2026-12-20). The Hyperdrive ids in `wrangler.toml` are the real ones. Lake evaporation starts at 2026-12-11; the backfill to 2017 has not run.
- Admin part 1 (Google sign-in through Neon Auth, `/admin` and `/api/v1/admin` with roles system admin, admin, official; local demo `npm run dev:admin`) is **deployed 2026-12-22**: the Worker serves `/api/v1/admin` (HD_ADMIN = Hyperdrive `koyna-admin`, login `rifs_admin_api_worker`; every admin address answers 401 without a valid sign-in), and the Vercel project `koyna-rifs-admin` (`SITE_PART=admin`) serves https://koyna-rifs-admin.vercel.app, open without Vercel's login lock since 2026-12-22 (production address only; previews stay locked), so sign-in and the invite list are the only gate. Neon Auth: email/password off, Google on Neon's shared keys until our own OAuth client is added. Sign-in not yet checked end to end (`docs/ADMIN_SETUP.md` §2, §6).
- The public site (3D map, forecast, rain, rivers, lake, years) is **live** at https://koyna-rifs.vercel.app (Vercel project `koyna-rifs`, root `apps/web`, Mumbai, 2026-12-22). Open to everyone without login (production address only; previews stay locked); it answers 404 on every admin address, and its browser calls go only to its own origin (CSP `connect-src 'self'`), so the Worker's `CORS_ORIGIN` does not matter to it. Catchment v3 is 902.05 km²; the GR4J calibration still uses 895 km². WebSockets are **not built**. HEC-RAS is dropped.
- **v1.0.1 released 2026-12-28** (`CHANGELOG.md`; v1.0.0 was 2026-12-22). Code MIT, docs/diagrams/logo CC BY 4.0. The public site is installable; its service worker caches only static build files, icons and `/offline`, never data. Docs site (Zensical, `mkdocs.yml`) builds in `.github/workflows/docs.yml` for GitHub Pages at https://manasis2125.github.io/Koyna-RIPS/ (Pages must be enabled by the repo admin). Diagrams are Archify only (`docs/assets/diagrams/*.archify.json`). Open work: milestone `Monsoon 2027`. Next focus: GR4J inflow forecast, level-pool routing, forecast dashboard.

## Where things live

| Path | What |
|---|---|
| `apps/api` | Hono API on Cloudflare Worker — health, EAC, lookup, backcalc, `/api/v1` reservoir + status, hourly FFS cron |
| `apps/web` | Next.js frontend — public site and admin area (both live), one app deployed as two Vercel projects |
| `packages/hydrology` | EAC curves, water balance, QC, metrics |
| `packages/sources` | CWC FFS client + daily table |
| `packages/ingest` | FFS ingest core (insert-if-changed) + derived inflow wb-1.0 |
| `packages/db` | Neon Postgres pool (`pg`), `npm run db:check`; secrets only in `.env.local` |
| `models/` | Python: forcing, ET, GR4J, diagnostics |
| `scripts/` | FFS ingest, back-calc validation, reservoir curve |
| `gis/` | Not created yet (later phase); GIS outputs already in `data/gis/` |
| `packages/db/migrations` | Alembic revisions running raw SQL (Neon Postgres) |
| `docs/` | Design docs + ORW thesis outline |
| `studies/` | One folder per study (question, method, results, conclusion); aggregate metrics only |

## Commands

```bash
npm install
npm test
npm run typecheck
npm run dev:api
npm run dev:web
npm run ingest:ffs
npm run backfill:ffs
npm run validate:backcalc
# forecast CLI (needs FORECAST_DATABASE_URL; not yet run anywhere)
cd models && python -m koyna_model.forecast_run [--force]
npm run qc:eac

# GIS for the web (from models/, needs the local data folder)
python -m koyna_model.delineate && python -m koyna_model.export_web_scene && python -m koyna_model.export_web_map

# models (from repo root)
python models/tests/test_gr4j.py
cd models && python -m koyna_model.check_rain
cd models && python -m koyna_model.budget
```

## Style

- TypeScript strict, ESM, `.js` import suffixes, `tsx --test`.
- Python: numpy/pandas/geopandas/scipy; type hints; docstrings explain *why*.
- Units: m, MCM, m³/s, mm; ISO 8601; CWC day = 24 h ending 08:00 IST.
- Match the existing code style. Do not reformat unrelated files.

## Before you finish

- Did you keep measured / derived / forecast separate?
- Did you add provenance and a visible "last updated"?
- Did you preserve the "in development" state instead of inventing data?
- Did you update the decision log?
