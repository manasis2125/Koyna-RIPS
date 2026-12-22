# Lake evaporation (ew-1.0)

Penman open-water evaporation (`models/koyna_model/et.py`, `evaporation.py`) on ECMWF IFS weather at the grid points
over the lake, times the lake area at the CWC level. No level means no volume.

- Past days are **derived** (`der.lake_evaporation`), future days are **forecast** (`fc.lake_evaporation`, written by
  the forecast run). Tables from revision 0009.
- No public evaporation pan exists for this dam, so this is a model estimate, not a measurement.
- Not yet used in wb-1.0 or in the level scenarios.

## Known limits

- No lake heat storage: October to February is probably too low.
- The series starts on 2026-12-11; the backfill to 2017 has not been run
  (`python -m koyna_model.evaporation --since 2017-01-02`).
