# Data flow

From a CWC reading to a number on a phone, every hour.

![Data flow](assets/diagrams/data-flow.svg)

[Open the interactive diagram](assets/diagrams/data-flow.html){ target="_blank" }

1. **CWC FFS** publishes readings for station 032-UKDPUNE: hourly level `HHS`, daily inflow `FIN`, outflow `FOL`,
   storage `STR`, and more ([codes](SOURCE_CWC_FFS.md)).
2. **Relay** (`apps/relay`, Vercel Mumbai) fetches them on request, because CWC does not answer Cloudflare. It needs
   the shared secret, serves only Koyna's codes for at most 31 days, drops operator IPs and stores nothing.
3. **Worker cron** (`20 * * * *`) asks the relay for a 10-day window and inserts only rows that changed into
   `obs.reading` (<span class="koyna-label measured">measured</span>), recording counts in `ops.ingest_run`.
4. **Derived inflow wb-1.0** recomputes the daily water balance into `der.inflow`
   (<span class="koyna-label derived">derived</span>). A day that does not close fails the run; negative inflow is flagged.
5. **Daily forecast** (GitHub Actions) reads the latest CWC day and writes one complete run to `fc.*`
   (<span class="koyna-label forecast">forecast</span>), or nothing.
6. **Public API** reads only the `api.*` views and answers with `meta.labels` saying what each field is.
7. **Websites** call the API from their own server (`/live/*` on the public site); the browser never calls the Worker.

![Hourly ingest](assets/diagrams/hourly-ingest-sequence.svg)

[Open the interactive diagram](assets/diagrams/hourly-ingest-sequence.html){ target="_blank" }
