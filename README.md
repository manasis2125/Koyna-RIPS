<p align="center">
  <a href="https://koyna-rifs.vercel.app">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/brand/logo-wordmark-dark.svg">
      <img src="docs/assets/brand/logo-wordmark.svg" alt="Koyna RIFS" width="360">
    </picture>
  </a>
</p>

<p align="center">
  <b>Open, mass-conserving monitoring and inflow forecasting for Koyna (Shivsagar) Dam, Maharashtra.</b><br>
  How much monsoon water the reservoir takes in, holds back and releases, with a 4-day inflow and level forecast.
</p>

<p align="center">
  <a href="https://github.com/manasis2125/Koyna-RIPS/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/manasis2125/Koyna-RIPS/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/manasis2125/Koyna-RIPS/actions/workflows/docs.yml"><img alt="Docs" src="https://github.com/manasis2125/Koyna-RIPS/actions/workflows/docs.yml/badge.svg"></a>
  <a href="https://github.com/manasis2125/Koyna-RIPS/actions/workflows/forecast.yml"><img alt="Daily forecast" src="https://github.com/manasis2125/Koyna-RIPS/actions/workflows/forecast.yml/badge.svg"></a>
  <a href="https://github.com/manasis2125/Koyna-RIPS/releases"><img alt="Release" src="https://img.shields.io/github/v/release/manasis2125/Koyna-RIPS?display_name=tag"></a>
  <a href="LICENSE"><img alt="Code: MIT" src="https://img.shields.io/badge/code-MIT-blue"></a>
  <a href="LICENSE-docs.md"><img alt="Docs: CC BY 4.0" src="https://img.shields.io/badge/docs-CC%20BY%204.0-lightgrey"></a>
  <br>
  <a href="https://koyna-rifs.vercel.app"><img alt="Website" src="https://img.shields.io/website?url=https%3A%2F%2Fkoyna-rifs.vercel.app&label=website"></a>
  <a href="https://koyna-rifs-edge.koyna-api.workers.dev/api/v1/status"><img alt="CWC ingest" src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fkoyna-rifs-edge.koyna-api.workers.dev%2Fapi%2Fv1%2Fstatus&query=%24.data%5B0%5D.last_status&label=CWC%20ingest"></a>
  <img alt="Node 24" src="https://img.shields.io/badge/node-24-339933">
  <img alt="Python 3.12" src="https://img.shields.io/badge/python-3.12-3776AB">
</p>

<p align="center">
  <a href="https://koyna-rifs.vercel.app"><b>Live site</b></a> ·
  <a href="https://manasis2125.github.io/Koyna-RIPS/"><b>Docs</b></a> ·
  <a href="https://manasis2125.github.io/Koyna-RIPS/reference/api/"><b>API</b></a> ·
  <a href="https://koyna-rifs.vercel.app/data.csv"><b>Data (CSV)</b></a> ·
  <a href="docs/DECISIONS.md"><b>Decisions</b></a>
</p>

