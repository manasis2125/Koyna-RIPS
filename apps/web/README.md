# apps/web — Koyna Dam "reservoir now" (Next.js, Vercel)

Public page that shows only live data from the Koyna RIFS API (`/api/v1`). No figure is hardcoded:
every number comes from the API, and `npm run check:no-literals` fails the build check if a `.tsx` file
contains a numeric literal (other than 0 and 1, or inside `className`).

## What it shows

- Latest CWC day: level (m), storage (MCM and TMC), inflow measured (CWC FIN) beside inflow derived
  (our water balance), outflow. Each card carries a `measured`/`derived` chip, the CWC day and the QC flag.
  Derived-inflow flags (e.g. `negative_inflow`) are shown, never hidden or clipped.
- Freshness pill on the newest CWC reading (green < 26 h, amber < 50 h, red otherwise) and the last ingest run.
- History for `?range=30|120|365|all` (default 120; `all` = API maximum of 3660 days): an SVG chart
  (level; FIN solid, derived dashed; gaps stay gaps; flagged derived points marked) and the full table.
- `/data.csv?range=…`: exactly the API rows for that range.
- If an API call fails, its section says "Data unavailable" and renders no numbers.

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
