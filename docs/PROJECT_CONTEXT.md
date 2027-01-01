# Koyna RIFS — Project Context (canonical)

> **Read before changing anything.** `AGENTS.md` is the short binding brief; this file is the full context.
> Last updated: **2026-12-20**. Update status and open questions when reality changes; append decisions to `docs/DECISIONS.md`.
> Older docs (`ARCHITECTURE.md`, `PROJECT_STRUCTURE.md`, `DATA_INVENTORY.md`) contain useful detail but some status lines are stale. When they disagree with this file, **this file wins**.

## 1. One sentence

A mass-conserving reservoir inflow, evaporation and flood-absorption monitoring + 90-hour forecasting system for Koyna (Shivsagar) Dam — built as a solo academic project and a public / journalist-facing transparency platform.

## 2. Why it exists

Koyna is critical infrastructure for Maharashtra: a large concrete gravity dam (Shivsagar reservoir) on the Koyna river, upstream of the Krishna plains that flooded in 2019 and 2021. During extreme Western Ghats rainfall the reservoir absorbs flood water that would otherwise inundate downstream areas; releases are then managed.

The platform's public value is **evidence, not advocacy**:

- What rain fell in the catchment.
- What flowed in.
- What the reservoir held back (net storage gain).
- What was released.
- What evaporated.
- What the next 90 hours look like.

Journalists and citizens should be able to see, trust and quote these numbers. The academic value is a **strictly closed water balance** plus validated inflow reconstruction and forecast verification.

## 3. Academic frame

The thesis (`docs/orw/`) is an "Outline of Research Work" with 6 research questions and 6 objectives. The system is Objective 6; the other objectives supply its inputs.

| # | Objective | Where it lives |
|---|---|---|
| 1 | Compile, QC and harmonise data; reconstruct observed inflow | `packages/hydrology`, `packages/sources`, `scripts/` |
| 2 | Delineate sub-basins incl. level-dependent submergence; morphometry | `data/gis/`, `gis/` (planned) |
| 3 | Sub-basin NWP forcing, orographic bias correction, ET / open-water evaporation | `models/koyna_model/` |
| 4 | Calibrated mass-conserving rainfall-runoff + routing + reservoir balance | `models/`, `packages/hydrology` |
| 5 | 90 h inflow / evaporation / storage / level forecasts + ensemble, verified | `models/`, Actions (planned) |
| 6 | Secure automated web system with 3D terrain visualisation | `apps/web`, `apps/api`, Neon, R2 |

Research questions: inflow reconstruction under strict mass balance; consistent catchment discretisation; orographic rain bias + hourly ET; continuous soil-moisture model with CN priors; 90 h skill vs persistence/climatology; reliable/secure/usable web delivery.

## 4. Audiences

| Audience | Needs |
|---|---|
| **Public** | One clear picture: rain, level, storage, inflow/outflow, how much was absorbed; simple 3D later |
| **Journalists** | Provenance, event numbers, time series, CSV/JSON, permalinks, citation, correction log |
| **Officials** (invited) | Detailed history, exports, event reports; no destructive controls |
| **Examiners** | Rigour: mass closure, validation, uncertainty, reproducibility, limitations |

## 5. Scope and non-goals

**In scope:** Koyna catchment (official 891.78 km²; delineation v3 902.05 km²; the GR4J calibration still uses 895 km²) and Shivsagar reservoir up to the dam. 19 model units. Daily observed accounting; hourly 90 h forecast. 2017 onward. Public + official + admin web experience.

**Out of scope:** downstream of the dam (Krishna plains hydraulics), real-time operational control, official flood warnings, live HEC-RAS in the browser, multi-dam optimisation.

**Non-goals for now:** hourly GR4H before daily GR4J is calibrated; ensemble before deterministic skill; 3D before the data contract exists; fancy ML before the ledger is trusted.

## 6. Ground truth and data

CWC FFS station **`032-UKDPUNE`** is the authority for reservoir observations.

