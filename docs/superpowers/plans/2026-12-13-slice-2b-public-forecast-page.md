# Slice 2B Public Forecast Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A public `/forecast` page in the new frontend that shows basic numbers only (level now, FRL, inflow now, a
4-day table), with the band and skill removed from the public API.

**Architecture:** The Hono API drops `p10`/`p90` and the `/forecast/skill` route (the helpers stay for the Slice 3
admin API). In `apps/web`, a zod-typed fetch layer reads `/api/v1/forecast/latest` and `/api/v1/reservoir/latest`,
pure presentation helpers turn responses into display rows and plain-word notices, and presentational components
render them inside the existing `AppShell`, `Card`, `Banner`, `Stat`, `ProvenanceChip`, `Table` components.

**Tech Stack:** Hono + zod (API), Next.js App Router server component, React 19, zod, `tsx --test` with
`react-dom/server` for render tests.

**Spec:** `docs/superpowers/specs/2026-12-13-slice-2b-forecast-page-design.md`

**Precondition (blocks Task 2 onward):** `feat/web-observability` is merged into `main`. Task 1 (API) does not need
it and can land first.

## Global Constraints

- Every number on the page is an API field shown as-is: no arithmetic on numbers (no "metres below FRL", no MCM
  conversion, no sums). Formatting (decimals, units) only.
- Each number carries a provenance chip (`measured` / `derived` / `forecast` / `reference`), its source and its time.
- Always shown above the numbers: the disclaimer from `meta.disclaimer` with a link to `meta.authority.url`, and the
  what-if note from `meta.scenarios` in plain words.
- Times are shown in IST (`Asia/Kolkata`); CWC day = 24 h ending 08:00 IST.
- Plain words for run flags: `missing_release` → "No recent CWC release; only the no-release scenario is shown.";
  `start_lag` and `stale_start` → "CWC data is behind; the level forecast is withheld."; `provisional_forcing` →
  "Some recent rain is provisional."
- Stale: recomputed at render as age = today (IST) − `meta.issue_day` in days; stale when age > N, N parsed from
  `meta.stale_rule` (`/stale when > (\d+)/`); if the rule cannot be parsed, use `meta.stale`. Banner text:
  "This forecast is {age} days old."
- Empty states: no run → "No forecast has run yet"; fetch fails, non-200, schema mismatch or `SITE.apiBaseUrl` empty
  → "Forecast service unavailable". Nothing cached is presented as live.
- No charts, no band, no skill, no past runs on the public page.
- API base: `SITE.apiBaseUrl` (`NEXT_PUBLIC_API_BASE_URL`) from `apps/web/src/lib/site.ts`. Fetch with
  `{ next: { revalidate: 300 } }`.
- Match the new frontend's style; do not reformat unrelated files.

## Review Focus

1. A run with `level` null (`start_lag`): the table must show inflow and replace both level columns with the withheld
   note, not blank cells or zeros. Test in Task 3.
2. A row where `det` is null for a day: the cell shows "—" with "no value", never 0. Test in Task 3.
3. Negative derived inflow now (dry season, e.g. −69.4): shown signed with its flags, not hidden or clipped. Test in
   Task 4.
4. `current_release` empty but `no_spill` present (`missing_release`): the current-release column reads "not
   available: no recent CWC release". Test in Task 3.
5. IST date rollover: at 2026-12-14T19:00Z (00:30 IST on 15 Dec) with issue day 2026-12-13 the age is 2 and the run
   is stale. Test in Task 3.

---

### Task 1: Public API drops the band and the skill route

**Files:**
- Modify: `apps/api/src/routes/forecast.ts`
- Test: `apps/api/test/forecast.test.ts`

**Interfaces:**
- Produces: `/api/v1/forecast/latest` with `data.inflow[]` items `{ cwc_day, lead_day, det }` only;
  `LATEST_LABELS` without `p10`/`p90`. `/api/v1/forecast/skill` → 404. `metrics`, `skillPerLead`, `SKILL_SQL`
  stay exported/defined for the Slice 3 admin API, with their unit tests.

- [ ] **Step 1: Write the failing tests** in `forecast.test.ts`:
  `"latest omits the band"`: fixture with quantile rows 10/90 present → every `data.inflow` item has exactly the keys
  `["cwc_day","det","lead_day"]` (sorted) and `meta.labels` has no `p10`/`p90`.
  `"skill is not public"`: `app.request("/api/v1/forecast/skill")` → status 404.
  Replace the existing route-level skill tests (`skill rejects window=7`, `skill computes nse per lead from fixture`,
  `skill defaults to 90 days`, the `from api.forecast_skill` SQL assertion) with direct tests of `skillPerLead` on the
  same fixture rows and expected values; drop the window-parsing tests. Update the `shapeLatest` tests that expect
  `p10`/`p90`.
