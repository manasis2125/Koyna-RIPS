# Koyna RIFS — Mass-Balance Model Specification (v1, 2026-11-22)

**Requirement:** the forecasting model must conserve water exactly. Every volume of water is accounted for in
every store and on every time step, so the forecast stands up to international practice (WMO-No. 168, WMO-No. 1072).

## 1. Rules

1. **Volumes, not depths.** All internal bookkeeping is in m³ (fluxes in m³/s × Δt). Depths (mm) are used only
   where a process is defined per unit area (e.g. GR4J stores), and they are converted with the *current* area.
2. **Every store closes every step:** `inputs − outputs − ΔS = ε`, with |ε| ≤ 1e-9 × max(inputs, |ΔS|) or 1 m³,
   whichever is larger. A step that does not close **fails the run**; it is not corrected silently.
3. **The system closes cumulatively:** Σ rain = Σ evaporation + Σ outflows + Σ ΔS (all stores) from the start
   of the run, reported for every run and stored with the forecast.
4. **No hidden sources or sinks.** Every flux that crosses a model boundary is named, has a data source or an
   explicit estimate, and is reported.
5. **One geometry for storage and area.** Lake area is always `A(h) = dV/dh` of the reservoir curve
   (`data/reference/koyna_reservoir_curve.csv`), so rain on the lake, lake evaporation and ΔS use the same surface.
6. **Time:** ISO 8601. Daily steps end 08:00 IST (CWC convention); hourly steps end on the hour.

## 2. Model domain

| Item | Value | Source |
|---|---|---|
| Catchment | 895.25 km² (HEC-HMS boundary; salient 891.78) | `data/gis/web/koyna_catchment.geojson` |
| Units | 19 sub-basins, order-3 junctions + equal-area splits, through the reservoir | `data/gis/delineation/koyna_units_v2.geojson` |
| Outlet | Koyna Dam (single exit, verified 100.00% drainage) | delineation v2 |
| Reservoir curve | live/gross storage and area, 579.1–664.45 m, A = dV/dh | `scripts/build_reservoir_curve.py` |

## 3. Stores and balances

### 3.1 Unit land store (per unit *u*, land area `L_u(h) = A_u − W_u(h)`)
GR4J (daily) / GR4H (hourly) production store `S` and routing store `R`, in mm over `L_u`.

```
P·L − Ea·L − Q_u − ΔV_S − ΔV_R − F·L = ε_u          (all in m³)
```
- `F` = GR4J groundwater exchange (parameter x2). **Fixed at 0** unless a measured inter-basin exchange exists.
  If enabled, it is reported as an explicit boundary flux, never left implicit.
- `Q_u` = unit runoff delivered to its outlet / the water's edge.

### 3.2 Land ↔ lake transfer when the level moves
`W_u(h)` = submerged area of unit *u* at level *h* (DEM shape from `unit_submerged_area_by_level.csv`, scaled so
Σ_u W_u(h) = A(h) of the reservoir curve).
- **Level rises** (ΔW_u > 0): the soil and routing water held in the newly flooded area,
  `(S + R)·ΔW_u`, is **moved into the lake** as a named transfer flux `T_u`.
- **Level falls** (ΔW_u < 0): exposed area joins the land store with S = R = 0 (no water created).
- Per-unit depths are renormalised after the transfer so that the stored volume is unchanged.

### 3.3 River reaches (Muskingum-Cunge)
For each reach, the part above the current water's edge (from its elevation profile) is routed; the drowned part
is lake.
```
O₂ = C0·I₂ + C1·I₁ + C2·O₁,    C0 + C1 + C2 = 1
S_reach = K·[x·I + (1 − x)·O],   I − O − ΔS_reach/Δt = ε_reach
```
- K, x from Cunge (celerity, length, slope, unit width), Manning n from LULC (Brunner 2016 table in
  `koyna_salient_features.json`) and channel n for mountain streams.
