# @koyna/web — public frontend

Next.js 16 (App Router) frontend for Koyna RIFS. Deployed to Vercel; it renders and
formats, it does not compute hydrology. All heavy work (ingest, forecast, GIS) runs on the
Worker cron / GitHub Actions and writes to Neon Postgres.

Design rationale and page blueprints: [`docs/superpowers/specs/2026-12-06-frontend-design.md`](../../docs/superpowers/specs/2026-12-06-frontend-design.md).

## Run

```bash
npm install                       # from the repo root
npm run gis:sync                  # data/gis/web -> apps/web/public/gis (dev only)
npm run dev:web                   # http://localhost:3000
npm run build -w @koyna/web
```

`/admin` and `/portal` are guarded by `src/proxy.ts`. No session cookie is ever issued
until Neon Auth is wired, so both redirect to `/login`. For local UI work set
`KOYNA_DEV_BYPASS=1` in `.env.local` (ignored when `NODE_ENV=production`).

## Environment

Copy `.env.example` to `.env.local`. Nothing secret is needed by this app today: the
frontend only reads public reference data.

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SITE_URL` | canonical origin for metadata |
| `NEXT_PUBLIC_API_BASE_URL` | Worker API base; empty shows a placeholder |
| `NEXT_PUBLIC_GIS_BASE_URL` | where GeoJSON is served; must be R2/CDN in production |
| `KOYNA_DEV_BYPASS` | local-only admin/portal bypass |

## Where the numbers come from

- `data/reference/koyna_salient_features.json` — dam constants (FRL, MWL, MDDL, storage).
- `data/reference/koyna_reservoir_curve.csv` — mass-consistent level → storage/area curve.
- `data/ffs/koyna_daily.csv` — CWC FFS daily table (git-ignored, development only).

All three are read through `src/lib/koyna.ts` and `src/lib/data/*`, never duplicated in a
component. If a file is missing the page shows an explicit "not available" state instead
of inventing values. In production the daily table is replaced by a query against
`api.reservoir_daily`; the adapter's return type is the contract, so components do not
change.

## Rules the UI enforces

- Every figure carries a provenance chip: `M` measured, `D` derived, `F` forecast, `–`
  missing. Line style is redundant with colour (solid / dotted+markers / dashed).
- `FIN = 0` from CWC means "not computed" and is rendered as missing, never as a zero.
- Missing days break a line; nothing is interpolated across a gap.
- The freshness pill and the stale-data banner use the same thresholds as the Worker's
  `/api/metrics` (`@koyna/observability` → `classifyFreshness`), so they cannot disagree.
- No public sign-up, no advertising cookies, no client IP logging.

## Structure

```
src/app/(public)/      dashboard, forecast, rainfall, watershed, about, api
src/app/login/         discreet sign-in (disabled until Neon Auth exists)
src/app/admin/         control room placeholder
src/app/portal/        official portal placeholder
src/components/data/   LevelLadder, HydrographStack, AbsorptionRibbon, Hyetograph
src/components/map/    Leaflet map, client-only and lazily loaded
src/lib/               formatting, provenance grammar, data adapters
```
