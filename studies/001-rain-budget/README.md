# 001 — Catchment rain budget: is ECMWF IFS rain enough?

| | |
|---|---|
| Date | 2026-12 |
| Status | done; resolved by study 002 |
| Code | `models/koyna_model/check_rain.py`, `models/koyna_model/budget.py` |
| Decision | `docs/DECISIONS.md` (rain bias rows, 2026-12-06) |

## Question

Does ECMWF IFS archive rain carry enough water to produce the observed (back-calculated) inflow?

## Data

- `forecast` (archive): ECMWF IFS rain via Open-Meteo, catchment-weighted.
- `derived`: back-calculated inflow and FAO-56 ET.

## Results (`derived`)

Monsoon runoff ratio (inflow / rain) 1.09–1.48 on IFS rain: physically impossible, so IFS rain is too low for this
catchment. A gauge comparison gave IFS / gauge ≈ 0.71.

## Conclusion

Rain needs a bias correction before calibration; done in study 002 (m = 1.49).

## Reproduce

```bash
cd models && python -m koyna_model.check_rain && python -m koyna_model.budget
```
