# 003 — IMD gridded rainfall (imdlib) for Koyna

| | |
|---|---|
| Date | 2026-12-06 |
| Status | done |
| Code | `models/koyna_model/imd.py`, `models/koyna_model/check_imd.py` |
| Decision | `docs/DECISIONS.md`, 2026-12-06 "IMD for timing only" |

## Question

Is IMD 0.25° gridded daily rain (Pai et al. 2014), with its long record, a better volume reference than ECMWF?

## Data

- `measured` (gridded from gauges): IMD 0.25° daily rain 2016–2025, exact cell-area overlay per unit (UTM 43N).
- `forecast` (archive): ECMWF IFS rain, as in study 002.

## Method

Lag correlation against back-calculated inflow and ECMWF; monsoon totals vs gauge and ECMWF; GR4J calibration on IMD
(`python -m koyna_model.calibrate imd`).

## Results (`derived`)

IMD date D aligns with CWC date D (best lag, r 0.853). Volume is only 22–42% of the gauge on this orographic
catchment: the 0.25° grid misses the Western Ghats crest rain.

## Conclusion

IMD is used for timing checks and long-term climatology, not for volume.

## Reproduce

```bash
cd models && python -m koyna_model.imd && python -m koyna_model.check_imd
```
