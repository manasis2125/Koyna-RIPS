# Public dashboard (design)

Status: approved by the user from a working mockup, 2026-12-19. Replaces the page layout of
`2026-12-13-slice-2b-forecast-page-design.md`; its data rules still hold.

## Intent
One page that tells a citizen or journalist how full Koyna is, what is coming in, what the next 4 days look like, and
how this monsoon compares with every other one we have, in numbers an engineer can check.

## Decisions (user)
- The subject is inflow and forecast. No dam cross-section and no spillway page on this dashboard.
- Two dashboards. Public: current figures, 4-day forecast, observed CWC history with charts, downloads. Admin (later
  slice, server-side access control): p10-p90 band, forecast skill, past runs, calibration, triggering, database view.
- Order: this dashboard, then a 3D lake and dam view with a level timeline, then HAND once the 19-unit model exists.

## Added by the user after the first build
- The p10-p90 range is public, from the ECMWF ensemble. Skill and past runs stay admin only.
- Forecast rain from ECMWF IFS HRES (9 km), shown for the catchment and for each sub-basin.
- A map from our GIS data with the rain gauge, some animation, a rain panel and a lake evaporation panel. They sit
  between 3 and 4 below. On a phone the slider is right above the map, so both are on screen while it plays.
- The API page shows live answers and documentation from one OpenAPI file.

## Changed by the user on 2026-12-20

The page order below describes the first build. Now the home page is a 3D map with the figures around it and the detail sits
on pages that follow the water: rain, rivers, lake, forecast, years. One press on a run moves the map and every figure.
Sub-basins and the dam open a popup with a rain tube and a level staff. See the decisions of 2026-12-20.

## Approaches
1. **One dense page led by inflow, years explored from a ten-monsoon heatmap (chosen).**
2. Keep the sidebar and cards, reorder them. Less work, but reads as a generic admin panel.
3. A drawing of the lake against the dam as the hero (first mockup). Rejected by the user.

## The page, in order
1. Headline sentence, storage, and four figures: coming in, released, level, forecast level on the last forecast day.
2. Inflow and release with the 4-day forecast, level beneath on the same days; 14 / 30 / 90 days or the season.
3. Forecast table: inflow and the two what-if levels per day, disclaimer, authority link, run times.
4. Heatmap of measured daily inflow, June to October, one row per year. Picking a year drives 5 and 6.
5. That monsoon day by day, with the water held back shaded, and its key figures.
6. Level against all other years, and a table of every year with the number of days read.
7. What CWC sent in the last 30 days; level typos left off the charts, listed.

## States
- Level not current: the headline turns to the past tense with the date, and a notice says how old it is.
- Forecast older than the API's own stale rule: not shown; the page says how old it is. Level withheld by the API:
  inflow only, with the reason.
- API down: no numbers, one sentence, link to CWC. One call failing does not blank the other.
- Missing days are gaps. FIN = 0 is missing. Negative derived inflow is drawn below zero with its flag explained.
- The page refetches while open, so new readings appear without a reload.

## Constraints
Every figure comes from the API or `data/reference/`. `/forecast` and `/hydraulics` redirect to `/`. A picked year is in
the URL (`?year=2021`). Charts work with keyboard and touch. No new dependencies; the font is served from our own domain.
