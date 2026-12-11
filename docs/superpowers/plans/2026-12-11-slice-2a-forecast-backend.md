# Slice 2 Part A — Forecast backend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A daily, idempotent forecast run writes the GR4J inflow forecast and two routed level scenarios to Neon. Every forecast is scored against CWC sensors and served read-only at `/api/v1/forecast/*`.

**Architecture:**
- **Pipeline:** a Python pipeline in `models/koyna_model/` runs on GitHub Actions. Its pieces are pure functions for time, fetch, model and routing, plus one runner that does the I/O. The runner writes `fc.*` as role `rifs_forecast`.
- **Database:** revision 0006 adds run provenance, the two-scenario key, and the `api.forecast_latest` / `api.forecast_skill` views.
- **API:** the Hono Worker serves the views. It uses the same envelope as Slice 1.

**Tech Stack:** Python 3.12 (numpy, pandas, psycopg 3, stdlib urllib), Alembic raw SQL, TypeScript Hono + zod, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-11-slice-2-forecast-design.md`. §6, "Settled after the builder check", overrides §4 where they differ.

## Global Constraints

- **Times and lead days**
  - Every timestamp is `timestamptz`/UTC.
  - Open-Meteo is requested with `timezone=GMT`. Open-Meteo labels each hourly sum by its END (label = hour end, no shift; same as calibration forcing.py). [amended 2026-12-11: the original "label = hour start, add 1 h" was wrong]
  - CWC day D = hour-ends in (D−1 02:30 UTC, D 02:30 UTC]. A daily `valid_time` = D 02:30 UTC.
  - One ECMWF run a day: the 00 UTC run of model `ecmwf_ifs025`. `model_run_utc` is read from Open-Meteo metadata.
  - Issue state = the end of the last complete CWC day t. Lead k (k = 0..3) = CWC day t+1+k.
- **Model and hydraulics**
  - GR4J parameters and the multiplier `m` come from `data/reference/forecast/gr4j_lumped_ecmwf.json`. Bias factors (per model, per lead 0..3) come from `data/reference/forecast/forecast_rain_factors.json`.
  - Forecast inflow is net of the western powerhouse draw: `I = (Q_mm·(895.25 − A_lake) + P_mm·A_lake)·1e3/86400`, with P = bias-corrected rain, as in `forecast_bias.py`.
  - Release scenarios are exactly `current_release` (fixed release = last CWC FOL, falling back to FOU) and `no_spill` (fixed release 0).
  - In both scenarios all 6 gates are closed and lake evaporation is 0 mm.
  - A level above FRL 659.43 m is kept and flagged `above_frl`.
- **Labels and quantiles**
  - Quantiles: inflow `-1` deterministic, plus `10`/`90` only in Jun–Oct; level `-1` only.
  - Labels: every forecast number is `forecast`. Validation targets are CWC `HHS` (level), CWC `FIN` and derived inflow.
- **Run status and flags**
  - A run is `ok` only after all its rows are written in one transaction. A failure leaves `status = 'failed'`, writes no forecast rows, and leaves `api.forecast_latest` unchanged.
  - If the last complete CWC day is older than 2 days, write inflow only and set `inputs.stale_start = true`.
  - `fc.run.state` and `fc.run.inputs` never appear in an `api.*` view.
- **Security**
  - Role `rifs_forecast` may write `fc.*` and read `api.reservoir_daily`, nothing more. The login role is created by the user.
  - Secret `FORECAST_DATABASE_URL` exists only in GitHub Actions.
  - Logs never print URLs, connection strings or `clientIpAddress`. Errors are logged by tag only.
- **Efficiency:** HTTP timeout 30 s, 3 retries with backoff (2 s, 4 s, 8 s), grid points in chunks of 25, job `timeout-minutes: 10`, one insert per table per run.
- **Never** commit `.env*`, raw CWC data, forcing caches or `docs/orw/`. No live database, deploy or secret action from implementers; the live gates are the controller's (Task 8).

## Review Focus

1. Open-Meteo returns a partial last day (fewer than 24 hours) → that lead is missing, never a partial sum (Task 3 test `partial day is NaN`).
2. The metadata reports a run that is not 00 UTC, or is older than 30 h → the run fails with tag `stale_model_run` (Task 3 test `rejects non-00Z and old runs`).
3. CWC has no FOL or FOU for the last day → `current_release` cannot be routed. Write `no_spill` only and set `inputs.missing_release = true` (Task 4 test `missing fol routes no_spill only`).
4. The same ECMWF run triggered twice (cron plus a manual dispatch) → one `fc.run` row, and the second invocation exits 0 as `skipped` (Task 6 test `second run is skipped`).
5. Forecast rain is NaN for a lead → that lead's inflow and level are NULL, never 0, and later leads are NULL too, because the state cannot advance (Task 4 test `nan rain stops the chain`).

---

### Task 1: Time rules (`forecast_time.py`)

**Files:**
- Create: `models/koyna_model/forecast_time.py`
- Test: `models/tests/test_forecast_time.py` (script style like `test_gr4j.py`, also pytest-compatible)

**Interfaces:**
- Produces:
  - `cwc_day_of(hour_end_utc: pd.Series) -> pd.Series` (dtype date)
  - `cwc_day_end_utc(d: date) -> datetime` (tz-aware UTC, 02:30)
  - `last_complete_cwc_day(now_utc: datetime) -> date`
  - `lead_of(run_init_utc: datetime, d: date) -> int`, defined as `(d − run_init_utc.date()).days − 1`

- [ ] **Step 1: Failing tests**
  - `test_edges`: hour-ends 2026-07-10T02:29Z, 02:30Z and 02:31Z → CWC days 07-10, 07-10, 07-11.
  - `test_end_utc`: `cwc_day_end_utc(2026-07-10) == 2026-07-10T02:30:00+00:00`.
  - `test_last_complete`: `now` 2026-07-10T02:29Z → 07-09; 02:30Z → 07-10; 08:30Z → 07-10.
  - `test_lead`: run 2026-07-10T00Z → day 07-11 is lead 0, 07-14 is lead 3.
  - `test_matches_ist_bucketing`: for 48 hourly IST hour-ends, `forcing.cwc_day(ist)` equals `cwc_day_of(ist converted to UTC)`.
- [ ] **Step 2: Run** `python models/tests/test_forecast_time.py`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the four functions. Reject naive datetimes with `ValueError`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(models): forecast time rules (UTC, CWC day, lead day)`