| Code | Meaning | Use |
|---|---|---|
| `HHS` | Reservoir level, m, daily 08:00 | Level, storage via curve |
| `STR` | Storage, MCM | Cross-check / low-level curve fit |
| `FIN` | Dam-reported inflow, m³/s | Calibration target |
| `FOL` | Outflow, m³/s (pre-2017: `FOU`) | Release term |
| `MPS` | Dam rainfall, mm, 08:30 | Rain check |
| `HHT` | Telemetry level, hourly with gaps, 2022-05 → | Stored raw; **not a level** (datum jumps between years) |
| `IPC`, `MPM`, `BAT` | Telemetry rain (meaning inferred) and battery, hourly with gaps, 2022-05 → | Stored raw; not used or public yet |

Data sources and status:

| Dataset | Source / file | Status |
|---|---|---|
| Daily FFS table | `data/ffs/koyna_daily.csv` (git-ignored) | ✅ ingested, 2016-09 → |
| Official EAC | `data/reference/koyna_eac.csv` | ✅ 622.55–659.40 m; too short (need ~615–660.5) |
| Mass-consistent curve | `data/reference/koyna_reservoir_curve.csv` | ✅ 579.1–664.45 m, `A = dV/dh` |
| Dam salient features | `data/reference/koyna_salient_features.json` | ✅ |
| ECMWF IFS archive | `data/forcing/ecmwf_ifs_units_daily*.csv` | ✅ 2017 → yesterday, per unit |
| Unit weights | `data/forcing/unit_weights.csv` | ✅ Voronoi weights |
| DEM | `data/gis/dem/` (Copernicus GLO-30) | 🟨 FABDEM planned |
| CN grids | `data/gis/cn/` | ✅ provided |
| Delineation v2 | `data/gis/delineation/koyna_units_v2.geojson` | ✅ 19 units |
| Streams / reaches / catchment | `data/gis/web/*.geojson` | ✅ |
| Submerged area by level | `data/gis/delineation/unit_submerged_area_by_level.csv` | ✅ |
| HEC-HMS shapes | `data/gis/Koyna_Catchment/` | ✅ |
| Rain-gauge network | RTDAS / IMD | ⬜ missing — key blocker |
| Western powerhouse draw | CEA daily hydro-reservoir report (npp.gov.in, dgr6) → generation MU → derived MCM | 🟨 source found, not ingested |
| IMD gridded rain/temp (0.25°/1°) | imdlib → `data/forcing/imd_units_daily.csv` | 🟩 2016–2025; timing only, volume 22–42% of gauge |
| Pan evaporation | IMD / dam observatory | ⬜ missing |
| CWC EAC rows 615–660.5 m | CWC | ⬜ missing |
| HEC-RAS 2D model | external | ❌ dropped 2026-12-11 (hydrology + level-pool routing cover the reservoir question) |

**Known data issues:** `FIN = 0` means "not computed" (null, not zero); source typos and isolated level spikes (QC handles); `FOL` misses a dry-season withdrawal (likely western diversion, 40–150 m³/s); `STR` extends below the official EAC table.

## 7. Architecture

```
Vercel — Next.js (public / official / admin)
   │ reads (public anon key + RLS; server-side session for admin)
   ├──► Neon (Postgres 18 + PostGIS, Neon Auth, RLS)  ◄── writes ──┐
   └──► Cloudflare R2 (COG, PMTiles, GeoJSON, forecast files)  │
                                                               │
Cloudflare Worker (Hono): public API, FFS cron, webhooks, workflow triggers
                                                               │
GitHub Actions: forecast (Linux), GIS (Linux)
```

Rules:
- **Vercel:** UI + light server actions only; no long-running compute. One exception: `apps/relay` (Mumbai) passes CWC FFS readings to the Worker, because CWC does not reliably answer Cloudflare. Live since 2026-12-19.
- **Worker:** versioned public API + scheduled ingestion + secure triggers.
- **Actions:** Python model, GIS builds. Heavy jobs are `workflow_dispatch`, not per-request.
- **Neon Postgres:** system of record for time series, runs, forecasts, users, audit.
- **Object storage:** Cloudflare R2 or Neon Object Storage (pending choice); big files, never in git.

