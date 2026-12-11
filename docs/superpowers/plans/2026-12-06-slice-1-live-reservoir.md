# Slice 1 — Live reservoir Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** CWC FFS readings flow on a schedule into Neon, derived inflow is computed from them, a versioned public API serves both, and a new website shows the live reservoir from that API only.

**Architecture:** A new `packages/ingest` holds the ingest core and the inflow step (plain functions taking a `Db`), used by the Worker's cron handler and by a local backfill script. Revision 0005 adds the station seed, run counts, a status view and one read grant. `apps/api` gains `/api/v1` routes on the `rifs_api` role. `apps/web` is a new Next.js app that fetches the API server-side.

**Tech Stack:** TypeScript strict (ESM, `.js` import suffixes, `tsx --test`), `pg`, Hono + zod on Cloudflare Workers with Hyperdrive, Alembic raw SQL, Next.js App Router + Tailwind, hand-made SVG charts.

**Spec:** `docs/superpowers/specs/2026-12-06-slice-1-live-reservoir-design.md` (approved 2026-12-06)

## Global Constraints

- Station `032-UKDPUNE`; codes `HHS, STR, FIN, FOL, FOU, MPS`; IST wall-clock `YYYY-MM-DDTHH:mm:ss` → `timestamptz` by appending `+05:30`.
- `qc_flag` ∈ {`validated`, `raw`}; `source_ref = 'cwc-ffs:<code>'`; `ops.ingest_run.source = 'cwc-ffs'`.
- Insert-if-changed: insert only when the newest stored row for `(station_id, code, obs_time)` is absent or differs in `value` or `qc_flag` (`is distinct from`). NULL values are stored; unparseable values are skipped and counted.
- Derived inflow: `method_version = 'wb-1.0'`, mass-consistent curve, outflow = FOL (FOU before 2017) as the view gives it; no outflow → `inflow_cumecs = null`, flag `outflow_missing`; no level → flag `level_missing`; negative inflow stored and flagged, never clipped.
- Recurring ingest: cron `20 * * * *`, window = last 10 days. Backfill: local, per code, 300 000 ms timeout, resumable, `--force` to redo.
- API under `/api/v1`; `daily` max 3660 days; `Cache-Control: public, max-age=300`; meta `{ source: 'CWC FFS 032-UKDPUNE', labels, method_version, generated_at, note }` where `note = 'Derived inflow is net of the western powerhouse draw (not in CWC FOL), like CWC FIN.'`.
- Freshness on newest CWC `obs_time` with a value: green < 26 h, amber < 50 h, red otherwise.
- Disclaimer copy: `Not an official warning. For flood warnings follow CWC and the Maharashtra Water Resources Department.` with link `https://ffs.india-water.gov.in/`.
- Never store or log `clientIpAddress`, connection strings or passwords. Never commit `.env*`, raw CWC data or `docs/orw/`.
- No database, Cloudflare or Vercel action from implementers: live runs are the controller's gate (Task 8).

## Review Focus

1. The same `(code, time)` appears twice in one FFS response → stored once, no PK error (Task 3 test `dedupes within one batch`).
2. One code's fetch fails (HTTP 500 / timeout) → other codes still ingested, run marked `failed` with the code named (Task 3 test `one failing code fails the run but keeps the others`).
3. A malformed time string from CWC (e.g. `"2026-11-22 08:00"`, missing seconds) → record skipped and counted, no crash (Task 1 test `skips malformed time`).
4. `from > to`, bad dates, or > 3660 days on `/daily` → 400 with a message (Task 6 tests).
5. API down or empty data → website shows a clear message, renders no numbers (Task 7 test `renders unavailable state`).

---

### Task 1: FFS client keeps QC status and nulls

**Files:**
- Modify: `packages/sources/src/ffs/client.ts`, `packages/sources/src/ffs/daily.ts` (ignore null values when building daily rows), `scripts/ingest-ffs.ts` (new return shape)
- Test: `packages/sources/test/client.test.ts` (create or extend)

**Interfaces:**
- Produces:
  - `interface FfsRecord { time: string; code: string; value: number | null; qcFlag: "validated" | "raw" }`
  - `normaliseRecords(raw: unknown): { records: FfsRecord[]; skipped: number }`
  - `fetchSeries(code, opts) → Promise<{ records: FfsRecord[]; skipped: number }>` (same options as today)

