# Project Structure (v2, approved 2026-11-22)

**Target:** a 72-hour (3-day-ahead) inflow forecast for Koyna reservoir, the forecast reservoir level, and a 3D terrain view
showing how water moves through the catchment into the reservoir.

**Scope:** the Koyna catchment and the reservoir. Downstream of the dam is **out of scope**.
**Terrain:** FABDEM 30 m.

## 1. Hosting: serverless, no VM (option C)

| Service | Role |
|---|---|
| **Cloudflare Worker** (`apps/edge`) | The backend: REST API, scheduled ingestion (cron), inbound webhooks, triggers GitHub workflows |
| **GitHub Actions** (public repo) | Heavy compute: forecast model (Linux), GIS builds (Linux), HEC-RAS events (Windows), CI |
| **Supabase** | PostgreSQL + PostGIS database, admin login (roles admin / operator / viewer) |
| **Cloudflare R2** | GeoTIFF/COG rasters, PMTiles terrain, GeoJSON, forecast files |
| **Vercel** | Next.js frontend: dashboard, admin, 3D map |

```
Cloudflare Worker ─ cron (15 min) ─► FFS telemetry + gauges ─► Supabase
      │ webhooks in
      └─ after each ECMWF run ─► GitHub Actions: QC → model (72 h, 51 ENS) → reservoir routing ─► Supabase + R2
                                 GitHub Actions (Windows): HEC-RAS events ─► R2
Vercel (Next.js) ◄── Worker API / Supabase / R2
```

Public-repo rules:
- Raw CWC data is never committed; it lives in Supabase and R2.
- Workflows print no data dumps (logs are public).
- Secrets live only in GitHub, Cloudflare and Vercel secret stores.

## 2. Folder tree

```
koyna-rifs/
├─ apps/
│  ├─ edge/                Cloudflare Worker (Hono): API, cron ingestion, webhooks, workflow triggers
│  └─ web/                 Next.js: (public) dashboard, forecast, reservoir, stations, map; admin/*
├─ packages/
│  ├─ hydrology/           EAC, water balance, QC, metrics, reservoir routing (TypeScript)
│  ├─ sources/             CWC FFS client + daily table, Open-Meteo client, gauge parsers
│  └─ db/                  (planned) typed Supabase client + queries
├─ models/                 (planned) Python: GR4H/GR4J, assimilation, ensemble, calibration
├─ gis/                    (planned) Python/GDAL: terrain, hydro network, HAND, reservoir extents → R2
├─ hecras/                 (planned) HEC-RAS 2D run + result extraction (Windows runner)
├─ supabase/               (planned) SQL migrations, row-level security policies
├─ scripts/                TS/JS tools run locally: FFS ingest, back-calc validation, EAC QC
├─ .github/workflows/      ci.yml now; forecast.yml, gis-build.yml, hecras-event.yml later
├─ data/                   local working files (git-ignored) + data/reference/ (tracked)
└─ docs/
```

## 3. Inundation and "how water flows in" (catchment + reservoir)

| Layer | Method | Built by | Check |
|---|---|---|---|
| **Reservoir water area at forecast level** | Bathtub: DEM cells below level *h* connected to the lake; one polygon per 0.25 m | `gis/` once → R2; web picks the polygon for each forecast hour | Polygon area vs EAC `area_km2` at the same level |
| **Streams filling with forecast flow** | **HAND**: FABDEM → flow direction/accumulation → streams → HAND raster + reach IDs → rating curve per reach (Manning) → forecast Q → stage → depth = stage − HAND | HAND + reach rasters once (`gis/`); depth COGs per forecast run (`models/` step) | HEC-RAS event results |
| **Flow paths into the reservoir** | Animated stream network from flow accumulation; speed and width scaled by forecast sub-basin flow | `gis/` once; animation in web | — |
| **Detailed events** | HEC-RAS 2D rain-on-grid (your model, from 25 Nov) | `hecras/` on the Windows runner | Compare with HAND |

Known limits: HAND has no timing and no backwater. At 30 m, small channels and the channel bed are poorly resolved. The DEM
cannot see below the water surface at the time it was acquired, so the reservoir extent at low levels is checked against the EAC area.

## 4. The 72-hour forecast chain

| Step | Where | Output |
|---|---|---|
| Ingest FFS telemetry + gauges (15 min) and FFS daily (09:00 IST) | Worker cron | raw observations |
| QC | Worker / Actions | cleaned series + issue log |
| Storage, ΔS, observed inflow, inflow volume | Worker | hourly + daily derived series |
| ECMWF HRES + ENS (Open-Meteo), bias-correct, sub-basin rainfall | Actions | catchment rainfall 0–72 h |
| Runoff model + assimilation, 51 members | Actions (`models/`) | inflow 0–72 h: deterministic, P10/P50/P90, 3-day volume |
| Reservoir routing for release scenarios | Actions (`packages/hydrology`) | level + storage 0–72 h |
| HAND depths for forecast flows | Actions | depth COGs → R2 |
| Publish + alert webhooks | Worker | dashboard, subscribers |
| Verify past forecasts | Actions (daily) | skill at +24/+48/+72 h |

## 5. Still open
1. Telemetry level `HHT` gauge offset (~8 m) — to be estimated against `HHS`.
2. Powerhouse (western) draw data — absolute inflow volumes.
3. EAC rows for 615–660.5 m.
4. Rain-gauge list and access.
5. Release scenarios for the level forecast.

## 6. Build order
1. ✅ Restructure into this layout (existing code and tests moved).
2. Supabase schema + Worker cron ingestion (FFS daily + telemetry) + derived storage/inflow.
3. `gis/`: catchment, sub-basins, streams, HAND, reservoir extents, terrain PMTiles → R2.
4. Open-Meteo ECMWF ingestion + sub-basin rainfall.
5. `models/`: GR4H/GR4J calibrated on 2019–2026 → 72 h forecast + routing (GitHub Actions).
6. Next.js dashboard + admin + 3D map.
7. HEC-RAS event layer.