## 8. Repository map and status

| Path | What | Status |
|---|---|---|
| `apps/api` | Hono Worker API | ✅ live: health, EAC, lookup, backcalc; `/api/v1` reservoir, rain, evaporation, forecast, status + hourly FFS cron through `apps/relay` |
| `apps/relay` | CWC relay on Vercel, Mumbai | ✅ live since 2026-12-19 |
| `apps/web` | Next.js frontend | 🟨 Public site on live API data: home with the 3D map and figures, and pages for rain, rivers, lake, forecast, years, the project and the API. Live and open to everyone at https://koyna-rifs.vercel.app since 2026-12-22. Admin part 1 deployed as Vercel `koyna-rifs-admin` (Google sign-in, open address since 2026-12-22; own Google OAuth client not yet added) |
| `packages/hydrology` | EAC, water balance, QC, metrics, hydraulics hyd-1.0 (spillway, outlet, powerhouse, routing; derived/unvalidated; Python port in `models/koyna_model/hydraulics.py`) | ✅ tested |
| `packages/sources` | CWC FFS client + daily table | ✅ tested |
| `packages/ingest` | FFS ingest core (insert-if-changed) + derived inflow wb-1.0 (`der.inflow`); `npm run backfill:ffs` local backfill | ✅ runs hourly in the Worker, through the Mumbai relay |
| `packages/db` | Neon Postgres pool + `db:check` | ✅ linked; production at revision 0010 |
| `models/koyna_model` | forcing, ET, GR4J, calibration, forecast bias, IMD, hydraulics | ✅ committed; lumped GR4J calibrated (ECMWF × m 1.49, val KGE 0.76); forecast backend `forecast_*.py` runs daily in GitHub Actions and writes to Neon |
| Admin API | `/api/v1/admin` in `apps/api` (system state, run steps, log, API health and traffic, parameters, start ingest/forecast, runs, accuracy, data quality, database health, admin list); local demo `npm run dev:admin` | 🟨 tested against an in-process Postgres with the real migrations; closed (404) until its settings exist; SQL (revision 0010) applied 2026-12-20. Setup: `docs/ADMIN_SETUP.md` |
| `scripts/` | ingest, validation, curve builder, hydraulics golden | ✅ |
| `studies/` | numbered studies 001–005 + template | 🟨 001–004 done, 005 planned |
| `gis/` (not created yet) | terrain pipeline | ⬜ code; outputs exist in `data/gis/` |
| `hecras/` | HEC-RAS runner | ❌ dropped 2026-12-11 |
| `packages/db/migrations/` | Alembic raw-SQL migrations, Neon Postgres + RLS (0001–0004 applied to production 2026-12-06, 0005–0007 on 2026-12-13, 0008 (telemetry codes) on 2026-12-19, 0009 and 0010 on 2026-12-20) | ✅ |
| `docs/orw/` | thesis outline builder | 🟨 |
| `.github/workflows/ci.yml` | typecheck + test + API build check + web build + no-literals guard | ✅ |
| `.github/workflows/docs.yml` + `mkdocs.yml` | Docs site (Zensical) on GitHub Pages, API page generated from `openapi.json`, Archify diagrams | ✅ built; 🟨 Pages must be enabled by the repo admin |

**Release:** v1.0.1 on 2026-12-28, v1.0.0 on 2026-12-22 (`CHANGELOG.md`). Code MIT, docs CC BY 4.0. The public site is installable and its offline page shows no figures. Open work is in milestone `Monsoon 2027`.

**Current validation:** back-calculated monsoon inflow vs CWC `FIN`: NSE **0.87** daily, **0.95** on 3-day means; KGE 0.93; volume ratio 0.97 (772 / 644 days).

**Current model:** lumped daily GR4J calibrated on ECMWF IFS × rain multiplier **m = 1.49** (x1 582 mm, x3 20 mm, x4 1.86 d); validation 2025–26 KGE **0.76**, NSE **0.79** (3-day 0.86). Forecast-rain bias per lead day: ECMWF IFS primary (k ≈ 1.65–1.79), GFS secondary (k 2.5–3.6, weak NSE); inflow hindcast lead day 1/2/3 KGE **0.76/0.71/0.71** vs persistence 0.70/0.55/0.38. IMD is timing-only.

