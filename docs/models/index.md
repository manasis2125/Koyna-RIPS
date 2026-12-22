# Models

Each method has a version that travels with every number it produces, so a figure can always be traced to the code
that made it.

| Version | What | Kind of output | Code |
|---|---|---|---|
| wb-1.0 | Water-balance inflow from CWC level and releases | derived | `packages/ingest`, `packages/hydrology/src/waterBalance.ts` |
| GR4J (calibrated) | Daily rainfall–runoff model of the catchment | (model inside the forecast) | `models/koyna_model/gr4j.py`, `calibrate.py` |
| fc-1.1 | Daily 4-day inflow and level forecast on ECMWF IFS HRES rain | forecast | `models/koyna_model/forecast_*.py` |
| ens-1.0 | Forecast range (p10, p50, p90) from the 51-member ECMWF ensemble | forecast | `models/koyna_model/forecast_ensemble.py` |
| hyd-1.0 | Spillway rating, outlet capacity, powerhouse draw, level-pool routing | derived (design-based) | `packages/hydrology/src/{spillway,outlet,powerhouse,routing}.ts` |
| ew-1.0 | Lake evaporation, Penman open water | derived (past), forecast (future) | `models/koyna_model/evaporation.py` |

![Daily forecast workflow](../assets/diagrams/daily-forecast-workflow.svg)

[Open the interactive diagram](../assets/diagrams/daily-forecast-workflow.html){ target="_blank" }

The evidence behind each choice is in the
[studies](https://github.com/manasis2125/Koyna-RIPS/tree/main/studies) (rain budget, GR4J calibration, IMD rain,
forecast rain bias, ensemble), each with question, method, results and conclusion.
