# Phase C — Frontend: framework decision and design system

| | |
|---|---|
| Date | 2026-12-06 |
| Status | draft, awaiting approval |
| Builds on | `docs/PROJECT_CONTEXT.md` §10–12, `docs/superpowers/specs/2026-12-06-database-design.md` |
| Feeds | Phase D (public + admin API), Phase E (3D viewer) |

## 1. Decision

**Next.js 16, App Router, TypeScript strict, Tailwind CSS v4, custom SVG charts, Leaflet for 2D, React Three Fiber later for 3D.**

One app, three route groups: `(public)`, `(official)`, `(admin)`. Deployed on Vercel as a frontend
only — it reads published API views and never runs hydrology or a forecast.

### Why not the alternatives

| Option | Verdict | Reason |
|---|---|---|
| **Next.js (App Router)** | **Chosen** | Server Components let the dashboard render real numbers without shipping the database to the browser. Route groups give public/official/admin one codebase with three shells. Middleware + server-side role checks match the Neon Auth + RLS design. Metadata, sitemap, OG images and ISR for journalists are built in. Vercel is the deployment target anyway. |
| React + Vite (SPA) | Rejected | Fast to start, but every page needs a hand-rolled router, data layer, auth guard and SEO story. A public transparency site is *read* by journalists and search engines; client-rendered hydrology numbers are the wrong default. |
| Vue 3 + Nuxt | Rejected | Nuxt is technically equivalent. The cost is ecosystem mismatch: the hydrology packages, types and future components are TypeScript-first and React has the larger pool of chart/map examples. No benefit to justify a second mental model in a solo project. |
| SvelteKit | Rejected | Excellent runtime, smallest bundle, but fewer maintained Leaflet/Three integrations and weaker long-term solo-maintenance odds. |
| Remix / React Router 7 | Rejected | Good data-loading model, but Vercel + App Router is the lower-friction path and has the stronger static/ISR story for a public archive. |

### Non-negotiables this stack must serve

1. Measured / derived / forecast are visually distinct everywhere, not just labelled.
2. Missing data is rendered as missing — a gap, never an interpolated line.
3. Every public figure carries source, timestamp, QC flag and method version.
4. The public site is readable on a phone, on a slow connection, with JavaScript partly blocked.
5. The admin console is a dense instrument panel, not a marketing dashboard.

---

## 2. Design principles

**Evidence over decoration.** The page exists to make a number trustworthy. No gradients on data, no
3D chrome, no animated counters. Whitespace and rules do the styling work.

**One story per screen.** The dashboard answers: *how full is the reservoir, what came in, what went
out, how much did it absorb.* Every other page answers one question.

**The chart is the interface.** Controls are quiet; the hydrograph is the largest object on the page.
Time range is the only global control.

**Show the seams.** Data age, gaps, QC flags and model version are first-class UI, not tooltips buried
in an "info" icon.

**Institutional, not governmental.** Sober and precise like USGS/Copernicus, editorial like a data
desk — never like a flood-warning siren. We are not the authority (AGENTS.md rule 7).

---

## 3. Visual identity

### 3.1 Concept

*Monsoon slate and reservoir depth.* The palette is drawn from the Western Ghats in the monsoon:
wet basalt (slate-blue ink), deep reservoir water (teal), laterite soil and spill (terracotta),
monsoon sky (indigo). One warm accent only, reserved for **water leaving the reservoir**.

### 3.2 Colour tokens (OKLCH, light + dark)

Semantic names only — no `blue-500` in components.

| Token | Light | Role |
|---|---|---|
| `--bg` | `oklch(0.982 0.004 240)` | page paper |
| `--surface` | `oklch(1 0 0)` | cards |
| `--surface-2` | `oklch(0.965 0.005 240)` | wells, table stripes |
| `--ink` | `oklch(0.22 0.02 250)` | primary text |
| `--ink-2` | `oklch(0.44 0.02 250)` | secondary text |
| `--ink-3` | `oklch(0.60 0.015 250)` | captions, axis labels |
| `--line` | `oklch(0.905 0.008 250)` | hairlines |
| `--line-strong` | `oklch(0.80 0.012 250)` | chart axes, table rules |
| `--brand` | `oklch(0.38 0.065 235)` | identity, links, active nav |
| `--brand-soft` | `oklch(0.94 0.02 235)` | selected states |
| `--accent` | `oklch(0.55 0.15 42)` | outflow, release events |
| `--warn` | `oklch(0.70 0.14 78)` | stale data, attention |
| `--danger` | `oklch(0.56 0.17 25)` | failures, QC fail |
| `--ok` | `oklch(0.55 0.11 155)` | healthy, validated |

