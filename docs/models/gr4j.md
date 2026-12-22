# GR4J and calibration

GR4J (Perrin, Michel and Andréassian 2003) is a four-parameter daily rainfall–runoff model. Our engine
(`models/koyna_model/gr4j.py`) tracks every flux so that

```
P − Ea − Q + X = ΔS + ΔR + ΔUH
```

closes to machine precision on every step; the tests fail if it does not.

## Calibration

- **Lumped, daily**, on ECMWF IFS archive rain times a rain multiplier **m = 1.49** (`calibrate.py`). The multiplier
  is the documented bias correction: ECMWF IFS rain alone gives runoff ratios of 1.09–1.48, which is impossible.
- Target: the back-calculated inflow of [wb-1.0](water-balance.md). Land area is the catchment minus the lake at its
  observed level; rain on the lake goes straight into it.
- **Validation monsoons 2025–2026: KGE 0.76, NSE 0.79** (0.86 on 3-day means).
- IMD gridded rain (imdlib) has good timing (r 0.85) but only 22–42 % of the gauge volume on this orographic
  catchment, so it is not used for volume.

## Known limits

- The calibration uses a catchment of **895 km²**; the redrawn catchment v3 is **902.05 km²** and the calibration has
  not been run again yet.
- Semi-distributed (19 units) and hourly versions are not done
  ([issue #25](https://github.com/manasis2125/Koyna-RIPS/issues/25)).
