# apps/web — Koyna Dam "reservoir now" (Next.js, Vercel)

Public page that shows only live data from the Koyna RIFS API (`/api/v1`). No figure is hardcoded:
every number comes from the API, and `npm run check:no-literals` fails the build check if a `.tsx` file
contains a numeric literal (other than 0 and 1, or inside `className`).

## Pages

| Path | What |
|---|---|
| `/` | Level, live storage, inflow, release; history for the season, 30 or 7 days, the 2019 and 2021 floods, or everything |
| `/forecast` | 4-day inflow and what-if levels. Basic numbers only: no band, no skill |
| `/hydraulics` | What-if spillway release and storage, computed by `@koyna/hydrology` (hyd-1.0, unvalidated) |
| `/about`, `/api` | Labels, sources, limits; public endpoints |
| `/data.csv?range=30\|120\|365\|all` | Exactly the API rows |

Rules the code keeps:

- Every number carries a `measured`, `derived`, `forecast` or `missing` chip. If an API call fails, the page says so and shows no numbers.
- Missing days are gaps. Negative derived inflow is drawn below zero and marked, never clipped. FIN = 0 means "not computed".
- Level typos caught by `qcDaily` are left off the chart and listed under it with their value and date.
- "Storage" is live storage, the datum of CWC's STR and the capacity table. "Percent full" is live storage divided by live storage at the operational FRL (659.43 m).
- The freshness badge follows the newest *level*, not the newest reading of any code.
- `check:no-literals` exempts `components/ui` (styles) and files starting with `// no-literals: <reason>` (drawings).

Dam constants and the storage curve are read from `data/reference/` on the server.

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