**Open/blocking:** (a) powerhouse draw: CEA source found, scraper not built; (b) EAC table short (615–660.5 m); (c) no gauge network; (d) release scenarios undefined; (e) semi-distributed 19-unit and hourly models not built; (f) the CWC fetch depends on one Vercel region (Mumbai); when the stored level is too old the forecast is flagged `stale_start` and has inflow but no levels; (g) Slice 2A forecast runs daily (`.github/workflows/forecast.yml`); GitHub often starts it hours late, so the Worker also starts it on time (live since 2026-12-31; needs a valid `GITHUB_DISPATCH_TOKEN`) and a late run asks for the 00 UTC weather run by name (2026-12-28), and 23–27 December 2026 have no forecast; bias factors and band are optimistic (in-sample, day-0 lead mismatch) with a refit due before monsoon 2027; (h) admin is built but not set up; WebSockets not planned (issue 54); (i) alerts are GitHub issues from a health check (`docs/operations/alerts.md`), so nobody is told when Cloudflare and GitHub stop together.

## 9. Hydrology invariants

1. Internal bookkeeping in **m³**; depths (mm) only where a process is per unit area, converted with the current area.
2. Every store closes every step. Failure **fails the run**; no silent correction.
3. `A(h) = dV/dh` of the reservoir curve; one geometry for storage, rain on lake, lake evaporation and routing.
4. CWC day = 24 h ending **08:00 IST**: `(d−1 08:00, d 08:00]`.
5. Negative inflow is **flagged**, never clipped.
6. `FIN = 0` → null.
7. Segregate **measured / derived / forecast** in data, API and UI.
8. Known gaps are reported explicitly (see `docs/MODEL_MASS_BALANCE.md` §4).

## 10. Public frontend — information architecture

One Next.js app, route groups `(public)`, `(official)`, `(admin)`.

| Route | Page | Contents | Data |
|---|---|---|---|
| `/` | Dashboard | KPI cards: level, live storage (MCM/TMC), % live, freeboard to FRL 659.43 / MWL 661.337, inflow, outflow, evaporation, 24 h rain, volume absorbed this season. Charts: stage hydrograph, inflow/outflow hydrograph, storage, rainfall hyetograph. Time range: 7 d / 30 d / season / custom | ✅ FFS + EAC + back-calc |
| `/forecast` | Forecast | Inflow, rain and level for the next days with the ensemble range; rain by sub-basin is on `/rain` | 🟨 built, not deployed |
| `/rainfall` | Intensity hyetographs | Rainfall intensity vs time for catchment elements (scope TBD: all-at-once vs selector) | 🟨 observed; forecast pending |
| `/watershed` | Sub-basin state | Saturation (GR4J `S/x1`) + runoff per sub-basin; map + table. **Show all 19** with a "high saturation" filter (pending user approval) | ⬜ needs 19-unit model state (lumped calibration done) |
| (home) | 3D map | Built on the public site: now, forecast days, monsoon 2026 replay, filling the lake, raising the streams | 🟨 replay of 2019/2021 and model stream heights later |
| `/about` | Project information | Purpose, method, sources, limitations, team, citation | ✅ write now |
| `/api` | API & documentation | Endpoints, schemas, downloads, citation, rate limits | 🟨 API partly exists |
| `/login` | Discreet login | Admin/official sign-in; no public signup | ⬜ |
| `/portal` | Official portal | Detailed history, exports, event reports (read-only) | ⬜ |

**Public map:** three.js scene on our 30 m terrain (`models/koyna_model/delineate.py`, then `export_web_scene.py` and `export_web_map.py`; decisions 2026-12-20) with satellite, topographic, OpenStreetMap or relief surface, 19 sub-basins, streams, the lake at any level, HAND stream flooding and the dam. Tap a sub-basin or the dam for its rain tube and level staff. A flat SVG map is the fallback.