- Sub-reach length and Δt chosen so that 2Kx ≤ Δt ≤ 2K(1 − x), i.e. no negative coefficient.
- Below 641 m the DEM sees only the 2011–2015 lake surface; drowned-channel profiles are interpolated from the
  641 m water's edge to the riverbed at the dam (579.1 m).

### 3.4 Reservoir (level-pool / modified Puls)
```
ΔS/Δt = Σ Q_reach_to_lake + Σ Q_u(direct) + Σ T_u/Δt + P·A(h) − E_lake·A(h)
        − O_spill − O_river − O_west − O_seep
h_{t+1} = curve⁻¹(S_{t+1})
```
| Outflow | Method | Data |
|---|---|---|
| `O_spill` | Ogee rating `Q = (2/3)·Cd·√(2g)·L_eff·H^1.5`, Cd 0.7, crest 650.3 m, L_eff = 72.6 m (reproduces 5,500 m³/s at the 11.037 m design head), × gate-opening fraction | salient features; gate operations (scenario) |
| `O_river` | CWC FFS `FOL` (observed), release scenario in forecast | CWC FFS |
| `O_west` | Western diversion to Koyna HEP. **Not yet available**: needed as daily tunnel discharge, or derived from generation `Q = P/(ρ·g·H·η)` | WRD / MahaGenco |
| `O_seep` | 0 until a value is supplied | — |
| `E_lake` | Penman (1956) open water on daily means, hourly shape from ET0; no lake heat storage yet (underestimates Oct–Feb) | ECMWF IFS met (lapse-corrected); pan evaporation to validate |

In forecast mode, outflows are **release scenarios** (current release held; operator-entered plan; spillway rule).
Modified Puls with the ogee rating is used when gates are fully open above the crest.

## 4. Known gaps that break strict closure today

| Gap | Effect | Interim handling | Needed |
|---|---|---|---|
| Western powerhouse draw `O_west` | Observed inflow ≈ CWC `FIN` (both omit it); dry-season deficit 40–150 m³/s | Calibrate to CWC `FIN` definition; report the deficit series explicitly | Daily tunnel discharge or generation |
| Lake evaporation | 4–10 m³/s Oct–May (≈1.9 m/yr, 114–218 MCM/yr) | Penman from ECMWF met (`models/koyna_model/et.py`) | Pan evaporation to validate; lake heat-storage term |
| Rating of gates with flaps | Spillway flows above 657.9 m | Ogee rating, uncalibrated | Gate rating tables / operation records |
| Curve above 659.40 m | Extrapolated (flagged) | Area trend from the last 5 m | Survey above FRL |
| **Rain forcing too low** | Observed monsoon inflow exceeds ECMWF catchment rain in 6 of 7 years (runoff ratio 1.09–1.48; even the dam gauge gives 0.73–1.07). A closed model cannot reproduce inflow | Not calibrated until fixed (`models/koyna_model/budget.py`) | Rain-gauge network data (RTDAS / IMD stations in and around the catchment); IMD 0.25° gridded rain as an independent check |
| CN grid | Parameter regionalisation | — | Provided by project engineer |

## 5. Verification (acceptance)

- **Mass balance:** per-step and cumulative closure (§1) — automated test; any failure blocks publishing.
- **Hindcast skill** at +24/+48/+72/+90 h on archived ECMWF forecasts, monsoon days, by season (no random splits):
  NSE, KGE (Gupta et al. 2009), PBIAS and RSR against Moriasi et al. (2007, 2015) ratings
  (daily inflow: satisfactory NSE > 0.50, |PBIAS| < 15%; good NSE > 0.65, |PBIAS| < 10%).
- **Ensemble:** CRPS and rank histograms for P10/P50/P90.
- **Benchmark:** must beat persistence and climatology at every lead time, or the forecast is not issued.
- **Outputs:** CF-conventions NetCDF/JSON with units, ISO 8601 times, run ID, input versions and closure report.
