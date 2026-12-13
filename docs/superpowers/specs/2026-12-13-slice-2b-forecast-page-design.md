# Slice 2B — Public forecast page (design)

Status: draft for approval, 2026-12-13. Parent: `2026-12-11-slice-2-forecast-design.md` §4.8, which this design
narrows (see §2, "Public vs admin").

## 1. Intent

The public page that tells people, in plain numbers, how full Koyna is now and what the next 4 days look like. It is
for the public and journalists. The detailed analysis behind those numbers (hydrographs, uncertainty bands, past
runs, forecast skill) is for the admin and comes in Slice 3.

The Slice 2A backend is live: a daily forecast run (ECMWF IFS 0.25, 00Z) is written to production `fc.*` at
08:30/10:30/12:30 UTC.

## 2. Decisions this design rests on (user, 2026-12-13)

Public vs admin
- **Public sees basic numbers:** level now, FRL, inflow now, and the 4-day forecast as plain numbers per day (inflow
  and level), with labels, source, and time.
- **Admin only:** detailed numbers, hydrographs (time-series charts), confidence intervals (the p10–p90 band), past
  runs, forecast skill, the database view, triggering a forecast run, calibration. All of it is Slice 3.
- "Admin only" is enforced on the server, not by hiding UI (AGENTS.md rule 8): the band and the skill endpoint leave
  the public API (§5.4). The public API is not deployed yet, so nothing has been exposed.

Order (option A)
1. This public forecast page (basic numbers).
2. Slice 3: Admin dashboard (auth, private API, the admin-only items above).
3. Later: the public 3D catchment map, still the last phase (AGENTS.md rule 10): realistic engineer-style terrain,
   the dam wall as built, rain-gauge locations, watershed and sub-basin boundaries, gauge rainfall forecasts. Inflow
   per sub-basin appears only once the semi-distributed (19-unit) model exists, and that model must close mass
   balance every step like the lumped one (AGENTS.md rule 3). Not designed here.

Layout: **B · Dashboard** (two columns on a laptop, one on a phone), chosen from mockups built on real production
data. Its charts and skill panel move to the admin side; the two-column frame stays.

## 3. Goals, non-goals, anti-goals

Goals
- One page, `/forecast`, in the new frontend, every number fetched from the public API at request time.
- Each number says what it is (measured / derived / forecast / reference chip), where it comes from, and when.

Non-goals
- Charts, bands, skill, past runs on the public page (admin, Slice 3). The 3D map (last phase).
- Fixing the new frontend's other pages that read local files or show hydrographs publicly (separate task, §7).

Anti-goals
- A forecast number without the "not an official warning" note and the gates-closed what-if note.
- A page that looks current when the run is stale, or shows a number for a day with no data.
- Admin-only data reachable from the public API.

## 4. Approaches considered

1. **Order 1 (chosen):** the other session finishes and merges `feat/web-observability` into `main`; the API Worker is
   deployed; then this page is built on `main`. Clean, no conflicts; waits for the merge.
2. Build on `feat/web-observability` now: ~60 uncommitted files from another session, high conflict risk. Rejected.
3. Old Slice 1 app: rejected, the user chose the new frontend.

## 5. The page

### 5.1 Top
Title "Koyna 4-day forecast"; run line: model, model run (`model_run_utc`) in IST (00Z = 05:30 IST), computed at
(`issued_at`, IST), issue CWC day, `pipeline_version`.

Banners, always above the numbers
- Not an official warning, with a link to CWC FFS / Maharashtra WRD (`meta.disclaimer`).
- Levels are what-ifs: all gates closed, or today's release held (`meta.scenarios`, in plain words).
- If stale: "This forecast is N days old." Staleness is recomputed at render from `meta.issue_day` and today (IST)
  with the API's rule, so a cached response cannot hide a missed day.
- Flags in plain words: `missing_release` → "no recent CWC release; only the no-release scenario";
  `start_lag` / `stale_start` → "CWC data is behind; level forecast withheld"; `provisional_forcing` → "some recent
  rain is provisional".

### 5.2 Right column: now
Stat tiles, each value an API field shown as-is (no arithmetic on the page), each with chip, source, and time:
- Level now (M) with FRL next to it (R, `meta.frl_m`, "CWC FFS operational").
- Inflow now: CWC measured inflow (M, FIN) and our derived inflow (D) as two labelled values; a negative derived value
  is shown with its flag, not hidden.
- Last CWC update time.

### 5.3 Left column: next 4 days
A table, one row per CWC day (24 h ending 08:00 IST): forecast inflow (F, deterministic, m³/s), level with no
release (F), level with today's release held (F, or "not available: no recent CWC release"). Levels above FRL are
marked with the `above_frl` flag. No band, no chart.

### 5.4 Data and API changes
- The page fetches `GET /api/v1/forecast/latest` and `GET /api/v1/reservoir/latest` (server component, 5-minute
  revalidate). API base: the new frontend's `NEXT_PUBLIC_API_BASE_URL`; unset → "Forecast service unavailable".
- **Public API change:** `/api/v1/forecast/latest` stops returning `p10`/`p90`, and `/api/v1/forecast/skill` is
  removed from the public API. Both move to the admin API in Slice 3. Tests assert they are absent.
- Responses parsed with zod; unknown fields ignored; missing fields → empty state, never a crash.

### 5.5 Empty and error states
No run yet → "No forecast has run yet". API unreachable → "Forecast service unavailable". Nothing cached is shown
as live; no invented numbers.

## 6. Verification
- Unit tests: response parsing, flag → plain words, stale logic, table rows with missing days.
- Render tests: normal run, `missing_release`, `start_lag` (no level columns), stale, no run, API down, a monsoon
  fixture with levels above FRL.
- API tests: no `p10`/`p90` in the public response; `/forecast/skill` returns 404 on the public API.
- Browser check in light/dark and at phone width. Every number on the page traced to a field in the fixtures.

## 7. Dependencies
1. `feat/web-observability` merged into `main` (the other session's call).
2. API Worker deployed with Hyperdrive to production Neon as a read-only `rifs_api` login (needs the user's
   `wrangler login` and a new login role the user creates).
3. Then this page on `main`.

Separate tasks: move the new frontend's other pages off local files; move their public hydrographs behind admin,
consistent with this split.

## 8. Calls made by Claude (for the user to check)
1. No charts on the public page at all (hydrographs are admin-only), so no chart work in this slice.
2. "Inflow now" shows both measured (FIN) and derived, labelled, rather than picking one.
3. The band and skill are removed from the public API, not just hidden on the page.
4. Tests use `tsx --test` with `react-dom/server` rendering; fixtures in `apps/web/test/fixtures/`. New dependency:
   `zod`.

## 9. Left to the builder
Spacing and copy within the components' existing style.
