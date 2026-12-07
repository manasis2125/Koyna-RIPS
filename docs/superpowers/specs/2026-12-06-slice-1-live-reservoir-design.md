# Slice 1 — Live reservoir: CWC FFS → Neon → API → website

| | |
|---|---|
| Date | 2026-12-06 |
| Status | approved 2026-12-06 |
| Builds on | Phase B schema (Neon, revisions 0001–0004), `packages/sources` (FFS client, daily table), `packages/hydrology` (EAC, water balance, QC), `apps/api` (Hono Worker) |
| Approach | Vertical slice first (user decision 2026-12-06): one thin path through the whole system on real data, then widen |

## 1. Intent

The old frontend failed because nothing in it was real: hardcoded numbers, no system behind it. This slice makes
the system real end to end, with the smallest set of parts:

1. CWC FFS readings for Koyna arrive in Neon on a schedule, untouched (measured).
2. Our water-balance inflow is computed from them and stored (derived).
3. The public API serves both from the `api.*` views.
4. A new website shows the live reservoir from that API, with labels, provenance and freshness.

Success: open the site, and every number on it traces back to a CWC reading in Neon with its time, code, QC flag
and method version; if CWC goes quiet, the site says the data is stale instead of looking fine.

## 2. Goals, non-goals, anti-goals

