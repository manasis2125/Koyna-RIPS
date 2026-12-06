# 002 — Lumped GR4J and rain multiplier calibration

| | |
|---|---|
| Date | 2026-12-06 |
| Status | done |
| Code | `models/koyna_model/calibrate.py`, `models/koyna_model/gr4j.py`, test `models/tests/test_calibrate.py` |
| Decision | `docs/DECISIONS.md`, 2026-12-06 "Rain bias correction = a calibrated multiplicative rain multiplier `m`" |

## Question

With no rain gauges in the catchment and ECMWF IFS rain too low (study 001), can a lumped daily GR4J with one rain
multiplier reproduce monsoon inflow?

## Data

- `forecast` (archive): ECMWF IFS hourly rain via Open-Meteo, catchment-weighted, CWC day.
- `derived`: FAO-56 ET0 from ECMWF IFS temperature, humidity, wind, radiation, pressure.
- `derived`: back-calculated daily inflow; lake area from the reservoir curve at the observed level.

## Method

GR4J with x2 = 0 (no groundwater exchange), lake area takes direct rain m·P. Differential evolution on KGE of daily
Jun–Oct inflow. Warm-up 2017–18, calibration 2019–24, validation 2025–26.

## Results (`derived`)

m = 1.49, x1 = 582 mm, x3 = 20 mm, x4 = 1.86 d. Validation monsoons: KGE 0.76, NSE 0.79, NSE on 3-day means 0.86.
Mass closes (residual < 1e-11 mm).

## Conclusion

The multiplier is the documented bias correction for IFS rain. Open: monsoon 2020 runoff ratio 0.54 (simulated far
above observed); if the monsoon powerhouse draw is missing from FOL, true inflow and m are underestimated.

## Reproduce

```bash
cd models && python -m koyna_model.calibrate ecmwf
python models/tests/test_calibrate.py
```
