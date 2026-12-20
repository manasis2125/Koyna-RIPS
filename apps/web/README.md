# apps/web — Koyna public dashboard (Next.js, Vercel)

Public site that shows only live data from the Koyna RIFS API (`/api/v1`). No figure is hardcoded:
every number comes from the API, and `npm run check:no-literals` fails the build check if a `.tsx` file
contains a numeric literal (other than 0 and 1, or inside `className`).

## Two deployments of one app

`SITE_PART` (server only, `src/lib/site-part.ts`) says which site a server is:

| `SITE_PART` | Serves | Answers 404 |
|---|---|---|
| not set, or anything but `admin` | the public pages | `/admin`, `/login`, `/no-access`, `/api/auth` |
| `admin` | `/admin`, `/login`, `/no-access`, `/api/auth`; `/` goes to `/admin`; the open map files and tables | every public page |

`src/proxy.ts` decides before any page runs; the `(admin)` layout and the sign-in settings check it again. Security
headers, including the content security policy, are in `next.config.ts`: a new outside host must be added there.

## Pages

| Path | What |
|---|---|
| `/` | The 3D map with today's figures around it, the next days, and the way into the chapters |
| `/rain`, `/rivers`, `/lake` | Rain by day and sub-basin; streams, sub-basins and what-if flooding; the lake at any level, its curves, the dam, evaporation |
| `/forecast`, `/years` | Forecast with its range; every monsoon since 2017. `/years?year=2021` opens a year |
| `/about` | Labels, sources, limits |
| `/api` | API reference drawn from `apps/api/openapi.json`, with a Run button per endpoint |
| `/live/*` | Passes Run to the documented endpoints only; `/openapi.json` is the spec file |
| `/data.csv?range=30\|120\|365\|all` | Exactly the API rows |

`/hydraulics` redirects to `/lake`. Design: `docs/superpowers/specs/2026-12-19-public-dashboard-design.md`.
The pages are pure functions of four API results (`src/lib/load.ts`) in `src/components/dashboard/Dashboard.tsx`. What the
map plays, and the figures beside it, is in `src/lib/runs.ts`; the three.js scene is `src/lib/scene3d.ts`, its basemaps
`src/lib/basemap.ts` (Esri and OpenStreetMap tiles, fetched by the visitor's browser, credit always on screen).

Rules the code keeps:

- Every number is marked measured (dot), derived (ring), forecast (dotted ring) or missing. The history and forecast calls fail separately; a failed one shows a sentence and no numbers.
- Missing days are gaps. Negative derived inflow is drawn below zero and marked, never clipped. FIN = 0 means "not computed".
- Level typos caught by `qcDaily` are left off the charts and listed on the page with their value and date.
- "Storage" is live storage, the datum of CWC's STR and the capacity table. "Percent full" is live storage divided by live storage at the operational FRL (659.43 m).
- An old *level* turns the headline to the past tense with its date, whatever other codes have arrived. A forecast past the API's stale rule is named, not shown.
- The p10–p90 range is shown only with the sentence that says what it leaves out. Forecast skill and past runs belong to the admin dashboard.
- The monsoon replay on the map is model rain, marked derived, and says "Replay, not today". Moving rain and streams are drawing only; they stop with the checkbox and start off when the reader prefers reduced motion.
- Raising the streams (HAND) is a what-if: the same rise everywhere, derived, never shown as a forecast.
- Only a gauge that publishes readings is drawn on the map.
- `check:no-literals` exempts `components/ui` (styles) and files starting with `// no-literals: <reason>` (drawings).

Dam constants and the storage curve are read from `data/reference/` on the server.

The map data (`src/data/map.json`, `src/data/monsoon-rain.json`, `public/map/relief.webp`) comes from
`cd models && python -m koyna_model.export_web_map`, and the 3D scene (`public/scene/`, `src/data/hand.json`) from
`koyna_model.delineate` and `koyna_model.export_web_scene`. All need the local `data/` folder. Run it again after each
monsoon or when the GIS changes.

## Run

```bash
# API_BASE_URL is read on the server only (never NEXT_PUBLIC_). Without it every section is "Data unavailable".
API_BASE_URL=http://127.0.0.1:8787 npm run dev:web     # from the repo root
npm test -w @koyna/web
npm run typecheck -w @koyna/web
API_BASE_URL=http://127.0.0.1:9 npm run build -w @koyna/web
npm run check:no-literals -w @koyna/web
```

`dev` and `build` use webpack (`--webpack`): `@koyna/hydrology` is TypeScript source with `.js` import
suffixes, which Turbopack cannot map to `.ts`. `next.config.ts` adds `resolve.extensionAlias` and
`transpilePackages`. This app pins its own `typescript` 5.x because Next's type check needs the JS compiler API.

Not an official warning. For flood warnings follow CWC and the Maharashtra Water Resources Department
(https://ffs.india-water.gov.in/).
