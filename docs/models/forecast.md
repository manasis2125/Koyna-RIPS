# Forecast (fc-1.1 and ens-1.0)

!!! warning "Not an official warning"
    Every number on this page is a **forecast**. Follow CWC and the Maharashtra Water Resources Department for warnings.

## fc-1.1: the main forecast

Runs daily in GitHub Actions (`.github/workflows/forecast.yml`, 04:30, 08:30, 10:30, 12:30 and 14:30 UTC, and started by the
Worker at 08:20, 11:20 and 12:20 UTC) and writes to Neon.

1. Start from the GR4J state of the last complete CWC day.
2. Take ECMWF IFS HRES rain (9 km grid) for the next days, per sub-basin, and correct it per lead day with factors
   **1.49, 1.50, 1.60, 1.50** (`models/koyna_model/forecast_bias.py`, `data/model/forecast_rain_factors.json`).
   GFS is the secondary model (k 2.5–3.6, weak NSE).
3. Run GR4J to get inflow, then route two **what-if level scenarios** through the reservoir with all gates closed.
   These are never predictions of what operators will do.
4. Write the whole run in one transaction, or nothing. Running twice on the same ECMWF run is a no-op.

A run always uses the 00 UTC weather run, also when it starts late and a newer one is out; see the
[forecast live gate](../operations/forecast-live-gate.md).

## ens-1.0: the range

A separate run takes the 51 ECMWF ensemble members, scales each with the 0.25° factors and runs them through GR4J
from the main run's start state. It publishes p10, p50 and p90 of rain and inflow, shown only when both runs share the
same 00 UTC cycle and at least 45 members are complete. The range is the spread of the weather forecast only; it leaves
out errors of the runoff model and of the start state, so it is usually too narrow.

## Known limits

- The rain factors and the band are **in-sample** and were fitted on one monsoon (2026) and a shorter lead than the
  live one: optimistic. They must be refit before monsoon 2027
  ([issue #21](https://github.com/manasis2125/Koyna-RIPS/issues/21)).
- No archive of past ensembles exists yet, so the range has never been checked against a monsoon
  ([issue #20](https://github.com/manasis2125/Koyna-RIPS/issues/20)).