### Task 2: Committed forecast inputs and inflow band

**Files:**
- Create:
  - `models/koyna_model/export_forecast_refs.py`
  - `data/reference/forecast/{gr4j_lumped_ecmwf.json, forecast_rain_factors.json, catchment_points.csv, inflow_band.json}`
  - `models/requirements.txt` (`numpy`, `pandas`, `scipy`, `psycopg[binary]>=3.2`)
- Modify: `models/koyna_model/forecast_bias.py` (it also writes per-lead inflow ratio quantiles)
- Test: `models/tests/test_forecast_refs.py`

**Interfaces:**
- Produces:
  - `load_forecast_refs(root: Path) -> ForecastRefs`, a dataclass with `x1, x3, x4, m, factors: dict[str, dict[int, float]], points: pd.DataFrame[lat, lon, cw], band: dict[int, tuple[float, float]]`
  - `band` maps a lead day to (p10 ratio, p90 ratio) of forecast/derived inflow over monsoon hindcast days.
- Source data is the local git-ignored `data/model` and `data/forcing`. The export script reads them from `KOYNA_DATA_DIR` (default `<repo>/data`). This is the only task that needs local data. The committed outputs are derived parameters and coordinates, not CWC data.

- [ ] **Step 1: Failing tests**
  - `test_refs_load`: x4 lies in (0.5, 4.0), m in (0.8, 3.0), the factors contain `ecmwf_ifs025` with leads 0..3, and the point weights `cw` sum to 1 ± 1e-6.
  - `test_band_ordered`: p10 < 1 < p90 for every lead.
  - `test_no_cwc_columns`: no reference file contains `cwc_`, `FIN`, `HHS` or `clientIpAddress`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement**
  - `export_forecast_refs.py`: points and weights are built exactly as in `forecast_bias.fetch` (`cw`).
  - `forecast_bias.py`: compute the band from the hindcast it already builds, as ratio quantiles over monsoon days with derived inflow > 50 m³/s.
  - Run the export once locally and commit the four files.
