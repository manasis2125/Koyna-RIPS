# Operations

Runbooks for the live system. Secrets are never written in these pages, only the names of the settings that hold them.

| Job | Schedule | Where | Runbook |
|---|---|---|---|
| CWC FFS ingest and derived inflow | hourly, `20 * * * *` | Cloudflare Worker `koyna-rifs-edge` | [Ingest and backfill](ingest.md) |
| Daily forecast and ensemble | 04:30, 08:30, 10:30, 12:30, 14:30 UTC (often hours late); the Worker also starts it at 08:20, 11:20, 12:20 UTC | GitHub Actions `forecast.yml` | [Forecast live gate](forecast-live-gate.md) |
| Health check and alerts | 03:20, 09:20, 13:20, 21:20 UTC, started by the Worker | GitHub Actions `health.yml` | [Alerts](alerts.md) |
| Database changes | when needed | your computer, Neon branch first | [Database migrations](migrations.md) |
| Site, relay and Worker releases | when needed | Vercel CLI, Wrangler | [Deployments](deployments.md) |
| Admin access | when needed | Neon Auth, Postgres invite list | [Admin setup](../ADMIN_SETUP.md) |

Health at a glance: `GET /api/v1/status` on the API, and the admin site's run ledger.
