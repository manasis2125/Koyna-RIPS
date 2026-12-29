# Deployments

Nothing deploys on merge: the GitHub repository is not connected to Vercel, and the Worker is deployed with Wrangler.

| Target | Project | How |
|---|---|---|
| Public site | Vercel `koyna-rifs` (team `reservior-forecast`, root `apps/web`, Mumbai) | `vercel deploy --prod` from `apps/web` linked to the project |
| Admin site | Vercel `koyna-rifs-admin` (`SITE_PART=admin`) | same, linked to the admin project |
| Relay | Vercel `koyna-cwc-relay` | see [Ingest and backfill](ingest.md#relay) |
| API Worker | Cloudflare `koyna-rifs-edge` | `wrangler deploy` in `apps/api` (keep the Worker name and Hyperdrive ids) |
| Docs | GitHub Pages | automatic on push to `main` (`.github/workflows/docs.yml`) |

Only production addresses are public; Vercel preview deployments stay behind Vercel login.

## After a site deploy

- Every public page answers 200; every admin address on the public site answers 404.
- `/manifest.webmanifest`, `/sw.js` and `/sitemap.xml` answer 200 on the public site and 404 on the admin site.
- `/robots.txt` answers 200 on both; on the admin site it says `Disallow: /`.
- The `Content-Security-Policy` header is unchanged.
