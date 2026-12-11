# Slice 2 — Forecast: inflow (GR4J) and reservoir level (level-pool routing)

| | |
|---|---|
| Date | 2026-12-11 |
| Status | approved 2026-12-11 |
| Builds on | Slice 1 (CWC FFS ingest → Neon → `/api/v1` → `apps/web`), revisions 0001–0005, `models/koyna_model` (GR4J, calibration, forecast rain bias, hydraulics hyd-1.0) |
| Order | **Part A backend first** (database, pipeline, validation, API, security); **Part B frontend** after Part A runs on real data. Admin login and dashboard are Slice 3. |

## 1. Intent

Koyna is a flood-control structure: it stores monsoon water. The public question is how much water is coming in
and how high the reservoir will rise. Slice 2 forecasts both, every day, and checks every forecast against the
CWC sensors at the dam once the real data arrives.

1. **Inflow forecast** (forecast): the calibrated lumped daily GR4J run on bias-corrected ECMWF forecast rain.
2. **Level forecast** (forecast): that inflow routed through the reservoir (level-pool routing) under two stated
   release scenarios.
3. **Validation**: each forecast scored against CWC **HHS** (the level sensor at the dam), CWC **FIN** and our
   derived inflow, per lead day.

Success: every day the site shows the next days' inflow and level, labelled `forecast`, with the run time and the
release assumption, plus an honest record of how good past forecasts were against CWC.

## 2. Goals, non-goals, anti-goals

Goals (Part A, backend)
- A scheduled pipeline (Python, GitHub Actions, daily) writes one forecast run per ECMWF run to `fc.*`.
- Two level scenarios per run (user decision 2026-12-11, option B):
  - `current_release`: CWC FOL outflow of the latest CWC day held constant.
  - `no_spill`: FOL outflow = 0; the reservoir stores everything. An upper bound on level, not a prediction.
- A skill view that pairs each forecast with the measured value for the same CWC day and lead.
- Public API: `/api/v1/forecast/latest` and `/api/v1/forecast/skill`, read-only, from `api.*` views.
- Security: a forecast writer role that can write only `fc.*`; its connection string lives only as a GitHub
  Actions secret.

Goals (Part B, frontend, separate plan after Part A runs)
- A forecast page on the new `apps/web`: measured history, then forecast inflow and both level scenarios, the
  validation record, the disclaimer.

Non-goals
- Admin login and dashboard, private API, re-run buttons (Slice 3).
- Hourly GR4H, semi-distributed 19-unit model, ensembles, ML.
- Operator release prediction or a rule curve (no data).
- Western powerhouse draw (CEA ingest not built; see §4.5).
- HEC-RAS (dropped 2026-12-11), HAND, 3D.

Anti-goals (failure even if it "works")
- A forecast shown or stored without its run time, ECMWF run time, model and pipeline version.
- A UTC/IST slip: rain counted in the wrong CWC day, or a forecast shifted by a day.
- The `no_spill` scenario presented as what will happen.
- A forecast validated against itself or against model rain instead of CWC sensors.
- A failed or partial run visible as the latest forecast.
- A forecast labelled `measured` or `derived`, or drawn on the same axis without a label.

## 3. Approaches considered (where the forecast runs)

| Approach | Trade-off | Verdict |
|---|---|---|
| **A. Python on GitHub Actions, daily** | Runs the calibrated, validated Python code unchanged; heavy compute off the Worker (AGENTS rule 6). Second runtime; DB secret in GitHub; schedule drift of minutes (fine for daily). | **Chosen** (user 2026-12-11) |
| B. Port GR4J, bias and warm-up to TypeScript, Worker cron | One runtime; but a rewrite plus a golden fixture to keep it equal to Python, i.e. a new place for bugs. | Rejected |
| C. Python forecast, TypeScript routing | Splits one calculation across two runtimes for no gain. | Rejected |

## 4. Design

### 4.1 Time rules (single source; tests pin each)
- ECMWF runs are initialised at **00/06/12/18 UTC** (= 05:30/11:30/17:30/23:30 IST), never "IST 0/6/12/18".
- Open-Meteo is requested with `timezone=GMT`; every hourly value is a UTC timestamp. The current
  `forcing.py` requests `Asia/Kolkata`; the pipeline must not; the existing calibration is unaffected because
  `cwc_day` buckets it the same, which a test confirms on one archived day.
- A **CWC day** D is the 24 h ending **08:00 IST on D = 02:30 UTC on D**. Daily rain for D = sum of hourly
  rain with valid hour in (02:30 UTC D−1, 02:30 UTC D]. One function does this; Python and the API agree on it.
