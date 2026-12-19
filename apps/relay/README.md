# apps/relay: CWC FFS relay (Vercel, Mumbai)

CWC does not reliably answer Cloudflare or GitHub servers ([issue 14](https://github.com/manasis2125/Koyna-RIPS/issues/14)),
but it answers Vercel's Mumbai region (`bom1`). The hourly Worker (`apps/api`) therefore asks this function, and the
Worker alone writes to the database. The relay stores nothing and has no database access.

`GET /ffs?code=HHS&since=2026-12-09T00:00:00` with `Authorization: Bearer <CWC_RELAY_SECRET>` returns
`{ records: [{ time, code, value, qcFlag }], skipped }`. Koyna only, known codes only, at most 31 days.
CWC's operator IP addresses are dropped here.

| Status | Meaning |
|---|---|
| 400 / 405 | Bad code, window or method |
| 401 | Missing or wrong secret |
| 502 | CWC failed; `error` has its HTTP status or the error class |
| 503 | `CWC_RELAY_SECRET` is missing or shorter than 32 characters |

## Deploy

1. Set the same random `CWC_RELAY_SECRET` (32+ characters) on the Vercel project and on the Worker
   (`wrangler secret put CWC_RELAY_SECRET`). Never commit it.
2. `npm run build -w @koyna/relay`, then in `apps/relay`: `vercel deploy --prebuilt --prod`.
3. Check that the production URL matches `CWC_RELAY_URL` in `apps/api/wrangler.toml`, then deploy the Worker.

Without the URL or the secret the Worker's ingest run is stored as `failed` (`relay not configured`).
