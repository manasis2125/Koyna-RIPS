# Changelog

All notable changes to Koyna RIFS are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Model and method versions (wb-1.0, fc-1.1, hyd-1.0,
ew-1.0) are separate from the software version and are named on every figure.

## [Unreleased]

### Added

- The Worker's hourly job starts the forecast on GitHub at 08:20, 11:20 and 12:20 UTC, because GitHub starts its own
  schedule 5 to 11 hours late. It needs the Worker secret `GITHUB_DISPATCH_TOKEN`; GitHub's schedule stays as the backup.
  Live since 2026-12-31.
- Alerts: a health check opens a GitHub issue when the lake level is older than 50 hours, the CWC fetch stops, a day has no
  forecast or no range, or the API is down, and closes it when all is fine again. (#19)

### Security

- The public site no longer lists the names of the admin pages at `/admin`; the address answers 404. No data was shown.

## [1.0.1] - 2026-12-28

### Fixed

- **A late GitHub trigger no longer loses the day's forecast.** The runner asks for the 00 UTC weather run by name when a
  newer one is already out. No forecast exists for 23 to 27 December 2026, when every trigger started after 15:00 UTC.
- A fifth trigger at 04:30 UTC, so that a day on which GitHub is about seven hours late can still get its range.
- The service worker cached nothing in production, because the build renamed one of its functions. It also no longer
  keeps one copy per query of the offline page. (#56, #57)
- The dataset description for search engines no longer puts CWC readings under our CC BY 4.0 license. (#56)
- The admin site's `robots.txt` tells crawlers to stay out, and the public pages name their canonical address. (#57)

### Known limits

- The ensemble cannot be requested by run, so a day whose runs all start after a newer ensemble is out has no range.

## [1.0.0] - 2026-12-22

The first public release. Forecasts are not official warnings; follow the Central Water Commission and the
Maharashtra Water Resources Department for flood warnings.

### Added

- **Model and science.** Rain forcing, lumped daily GR4J calibrated on ECMWF IFS with a documented rain multiplier
  (validation monsoons 2025–2026: KGE 0.76, NSE 0.79), per-model and per-lead forecast rain bias factors, and
  reservoir hydraulics hyd-1.0 (spillway rating, outlet capacity, level-pool routing; derived and unvalidated)
  with a Python port held equal by a golden fixture. ([#42](https://github.com/manasis2125/Koyna-RIPS/issues/42), #1)
- **Database.** Neon Postgres with separate measured (`obs`), derived (`der`), forecast (`fc`) and operations
  (`ops`) schemas, `api.*` views as the only thing the public API reads, and Alembic revisions over pinned raw SQL
  (production at 0010). ([#43](https://github.com/manasis2125/Koyna-RIPS/issues/43))
- **Live reservoir.** The Cloudflare Worker `koyna-rifs-edge`: public `/api/v1`, an hourly CWC FFS ingest that
  stores only changed readings, and derived inflow wb-1.0 (monsoon NSE 0.87 daily, 0.95 on 3-day means against CWC
  `FIN`); a day whose water balance does not close fails the run.
  ([#44](https://github.com/manasis2125/Koyna-RIPS/issues/44))
- **CWC relay** on Vercel Mumbai, because CWC does not answer Cloudflare or GitHub. It needs a shared secret,
  serves only Koyna's codes and stores nothing. ([#45](https://github.com/manasis2125/Koyna-RIPS/issues/45))
- **Daily forecast** in GitHub Actions: bias-corrected ECMWF HRES rain, GR4J inflow (fc-1.1), an ensemble range
  (ens-1.0), lake evaporation (ew-1.0) and what-if level scenarios with all gates closed, written in one
  transaction per run. ([#46](https://github.com/manasis2125/Koyna-RIPS/issues/46))
- **Public website** at https://koyna-rifs.vercel.app: 3D catchment map with all 19 sub-basins, rain, rivers,
  lake, the 4-day forecast and years, every figure labelled measured, derived or forecast.
  ([#47](https://github.com/manasis2125/Koyna-RIPS/issues/47))
- **Two deployments** from one app: the public site and the admin site as separate Vercel projects.
  ([#48](https://github.com/manasis2125/Koyna-RIPS/issues/48))
- **Admin control room** at https://koyna-rifs-admin.vercel.app: Google sign-in through Neon Auth, roles (system
  admin, admin, official), checks in the proxy, the Worker and Postgres row-level security, and an audit log.
  ([#49](https://github.com/manasis2125/Koyna-RIPS/issues/49))
- **Installable public site** with an offline page that never shows old figures as current; robots, sitemap,
  structured data and a share image. ([#50](https://github.com/manasis2125/Koyna-RIPS/issues/50))
- **Open-source files**: MIT for code, CC BY 4.0 for docs, diagrams and the logo, code of conduct, security
  policy, citation file, issue and PR templates, the new logo. ([#50](https://github.com/manasis2125/Koyna-RIPS/issues/50))
- **Docs site** built with Zensical for GitHub Pages, with an API reference generated from `openapi.json` and four
  Archify diagrams; a new README. ([#51](https://github.com/manasis2125/Koyna-RIPS/issues/51))

### Fixed

- The hourly CWC fetch failed because CWC refuses Cloudflare and GitHub; it now goes through the Mumbai relay. (#14)
- The third daily forecast run reported failure although the forecast was stored. (#15)

### Known limits

- The forecast uses one lumped model; the 19-unit version is planned (#25).
- Rain factors and the forecast band are in-sample and must be refit before monsoon 2027 (#21).
- Derived inflow is net of the western powerhouse draw until the CEA report is ingested (#22).
- The spillway rating is design-based and unvalidated; there are no gate-opening records.

[Unreleased]: https://github.com/manasis2125/Koyna-RIPS/compare/v1.0.1...HEAD
[1.0.1]: https://github.com/manasis2125/Koyna-RIPS/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/manasis2125/Koyna-RIPS/releases/tag/v1.0.0