- [ ] **Step 4: Run** the tests, plus `python models/tests/test_forecast_bias.py`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(models): committed forecast inputs and inflow band`

### Task 3: Open-Meteo fetchers (`forecast_fetch.py`)

**Files:**
- Create: `models/koyna_model/forecast_fetch.py`, `models/tests/fixtures/openmeteo_*.json` (small recorded responses, 2 points)
- Test: `models/tests/test_forecast_fetch.py`

**Interfaces:**
- Consumes: `cwc_day_of`, `lead_of` (Task 1); `ForecastRefs.points` (Task 2).
- Produces:
  - `GetJson = Callable[[str], object]`
  - `http_get_json(url) -> object` (30 s timeout, 3 retries; the URL never appears in raised messages)
  - `model_run_utc(get: GetJson, model: str = "ecmwf_ifs025", now_utc: datetime) -> datetime`. Source: `https://api.open-meteo.com/data/{model}/static/meta.json`, field `last_run_initialisation_time`. It raises `FetchError("stale_model_run")` if the run is not at 00:00 UTC or is older than 30 h.
  - `forecast_daily(get, points, model, run_init) -> pd.DataFrame`: index = CWC day; columns `rain_mm` and `et0_mm`; only leads 0..3; a lead missing any of its 24 hours is NaN.
  - `archive_daily(get, points, start: date, end: date) -> pd.DataFrame`, with the same columns, from the archive API with model `ecmwf_ifs`. Days the archive does not cover yet are absent.
  - `class FetchError(Exception)`, whose message is a short tag.

- [ ] **Step 1: Failing tests**
  - `test_requests_gmt`: every URL built has `timezone=GMT`.
  - `test_daily_sums_from_fixture`: the fixture day's sum equals a hand-computed value, ±1e-9.
  - `test_partial_day_is_nan`.
  - `test_rejects_non_00z_and_old_runs`.
  - `test_chunks_of_25`: 60 points → 3 requests per variable set.
  - `test_error_has_no_url`: a fake `get` raising with a URL in its message → `FetchError` whose `str` contains no `http`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Weights come from `points.cw`. The hour-start + 1 h rule and `cwc_day_of` come from Task 1. Do not reuse `forcing.py` request code, because it asks for IST.
- [ ] **Step 4: Run.** Expected: PASS, with no network (fixtures only).
- [ ] **Step 5: Commit** `feat(models): Open-Meteo forecast and archive fetchers in UTC`

### Task 4: Forecast core, pure (`forecast_core.py`)

**Files:**
- Create: `models/koyna_model/forecast_core.py`
- Test: `models/tests/test_forecast_core.py`

**Interfaces:**
- Consumes: `GR4J`, `GR4JState` (`gr4j.py`); `route_level_pool`, `load_params` (`hydraulics.py`); `ForecastRefs` (Task 2).
- Produces:
  - `state_to_json(s: GR4JState) -> dict` and `state_from_json(d: dict) -> GR4JState`, which round-trip exactly.
  - `advance(refs, state, P_mm: Sequence[float], E_mm: Sequence[float]) -> GR4JState`, with P already multiplied by m.
  - `forecast_inflow(refs, state, rain_by_lead: list[float], et_by_lead: list[float], a_lake_km2: float, model: str) -> list[float | None]`: corrected rain = `factor[model][k]·rain_k`; inflow per the Global Constraints formula; a NaN rain gives None for that lead and every later lead.
  - `inflow_band(inflow: list[float | None], refs, month: int) -> dict[int, list[float | None]] | None`: returns quantiles {10, 90}, or None outside Jun–Oct.
  - `route_scenarios(start_level_m: float, inflow: list[float | None], release_cumecs: float | None, curve, hyd) -> dict[str, list[dict]]`. Keys are `current_release` and `no_spill`; each step is `{level_m, storage_mcm, flags: list[str]}`. A missing release yields `no_spill` only. Routing stops at the first None inflow; later steps are None.

- [ ] **Step 1: Failing tests**
  - `test_state_roundtrip`.
  - `test_inflow_matches_manual_steps`: equals a manual `GR4J.step` loop combined with the formula, within 1e-9.
  - `test_nan_rain_stops_the_chain`.
  - `test_no_spill_ge_current`: holds at every lead for 3 inflow series, including a negative inflow.
  - `test_mass_closes`: `|closure_mcm| < 1e-6` at every step.
  - `test_above_frl_flagged_not_capped`.
  - `test_missing_fol_routes_no_spill_only`.
  - `test_band_none_outside_monsoon`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Routing uses `dt_hours=24`, `gate_openings_m=[0]*6` and `evaporation_mm=0`. The curve is `data/reference/koyna_reservoir_curve.csv`; the hydraulic parameters are `data/reference/koyna_hydraulics.json`.
