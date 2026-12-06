# Koyna RIFS — Reservoir Inflow Forecasting System

90-hour inflow forecast, forecast reservoir level and 3D terrain view for Koyna Dam (Krishna basin, Maharashtra).

**Start here (canonical project memory):** [AGENTS.md](AGENTS.md) · [docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md) · [docs/DECISIONS.md](docs/DECISIONS.md)

- Structure and hosting: [docs/PROJECT_STRUCTURE.md](docs/PROJECT_STRUCTURE.md)
- Hydrology design: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Mass balance: [docs/MODEL_MASS_BALANCE.md](docs/MODEL_MASS_BALANCE.md)
- Data: [docs/DATA_INVENTORY.md](docs/DATA_INVENTORY.md), [docs/SOURCE_CWC_FFS.md](docs/SOURCE_CWC_FFS.md)

## Quick start
Requires Node 22+.

```bash
npm install
npm test                 # all workspaces
npm run typecheck
npm run dev:edge         # API on http://localhost:8787 (Cloudflare Worker, local)
npm run ingest:ffs       # pull CWC FFS daily data → data/ffs/ (git-ignored)
npm run validate:backcalc
```

## Layout
| Path | What |
|---|---|
| `apps/edge` | Cloudflare Worker backend (Hono): API; cron + webhooks next |
| `apps/web` | Next.js frontend (planned) |
| `packages/hydrology` | EAC, water balance, QC, metrics |
| `packages/sources` | CWC FFS client + daily table |
| `models/`, `gis/`, `hecras/` | planned (see their READMEs); database migrations are in `packages/db/migrations/` (Neon Postgres) |
| `scripts/` | local tools: ingest, validation, EAC QC |
