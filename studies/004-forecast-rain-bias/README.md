# 004 — Forecast rain bias per model and lead day

| | |
|---|---|
| Date | 2026-12-06 |
| Status | done (blend weights not fitted; see 005) |
| Code | `models/koyna_model/forecast_bias.py`, test `models/tests/test_forecast_bias.py` |
| Decision | `docs/DECISIONS.md`, 2026-12-06 "Forecast rain bias: multiplicative k[model, lead day]" |

## Question

The rain multiplier m = 1.49 (study 002) was fitted on the ECMWF IFS archive, i.e. short-lead rain. Does a real
forecast issued 1–4 days ahead have the same bias, and how biased is GFS? Does correcting per lead day improve
forecast inflow?

## Data

- `forecast`: Open-Meteo Previous Runs API, hourly rain at the catchment grid points, catchment-weighted, summed to
  the CWC day (08:00–08:00 IST). Lead day 0 = latest run; lead day N = run issued N days earlier (0–96 h).
  Models: `ecmwf_ifs025` and `gfs_global` (from 2024-04), `ecmwf_aifs025_single` (from 2025-07), `ecmwf_ifs` 9 km (from 2026-01).
- `derived`: reference rain = m · ECMWF IFS archive rain (the forcing under which GR4J reproduces inflow).
- `derived`: back-calculated daily inflow (water balance on CWC level and outflow).

## Method

- k[model, lead] = Σ reference / Σ forecast over Jun–Oct of the training monsoons (2024–25), tested on monsoon 2026.
- Inflow hindcast: for each issue day, GR4J starts from the state of the run on reference rain (perfect initial
  state) and runs 4 days on forecast rain. Scored per lead day against back-calculated inflow.
- Baselines: persistence (inflow of the issue day) and perfect rain (reference rain at every lead).

## Results

Rain, monsoon 2026 (test), ratio forecast / reference (`derived`):

| Model | Raw | k (lead 0 → 3) | Corrected |
|---|---|---|---|
| ECMWF IFS 0.25° | 0.58–0.62 | 1.65 → 1.70 | 1.02–1.06 |
| GFS 0.25° | 0.27–0.36 | 2.49 → 3.62 | 0.82–0.96 |
| ECMWF AIFS | 0.52–0.54 | 1.48 → 1.33 | 0.71–0.78 (one training monsoon) |
| ECMWF IFS 9 km | 0.63–0.67 | ≈ 1.5 | in-sample only |

Inflow, monsoon 2026, KGE by lead day 1 / 2 / 3 (`forecast` vs `derived`):

| Rain | Day 1 | Day 2 | Day 3 |
|---|---|---|---|
| ECMWF 0.25°, m only | 0.71 | 0.64 | 0.61 |
| ECMWF 0.25°, lead-corrected | 0.76 | 0.71 | 0.71 |
| GFS, m only | 0.41 | 0.29 | 0.21 |
| GFS, lead-corrected | 0.75 | 0.74 | 0.76 (NSE ≈ 0.5) |
| Persistence | 0.70 | 0.55 | 0.38 |
| Perfect rain (ceiling) | 0.79 | 0.79 | 0.79 |

Full tables: [`results/`](results/).

## Conclusion

- Correct per model and per lead day; a single m is not enough beyond 24 h.
- ECMWF IFS is the primary rain; GFS only as a corrected secondary member; AIFS not used yet.
- Limits: volume-only correction (does not fix the distribution of small vs large rain); daily, not hourly;
  deterministic runs only; perfect initial state overstates operational skill. Study 005 addresses the first three.

## Reproduce

```bash
cd models && python -m koyna_model.forecast_bias
python models/tests/test_forecast_bias.py
```