- [ ] **Step 2:** `npm test -w @koyna/api` → the two new tests FAIL.
- [ ] **Step 3: Implement.** Restrict `LATEST_SQL` to `quantile_pct = -1` rows, drop `p10`/`p90` from `InflowStep`
  and `shapeLatest`, remove them from `LATEST_LABELS`, remove the `app.get("/skill", …)` registration and
  `skillQuery`. Add a one-line comment at `skillPerLead`: kept for the admin API (Slice 3, admin-only per DECISIONS
  2026-12-13).
- [ ] **Step 4:** `npm test` and `npm run typecheck` from the repo root → all pass.
- [ ] **Step 5: Commit** `feat(api): keep the forecast band and skill off the public API`.

### Task 2: Web forecast client and schemas

Start: branch `feat/slice-2b-forecast-page` from `main` after the precondition holds. Re-check that
`apps/web/src/lib/site.ts`, `components/ui/{Banner,Card,Stat,EmptyState,table}.tsx`,
`components/data/ProvenanceChip.tsx` exist on `main`; if a path moved, use the new path and note it in the commit.

**Files:**
- Modify: `apps/web/package.json` (dependency `zod`, devDependency `tsx`, script `"test": "tsx --tsconfig test/tsconfig.json --test test/*.test.ts test/*.test.tsx"`)
- Create: `apps/web/test/tsconfig.json` (extends `../tsconfig.json`, `"jsx": "react-jsx"`)
- Create: `apps/web/src/lib/forecast/schema.ts`, `apps/web/src/lib/forecast/client.ts`
- Create: `apps/web/test/fixtures/latest-normal.json`, `latest-missing-release.json`, `latest-start-lag.json`,
  `latest-none.json`, `latest-monsoon-above-frl.json`, `reservoir-latest.json`
- Test: `apps/web/test/forecast-client.test.ts`

Fixtures are copied from real response shapes: `latest-missing-release.json` is the 13 Dec 2026 production run
(inflow 1.1/1.1/1.0/1.0, no_spill 652.9, flags `["missing_release"]`); `reservoir-latest.json` is the 13 Dec row
(level 652.907, inflow_measured 0.0, inflow_derived null). The others are edited copies; the monsoon one has
no_spill levels 658.8, 659.6, 660.2, 660.9 with `above_frl` on the last three.

**Interfaces:**
- Produces: `ForecastLatest` and `ReservoirLatest` (zod-inferred types, unknown keys stripped);
  `type Loaded<T> = { ok: true; body: T } | { ok: false; reason: "unconfigured" | "unreachable" | "bad_response" }`;
  `loadForecastLatest(base?: string, f?: typeof fetch): Promise<Loaded<ForecastLatest>>`;
  `loadReservoirLatest(base?: string, f?: typeof fetch): Promise<Loaded<ReservoirLatest>>` (defaults:
  `SITE.apiBaseUrl`, global `fetch`).

- [ ] **Step 1: Write failing tests:** each fixture parses; `latest-none.json` (`data: null`) parses with
  `body.data === null`; empty base → `{ ok:false, reason:"unconfigured" }` without calling fetch; a fetch that throws
  → `"unreachable"`; status 500 → `"unreachable"`; `{ data: { run: 5 } }` → `"bad_response"`; the request URL is
  `${base}/api/v1/forecast/latest` and init includes `next.revalidate === 300`.
- [ ] **Step 2:** `npm test -w @koyna/web` → FAIL (module not found).
- [ ] **Step 3: Implement** the schemas (nullable numbers stay nullable; `level` nullable;
  `level_unavailable_reason` nullable string) and the two loaders.
- [ ] **Step 4:** `npm test -w @koyna/web` → PASS; `npm run typecheck` → 0 errors.
- [ ] **Step 5: Commit** `feat(web): typed client for the public forecast API`.

### Task 3: Presentation helpers

**Files:**
- Create: `apps/web/src/lib/forecast/present.ts`
- Test: `apps/web/test/forecast-present.test.ts`

**Interfaces:**
- Consumes: `ForecastLatest` from Task 2.
- Produces:
  `flagNotices(flags: string[]): string[]` (Global Constraints copy, in the order given there, unknown flags ignored);
  `staleInfo(meta: ForecastLatest["meta"], nowMs: number): { ageDays: number | null; stale: boolean }`;
  `forecastRows(data: NonNullable<ForecastLatest["data"]>): ForecastRow[]` where
  `ForecastRow = { cwcDay: string; inflow: number | null; noRelease: LevelCell; currentRelease: LevelCell }` and
  `LevelCell = { kind: "value"; level: number; aboveFrl: boolean } | { kind: "none"; note: string }`;
  `formatIst(iso: string): string` (e.g. `"13 Dec 2026, 05:30 IST"`);
  `formatCwcDay(day: string): string` (e.g. `"14 Dec"`).

