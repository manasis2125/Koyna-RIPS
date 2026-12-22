# Koyna RIFS — Architecture

!!! note "History"
    This page records the first plan (November 2026) and is kept for the record. The current system is described in
    [Architecture](system.md) and the [decision log](DECISIONS.md).

> **Superseded in part:** hosting moved to the serverless option (Cloudflare Worker + GitHub Actions + Neon Postgres/Neon Auth + R2 + Vercel; no VM). See PROJECT_STRUCTURE.md. Hydrology sections below remain valid.

**RIFS** = Reservoir Inflow Forecasting System for Koyna Dam (Koyna river, Krishna basin, Satara, Maharashtra).

## 1. Goal

Predict daily (later hourly) **inflow into Koyna reservoir** from catchment rainfall, and present it on a GIS dashboard together with the
catchment's physical data (DEM, LULC, geomorphology, stations, dam features).

## 2. System overview

```
                ┌──────────────────────────┐
                │  Vercel — Frontend        │  Next.js (App Router) + TS + MapLibre GL
                │  map, layers, charts      │
                └────────────┬─────────────┘
                             │ HTTPS (REST/JSON)
                ┌────────────▼─────────────┐
                │ Oracle Free VM            │
                │  ├─ api/  Express + TS    │  catalog, reservoir, forecast endpoints
                │  ├─ ml/   Python worker   │  ingestion, back-calc, model train/predict
                │  ├─ PostgreSQL + PostGIS  │  time series, stations, vectors
                │  └─ Caddy/Nginx (TLS)     │
                └──────┬──────────────┬─────┘
                       │              │
        ┌──────────────▼───┐   ┌──────▼──────────────────────┐
        │ Cloudflare R2     │   │ External sources             │
        │ COG rasters,      │   │ GEE (CHIRPS/IMERG, LULC,     │
        │ GeoJSON, DXF      │   │ SRTM), ISRO Bhuvan WMS,      │
        └───────────────────┘   │ RTDAS stations, IMD, datameet│
                                └──────────────────────────────┘
```

**Raster delivery:** the browser reads COGs from R2 directly over HTTP range requests (no tile server needed for viewing).
This needs R2 CORS to allow `GET`/`HEAD` with the `Range` header. A tile server (TiTiler) is added only if we need server-side styling.

## 3. Hydrology core (how the forecast works)

### 3.1 Observed inflow — water balance back-calculation
Dams usually record **reservoir level** and **releases**, not inflow. We reconstruct inflow:

```
I(t) = ΔS/Δt + Q_powerhouse + Q_spill + Q_irrigation + E
```

- `S` = storage from the **Elevation–Area–Capacity (EAC) curve**, interpolated from the level reading.
- `E` = evaporation loss = pan evaporation × pan coefficient × water-spread area (area also from the EAC curve).
- Negative values (noise from level-gauge resolution) are smoothed, never silently clipped. We flag them.

This gives the **training target**. It's implemented in `packages/hydrology/src/waterBalance.ts`.

### 3.2 Forecast models (step by step)
| Phase | Model | Inputs |
|---|---|---|
| M0 | Baseline: persistence and the SCS-CN / rational method | catchment rainfall, CN from LULC + soil |
| M1 | Gradient boosting (XGBoost/LightGBM) | lagged rainfall (1–7 d), antecedent precipitation index, prior inflow, season |
| M2 | LSTM rainfall–runoff | station + gridded rainfall sequences, inflow history |
| M3 | Forecast mode | IMD/GFS rain forecast feeds M1/M2 for 1–5 day lead time |

Metrics: **NSE**, **KGE**, RMSE, and peak-flow error. Validation split by **monsoon season** (no random split, which leaks information).

### 3.3 Catchment-average rainfall
Thiessen polygons over the RTDAS stations, cross-checked against gridded IMERG/CHIRPS from GEE. The station network is sparse
and orographic gradients are steep (Mahabaleshwar side vs. the reservoir), so the two sources must be compared before modelling.

## 4. Backend API (v1)

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | liveness |
| GET | `/api/layers` | catalog of map layers (COG/GeoJSON/WMS) and their URLs |
| POST | `/api/reservoir/backcalc` | water-balance inflow from a level/release series + EAC table |
| GET | `/api/forecast` | *(planned)* latest inflow forecast |
| GET | `/api/stations` | *(planned)* RTDAS stations with latest readings |

## 5. Repository layout

See [PROJECT_STRUCTURE.md](PROJECT_STRUCTURE.md).

## 6. Deployment

Serverless: see [PROJECT_STRUCTURE.md](PROJECT_STRUCTURE.md) §1.