- [ ] **Step 1: Failing tests** — `validated value wins and is flagged` (`dataValidatedValue: 651.2, dataValue: 651.0` → `{value: 651.2, qcFlag: "validated"}`); `raw value flagged raw`; `null value kept as null` (`both null` → `{value: null, qcFlag: "raw"}`); `skips unparseable` (`dataValue: "abc"` → skipped 1); `skips malformed time` (`"2026-11-22 08:00"` → skipped 1; accepted form is `/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/`); `drops operator fields` (input with `clientIpAddress` → output object has exactly keys `time, code, value, qcFlag`); `toDailyRows ignores null values`.
- [ ] **Step 2: Run** `npm test -w @koyna/sources` — FAIL.
- [ ] **Step 3: Implement**; update `scripts/ingest-ffs.ts` to use `.records` and print skipped.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck` (root) — PASS.
- [ ] **Step 5: Commit** `feat(sources): FFS records carry QC status and reported nulls`

### Task 2: Revision 0005 — station seed, run counts, status view, ingest read grant

**Files:**
- Create: `packages/db/migrations/sql/0005_slice1_ingest.sql`, `packages/db/migrations/versions/0005_slice1_ingest.py` (`down_revision = "0004"`, pinned sha256 via `sqlfile.sha256`, downgrade raises)
- Modify: `packages/db/tests/test_schema.py` (`HEAD = "0005"`, new tests), `packages/db/migrations/sql` README/comments only if present

**Interfaces:**
- Produces:
  - `ref.station` row `('032-UKDPUNE', 'Koyna (Shivsagar) Dam', 'CWC FFS')` (insert … on conflict do nothing).
  - `alter table ops.ingest_run add column counts jsonb` (nullable).
  - `api.ingest_status(source text, last_started_at timestamptz, last_finished_at timestamptz, last_status text, last_ok_at timestamptz, last_counts jsonb, newest_obs_time timestamptz, label text)` — one row per `ops.ingest_run.source`; `newest_obs_time` = max `obs_time` in `obs.reading` with non-null `value` for station `032-UKDPUNE`; `label = 'measured'`. Owner-rights view (security_invoker false) like 0003.
  - Grants: `usage on schema api` + `select on api.reservoir_daily` to `rifs_ingest`; `select on api.ingest_status` to `rifs_api, rifs_admin`.
  - Do NOT create login roles (passwords are the user's; Task 8).

- [ ] **Step 1: Failing tests** (live, skip without `TEST_DATABASE_URL`, existing `_tx` style): `test_station_seeded`; `test_ingest_run_has_counts`; `test_ingest_status_reports_newest_value_time` (seed two readings, newer one NULL → `newest_obs_time` = older one's time); `test_rifs_ingest_reads_reservoir_daily` (`set local role rifs_ingest` → select ok); `test_rifs_api_reads_ingest_status`. Update `HEAD`.
- [ ] **Step 2: Run** `python packages/db/tests/test_schema.py` — all SKIP, exit 0; `python packages/db/tests/test_migrations.py` — PASS (do not add 0005 to `FROZEN_PINS`; that happens after production apply).
- [ ] **Step 3: Write the SQL and revision.**
- [ ] **Step 4: Run** `npm run db:migrate:sql` — output ends `0004 -> 0005`; both Python test files as in Step 2.
- [ ] **Step 5: Commit** `feat(db): revision 0005 station seed, ingest counts, status view`

### Task 3: `packages/ingest` — FFS ingest core

**Files:**
- Create: `packages/ingest/package.json` (`@koyna/ingest`, deps `@koyna/sources`, `@koyna/hydrology`; scripts `test`, `typecheck` like `packages/sources`), `packages/ingest/tsconfig.json`, `packages/ingest/src/index.ts`, `src/db.ts`, `src/ffs.ts`
- Test: `packages/ingest/test/ffs.test.ts` (unit, fake db + fake fetcher), `packages/ingest/test/ffs.live.test.ts` (skips unless `TEST_DATABASE_URL`)

**Interfaces:**
- Consumes: Task 1 `fetchSeries`, `FfsRecord`; Task 2 `ops.ingest_run.counts`.
- Produces:
  - `interface Db { query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> }` (a `pg.Client`/`pg.Pool` satisfies it)
  - `type Fetcher = (code: string, opts: { since?: string; timeoutMs?: number }) => Promise<{ records: FfsRecord[]; skipped: number }>`
  - `interface IngestCounts { fetched: number; inserted: number; unchanged: number; skipped: number; days: string[]; derived?: number }` (`derived` set by Task 4)
  - `ingestFfs(db: Db, opts: { since?: string; codes?: string[]; fetcher?: Fetcher; timeoutMs?: number }): Promise<{ runId: number; status: "ok" | "failed"; counts: IngestCounts; errors: string[] }>` — default codes `FFS_CODES`, default fetcher `fetchSeries`
  - `windowStart(now: Date, days: number): string` → IST wall-clock `YYYY-MM-DDT00:00:00` of (IST today − days)
  - `toIsoIst(time: string): string` → `time + "+05:30"`

- [ ] **Step 1: Failing unit tests:** `toIsoIst appends IST offset`; `windowStart is IST midnight 10 days back` (`new Date("2026-12-06T20:00:00Z")` → `"2026-11-27T00:00:00"`, since 20:00Z is 01:30 IST on 12-07); `opens and closes a run` (fake db records `insert into ops.ingest_run` then `update … status='ok'` with counts JSON); `dedupes within one batch` (two identical records → one row in the insert parameters); `one failing code fails the run but keeps the others` (fetcher throws for `FIN` → `status: "failed"`, `errors[0]` contains `FIN`, other codes inserted); `days lists affected IST dates` (sorted, unique).
- [ ] **Step 2: Run** `npm test -w @koyna/ingest` — FAIL.
- [ ] **Step 3: Implement.** One transaction per code. Insert with a single statement over the batch (unnest arrays): select the batch with `distinct on (obs_time)`, `left join lateral` the newest stored row for the key, insert where none or `value is distinct from` or `qc_flag is distinct from`; `returning obs_time` gives `inserted`; `unchanged = batch − inserted`. Error messages stored in `ops.ingest_run.error` are `"<code>: <message>"` only (no URLs).
- [ ] **Step 4: Live test** `ffs.live.test.ts`: `second identical run inserts 0` and `changed value inserts a new row, view shows it` (fake fetcher with far-past 1960 dates against the real DB; ingest commits per code, so the test deletes its 1960 rows and its `ops.ingest_run` rows in `finally` through the owner connection). Run `npm test -w @koyna/ingest` — unit PASS, live SKIP.
- [ ] **Step 5: Commit** `feat(ingest): CWC FFS ingest core with insert-if-changed`

### Task 4: `packages/ingest` — derived inflow step

**Files:**
- Create: `packages/ingest/src/inflow.ts`
- Test: `packages/ingest/test/inflow.test.ts`

**Interfaces:**
- Consumes: `backCalculateInflow`, `qcDaily`, `buildReservoirCurves`, `ReservoirCurves`, `DailyRow` from `@koyna/hydrology`; Task 3 `Db`.
- Produces:
  - `interface DerivedInflow { day: string; inflowCumecs: number | null; flags: string[]; inputs: { levelM: number | null; outflowCumecs: number | null; curve: string } }`
  - `computeInflow(rows: DailyRow[], curves: ReservoirCurves): DerivedInflow[]` — one entry per input day except the first (no ΔS); flags from `backCalculateInflow` plus `outflow_missing` / `level_missing`; QC-removed values count as missing
  - `recomputeInflow(db: Db, days: string[], curves: ReservoirCurves): Promise<number>` — reads `api.reservoir_daily` for `[min(days) − 1 day, max(days)]`, maps to `DailyRow` (`rainMm: null`), runs `computeInflow`, upserts `der.inflow` (`on conflict (day, method_version) do update`, `computed_at = now()`), returns rows written
  - `METHOD_VERSION = "wb-1.0"`
- `ingestFfs` gains option `curves?: ReservoirCurves`; when given and `days` is non-empty it calls `recomputeInflow` after the codes and adds `derived: number` to counts.

- [ ] **Step 1: Failing tests:** `matches backCalculateInflow on a clean week` (fixture of 8 days → 7 results equal to calling `backCalculateInflow` directly); `missing outflow gives null with outflow_missing`; `missing level gives null with level_missing`; `negative inflow kept and flagged` (level drop with low outflow → `< 0` and `negative_inflow`); `QC spike removed counts as missing`; `recomputeInflow reads one prior day` (fake db sees `from` = min − 1).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** `npm test -w @koyna/ingest` — PASS.
- [ ] **Step 5: Commit** `feat(ingest): derived inflow wb-1.0 from the daily view`

### Task 5: Worker cron handler and local backfill

**Files:**
- Modify: `apps/api/src/index.ts` (add `scheduled`), `apps/api/wrangler.toml` (`[triggers] crons = ["20 * * * *"]`; two `[[hyperdrive]]` bindings `HD_INGEST`, `HD_API` with id `"00000000000000000000000000000000"` and a comment that the real ids are set at deploy), `apps/api/package.json` (deps `@koyna/ingest`, `pg`)
- Create: `apps/api/src/cron.ts`, `scripts/backfill-ffs.ts`; root `package.json` script `"backfill:ffs": "npm run backfill:ffs -w @koyna/scripts --"`
- Test: `apps/api/test/cron.test.ts`

**Interfaces:**
- Consumes: `ingestFfs`, `windowStart`, `Db` (Tasks 3–4); curves as built in `index.ts`.
- Produces: `runScheduledIngest(db: Db, curves: ReservoirCurves, now: Date): Promise<{ status: string; counts: IngestCounts }>` in `cron.ts` (calls `ingestFfs` with `since = windowStart(now, 10)`); Worker `scheduled(event, env, ctx)` opens `new pg.Client({ connectionString: env.HD_INGEST.connectionString })`, runs it inside `ctx.waitUntil`, always closes the client, logs only counts and status.
- Backfill: `npm run backfill:ffs [-- --force] [-- --codes HHS,STR]` reads `INGEST_DATABASE_URL` (error naming the variable if unset, value never printed), loops codes, 300 000 ms timeout per code, skips a code whose last `ops.ingest_run` for `source = 'cwc-ffs:backfill:<code>'` is `ok` unless `--force`, then recomputes inflow for all touched days.

- [ ] **Step 1: Failing test** `runScheduledIngest uses a 10-day IST window` (fake db + fake fetcher capture `since`).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** `npm test`, `npm run typecheck`, `npm run build:check -w @koyna/api` — PASS.
- [ ] **Step 5: Commit** `feat(api): hourly FFS ingest cron and local backfill`

### Task 6: Public API `/api/v1`

**Files:**
- Create: `apps/api/src/routes/v1.ts`
- Modify: `apps/api/src/app.ts` (`createApp(curves, corsOrigin, getDb?: () => Promise<Db & { end?(): Promise<void> }>)`; mounts `/api/v1` only when `getDb` is given), `apps/api/src/index.ts` (passes a factory using `env.HD_API`)
- Test: `apps/api/test/v1.test.ts` (fake db)

**Interfaces:**
- Consumes: `Db`; views `api.reservoir_daily`, `api.ingest_status` (Task 2).
- Produces: `GET /api/v1/reservoir/daily?from&to` (default last 120 days; rows ordered by day), `GET /api/v1/reservoir/latest` (newest day with any measured value), `GET /api/v1/status`. Body `{ data, meta }` per Global Constraints; `labels = { level_m: "measured", storage_mcm: "measured", outflow_cumecs: "measured", inflow_measured_cumecs: "measured", inflow_derived_cumecs: "derived" }`; numbers stay `null` when null. Parameterised SQL only.

- [ ] **Step 1: Failing tests:** `daily returns rows and meta`; `daily rejects from after to` (400); `daily rejects more than 3660 days` (400); `daily rejects bad date` (400, `"2026-13-01"`); `latest returns one row or null`; `status returns ingest_status rows`; `responses are cacheable` (`cache-control` = `public, max-age=300`); `old routes work without a db` (`createApp(curves, origin)` → `/api/health` 200, `/api/v1/status` 404).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** `npm test`, `npm run typecheck`, `npm run build:check -w @koyna/api` — PASS.
- [ ] **Step 5: Commit** `feat(api): public v1 reservoir and status endpoints`

### Task 7: New website `apps/web` — Reservoir now

**Files:**
- Create: `apps/web` Next.js app (App Router, TypeScript strict, Tailwind): `package.json` (`@koyna/web`; scripts `dev`, `build`, `test`, `typecheck`, `check:no-literals`), `src/app/layout.tsx`, `src/app/page.tsx`, `src/lib/api.ts`, `src/lib/freshness.ts`, `src/lib/format.ts`, `src/components/{LabelChip,FreshnessPill,ValueCard,HistoryChart,HistoryTable,Disclaimer}.tsx`, `src/app/data.csv/route.ts` (CSV of exactly the API rows for the selected range), `scripts/no-hardcoded-numbers.mjs`
- Modify: `apps/web/README.md`; root `package.json` script `"dev:web": "npm run dev -w @koyna/web"`
- Test: `apps/web/test/*.test.ts(x)` with `tsx --test` (pure functions) and React server-render tests via `react-dom/server`

**Interfaces:**
- Consumes: Task 6 endpoints; env `API_BASE_URL` (server-side only).
- Produces:
  - `getDaily(from?: string, to?: string)`, `getLatest()`, `getStatus()` in `api.ts`, each returning `{ ok: true, data, meta } | { ok: false, error: string }`, fetch with `next: { revalidate: 300 }`
  - `freshness(newestObsTime: string | null, now: Date): "green" | "amber" | "red"` (thresholds from Global Constraints; null → red)
  - Page: value cards (level m; storage MCM and TMC via `MCM_PER_TMC` from `@koyna/hydrology`; inflow measured (CWC FIN) and inflow derived (ours) side by side; outflow), each with `LabelChip`, CWC date, QC flag; `FreshnessPill` with "last CWC reading" and "last checked"; range selector 30/120/365 days and all; `HistoryChart` (SVG: level line; FIN and derived inflow as two differently styled series; a null breaks the line; flagged derived points marked); `HistoryTable`; CSV link; `Disclaimer` with the exact copy and link; the `meta.note` line.
- Visual: evidence over decoration — white/neutral background, one accent, measured solid, derived dashed, no gradients or animated counters.

- [ ] **Step 1: Failing tests:** `freshness thresholds` (25 h → green, 26 h → amber, 49 h → amber, 50 h → red, null → red); `chart breaks line at null` (path for `[1, null, 3]` has two segments); `renders unavailable state` (page component given `{ ok: false }` → contains "Data unavailable" and no digits other than in the disclaimer/footer); `label chips present` (render with fixture → contains "measured" and "derived"); `no-hardcoded-numbers script fails on a literal` (temp file with `650.3` in a `.tsx` → exit 1; allowed: 0, 1, layout/style numbers in `className`, files under `test/`).
- [ ] **Step 2: Run** `npm test -w @koyna/web` — FAIL. **Step 3: Implement.** **Step 4: Run** `npm test -w @koyna/web`, `npm run typecheck`, `npm run build -w @koyna/web` (with `API_BASE_URL=http://127.0.0.1:9` so the build never reaches a real API and the page renders its unavailable state), `npm run check:no-literals -w @koyna/web` — PASS.
- [ ] **Step 5: Commit** `feat(web): new site — reservoir now, history, freshness, live API only`

### Task 8: Docs and live gate (controller)

**Files:**
- Modify: `AGENTS.md` (Current reality + Commands: `dev:web`, `backfill:ffs`), `docs/PROJECT_CONTEXT.md` (status rows), `docs/DECISIONS.md` (one row: slice 1 ingest/API/web), `README.md` map statuses, `apps/api` README if any, `.github/workflows/ci.yml` (add `npm run build -w @koyna/web` with `API_BASE_URL=http://127.0.0.1:9` and `npm run check:no-literals -w @koyna/web`)

- [ ] **Step 1 (implementer): docs + CI**, run `npm test`, `npm run typecheck`; commit `docs: slice 1 status, commands, CI web build`.
- [ ] **Step 2 (controller, user go-ahead):** apply 0005 to Neon branch `mig-0003`, run `test_schema.py` and the live ingest tests; then production apply + freeze pin `0005`.
- [ ] **Step 3 (controller, user go-ahead):** user creates login roles `rifs_ingest_worker` / `rifs_api_worker` in SQL with their own passwords; local end-to-end: backfill (user go-ahead), `npm run dev:api` + `npm run dev:web`, check the page against Neon numbers.
- [ ] **Step 4 (controller, user go-ahead):** Cloudflare Hyperdrive configs + Worker deploy; Vercel deploy.