Goals
- Scheduled ingest of codes `HHS, STR, FIN, FOL, FOU, MPS` for station `032-UKDPUNE` into `obs.reading`.
- One-time backfill of the full FFS history (once; heavy for CWC's server).
- Derived daily inflow (`der.inflow`) recomputed for every day the ingest touched.
- Public read API, versioned `/v1`, cached, CORS-limited.
- New `apps/web`, first page "Reservoir now" + daily history, data from the API only.

Non-goals (later slices)
- Login, officials and admin dashboard (Neon Auth, Phase C); WebSockets/realtime; forecast pipeline and
  forecast pages; rainfall and watershed pages; CEA powerhouse ingest; rate limiting beyond Cloudflare's
  defaults; 3D, HAND, HEC-RAS.

Anti-goals (failure even if it "works")
- Any number on the site that is not from the API (no fallback sample data, no hardcoded "latest" values).
- A missing reading drawn as zero or interpolated across a gap.
- Re-fetches appending identical rows (`obs.reading` must grow only when CWC's value changes).
- The `clientIpAddress` (or any operator field) reaching storage or logs.
- The site looking healthy when ingest has stopped.

## 3. Approaches considered (for where the scheduled ingest runs)

| Approach | Trade-off | Verdict |
|---|---|---|
| **A. Cloudflare Worker cron in `apps/api`** (scheduled handler), Postgres via Hyperdrive + `pg` | Matches AGENTS rule 6 and PROJECT_STRUCTURE; same TypeScript code as the API; no extra service. Risk: CWC may block or slow Cloudflare egress IPs, and Worker CPU limits on large responses. | **Chosen** for the recurring ingest |
| B. GitHub Actions cron running a Node script | Fewer runtime limits, easy logs; but minimum ~5-min schedule with drift, and a second deploy path for the same logic. | **Fallback** if A is blocked by CWC; the ingest core is a plain function so it runs in both |
| C. Neon Functions cron (`neon.ts`) | Next to the database; but a new, preview platform for a core job. | Rejected for now |

Backfill runs **locally** (`npm run backfill:ffs`) with the same core function, once, by the user's go-ahead.

## 4. Design

### 4.1 Ingest core (`packages/ingest`, new, TypeScript)
`ingestFfs(db, { since?, codes, now }) → { runId, fetched, inserted, unchanged, days }`
- Opens an `ops.ingest_run` row (`source = 'cwc-ffs'`, status `running`), fetches each code with the existing
  `fetchSeries` (raw records: IP dropped in the client), converts IST wall-clock to `timestamptz` (`+05:30`).
- **Insert-if-changed:** a record is inserted only if the newest stored row for
  `(station_id, code, obs_time)` is absent or has a different value (`is distinct from`). One SQL statement per
  batch (`insert … select … where not exists (…)`), so duplicates cost nothing. `source_ref = 'cwc-ffs:<code>'`.
- Prefers CWC's validated value when present (existing `normaliseRecords`); a record with a NULL value is stored as a
  NULL row (see §7.4); unparseable values are skipped and counted.
- Closes the run `ok` with counts, or `failed` with the error message (no stack, no URL with secrets).
- Recurring window: the last 10 days (CWC corrects recent values), every hour at minute 20.

### 4.2 Derived inflow (`packages/ingest`, same run)
`recomputeInflow(db, days)` — reads the daily view of measured data for the affected days (plus one day before
each, for ΔS), runs `qcDaily` and `backCalculateInflow` with the mass-consistent curve, and upserts
`der.inflow(day, method_version = 'wb-1.0', inflow_cumecs, flags, inputs)`. Days whose inflow cannot be computed
get `inflow_cumecs = null` with the reason in `flags`. Negative inflow is stored and flagged, never clipped.
`inputs` records level/outflow used and the curve version.

### 4.3 Database access and roles
- Two login roles created **in SQL** (per `packages/db/README.md`): `rifs_ingest_worker in role rifs_ingest`,
  `rifs_api_worker in role rifs_api`. Passwords are set by the user (never by Claude) and stored only as
  Cloudflare secrets / Hyperdrive configs and in `.env.local`.
- Worker binds two Hyperdrive configs: `HD_INGEST` (scheduled handler) and `HD_API` (fetch handler). The API
  role can read only `api.*` views, so an API bug cannot write.
- Revision 0005 (small): `api.ingest_status` view (last run per source: started, finished, status, counts) granted
  to `rifs_api`, and grants for the new login roles are via role membership only (no table grants).

### 4.4 Public API (`apps/api`, `/v1`)
- `GET /v1/reservoir/daily?from=YYYY-MM-DD&to=YYYY-MM-DD` (max 3660 days) → rows of `api.reservoir_daily`.
- `GET /v1/reservoir/latest` → newest day with any measured value, plus that day's derived inflow.
- `GET /v1/status` → `api.ingest_status` + server time; the site's freshness pill reads this.
- Every response: `{ data, meta: { source: 'CWC FFS 032-UKDPUNE', labels, method_version, generated_at } }`;
  `Cache-Control: public, max-age=300`; CORS from `CORS_ORIGIN`; zod-validated query; 400 on bad input.
- Existing `/reservoir/eac`, `/eac/lookup`, `/reservoir/backcalc` stay as they are.

### 4.5 Website (`apps/web`, rebuilt from scratch)
Stack per the frontend spec (Next.js App Router, TypeScript strict, Tailwind, hand-made SVG charts). First page:
- **Reservoir now:** level (m), storage (MCM and TMC), inflow measured (CWC FIN) vs inflow derived (ours), outflow;
  each value with its label chip (`measured` / `derived`), CWC time, QC flag.
- **Freshness pill** from `/v1/status`: green < 26 h old, amber < 50 h, red otherwise, with the exact time.
- **Daily history chart** (default last 120 days, selectable): level line; inflow measured and derived as two
  differently styled series; gaps drawn as gaps; derived points with flags marked.
- **Table view** of the same data and a CSV download of exactly what the API returned.
- Footer: data source, "not an official warning" disclaimer with the CWC link, method version.
- Data fetched server-side from the API (revalidate 300 s); `API_BASE_URL` env. No sample data anywhere: if the
  API is down the page says so.

### 4.6 Where it runs
- Local first: `npm run dev:api` (Worker with Hyperdrive local connection strings) and `npm run dev:web`.
- Deploying the Worker (Cloudflare) and the site (Vercel), and creating the login roles and Hyperdrive configs,
  each happen only with the user's go-ahead.

## 5. Verification
- Ingest core: unit tests with recorded FFS fixtures (no network): IST→UTC, insert-if-changed (same value twice →
  1 row; changed value → 2 rows, view shows newest), IP never stored, failed run recorded.
- Live test on a Neon branch: run ingest for 10 days twice; second run inserts 0.
- Derived inflow: equals `validate:backcalc` results on the same days (same function); negative inflow flagged.
- API: tests against a Neon branch through `rifs_api_worker`; bad query → 400; response meta present.
- Web: build passes; a test fails the build if any page file contains numeric reservoir literals outside tests
  (guard against hardcoded data); manual check of gap rendering with a day of missing data.

## 6. Open risks
- CWC may rate-limit or block Cloudflare egress: detected by the first deployed runs (`ops.ingest_run` failures);
  switch the schedule to GitHub Actions (approach B) without code changes to the core.
- Full backfill size: done once locally; ingest the history code by code.

## 7. Settled after the builder check (Claude's calls)

1. **Station seed:** revision 0005 inserts `ref.station('032-UKDPUNE', 'Koyna (Shivsagar) Dam', source 'CWC FFS')`;
   geometry/elevation stay NULL until taken from a cited source.
2. **Outflow in the water balance:** same method as the validated back-calculation (`validate:backcalc`,
   NSE 0.87 vs FIN): outflow = CWC FOL (FOU before 2017). FOL does not include the western powerhouse draw, so the
   derived inflow, like CWC's FIN, is net of it; the API meta and the site say so in one line. A day with no outflow
   reading gets `inflow_cumecs = null` and flag `outflow_missing` — never outflow = 0.
3. **QC flag:** the FFS client returns whether CWC's validated value was used; `qc_flag` is `validated` or `raw`.
   Insert-if-changed compares value **and** qc_flag (`is distinct from`), so a raw→validated flip is a new row.
4. **Null records are stored, not skipped.** A record whose value CWC blanked is inserted as `value = NULL`
   (insert-if-changed still applies), so a retracted value shows as missing instead of lingering. Unparseable
   values are skipped and counted.
5. **One source of truth for the daily table:** 0005 grants `rifs_ingest` `usage` on schema `api` and `select` on
   `api.reservoir_daily`; the inflow step reads that view (the same rows the API serves), for the affected days plus
   one prior day. `qcDaily` runs on that window; spike checks at the window edge use the prior day.
6. **Routes:** the new endpoints live under the existing prefix as `/api/v1/...`; old `/api/*` routes keep working
   without a database (tests and dev unchanged).
7. **Run counts:** 0005 adds `counts jsonb` to `ops.ingest_run` (`fetched, inserted, unchanged, skipped, days`);
   `rows` = inserted.
8. **Freshness** is measured on the **newest CWC `obs_time`**, not on the last ingest run; `/api/v1/status` returns
   both, and the site shows "last CWC reading" (pill colour) and "last checked" (text).
9. **Backfill:** local, per code, 5-minute timeout per code, resumable (a code whose run finished `ok` is skipped
   unless `--force`); `since` stays an IST wall-clock string as the FFS API expects.

## 8. Calls made by Claude (review these)
- Hourly at minute 20, 10-day window.
- Records with a NULL value are stored as NULL rows (see §7.4); unparseable values are skipped and counted.
- `method_version = 'wb-1.0'` for the current water balance.
- New package `packages/ingest` instead of putting ingest code in `apps/api`, so a GitHub Actions or local run
  can use it unchanged.
- Freshness thresholds 26 h / 50 h (daily data, 08:00 IST readings).