Dark theme is not an inversion: `--bg` `oklch(0.17 0.015 250)`, surfaces lift to `0.21`, ink drops to
`0.93`, and data hues are raised ~0.06 in lightness so they hold 4.5:1 on dark.

### 3.3 Data colours (fixed meaning, colour-blind safe)

| Series | Token | Encoding |
|---|---|---|
| Reservoir level | `--data-level` deep blue `oklch(0.45 0.11 245)` | solid, 2.25 px |
| Inflow | `--data-inflow` teal `oklch(0.52 0.10 195)` | solid, 2 px |
| Outflow | `--data-outflow` terracotta `oklch(0.58 0.15 45)` | solid, 2 px |
| Rainfall | `--data-rain` indigo `oklch(0.50 0.12 275)` | inverted bars |
| Evaporation | `--data-evap` sand `oklch(0.68 0.09 85)` | solid, 1.5 px |
| Forecast | inherits series hue | **dashed** + 12 % band |

Hues were checked against deuteranopia and protanopia; inflow/outflow stay separable because they also
differ in lightness and in line position (inflow is always the upper of the two on the flow panel).

### 3.4 Typography

| Role | Family | Use |
|---|---|---|
| Display | **Newsreader** 500 | page titles, editorial headlines, the big level number's label |
| UI / body | **IBM Plex Sans** 400/500/600 | navigation, labels, tables, prose |
| Numerals / code | **IBM Plex Mono** 400/500 | every measured value, timestamps, source codes, logs |

All numerals use `font-variant-numeric: tabular-nums` so columns align and values do not jitter.
Scale (rem): 0.75 caption · 0.8125 meta · 0.875 table · 1 body · 1.125 lead · 1.375 h3 · 1.75 h2 ·
2.25 h1 · 3.5 stat.

### 3.5 Space, radius, elevation

- 4 px base scale: 4 / 8 / 12 / 16 / 24 / 32 / 48 / 64.
- Radius: 4 px data surfaces, 6 px cards, pill for chips. Nothing rounder — it is an instrument.
- Elevation: hairlines first. One soft shadow only for popovers, tooltips and the map legend.
- Grid: 12 columns, 24 px gutter, 1440 px shell, 1280 px content, 68 ch prose.

### 3.6 Motion

120–200 ms, `ease-out`, transform/opacity only. Charts do not animate on load (they are data, not
decoration); only the time-range change cross-fades. `prefers-reduced-motion` disables all of it.

---

## 4. The provenance system

This is the product's visual grammar. It appears in the same shape everywhere.

**Chip** — `M` measured, `D` derived, `F` forecast, `—` missing.

```
[ M measured ]   solid fill, ink text        CWC FFS 032-UKDPUNE
[ D derived  ]   outline, brand text          water balance · wb-1.2
[ F forecast ]   dashed outline, muted        ECMWF IFS · fc-0.3 · +36 h
[ ? missing  ]   hatched, muted               FIN = 0 → reported missing
```

**Line encoding** (never colour alone):

- measured — solid, 2.25 px, no markers
- derived — solid, 1.75 px, square marker every 7 points
- forecast — short dash, 2 px, with a P10–P90 band
- missing — the line **breaks**; the gap is hatched and clickable for the reason

**Figure caption** (required under every chart):

> Inflow · **derived** · water balance wb-1.2 · CWC FFS 032-UKDPUNE · 08:00 IST days ·
> QC pass 96.4 % · computed 2026-12-06 11:42 IST

---

## 5. Information architecture

```
(public)
  /                 Dashboard — level, storage, flows, absorption, map
  /forecast         90 h rain + inflow + level, ensemble band, skill table
  /rainfall         Hyetographs, observed vs forecast
  /watershed        Basins, saturation, runoff (blocked on 19-unit model)
  /3d               Digital twin (last phase; route reserved, not linked until built)
  /about            Purpose, method, sources, limitations, citation, correction log
  /api              API reference + downloads
  /login            Discreet sign-in, invite only
(official)
  /portal           Detailed history, exports, event dossiers
(admin)
  /admin            Control room
  /admin/forecast   Scheduling and cycles
  /admin/data       Coverage, gaps, re-fetch
  /admin/qc         Flagged rows
  /admin/logs       Ingest and cycle logs
  /admin/validation Accuracy
  /admin/system     Health
  /admin/users      Invites and roles
  /admin/audit      Audit trail
  /admin/settings   Thresholds and flags
```

