# Koyna RIFS — Reservoir Inflow Forecasting System

Public-interest monitoring and forecasting for Koyna (Shivsagar) Dam, Maharashtra: how much monsoon water the
reservoir takes in, holds back and releases, with a 90-hour inflow and level forecast. CWC FFS is the ground truth.
Public forecasts are not official warnings.

## The system in one picture

```
 CWC FFS (measured)        weather models (ECMWF, GFS)       CEA generation report
        │                            │                                │
        ▼                            ▼                                ▼
 ┌──────────────────────────── ingest + compute (scheduled) ────────────────────────────┐
 │ packages/sources   CWC client          models/koyna_model   GR4J, forecast rain bias  │
 │ packages/hydrology water balance (derived inflow), EAC curve, spillway, routing      │
 └───────────────────────────────────────────┬──────────────────────────────────────────┘
                                             ▼
                     Neon Postgres  (packages/db/migrations)
                     obs = measured · der = derived · fc = forecast · ops = runs/audit
                     api.* views = the only thing the public API reads
                                             │
                                             ▼
                     apps/api   Cloudflare Worker (Hono): public + admin API
                                             │
                                             ▼
                     apps/web   Next.js on Vercel: public dashboard, official/admin login
```

## Where everything is

| Folder | What it is | Status |
|---|---|---|
| `apps/api` | The backend API (Cloudflare Worker, Hono) | ✅ live at https://koyna-rifs-edge.koyna-api.workers.dev: `/api/v1` and the hourly CWC ingest. The admin API is closed until its settings exist |
| `apps/relay` | Passes CWC readings to the Worker from Vercel's Mumbai region | ✅ live since 2026-12-19 |
| `apps/web` | The website (Next.js): public pages and `/admin`, two Vercel projects from one app | ✅ public site live at https://koyna-rifs.vercel.app (project `koyna-rifs`, since 2026-12-22). 🟨 admin project not created |
| `packages/hydrology` | Hydrology + hydraulics in TypeScript: EAC, water balance, QC, spillway, outlet, routing | ✅ tested |
| `packages/sources` | CWC FFS client and daily table | ✅ tested |
| `packages/ingest` | FFS ingest (insert-if-changed) and derived inflow wb-1.0 | ✅ runs hourly in the Worker |
| `packages/db` | Database: Alembic migrations (raw SQL), schema tests, `db:check` | ✅ Neon production is at revision 0010 |
| `models/` | Python: forcing, GR4J, calibration, forecast rain bias, hydraulics port | ✅ calibrated; the forecast runs daily in GitHub Actions |
| `scripts/` | One-off tools: FFS ingest to files, back-calc validation, curve builder | ✅ |
| `studies/` | Numbered studies (question → method → result), aggregate metrics only | 001–004 done |
| `docs/` | Project memory and design docs | — |
| `data/` | Local data, git-ignored except `data/reference/` | — |
| `neon.ts`, `neon/` | Neon services config (auth, realtime, functions, buckets) | 🟨 scaffold |

Not created yet (later phase): `gis/` terrain pipeline. HEC-RAS is dropped (DECISIONS 2026-12-11).

## Read next

1. [AGENTS.md](AGENTS.md) — rules and current reality (short).
2. [docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md) — full status; wins when docs disagree.
3. [docs/DECISIONS.md](docs/DECISIONS.md) — every decision and why.
4. Detail: [hosting](docs/PROJECT_STRUCTURE.md) · [hydrology design](docs/ARCHITECTURE.md) ·
   [mass balance](docs/MODEL_MASS_BALANCE.md) · [data](docs/DATA_INVENTORY.md) · [CWC FFS](docs/SOURCE_CWC_FFS.md) ·
   [database](packages/db/README.md) · [studies](studies/README.md)

## Commands

Requires Node 24 (`.nvmrc`) and Python 3.12. Setting names are in `.env.example`.

```bash
npm install
npm test                 # all TypeScript workspaces
npm run typecheck
npm run dev:api          # API on http://localhost:8787 (Cloudflare Worker, local)
npm run dev:web          # website on http://localhost:3000 (needs the API running)
npm run ingest:ffs       # CWC FFS daily data → data/ffs/ (git-ignored)
npm run backfill:ffs     # one-time local backfill into Neon (resumable; --force, --codes, --no-recompute)
npm run validate:backcalc
npm run db:check         # connect to Neon (needs .env.local)
npm run db:migrate       # apply migrations (test on a Neon branch first)
python models/tests/test_gr4j.py
```