- [ ] **Step 1: Write failing tests:**
  `flagNotices(["missing_release"])` equals the exact `missing_release` copy; `["start_lag","x"]` → one notice.
  `staleInfo({issue_day:"2026-12-13", stale_rule:"... stale when > 1", stale:false}, Date.parse("2026-12-14T19:00:00Z"))`
  → `{ ageDays: 2, stale: true }`; same at `"2026-12-14T10:00:00Z"` → `{ 1, false }`; unparsable rule → `stale`
  falls back to `meta.stale`; `issue_day` null → `{ ageDays: null, stale: false }`.
  `forecastRows` on missing-release → 4 rows `14 Dec..17 Dec`, inflow 1.1, `noRelease.level` 652.9,
  `currentRelease` `{ kind:"none", note:"not available: no recent CWC release" }`.
  On start-lag (`level` null) → both level cells `{ kind:"none", note:"withheld: CWC data is behind" }`.
  A day with `det` null → `inflow: null`. Monsoon → `aboveFrl` true on 15, 16, 17 Dec.
  `formatIst("2026-12-13T00:00:00Z")` → `"13 Dec 2026, 05:30 IST"`.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement.** Rows are keyed by `inflow[].cwc_day` joined with level steps by `cwc_day`; a level
  `cwc_day` missing from inflow still gets a row. `aboveFrl` comes from the `above_frl` row flag, never from comparing
  with FRL.
- [ ] **Step 4:** run → PASS.
- [ ] **Step 5: Commit** `feat(web): forecast presentation helpers`.

### Task 4: Page components

**Files:**
- Create: `apps/web/src/components/forecast/ForecastRunLine.tsx`, `ForecastNotices.tsx`, `ForecastNow.tsx`, `ForecastTable.tsx`
- Test: `apps/web/test/forecast-components.test.tsx`

**Interfaces:**
- Consumes: Task 2 types, Task 3 helpers; existing `Banner`, `Card`, `Stat`, `ProvenanceChip`, `Table*`.
- Produces: `ForecastRunLine({ run, issueDay })` (model, "Model run {formatIst(model_run_utc)}", "computed
  {formatIst(issued_at)}", "issued from CWC day {formatCwcDay(issueDay)}", `pipeline_version`);
  `ForecastNotices({ meta, flags, nowMs })` (disclaimer with authority link, what-if note, stale banner,
  flag notices); `ForecastNow({ reservoir, frlM, frlSource })` (tiles: level now M, FRL R, inflow measured M,
  inflow derived D with its flags, last CWC update in IST); `ForecastTable({ rows })` (columns: CWC day (08:00 IST) ·
  Inflow F m³/s · Level, no release F · Level, today's release held F; above-FRL cells carry the text "above FRL").

- [ ] **Step 1: Write failing render tests** with `renderToStaticMarkup`:
  missing-release fixture → markup contains "not an official warning" (case-insensitive), the authority URL, "652.9",
  "not available: no recent CWC release", and does not contain "p10", "p90", "<svg".
  Stale (now 2026-12-16T10:00Z) → contains "This forecast is 3 days old."
  Start-lag → contains "CWC data is behind" and no level number.
  Monsoon → "above FRL" appears 3 times.
  `ForecastNow` with inflow_derived −69.36 and flags `["time_gap"]` → contains "−69.4" or "-69.4" and "time_gap".
  Each tile and table header contains its provenance chip label.
  `ForecastRunLine` on the 13 Dec run → contains "13 Dec 2026, 05:30 IST" and "fc-1.0".
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement** the four components in the existing component style; numbers to 1 decimal for inflow,
  2 for levels (`num` from `lib/format.ts` if it fits).
- [ ] **Step 4:** run → PASS; typecheck 0.
- [ ] **Step 5: Commit** `feat(web): public forecast components`.

### Task 5: The `/forecast` page, cleanup, docs

**Files:**
- Modify: `apps/web/src/app/(public)/forecast/page.tsx` (replace)
- Delete (only if nothing else imports them — check with grep): `apps/web/src/lib/data/forecast.ts`,
  `apps/web/src/components/data/HindcastCharts.tsx`
- Modify: `docs/PROJECT_CONTEXT.md` (status), `docs/DECISIONS.md` (one row: public page live, hydrographs elsewhere
  on the site still public pending the separate task)
- Test: `apps/web/test/forecast-page.test.tsx`

**Interfaces:**
- Consumes: Tasks 2–4.
- Produces: `export default async function ForecastPage()`; `export const revalidate = 300`; metadata title
  "4-Day Forecast".

- [ ] **Step 1: Write failing tests** for an exported `ForecastView({ latest, reservoir, nowMs })` (the page's pure
  body): `latest` unconfigured → "Forecast service unavailable"; `data: null` → "No forecast has run yet" and still
  the disclaimer; normal → layout has a two-column grid class (`lg:grid-cols`) with the table first in source order.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement** `ForecastView` and the page (fetches both loaders in parallel, passes `Date.now()`).
  Layout B: left `ForecastTable` (wider), right `ForecastNow`; one column below `lg`.
- [ ] **Step 4:** `npm test`, `npm run typecheck`, `npm run build -w @koyna/web` → pass. Then run the web app against
  a local API (`npm run dev:api` with the test branch database) and check `/forecast` in the browser in light and
  dark at desktop and 375 px; every number matches the API response.
- [ ] **Step 5: Commit** `feat(web): public 4-day forecast page`.