**Journalist features:** CSV/JSON downloads, permalinks, "last updated", correction log, citation line, embeddable chart later.

## 11. Admin console — control room

| Route | Module | Contents |
|---|---|---|
| `/admin` | Control room | Process status (ingestion, forecast, GIS, DB, queue), last/next run, failures |
| `/admin/forecast` | Scheduling | Schedule config, "Run now" (`workflow_dispatch`), cycle list, parameters, publish/unpublish |
| `/admin/data` | Data | Coverage, gaps, latest FFS values, re-fetch |
| `/admin/qc` | QC | Flagged rows, corrections, approve/reject |
| `/admin/logs` | Logs | Ingestion logs, forecast cycle logs, errors, retention |
| `/admin/validation` | Accuracy | Hindcast NSE/KGE/PBIAS, forecast verification by lead time |
| `/admin/system` | System health | DB, API, Worker, queue, storage, last cron heartbeat |
| `/admin/users` | Users | Invite officials, roles, revoke |
| `/admin/audit` | Audit | Who changed what, when |
| `/admin/settings` | Settings | Thresholds, release scenarios, units, feature flags |

**Built (part 1, 2026-12-20):** `/admin` (control room), `/admin/runs` (ledger and each forecast run), `/admin/accuracy`, `/admin/data`, `/admin/database`, `/admin/users` (with the change log), `/admin/project`. The rest of this table is planned; order in `docs/DECISIONS.md` (2026-12-20).

Scheduling lives in **Cloudflare Worker cron or GitHub Actions**, not Vercel Cron. The admin UI edits config and triggers runs; it does not own the clock.

## 12. Roles and auth

| Role | Access |
|---|---|
| `public` (no login) | Public pages + read-only API |
| `official` | Public + `/portal`: detailed history, exports, event reports |
| `admin` | Everything + QC, runs, publish, users, settings, audit |

- **Neon Auth** (Managed Better Auth) with **Google sign-in only**, no public signup. Roles in `ops.admin_user`: `system_admin` (Satwik Udupi), `admin` (Manasi Sutar), `official` (read only; CWC and Maharashtra WRD `gov.in` addresses enter without an invitation). Anyone else sees a "no access" page.
- Middleware guards `/admin/:path*` and `/portal/:path*`; every page/API re-checks role **server-side**.
- RLS on all tables; public reads via `select`-only views; service-role key server-only.
- Audit every admin mutation.
- Login link discreet (footer), but security never depends on hiding.

## 13. Data contracts (to build)

Schemas (Neon Postgres, per `docs/superpowers/specs/2026-12-06-database-design.md`): `ref` (stations, subbasins, curves), `obs` (measured, append-only), `der` (derived inflow, powerhouse draw), `fc` (forecast runs, rain/inflow/level quantiles), `ops` (migrations, ingest runs, audit), `api` (published views only).

- `obs.reading(station_id, code, obs_time, value null, unit, qc_flag, source_ref, ingested_at)` — append-only; newest per key via view; NULL = reported missing.
- `der.inflow(day, method_version, inflow_cumecs null, flags, inputs, computed_at)`.
- `fc.run(id, model, issued_at, pipeline_version, status)`; `fc.rain/inflow/level(run_id, valid_time, quantile_pct 10/50/90/-1, value)`.
- `ops.ingest_run`, `ops.audit` (append-only).
- `api.reservoir_daily`, `api.forecast_latest` — the only tables `rifs_api` may read.

3D/timeline contract (one file per run):

```json
{
  "run": { "id": "...", "type": "observed|forecast", "start": "...", "stepMinutes": 60 },
  "frames": [{
    "t": "...", "levelM": 656.2, "storageMcm": 2400, "areaKm2": 96,
    "inflowCumecs": 1200, "outflowCumecs": 300, "evapCumecs": 5,
    "rainMmHr": { "U-01": 12.4 },
    "unitRunoffCumecs": { "U-01": 210 },
    "reachQCumecs": { "R-12": 640 }
  }]
}
```