- `fc.*.valid_time` for a daily value = 02:30 UTC of its CWC day (the end of the day, like the CWC reading).
- Stored: `fc.run.issued_at` (when we ran), `fc.run.model_run_utc` (the ECMWF initialisation used, read from
  Open-Meteo's model metadata, not guessed). Everything is `timestamptz`; the site shows IST with "IST".
- Lead day L of a run = the CWC day L days after the last complete CWC day at issue time. Lead 0 is today's CWC
  day (ending 08:00 IST tomorrow); leads 0–3 are produced (the bias factors cover 0–3, 96 h ⊇ 90 h).

### 4.2 Pipeline (`models/koyna_model/forecast_run.py`, new; GitHub Actions `forecast.yml`)
One run, in order; any failure marks the run `failed` and writes no rows that the views would show:
1. Read the latest CWC state from Neon (`api.reservoir_daily`): last complete CWC day, HHS, FOL. If the latest
   CWC day is older than 2 days, the run still forecasts inflow but marks level scenarios `stale_start`.
2. Read ECMWF model metadata; skip if a run for this `model_run_utc` already exists (idempotent).
3. Fetch forecast hourly rain (UTC) for the catchment grid points, area-weighted to the lumped catchment.
4. Bias-correct per lead day with the committed factors; the multiplier `m` from calibration applies as in
   `forecast_bias.py` (exact formula reused, not re-derived).
5. Warm-up: GR4J state from the calibrated run up to the last complete CWC day on the calibration forcing.
6. Run GR4J 4 days → inflow forecast (m³/s, net of the western powerhouse draw, like FIN and our derived inflow).
7. Route each scenario with `route_level_pool` from the measured HHS → level and storage per lead day.
8. Write `fc.run` (`running` → rows → `ok`) in one transaction.

Efficiency (user requirement: workers and scripts written efficiently)
- One HTTP request per chunk of grid points per API, with timeout, bounded retries with backoff, and a total job
  budget (fail at 10 min). Daily job target: under 2 minutes.
- Warm-up does not refetch a year of history each day: the run reads the previous `ok` run's stored GR4J end state
  (`fc.run.state` jsonb) and advances it over the days since, using the calibration forcing for those days; it falls
  back to a full 365-day warm-up only when no usable state exists (first run, or a gap > 14 days).
- Writes are batched (one insert per table per run).

Committed inputs (small, derived, not raw CWC data; moved to `data/reference/` so Actions can run):
GR4J parameters (`gr4j_lumped_ecmwf.json`), forecast rain factors (`forecast_rain_factors.json`), grid points
and their weights. Raw forcing caches stay git-ignored.

### 4.3 Uncertainty band
Deterministic GR4J output is stored as `quantile_pct = -1`. A p10/p90 band is derived from the hindcast errors
already computed in `forecast_bias.py` (empirical ratio quantiles per lead day, monsoon only) and stored as
10/90. Outside the monsoon no band is stored (too few events); the site then shows the deterministic line only.

### 4.4 Database (revision 0006)
- `fc.run`: add `model_run_utc timestamptz`, `state jsonb` (GR4J end state, not public), `inputs jsonb`
  (start HHS, FOL, CWC day, factors version, params version).
- `fc.level`: add `release_plan` to the primary key (two scenarios per valid_time) with a check
  `release_plan in ('current_release', 'no_spill')`.
- `fc.rain`: lumped catchment rain needs a `ref.subbasin` row; seed `catchment` (area 895.25 km²) as the lumped
  unit (the 19 units come later).
- `api.forecast_latest` updated: newest `ok` run per model; inflow and both level scenarios with labels
  `forecast`, `issued_at`, `model_run_utc`, `pipeline_version`, release plan.
- `api.forecast_skill` (new): for every `ok` run and lead day whose CWC day has data, forecast vs CWC HHS (level,
  `current_release` scenario only), vs CWC FIN and vs derived inflow; the API aggregates error, bias and NSE per
  lead over a chosen window.
- Role: group `rifs_forecast` (NOLOGIN): insert/update on `fc.*`, select on `api.reservoir_daily`; nothing else.
  Login role `rifs_forecast_worker in role rifs_forecast` created by the user in SQL with their own password.

### 4.5 Hydrology rules
- Forecast inflow is net of the western powerhouse draw, the same quantity as FIN and the derived inflow, so it is
  routed against FOL-based outflow only. Both scenarios state this in one line.
- `no_spill` uses the hyd-1.0 curve and level-pool routing with outflow 0; the result may exceed FRL; the API
  returns FRL so the site can draw it. It is labelled "upper bound if nothing is released".
- Mass balance closes per step (routing tests already enforce it); a step that does not close fails the run.

### 4.6 Public API (`apps/api`, `/api/v1`)
- `GET /api/v1/forecast/latest` → run metadata + inflow (p10/p50/p90 or deterministic) + level per scenario.
- `GET /api/v1/forecast/skill?window=30|90|365` → per lead day: n, mean error, bias, NSE vs HHS / FIN / derived.
- Same envelope and rules as Slice 1 (`meta` with labels, `Cache-Control`, zod, 400 on bad input). Every forecast
  number labelled `forecast`; the disclaimer note is in `meta`.

### 4.7 Security
- GitHub secret `FORECAST_DATABASE_URL` (login role `rifs_forecast_worker`); never echoed; the workflow masks it;
  errors logged by tag only (as Slice 1).
- The API role reads only the new views; `fc.run.state` and `inputs` are not in any public view.
- No public write endpoint; manual re-runs are `workflow_dispatch` by the maintainer until Slice 3.

### 4.8 Frontend (Part B, planned after Part A runs on real data)
Forecast page: measured history (solid) → forecast inflow (dashed, band) → level scenarios (two labelled lines,
FRL line), run time in IST, "Not an official warning" disclaimer, and a "How good were past forecasts" panel from
`/forecast/skill`. No number on the page that is not from the API.

## 5. Verification
- Time: unit tests for UTC→CWC day bucketing (02:29/02:30/02:31 UTC edges, a day crossing midnight IST), lead-day
  numbering, and ECMWF run times.
- Reproduction: for a fixed archived issue day, the pipeline's inflow equals `forecast_bias.py`'s hindcast inflow
  for that day (same function, no drift).
- Routing: both scenarios close mass; `no_spill` ≥ `current_release` at every lead.
- Idempotency: running twice for one ECMWF run writes one `fc.run`.
- Failure: a failed fetch leaves the run `failed` and `api.forecast_latest` unchanged.
- Live on a Neon branch before production; skill view against seeded CWC rows.

## 6. Settled after the builder check (Claude's calls; these override §4 where they differ)

1. **Lead days follow the bias-fit convention exactly.** The issue state is the end of the last complete CWC
   day t (HHS at 08:00 IST on t). Lead k is CWC day t+1+k, k = 0..3, built from the same Open-Meteo fields and
   hour mapping as `forecast_bias.py`. One shared function serves the fit, the live pipeline and the skill view.
   The §5 reproduction test pins it. This replaces the two lead-0 sentences in §4.1.
2. **Primary model: `ecmwf_ifs025`.** It has two training monsoons and a held-out test, whereas `ecmwf_ifs` is
   in-sample on one monsoon. The bias factors map it onto the calibration rain, so GR4J is unchanged. The factor
   key and the model are stored in `fc.run`. `ecmwf_ifs` can be added later as a second model.
3. **Warm-up forcing on Actions.** The grid points and weights go to `data/reference/`. For days since the
   stored state, the job fetches rain and ET0 from the calibration source (Open-Meteo archive, `ecmwf_ifs`, UTC).
   - Days the archive does not have yet use the lead-0 forecast rain with its factor, flagged `provisional_forcing`.
   - The state is stored at two points:
     - a checkpoint at the last archive-complete day;
     - the run state.
   - Each run re-advances from the checkpoint, so short-lead forcing never drifts the state permanently.
4. **Evaporation.** GR4J uses ET0 from the same source as calibration (archive for the past, forecast ET0 for the
   leads). Routing uses lake evaporation = 0, because the forecast inflow, like the derived inflow and FIN, is
   back-calculated from ΔS and outflow and is therefore already net of lake evaporation. Counting it again would
   double it.
5. **`current_release`** is routed as `fixed_release_cumecs` = the last CWC FOL (FOU before 2017), with all gates
   closed and no extra spill. `no_spill` uses release 0.
   - A level above FRL is still returned, with the flag `above_frl`; it is not capped.
   - Because release ≥ 0, `no_spill` ≥ `current_release` holds by construction and is also tested.
6. **`stale_start`.** If the last complete CWC day is more than 2 days old, the run writes the inflow forecast
   but no level rows. It records `stale_start` in `fc.run.inputs`, and the API returns level as unavailable with
   that reason.
7. **Band is inflow only** in this slice. Level stays deterministic (`quantile_pct = -1`). Extending
   `forecast_bias.py` to write per-lead ratio quantiles (monsoon) to a committed file is in scope.
8. **One run a day, the 00 UTC ECMWF run.** Cron `30 8 * * *` UTC (14:00 IST), after Open-Meteo publishes it.
   Revision 0006 adds `unique (model, model_run_utc, pipeline_version)`. A run that already exists is skipped,
   and `workflow_dispatch` can force a new pipeline_version.

## 7. Open risks
- Open-Meteo may lag the ECMWF run or change model names; the run reads metadata and fails loudly.
- The `ecmwf_ifs` factors rest on one monsoon (in-sample); `ecmwf_ifs025` has two training monsoons. The
  pipeline uses the model the factors file names as primary and records it.
- Warm-up forcing for the last few days comes from short-lead forecasts until the archive catches up.
- No powerhouse draw: level forecasts during heavy generation will run high; stated on the site.