Nav (public): Overview · Forecast · Rainfall · Watershed · About · API. Right side: data-age pill,
theme toggle, discreet **Sign in**. On mobile: five items in a bottom bar, everything else under
"More" — journalists read this on a phone.

---

## 6. Page blueprints

### 6.1 Dashboard `/`

```
┌ header ───────────────────────────────────────────────────────────────────┐
│ Koyna RIFS   Overview Forecast Rainfall Watershed About API   ● 14 d old  │
├───────────────────────────────────────────────────────────────────────────┤
│ Shivsagar Reservoir                              [ 7 d ][ 30 d ][ Season ]│
│ Koyna Dam · Satara, Maharashtra · 17.40° N 73.75° E                        │
├──────────────────────────────┬────────────────────────────────────────────┤
│  THE LADDER                  │  Live storage      2 270 MCM   85.6 %      │
│                              │  Inflow                 0 m³/s  —          │
│  661.34 ── MWL               │  Outflow             29.7 m³/s  ↓          │
│  659.43 ── FRL               │  Evaporation         3.1 mm/d              │
│  ██████████ 654.43 m         │  24 h rain           0.0 mm                │
│  650.30 ── spillway crest    │  Absorbed this season  412 MCM  derived    │
│  609.60 ── MDDL              │                                            │
├──────────────────────────────┴────────────────────────────────────────────┤
│  HYDROGRAPH STACK                                     shared time axis    │
│  rain    ▁▃█▅▂  (inverted bars, observed)                                  │
│  flow    ── inflow  ── outflow                                             │
│  level   ── stage   -- FRL                                                 │
├───────────────────────────────────┬───────────────────────────────────────┤
│  Catchment map (Leaflet)          │  Absorption ribbon                    │
│  basins · streams · dam · extent  │  cumulative in vs out, gap = absorbed │
├───────────────────────────────────┴───────────────────────────────────────┤
│  Provenance, method version, correction log, citation, disclaimer          │
└───────────────────────────────────────────────────────────────────────────┘
```

**The Ladder** is the signature component: a vertical scale from MDDL to MWL with the current level
as a filled column, FRL and MWL marked, and a shaded "flood absorption" band between FRL and MWL.
It converts a number into a physical situation in one glance. It is also the only place the site
raises its voice: above FRL the column turns `--warn`, above MWL `--danger`.

**Hydrograph stack** shares one x-axis and one crosshair: rain (inverted, top), flows (middle), level
(bottom). Hovering any panel shows a single tooltip with all four values and their provenance. This
is the standard hydrological presentation and it removes the need for three separate legends.

**Absorption ribbon** is the public story: cumulative inflow minus cumulative outflow over the season.
The filled gap *is* the flood water the reservoir held back. Annotated with release events.

### 6.2 Forecast `/forecast`

- Issued-at banner: model, cycle, pipeline version, "not an official warning".
- Rain per basin: small multiples, 19 rows, 0–90 h, P10–P90 band.
- Inflow and level fan chart with persistence baseline shown as a grey reference line.
- Skill table: lead-day KGE/NSE for the last validation monsoon, labelled `derived`.
- Empty state today: "Forecast pipeline not yet operational" + what is validated so far.

### 6.3 Rainfall `/rainfall`

Daily hyetograph from observed rain; intensity view once hourly data exists. Toggle: catchment total
vs per basin. Forecast overlay only when a run exists.

### 6.4 Watershed `/watershed`

Map + table of the GIS basins that actually exist (3 today: 343.1 / 123.1 / 429.0 km²). Saturation and
runoff columns show `not available` until the semi-distributed model runs — no placeholders, no fake
`S/x1`. The 19-unit delineation is an open item, not something the UI invents.

### 6.5 About / API / Login

- `/about`: why, method, sources, limitations, citation, correction log. Prose at 68 ch, serif
  headlines, no cards.
- `/api`: endpoint, method, params, example response, rate limit, licence. Copyable `curl`.
- `/login`: one card, email + password, "Access is invite-only", no signup link, back to public site.
  Until Neon Auth is wired the form is disabled with an explicit notice — never a fake login.

---

## 7. Component inventory

Primitives: `Button`, `Link`, `Chip`, `Card`, `Stat`, `Tabs`, `Table`, `Field`, `Banner`, `Tooltip`,
`Skeleton`, `EmptyState`, `ProvenanceChip`, `FreshnessPill`, `FigureCaption`.

Domain: `LevelLadder`, `HydrographStack`, `AbsorptionRibbon`, `Hyetograph`, `ForecastFan`,
`CatchmentMap`, `BasinTable`, `EventMarker`, `SourceBadge`.