Public API (versioned): `/api/v1/reservoir/current`, `/history`, `/inflow`, `/rainfall`, `/forecast`, `/subbasins`, `/runoff`, `/events/:year`, `/health`. Existing Worker routes keep working until migrated.

## 14. Design and communication rules

- **Truth hierarchy:** measured > derived > forecast. Never blur.
- **Traceability beats polish.** Every public number has source, time, QC, version.
- **No fake or placeholder data** on public pages; show "in development" instead.
- **No cherry-picking.** Default to all basins/years/flags; filters are explicit and user-controlled.
- **Forecast disclaimer** + link to the official authority on every forecast view.
- **Say "traceable", not "accurate".** Accuracy is earned by validation, not claimed by design.
- **Journalist-first:** download, permalink, citation, last updated, correction log.
- **Mobile and low bandwidth** matter for a public site.
- **Performance:** public pages static/ISR, revalidated when new data lands; admin dynamic.
- **Public safety:** the site informs; it does not issue warnings.

## 15. Roadmap (solo, academic)

| Milestone | Deliverable | Gate |
|---|---|---|
| **M0** | This context + repo guardrails | ✅ |
| **M1** | Public dashboard (observed) + Leaflet map + provenance | Data only; no model |
| **M2** | Auth, roles, admin shell, `runs`/`logs`, control-room plumbing | Security review |
| **M3** | 2019 / 2021 event dossiers (inflow, release, absorption, peak shaving, freeboard) | Ledger validated |
| **M4** | Forecast rainfall ingestion (ECMWF forecast, not archive) | Lead-wise bias factors done (ECMWF primary, GFS secondary); live ingestion + hourly disaggregation pending |
| **M5** | GR4J calibration + hindcast verification; public forecast page with uncertainty | Lumped calibration done (val KGE 0.76); next: 19-unit + hindcast at +24/48/72/90 h |
| **M6** | Watershed saturation + runoff pages | Calibrated model |
| **M7** | 3D digital twin (Three.js), replay 2019/2021 | Data contract + M1–M6 |
| **M8** | ~~HEC-RAS 2D events~~ dropped 2026-12-11 | — |
| **M9** | Thesis evaluation, hardening, API docs | Deadline |

The order is deliberate: the ledger and its public presentation are defensible before the forecast exists.

## 16. Open questions (unresolved)

| # | Question | Default / note |
|---|---|---|
| 1 | Degree, institution, submission deadline | **Unknown — blocks planning** |
| 2 | Auth method | **Decided 2026-12-20:** Google through Neon Auth, invite-only list |
| 3 | Who are "officials"; what do they see beyond public? | Invite-only; read-only + exports |
| 4 | Show only high-saturation sub-basins? | Recommend show all 19 + filter; **do not implement hiding until confirmed** |
| 5 | Hyetograph scope | All 19 small multiples vs selector; time step 15 min / hourly / daily |
| 6 | Public rainfall source | `MPS` + ECMWF, clearly separated |
| 7 | Forecast sections before model ready | Show "in development", never fake numbers |
| 8 | Units and language | m/MCM/TMC/m³/s/mm; English + Marathi TBD |
| 9 | Public API access | Open with rate limits vs key for heavy queries |
| 10 | Domain, Vercel/Neon accounts | Neon linked; Vercel/domain unknown |
| 11 | HEC-RAS model availability (mesh, events) | Closed: HEC-RAS dropped 2026-12-11 |
| 12 | Permission to republish CWC-derived data | Must confirm before public launch |
| 13 | Pan evaporation / powerhouse data access | Unknown |

## 17. Glossary

**EAC** elevation–area–capacity curve · **FRL** full reservoir level (657.90 design, 659.43 operational) · **MWL** maximum water level 661.337 m · **MDDL** minimum draw-down level 609.6 m · **MCM** 10⁶ m³ · **TMC** thousand million cubic feet (1 TMC = 28.3168 MCM) · **FFS** CWC Flood Forecasting System · **NWP** numerical weather prediction · **HAND** height above nearest drainage · **ISR** incremental static regeneration · **RLS** row-level security.
