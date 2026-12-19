# Source: CWC Flood Forecasting System (FFS) — Koyna

Found 2026-11-22 by inspecting the requests the public FFS map makes (https://ffs.india-water.gov.in).

## Station
| Field | Value |
|---|---|
| Station code | **`032-UKDPUNE`** |
| Name / type | Koyna — *Inflow forecast* station |
| Division | Upper Krishna Division (UKD), Pune |
| FRL | **659.43 m** (EAC table tops out at 659.40 m → needs a 3 cm extension) |
| Location (FFS) | 17.40 N, 73.75 E |

## Endpoints (same ones the site uses — no login)
Station metadata (all 1,741 Level/Inflow stations):
```
GET /iam/api/layer-station/specification/?specification=<json>
GET /iam/api/flood-forecast-static/specification/?specification=<json>   # FRL, MWL, danger/warning levels
```
Observed data:
```
GET /iam/api/new-entry-data/specification/sorted
      ?sort-criteria={"sortOrderDtos":[{"sortDirection":"DESC","field":"id.dataTime"}]}
      &specification={"where":{"expression":{"valueIsRelationField":false,
                       "fieldName":"id.stationCode","operator":"eq","value":"032-UKDPUNE"}}}
Header: class-name: NewEntryDataDto
```
⚠ `page-size` is **ignored**: one call returns the station's *entire* history (~50k records, ~3 MB).
Add a `id.datatypeCode` filter (and test a date filter) before using it in a daily job.

Record shape: `{ id: { dataTime, datatypeCode, stationCode }, dataValue, dataValidatedValue, ... }`
— times are IST without offset.

## Data type codes at Koyna
Meanings are **inferred** from values; ✓ = cross-checked.

| Code | Meaning | Freq. | Since | Check |
|---|---|---|---|---|
| `HHS` | Reservoir level, m | daily 08:00 | 2016-09 | ✓ 654.43 m on 2026-11-22 = FFS page |
| `HZF` | Reservoir level, ft | daily 08:00 | 2016-09 | ✓ 2147.08 ft = 654.43 m |
| `STR` | Live/gross storage, MCM | daily 08:00 | — | ✓ 2270.15 vs our EAC 2270.33 MCM at 654.43 m (0.01%) |
| `FIN` | **Inflow, m³/s** (dam-reported) | daily 08:00 | 2017-06 | calibration target |
| `FOL` | **Outflow, m³/s** | daily 08:00 | — | replaced `FOU` (≤2017) |
| `MPS` | Daily rainfall at dam, mm | daily 08:30 | 2017-06 | |
| `HHT`, `IPC`, `MPM`, `BAT` | Telemetry: level sensor, rain, battery V | sub-daily | — | HHT is on its own datum and it jumps: daily median HHT − HHS was about +3.2 m in 2023 and 2025, but ranged from about −31 m to +8 m in 2026 (checked 2026-12-19). **Don't use** as a level. Stored raw in `obs.reading` since revision 0008 |
| `HZS` | unknown | rare | — | |

## Handling rules
- **Privacy:** records carry a `clientIpAddress` of the person who entered the data. Drop this field at ingestion; never store or display it.
- **Load:** fetch at most once or twice a day, filtered by type and date, and cache in our DB. Pull the full history only once.
- **Terms:** this is a public government site with no published API terms. Before production use, ask CWC (UKD Pune) for permission or an official feed.
- **Use:** `HHS` + `FOL` → our water-balance inflow; compare with `FIN` to validate the EAC curve and the method. Then `FIN` (QC'd) becomes the model's training target.

## Ingestion
```bash
npm run ingest:ffs            # incremental (last 10 days re-fetched and merged)
npm run ingest:ffs -- --full  # whole history, one-off
```
Writes `data/ffs/koyna_daily.csv` (raw values, one row per IST date; git-ignored). QC is applied when the data is used, never to the stored file (`packages/hydrology/src/qc.ts`).

## Validation: our water balance vs CWC `FIN` (run 2026-11-22)
`npm run validate:backcalc` → console summary + `data/ffs/backcalc_validation.csv`.

| Monsoon (Jun–Oct), after QC | Daily | 3-day mean |
|---|---|---|
| Days compared | 772 | 644 |
| NSE | **0.87** | **0.95** |
| KGE | 0.93 | 0.96 |
| Volume ratio (ours ÷ CWC) | 0.97 | 0.98 |

- **Timing:** best match is same-day (r 0.94 vs 0.75/0.79 for ±1 day). So `FIN` on date *d* = mean inflow over the 24 h ending 08:00 on *d*, the same convention as ours.
- **Per year:** NSE 0.93–0.98 for 2021, 2022, 2023, 2025, 2026; weaker 2019 (0.83), 2020 (0.79), 2024 (0.57). Day-to-day noise looks like level-reading timing: alternating ±ΔS on consecutive days.
- **Storage:** CWC `STR` matches our EAC within −1.3 … +2.4 MCM. Same curve.

### Data issues found
1. **Typos in the source:** levels such as 200.438 m and 497.33 m, isolated spikes (626.641 m between 656.x days), and 3 bad `STR` values. Handled by QC.
2. **`FIN` = 0 means "not computed".** It is 0 on every day from December to May, and on scattered monsoon days. Treated as missing.
3. **The EAC table is too short.** 109 real readings lie beyond it: June draw-down to **618.39 m** (table starts at 622.55 m) and levels up to **659.95 m** (table ends at 659.40 m; FRL is 659.43 m). CWC's `STR` covers these levels (e.g. 621.462 m → 246.07 MCM), so CWC has a longer table. **We need the official rows for roughly 615–660.5 m.**
4. **`FOL` misses a large withdrawal.** In the dry season the level falls faster than `FOL` explains: a median of 32 (Nov), 52–63 (Dec–Feb) and **124–142 m³/s (Mar–May)**, beyond evaporation. This is very likely the **western diversion to the Koyna hydroelectric project (Pophali/Alore powerhouses)**. `FOL` looks like the eastward river release only; common values are 0, 29.73 and 59.46. Monsoon agreement with `FIN` suggests **CWC's `FIN` omits it too**. If so, true catchment inflow = `FIN` + powerhouse draw. **Powerhouse discharge or generation data (WRD or MahaGenco) is needed** before the model is trained on absolute volumes.
