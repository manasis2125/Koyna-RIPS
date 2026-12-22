# Water balance (wb-1.0)

Dams report **level** and **releases**, not a measured inflow. wb-1.0 rebuilds the daily inflow from them:

```
I = ΔS / Δt + O + E
```

- `S`: storage from the level, read off the mass-consistent reservoir curve (`data/reference/koyna_reservoir_curve.csv`).
- `O`: outflow reported by CWC (`FOL`, the dam-foot release). The western powerhouse draw is **not** in `FOL`; it
  will come from the CEA daily report ([issue #22](https://github.com/manasis2125/Koyna-RIPS/issues/22)).
- `E`: lake evaporation (not yet included in wb-1.0; see [ew-1.0](lake-evaporation.md)).

**Rules.** The balance must close: a step that does not close fails the run. Negative inflow is flagged, never clipped.
Missing CWC data stays missing; nothing is interpolated and presented as measured.

**Validation.** Against CWC's own inflow `FIN`, monsoon NSE is **0.87** on daily values and **0.95** on 3-day means
([source note](../SOURCE_CWC_FFS.md)).

The full mass-balance design, including the semi-distributed version still to come, is in the
[mass-balance specification](../MODEL_MASS_BALANCE.md).
