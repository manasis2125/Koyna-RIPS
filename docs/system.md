# Architecture

Koyna RIFS is serverless: no virtual machine. Each part runs where it is cheapest and safest, and only one part writes
to each table.

![System architecture](assets/diagrams/system-architecture.svg)

[Open the interactive diagram](assets/diagrams/system-architecture.html){ target="_blank" }

| Part | Runs on | Does | Writes |
|---|---|---|---|
| `apps/relay` | Vercel, Mumbai (`bom1`) | Passes CWC FFS readings to the Worker, because CWC does not answer Cloudflare or GitHub. Closed without a shared secret, Koyna's codes only, at most 31 days, stores nothing. | nothing |
| `apps/api` (`koyna-rifs-edge`) | Cloudflare Worker (Hono) | Hourly cron `20 * * * *`: FFS ingest and derived inflow wb-1.0. Public API `/api/v1`, admin API `/api/v1/admin` (401 without a valid sign-in). | `obs.*`, `der.*`, `ops.*` through Hyperdrive |
| `models/` | GitHub Actions (`forecast.yml`, 04:30, 08:30, 10:30, 12:30, 14:30 UTC, and started by the Worker at 08:20, 11:20, 12:20 UTC) | ECMWF rain, GR4J inflow, level scenarios, ensemble range, lake evaporation. | `fc.*`, `der.lake_evaporation` |
| Neon Postgres | Neon | System of record: `obs` measured, `der` derived, `fc` forecast, `ops` runs and audit, `api.*` views the public API reads. Row-level security for the admin role. | — |
| `apps/web` | Vercel, two projects | Public site `koyna-rifs` (open, installable) and admin site `koyna-rifs-admin` (`SITE_PART=admin`, Google sign-in through Neon Auth, invite list in Postgres). Browser calls stay on the site's own origin (`connect-src 'self'`). | nothing directly |

## Packages

| Package | What |
|---|---|
| `packages/hydrology` | EAC curve, water balance, QC, metrics, spillway, outlet, powerhouse, level-pool routing (TypeScript, authoritative for hyd-1.0). |
| `packages/sources` | CWC FFS client and daily table. |
| `packages/ingest` | FFS ingest (insert-if-changed into `obs.reading`) and the derived inflow wb-1.0. |
| `packages/db` | Postgres pool, Alembic migrations (raw SQL, forward-only), schema tests. |
| `models/koyna_model` | Python: forcing, ET, GR4J, calibration, forecast rain bias, forecast run, ensemble, hydraulics port, GIS export. |

## Security in one paragraph

Roles are enforced on the server: Postgres row-level security, Neon Auth sessions, the Next.js proxy and server checks.
Hidden UI is never the guard. There is no public sign-up: CWC and Maharashtra WRD `gov.in` officials enter read only,
everyone else is invited by an admin. The public API is read-only and needs no key. See [Admin setup](ADMIN_SETUP.md)
and the [security policy](https://github.com/manasis2125/Koyna-RIPS/blob/main/SECURITY.md).