> [!IMPORTANT]
> **Forecasts here are not official warnings.** For flood warnings follow the
> [Central Water Commission](https://ffs.india-water.gov.in/) and the Maharashtra Water Resources Department.
> Level scenarios are what-if levels with all gates closed, never a prediction of what operators will do.

![The public dashboard on 22 Dec 2026: Koyna's catchment in 3D with that day's storage](docs/assets/screenshots/dashboard.webp)

## Why

Koyna is one of Maharashtra's largest reservoirs and critical infrastructure. During the monsoon, the public story
is flood absorption: how much water the lake holds back, and how releases downstream are managed. Koyna RIFS is an
academic, public-interest tool for residents and journalists. It shows what CWC measured, what we derive from it,
and what our model forecasts, and it keeps those three apart.

## Three kinds of number

| Label | Where it comes from | Example |
|---|---|---|
| **measured** | Central Water Commission Flood Forecasting System (CWC FFS), station 032-UKDPUNE | lake level, storage, release |
| **derived** | our water balance (wb-1.0) from measured values | daily inflow |
| **forecast** | our GR4J model on bias-corrected ECMWF rain | 4-day inflow and level |

Every public figure carries its label, source code, timestamp, quality flag and method version. Missing data
stays missing: nothing is interpolated and shown as observed, and a day whose water balance does not close fails
the run instead of being corrected.

**Model skill:**

- Derived inflow (water balance wb-1.0) vs CWC `FIN`, every monsoon (Jun–Oct) with `FIN` data, after QC: NSE 0.87 daily
  (772 days), 0.95 on 3-day means (644).
- Calibrated GR4J vs back-calculated inflow, validation monsoons 2025–2026: KGE 0.76, NSE 0.79.

Details are in the [docs](https://manasis2125.github.io/Koyna-RIPS/models/).

## Screenshots

Captured from the live site on 22 Dec 2026. Open the [site](https://koyna-rifs.vercel.app) for today's figures.

| Forecast | Lake | Rain |
|---|---|---|
| ![4-day inflow and level forecast](docs/assets/screenshots/forecast.webp) | ![Lake level and storage](docs/assets/screenshots/lake.webp) | ![Rain over the catchment](docs/assets/screenshots/rain.webp) |

## How it works

![Koyna RIFS system: CWC relay, Cloudflare Worker, Neon Postgres, daily forecast job and the two websites](docs/assets/diagrams/system-architecture.svg)

- **Every hour** a Cloudflare Worker asks CWC (through a small relay on Vercel Mumbai that stores nothing) for
  Koyna's readings, stores what changed, and recomputes derived inflow.
- **Every morning** a GitHub Actions job runs the forecast on the 00 UTC ECMWF run and writes it in one transaction.
- **The websites** read the public API on the server side; the browser only talks to its own site.
- **Neon Postgres** keeps measured, derived and forecast rows in separate schemas; the public API reads only views.

More: [system](https://manasis2125.github.io/Koyna-RIPS/system/) ·
[data flow](https://manasis2125.github.io/Koyna-RIPS/data-flow/) ·
[runbooks](https://manasis2125.github.io/Koyna-RIPS/operations/).

## Use the data

No key is needed. All responses are JSON with labels and provenance.

```bash
curl https://koyna-rifs-edge.koyna-api.workers.dev/api/v1/reservoir/latest
curl https://koyna-rifs-edge.koyna-api.workers.dev/api/v1/forecast/latest
```

The full contract is [`apps/api/openapi.json`](apps/api/openapi.json), rendered in the
[API reference](https://manasis2125.github.io/Koyna-RIPS/reference/api/).

## Quick start

Requires Node 24 (`.nvmrc`) and Python 3.12. Setting names are in `.env.example`; never commit `.env.local`.

```bash
git clone https://github.com/manasis2125/Koyna-RIPS.git
cd Koyna-RIPS
npm install
npm test                 # all TypeScript workspaces
npm run dev:api          # API on http://localhost:8787
npm run dev:web          # website on http://localhost:3000 (needs the API running)
python models/tests/test_gr4j.py
```

See [getting started](https://manasis2125.github.io/Koyna-RIPS/getting-started/) for the database, the forecast
CLI and the GIS export.

## Repository map

| Folder | What it is |
|---|---|
| [`apps/web`](apps/web) | Next.js website: public site (installable, works offline with a clear "offline" page) and `/admin`, one app deployed as two Vercel projects |
| [`apps/api`](apps/api) | Hono API on a Cloudflare Worker: public `/api/v1`, admin `/api/v1/admin`, hourly CWC ingest |
| [`apps/relay`](apps/relay) | CWC relay on Vercel Mumbai; stores nothing |
| [`packages/hydrology`](packages/hydrology) | EAC curve, water balance, QC, spillway, outlet, level-pool routing |
| [`packages/sources`](packages/sources) | CWC FFS client and daily table |
| [`packages/ingest`](packages/ingest) | Insert-if-changed ingest and derived inflow wb-1.0 |
| [`packages/db`](packages/db) | Alembic migrations (raw SQL), schema tests, row-level security |
| [`models`](models) | Python: forcing, GR4J, calibration, forecast rain bias, hydraulics port |
| [`studies`](studies) | Numbered studies (question → method → result), aggregate metrics only |
| [`docs`](docs) | Docs site source, design notes and the [decision log](docs/DECISIONS.md) |

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md). Report security problems privately as described in [SECURITY.md](SECURITY.md).
Data questions (a number that looks wrong) have their own issue form.

## Cite

If you use Koyna RIFS in research or reporting, please cite it. GitHub's **Cite this repository** button reads
[CITATION.cff](CITATION.cff).

## License

- Code: [MIT](LICENSE).
- Docs, diagrams and the logo: [CC BY 4.0](LICENSE-docs.md).
- CWC readings belong to the Central Water Commission and are not covered by these licenses; raw CWC data is not
  stored in this repository.

## Acknowledgements

Measured hydrology from the Central Water Commission Flood Forecasting System. Forecast rain from ECMWF through
[Open-Meteo](https://open-meteo.com/). Terrain is Copernicus DEM GLO-30 (© DLR and Airbus, provided by the EU and
ESA); place names and the dam line are © OpenStreetMap contributors (ODbL). The rainfall-runoff model is GR4J
(Perrin, Michel and Andréassian, 2003).