- [ ] **Step 4: Run** the tests, plus `python models/tests/test_hydraulics.py` and `python models/tests/test_gr4j.py`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(models): forecast core (GR4J lead run, band, two routed scenarios)`

### Task 5: Revision 0006 (forecast provenance, scenarios, skill, role)

**Files:**
- Create: `packages/db/migrations/sql/0006_forecast.sql`, `packages/db/migrations/versions/0006_forecast.py`
- Modify: `packages/db/tests/test_schema.py` (set `HEAD = "0006"` and add tests)

**Interfaces:**
- Produces:
  - **`fc.run`:** gains `model_run_utc timestamptz not null` (the table is empty), `state jsonb`, `inputs jsonb` and `unique (model, model_run_utc, pipeline_version)`.
  - **`fc.level`:** `release_plan text not null check (release_plan in ('current_release','no_spill'))` joins its PK.
  - **`ref.subbasin`:** seeded with `catchment` (area 895.25).
  - **Role `rifs_forecast` (NOLOGIN):**
    - Privileges: usage on `fc`; select/insert/update on `fc.run`; select/insert on `fc.rain`, `fc.inflow` and `fc.level`; usage on schema `api`; select on `api.reservoir_daily`; usage on the `fc.run` id sequence.
    - RLS policies on the four `fc` tables, following the 0002 pattern.
  - **`api.forecast_latest`** (recreated): newest `ok` run per model, ordered by `model_run_utc desc`. Columns: model, model_run_utc, issued_at, pipeline_version, valid_time, cwc_day (IST date of valid_time − 1 s), lead_day, quantile_pct, inflow_cumecs, release_plan, level_m, storage_mcm, label `'forecast'`, disclaimer_key. No state or inputs.
  - **`api.forecast_skill`** (new): one row per (`ok` run, lead_day, cwc_day) where `api.reservoir_daily` has that day. Columns:
    - `inflow_fc`, at quantile −1
    - `level_fc`, from `current_release` only
    - `level_hhs`, `inflow_fin`, `inflow_derived`, `derived_flags`
    - `label` `'forecast_vs_measured'`
  - Grants: select on both views to `rifs_api` and `rifs_admin`.

- [ ] **Step 1: Failing live tests** (they skip without `TEST_DATABASE_URL`):
  - `test_forecast_role_writes_fc_only`: `rifs_forecast` can insert into `fc.run`; inserting into `obs.reading` or `der.inflow` gives 42501.
  - `test_two_scenarios_per_valid_time`.
  - `test_unique_model_run`: a duplicate gives 23505.
  - `test_latest_hides_failed_and_state`.
  - `test_skill_pairs_lead_with_cwc_day`: a seeded run plus a seeded reading pair the right day.
  - `test_api_cannot_read_fc_tables`.
- [ ] **Step 2: Run** `python packages/db/tests/test_migrations.py` (offline, pin) and `python packages/db/tests/test_schema.py` (skips). Expected: the offline test FAILS until the pin exists.
- [ ] **Step 3: Implement** the SQL and the revision. Pin the sha256 with `sqlfile.sha256`. Do not add 0006 to FROZEN_PINS.
- [ ] **Step 4: Run** the offline tests. Expected: PASS. The live run is the controller's gate (Task 8).
- [ ] **Step 5: Commit** `feat(db): revision 0006 forecast provenance, scenarios, skill view, forecast role`

### Task 6: Pipeline runner and CLI (`forecast_run.py`)

**Files:**
- Create: `models/koyna_model/forecast_run.py`
- Test: `models/tests/test_forecast_run.py` (fake db and fake `get`; live test skips without `TEST_DATABASE_URL`)

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces:
  - `PIPELINE_VERSION = "fc-1.0"`
  - `run(db, get: GetJson, now_utc: datetime, refs, curve, hyd, force: bool = False) -> RunResult`, where `RunResult = {status: 'ok'|'skipped'|'failed', run_id: int | None, tag: str | None}`
  - CLI `python -m koyna_model.forecast_run [--force]`. It reads `FORECAST_DATABASE_URL`, prints one line `forecast <status> <model_run_utc> <tag>`, and exits 1 on `failed`.
- Steps follow spec §4.2 as amended by §6:
  1. Read the latest CWC day from `api.reservoir_daily`.
  2. Read `model_run_utc`; skip if it exists unless `force` (force bumps `pipeline_version` to `fc-1.0+force<N>`).
  3. Load the last `ok` run's checkpoint state from `fc.run.state['checkpoint']`, or warm up 365 days if it is missing or older than 14 days.
  4. Advance over archive days to the new checkpoint, then over provisional days (lead-0 rain × factor) to t.
  5. Fetch the forecast.
  6. Compute inflow, band and scenarios.
  7. In one transaction: insert `fc.run` with status `running`, batch-insert rain (subbasin `catchment`), inflow and level, then update to `ok` with `state` = {checkpoint, run} and `inputs` (cwc_day, hhs, fol, factors and params versions, flags).
  8. On any exception: roll back, insert a `failed` run with `inputs.error_tag`, and return `failed`.

- [ ] **Step 1: Failing tests**
  - `test_happy_path_writes_ok_run`: the fake db receives 1 run, 4 inflow rows (plus 8 band rows in July) and 8 level rows.
  - `test_second_run_is_skipped`.
  - `test_fetch_failure_leaves_failed_and_no_rows`.
  - `test_stale_start_writes_inflow_only` (last CWC day is 3 days old).
  - `test_log_line_has_no_url_or_secret`.
  - `test_checkpoint_not_moved_by_provisional_days`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Use a psycopg connection behind a small `Db` protocol (`fetch(sql, params)`, `transaction()`) so the tests can pass a fake. Parameterised SQL only.
- [ ] **Step 4: Run** all `models/tests/*.py`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(models): daily forecast runner, idempotent, one transaction`

### Task 7: Public API `/api/v1/forecast/*` and the workflow

**Files:**
- Create:
  - `apps/api/src/routes/forecast.ts`
  - `apps/api/test/forecast.test.ts`
  - `.github/workflows/forecast.yml`
- Modify:
  - `apps/api/src/app.ts` (mount under the v1 db factory)
  - `.github/workflows/ci.yml` (install `models/requirements.txt` and run `models/tests/*.py`)

**Interfaces:**
- Consumes: the views from Task 5; `Db` and `safeErrorTag` (Slice 1).
- Produces:
  - `GET /api/v1/forecast/latest` → `data = { run: {model, model_run_utc, issued_at, pipeline_version}, inflow: [{cwc_day, lead_day, p50|det, p10, p90}], level: { current_release: [...], no_spill: [...] } | null, level_unavailable_reason: string | null }`.
  - `GET /api/v1/forecast/skill?window=30|90|365` (default 90) → per lead_day: `{ n, level_mae_m, level_bias_m, inflow_nse_fin, inflow_nse_derived, inflow_bias_fin }`. NSE is null when n < 5. `time_gap`-flagged derived days are excluded from the derived NSE.
  - `meta`: the Slice 1 envelope, with `labels` marking every number `forecast`; `note` = `Forecast, not an official warning. Level scenarios assume the stated release; no_spill is an upper bound.`
  - `forecast.yml`: cron `30 8 * * *`, `workflow_dispatch` with input `force` (boolean), `timeout-minutes: 10`, `permissions: contents: read`, and `FORECAST_DATABASE_URL` from secrets. It runs only the CLI.

- [ ] **Step 1: Failing tests** (fake db):
  - `latest returns run, inflow, both scenarios`
  - `latest with stale start returns level null and reason`
  - `latest with no run returns data null`
  - `skill rejects window=7` (400)
  - `skill computes nse per lead from fixture` (hand-computed value)
  - `cache-control public max-age 300`
- [ ] **Step 2: Run** `npm test -w @koyna/api`. Expected: FAIL.
- [ ] **Step 3: Implement** with parameterised SQL. NSE = 1 − Σ(f−o)² / Σ(o−ō)², computed in TypeScript over the window rows.
- [ ] **Step 4: Run** `npm test`, `npm run typecheck` and `npm run build:check -w @koyna/api`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): public forecast latest and skill endpoints; forecast workflow`

### Task 8: Docs and live gates (controller)

**Files:**
- Modify: `AGENTS.md` (current reality; the forecast command), `docs/PROJECT_CONTEXT.md`, `docs/DECISIONS.md` (Slice 2 design row), `README.md`

- [ ] **Step 1 (implementer):** update the docs (nothing is claimed live), then run `npm test`, `npm run typecheck` and the `models/tests/*.py` scripts. Commit `docs: slice 2A forecast backend status`.
- [ ] **Step 2 (controller, user go-ahead):** apply 0006 on `mig-0003` and run `test_schema.py` live. Then apply 0005 and 0006 to production and freeze both pins.
- [ ] **Step 3 (controller, user go-ahead):** the user creates `rifs_forecast_worker in role rifs_forecast` and adds the GitHub secret. Run the CLI once locally against `mig-0003`, then `workflow_dispatch` against production.
- [ ] **Step 4:** Part B (forecast page) gets its own plan once a real run exists.
