# Studies

Each study answers one question about the data or the model and leaves a record that can be re-run,
cited in the ORW thesis, and compared against later benchmarks. Code that the operational system needs lives in
`models/koyna_model/`; a study folder holds the question, method, results and conclusion, and points to that code.

## Rules

- One folder per study: `NNN-short-slug/`, numbered in order, never renumbered.
- `README.md` follows [`_template/README.md`](_template/README.md): question, data, method, results, conclusion, reproduce.
- `results/` holds **aggregate metrics only** (scores, factors, tables). Never raw CWC data, never daily
  observed series: the repo is public (AGENTS.md rule 9). Large or raw outputs stay in `data/` (git-ignored).
- Every number is labelled `measured`, `derived` or `forecast`.
- A study that changes a decision appends a row to `docs/DECISIONS.md` and links it here.
- A later study that supersedes an earlier one says so in both READMEs; old studies are kept.

## Index

| ID | Study | Date | Status | Key result |
|---|---|---|---|---|
| [001](001-rain-budget/) | Catchment rain budget: is ECMWF IFS rain enough? | 2026-12 | done | Runoff ratio 1.09–1.48 on IFS rain: forcing too low |
| [002](002-gr4j-calibration/) | Lumped GR4J + rain multiplier calibration | 2026-12-06 | done | m = 1.49; validation KGE 0.76, NSE 0.79 |
| [003](003-imd-rainfall/) | IMD gridded rain (imdlib) for Koyna | 2026-12-06 | done | Timing good (r 0.85), volume 22–42% of gauge: timing only |
| [004](004-forecast-rain-bias/) | Forecast rain bias per model and lead day (ECMWF, GFS, AIFS) | 2026-12-06 | done | ECMWF primary (k 1.65–1.79); GFS needs k 2.5–3.6 |
| [005](005-ensemble-hourly-met/) | Ensemble quantiles, hourly rain and meteorology | 2026-12-06 | planned | No past ensemble archive: start our own |