Every domain component takes a `provenance` prop; there is no way to render a series without one.

---

## 8. States

| State | Rendering |
|---|---|
| Loading | skeleton with the final layout's dimensions — no layout shift |
| Empty (not built) | "Not yet available" + one sentence on what will appear + link to method |
| Stale | amber banner with exact age: *"Last observation 14 days old. Data is not live."* |
| Missing value | `—` in mono, with the reason on hover/focus (`FIN = 0`) |
| Error | red inline block with the failing source and a retry, never a blank page |
| In development | neutral banner, page still explains the method — never fake numbers |

The last one matters: the site is public from day one. An honest "not built" page builds more trust
than a demo with invented hydrographs.

---

## 9. Accessibility

- WCAG 2.2 AA: 4.5:1 text, 3:1 UI, visible focus ring (2 px brand, 2 px offset).
- Provenance never depends on colour; line style + chip + caption.
- Every chart has a "View as table" toggle rendering the same numbers in a real `<table>`.
- Map has a keyboard-reachable list view with the same information.
- `prefers-reduced-motion` respected; no autoplay; no flashing.
- Semantic headings, skip link, landmark regions, `lang="en-IN"`.
- Touch targets ≥ 44 px on mobile.
- Print: figures keep their meaning (colour-exact), chrome is hidden via `[data-print="hide"]`, and dark tokens
  are screen-only so paper always gets the light palette.

---

## 10. Performance budgets

- LCP < 2.0 s on 4G mid-range Android; JS < 180 kB gzip for the dashboard route.
- Charts are hand-written SVG (no charting library) — ~12 kB instead of ~120 kB, and full control of
  provenance encoding.
- Leaflet is dynamically imported, client-only, and mounted below the fold.
- GeoJSON from R2/CDN (`NEXT_PUBLIC_GIS_BASE_URL`), simplified for the web; never bundled.
- Fonts self-hosted through `next/font`, `display: swap`, two weights per family.
- No web font for numerals below the fold.

---

## 11. Stack detail

| Concern | Choice | Why |
|---|---|---|
| Framework | Next.js 16 App Router | §1 |
| Language | TypeScript strict, ESM | matches repo |
| Styling | Tailwind v4 (CSS-first `@theme`) | tokens in one file, no config drift |
| Primitives | hand-written (Button, Card, Chip…) | shadcn/ui is a good default but adds a dependency surface for ~8 components; revisit if forms grow |
| Charts | custom SVG | provenance encoding, bundle size, SSR |
| Icons | `lucide-react` | consistent 1.5 px stroke |
| 2D map | Leaflet + react-leaflet | requirement; GeoJSON already exists |
| 3D | React Three Fiber + drei (Phase E) | only on `/3d` |
| Data access | server components → `api.*` views via `@koyna/db`; typed client for the Worker | DB never reaches the browser |
| Auth | Neon Auth (Managed Better Auth), middleware + server checks | Phase C/D |
| Deploy | Vercel, frontend only | AGENTS.md rule 6 |

Folder shape:

```
apps/web/
  src/app/(public)/…        (official)/portal/…   (admin)/admin/…
  src/components/ui/        primitives
  src/components/data/      LevelLadder, HydrographStack, …
  src/components/map/       CatchmentMap
  src/lib/                  format, provenance, api client, data adapters
  src/styles/               tokens.css
```

---

## 12. Build order

1. **Shell + tokens** — layout, nav, footer, typography, light/dark, `/about`, `/api`.
2. **Dashboard** — Ladder, KPIs, Hydrograph stack, Absorption ribbon, provenance, freshness.
3. **Map** — Leaflet, 3 basins, streams, dam, accurate popups, table fallback.
4. **Honest states** — forecast/rainfall/watershed pages explain what is missing.
5. **Login + middleware** — disabled form, guards, no security theatre.
6. **Admin shell** — control room read-only from `ops.*` when the schema lands.
7. **3D** — last, after HEC-RAS and the timeline contract exist.

## 13. Open items

- 19-unit sub-basin delineation does not exist yet; map shows the 3 GIS basins.
- GIS assets must move to R2/CDN before the first public deploy (currently local-only).
- Neon Auth flow, session cookie name and role claim are not defined yet.
- `data/ffs/koyna_daily.csv` is git-ignored; the dashboard reads it only in local development and
  falls back to an empty state, so no raw CWC data can reach a deployed bundle.
- Admin console information density (row height, mono sizes) to be tuned with real `ops.*` data.
