# Data Inventory

Transcribed from the planning sheet (page 1). Status: ⬜ not started · 🟨 in progress · ✅ in R2.

| # | Dataset | Source | Delivery format | Status | Notes |
|---|---|---|---|---|---|
| 1 | Koyna watershed boundary | Derived from DEM (delineation) / ISRO Bhuvan WMS | GeoJSON | ⬜ | Pour point = dam axis |
| 2 | DEM (SRTM 30 m) | GEE `USGS/SRTMGL1_003` | COG, 256×256 tiles | ⬜ | DSM: includes canopy |
| 3 | DTM (FABDEM 30 m) | FABDEM (forest & buildings removed) | COG, 256×256 tiles | ⬜ | Preferred for hydrology |
| 4 | LULC | Bhuvan LULC 50k / ESA WorldCover (GEE) | COG, 256×256 tiles | ⬜ | Used for Curve Number |
| 5 | Salient features of dam | Thatte; CWC; WRD | `data/reference/koyna_salient_features.json` | ✅ | Received 2026-11-22; validates EAC capacity = live storage |
| 6 | Dam drawings | Project drawings | DXF → GeoJSON | ⬜ | Convert with GDAL/ezdxf |
| 7 | Dam catchment digitisation | Delineation from FABDEM | GeoJSON | ⬜ | Compare with official area |
| 8 | Village boundaries | datameet (`datameet.org`) | GeoJSON (from SHP) | ⬜ | Clip to catchment |
| 9 | Geomorphology | Bhuvan geomorphology WMS | WMS / GeoJSON | ⬜ | |
| 10 | Morphometric analysis | Computed from DEM + stream network | Table + GeoJSON | ⬜ | Stream order, Rb, Dd, Rf, Re, Rc |
| 11 | Rainfall data | RTDAS stations; IMD; GEE IMERG/CHIRPS | Time series (DB) | ⬜ | Station count, inside vs. outside catchment — TBD |
| 12 | Storage–Elevation–Capacity (EAC curve) | WRD (Maharashtra) | `data/reference/koyna_eac.csv` | 🟨 | Received 2026-11-22, 622.55–659.40 m @ 0.05 m. QC: `node scripts/qc_eac.mjs` — capacity vs area inconsistent locally (±25%); survey year TBD |
| 13 | Reservoir level, storage, inflow, outflow, rain (daily) | CWC FFS `032-UKDPUNE` — see SOURCE_CWC_FFS.md | Time series | 🟨 | Found 2026-11-22; daily since 2017; ingestion not built yet |
| 14 | Pan evaporation | IMD / dam observatory | Time series | ⬜ | Evaporation loss term |
| 15 | Related projects | Literature | Docs | ⬜ | Koyna HEP stages I–IV, Western diversion |
| 16 | Curve Number (CN) grid | Project engineer | Raster | 🟨 | Offered 2026-11-22; for GR4J parameter regionalisation |
| 17 | Mass-consistent reservoir curve | Derived (scripts/build_reservoir_curve.py) | `data/reference/koyna_reservoir_curve.csv` | ✅ | A = dV/dh, 579.1–664.45 m |

## Open questions for the product engineer
1. **RTDAS access:** do we get an API or feed, or periodic Excel exports? How many stations, and which are inside or outside the catchment?
2. **Reservoir operations data:** how many years of daily level, powerhouse release (west diversion to Pophali/Alore), and spillway/river release can we get?
3. **EAC curve:** what is its source and latest survey year? (Sedimentation changes capacity over time.)
4. **Forecast horizon:** does the project need now-casting (today's inflow) or 1–5 day lead-time forecasts?

## Pre-processing rules
- CRS: store everything in **EPSG:4326** for web delivery. Do area/length calculations in **EPSG:32643 (UTM 43N)**.
- COG: `gdal_translate -of COG -co BLOCKSIZE=256 -co COMPRESS=DEFLATE -co OVERVIEWS=AUTO`.
- R2 key layout: `rasters/<dataset>/<version>/<file>.tif`, `vectors/<dataset>/<version>/<file>.geojson`.
