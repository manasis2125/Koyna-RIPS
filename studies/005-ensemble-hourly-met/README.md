# 005 — Ensemble quantiles, hourly rain and meteorology for forecasting

| | |
|---|---|
| Date | 2026-12-06 |
| Status | planned (needs approval of data sources, see "Decisions needed") |
| Code | not written |
| Decision | none yet |

## Question

Rain is the single largest error in the inflow forecast. Study 004 corrected only the **volume** per lead day.
For a 90 h hourly forecast we also need:

1. the **spread** (uncertainty) of forecast rain: quantiles P10 / P50 / P90 across ensemble members;
2. the **distribution** of hourly rain: small rain must not be lost or smeared, and heavy hours must not be damped;
3. correct **meteorology** for ET: temperature, humidity, radiation and wind speed.

## What exists (checked 2026-12-06, Open-Meteo)

Current ensemble forecasts, hourly time axis to +120 h at the catchment (`forecast`):

| Model | Members | Notes |
|---|---|---|
| ECMWF IFS ENS 0.25° | 51 | ensemble mean also archived in Previous Runs API |
| ECMWF AIFS ENS 0.25° | 51 | |
| NCEP GEFS 0.25° / 0.5° | 31 | |
| DWD ICON-EPS | 40 | |
| UKMO MOGREPS-G 20 km | 18 | |

- The API returns hourly values, but ECMWF ENS and GEFS are produced 3-hourly; Open-Meteo spreads them to
  hours. To be verified on monsoon data (December has no rain to test). Deterministic hourly at high
  resolution: ECMWF IFS 9 km (study 004's best model), ICON, UKMO 10 km.
- **No archive of past ensemble members at lead time.** The ensemble API serves only the current run (+ up to 92 past
  days stitched from short leads). So ensemble quantiles cannot be calibrated on past monsoons from this source.

## Proposed method

**A. Start our own forecast archive now** (needed for any ensemble calibration): every 00 UTC and 12 UTC run, save
hourly members (rain, T, RH, wind, radiation) at the catchment points for ECMWF ENS, GEFS, ICON-EPS, plus ECMWF IFS
9 km deterministic. About 0.5 MB per run, compressed. By monsoon 2027 this gives one full monsoon of verified
ensembles.

**B. Hourly observed reference rain**: GPM IMERG (0.1°, 30 min; Early run ~4 h latency, Final run gauge-adjusted,
2000–present) as the hourly truth for intensity and timing, scaled to the volume anchor (m·IFS archive / gauges).
Check against IMD daily (timing) and the WRD daily gauges (Koyna, Navaja, Mahabaleshwar) for volume.

**C. Correction, in order**
1. Volume per lead day (done, study 004).
2. Quantile mapping per model and lead (empirical CDF of forecast hourly rain → CDF of reference), with a
   wet-hour threshold so drizzle frequency matches; fitted on Previous Runs deterministic hourly 2024–26 now,
   on archived ensembles later.
3. Ensemble members corrected individually, then P10 / P50 / P90 of rain and of routed inflow (each member through
   GR4J). Score with CRPS, rank histogram, and coverage of the 10–90% band.

**D. Meteorology for ET**
- Compare ECMWF IFS temperature with IMD 1° daily Tmax/Tmin (imdlib) and ERA5-Land; humidity, radiation and wind
  with ERA5-Land (no wind station in the catchment).
- Sensitivity: how much do inflow and the reservoir balance change if wind is ±30%? In the monsoon, ET is small next
  to rain, so wind matters mainly for dry-season lake evaporation; this study puts a number on it.

## Decisions needed

1. Approve starting the forecast archive (A): where to run (GitHub Actions cron) and where to store (Neon tables
   vs object storage).
2. Approve GPM IMERG as hourly reference (needs a free NASA Earthdata account, created by the user).
3. Which ensembles to keep: all five, or ECMWF ENS + GEFS + ICON-EPS only.
