# Reservoir Hydraulics Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Spillway rating, river-outlet capacity, powerhouse draw and mass-closing level-pool routing for Koyna, in TypeScript (authoritative) with a Python port held equal by a golden fixture.

**Architecture:** One parameter file `data/reference/koyna_hydraulics.json`. Pure functions in `packages/hydrology/src/` (one file per relation), exported from `index.ts`. Python port in `models/koyna_model/hydraulics.py`. A TS script writes `data/reference/hydraulics_golden.json`; a Python test asserts equality.

**Tech Stack:** TypeScript (strict, ESM, `.js` import suffixes), `node:test` via `tsx --test`; Python 3 + numpy, plain-assert test scripts.

**Spec:** `docs/superpowers/specs/2026-12-06-hydraulics-design.md`

## Global Constraints

- Units: level m, storage MCM, area km², discharge m³/s, evaporation mm, time step hours. 1 km² × 1 m = 1 MCM; 1 mm × 1 km² = 1e-3 MCM.
- g = 9.81 m/s².
- Outside a relation's validity range → throw `RangeError` (TS) / `ValueError` (Python) with the value and range in the message. Never clamp, never extrapolate silently.
- Non-finite input (NaN, ±Infinity) anywhere → throw. Missing data stays missing.
- Every result object carries `methodVersion: "hyd-1.0"` (Python: `method_version`).
- Routing uses the **mass-consistent** curve (`ReservoirCurves.consistent`, from `data/reference/koyna_reservoir_curve.csv`), never the official one.
- Spillway rating is labelled derived, design-based, unvalidated in every docstring.
- Match existing style in `packages/hydrology/src/eac.ts` (docstrings explain *why*). Do not reformat unrelated files.
- Tests: TS `npm test -w @koyna/hydrology`; Python `python models/tests/test_hydraulics.py` from repo root.

## Review Focus

- Gate openings array of wrong length, negative, or > 9 m → `RangeError`, not a partial sum. (Task 1)
- Level below spillway crest with gates open → exactly 0, never NaN from a negative power. (Task 1)
- Routing whose level would rise above the curve top (664.45 m) or fall below its bottom → `RangeError` naming the step index, not a clamped level. (Task 3)
- NaN inflow in one routing step → throw at that step (missing inflow is not zero). (Task 3)
- `dtHours <= 0` or empty step list → `RangeError`. (Task 3)

---

### Task 1: Parameter file and spillway rating

**Files:**
- Create: `data/reference/koyna_hydraulics.json`
- Create: `packages/hydrology/src/spillway.ts`
- Modify: `packages/hydrology/src/index.ts` (add `export * from "./spillway.js";`)
- Test: `packages/hydrology/test/spillway.test.ts`

**Interfaces:**
- Produces:
  - `interface HydraulicsParams` (shape of the JSON below) and `loadHydraulicsParams(json: unknown): HydraulicsParams` (validates every field is a finite number where numeric; throws otherwise).
  - `spillwayDischarge(levelM: number, openingsM: readonly number[], p: HydraulicsParams): SpillwayResult`
  - `interface SpillwayResult { dischargeCumecs: number; perGate: { opening: number; regime: "closed" | "free" | "orifice"; dischargeCumecs: number }[]; methodVersion: "hyd-1.0" }`
  - `freeFlowCoefficient(p: HydraulicsParams): number`

- [ ] **Step 1: Create the parameter file** with exactly these values (each block has a `source` string; salient values are from `data/reference/koyna_salient_features.json`):

```json
{
  "methodVersion": "hyd-1.0",
  "g": 9.81,
  "spillway": { "source": "salient features (Thatte; WRD); unvalidated: no gate-opening records",
    "crestM": 650.3, "gates": 6, "gateWidthM": 12.5, "gateHeightM": 9.0,
    "designDischargeCumecs": 5500, "designHeadM": 11.037, "gateCd": 0.7, "topOfBundM": 664.484 },
  "outlet": { "source": "salient features: dam-foot conduit; free outfall assumed",
    "inletM": 600.9, "outletM": 595.9, "diameterM": 7.6, "lengthM": 97.66, "manningN": 0.014, "entranceK": 0.5 },
  "powerhouse": { "source": "CEA DGR6 3523 MU vs 87 TMC (DECISIONS 2026-12-06)", "muPerMcm": 1.43 }
}
```

- [ ] **Step 2: Write the failing tests** in `spillway.test.ts` (load the JSON with `readFileSync`, path resolved like `eac.test.ts`):
  - `freeFlowCoefficient(p)` equals `5500 / (75 * 11.037 ** 1.5)` within 1e-12, and is within 0.01 of 2.000.
  - design point: `spillwayDischarge(650.3 + 11.037, [9,9,9,9,9,9], p).dischargeCumecs` equals 5500 within 1e-9; every gate `regime === "free"`.
  - below/at crest: level 650.0 and 650.3 with all gates at 9 → 0 exactly, no NaN.
  - all closed: openings all 0 at level 657.9 → 0, regimes `"closed"`.
  - orifice: level 657.9, one gate at 2.0, rest 0 → `0.7 * 12.5 * 2.0 * Math.sqrt(2 * 9.81 * (7.6 - 1.0))` within 1e-9, regime `"orifice"`.
  - opening ≥ H (water below gate lip): level 652.3 (H = 2.0), one gate at 3.0 → free flow of one gate `C * 12.5 * 2.0 ** 1.5`.
  - continuity: for H = 5.0 and openings a from 0 to 9 in 0.01 steps, single-gate Q is non-decreasing in a, and never exceeds the one-gate free value.
  - monotonic in level: all gates at 4.0, Q non-decreasing over levels 650.3 → 664.484 in 0.05 m steps.
  - rejects: openings length 5 or 7, an opening −0.1 or 9.01, level 664.5, level NaN → `RangeError`.

- [ ] **Step 3: Run** `npm test -w @koyna/hydrology` — Expected: FAIL (module not found).

- [ ] **Step 4: Implement `spillway.ts`.** Per gate, with `H = level − crest`:
  - `H <= 0` or opening `== 0` → 0, regime `"closed"` (if H ≤ 0 and opening > 0, regime `"free"` with 0).
  - opening `>= gateHeightM` or opening `>= H` → free: `C · b · H^1.5`, `C = designDischargeCumecs / (gates · b · designHead^1.5)`.
  - else orifice candidate `Cd · b · a · sqrt(2g (H − a/2))`; result `min(free, orifice)`; regime `"orifice"` when orifice is the smaller, else `"free"`.
  - Valid level range: any level ≤ `topOfBundM` (below crest returns 0). Above → `RangeError`.

- [ ] **Step 5: Run** `npm test -w @koyna/hydrology` and `npm run typecheck -w @koyna/hydrology` — Expected: PASS.

- [ ] **Step 6: Commit** `feat(hydrology): spillway rating and hydraulics parameter file`

### Task 2: River outlet capacity and powerhouse draw

**Files:**
- Create: `packages/hydrology/src/outlet.ts`, `packages/hydrology/src/powerhouse.ts`
- Modify: `packages/hydrology/src/index.ts`
- Test: `packages/hydrology/test/outlet.test.ts`, `packages/hydrology/test/powerhouse.test.ts`

**Interfaces:**
- Consumes: `HydraulicsParams`, `loadHydraulicsParams` (Task 1).
- Produces:
  - `outletCapacity(levelM: number, p: HydraulicsParams): { dischargeCumecs: number; methodVersion: "hyd-1.0" }`
  - `powerhouseDraw(cumulativeMuPrev: number, cumulativeMuNow: number, p: HydraulicsParams): { drawMcm: number; methodVersion: "hyd-1.0" }`

- [ ] **Step 1: Write failing tests.**
  - outlet: with `D = 7.6`, `A = π D²/4`, `R = D/4`, `f = 8 g n² / R^(1/3)`, centreline `z = 595.9 + D/2`, at level 657.9: `Q = A · sqrt(2g (657.9 − z) / (0.5 + f·97.66/D + 1))` within 1e-9; result between 1000 and 1400 (sanity).
  - outlet monotonic in level over 608.5 → 664.484.
  - outlet rejects level < 608.5 (= inlet 600.9 + D, conduit not pressurised) and > 664.484 → `RangeError`.
  - powerhouse: `(3523 − 0)` MU → `3523 / 1.43` MCM within 1e-9; prev 100, now 100 → 0.
  - powerhouse rejects now < prev (counter reset/data error) and non-finite inputs → `RangeError`.

- [ ] **Step 2: Run** tests — Expected: FAIL.
- [ ] **Step 3: Implement** both functions as specified by the formulas above (docstring: outlet is a capacity used to check FOL plausibility, not a release estimate; powerhouse draw is derived from CEA generation, head correction not applied).
- [ ] **Step 4: Run** tests and typecheck — Expected: PASS.
- [ ] **Step 5: Commit** `feat(hydrology): outlet capacity and powerhouse draw`

### Task 3: Level-pool routing

**Files:**
- Create: `packages/hydrology/src/routing.ts`
- Modify: `packages/hydrology/src/index.ts`
- Test: `packages/hydrology/test/routing.test.ts`

**Interfaces:**
- Consumes: `EacCurve` (`capacityAt`, `areaAt`, `elevationAt`, `minElevation`, `maxElevation`, `rows`), `spillwayDischarge` (Task 1).
- Produces:
  - `interface RoutingStepInput { inflowCumecs: number; gateOpeningsM: readonly number[]; fixedReleaseCumecs: number; evaporationMm: number }`
  - `interface RoutingStepResult { levelM: number; storageMcm: number; areaKm2: number; spillCumecs: number; fixedReleaseCumecs: number; evaporationMcm: number; closureMcm: number }`
  - `routeLevelPool(startLevelM: number, steps: readonly RoutingStepInput[], dtHours: number, curve: EacCurve, p: HydraulicsParams): { steps: RoutingStepResult[]; methodVersion: "hyd-1.0" }`

- [ ] **Step 1: Write failing tests** (load the consistent curve with `EacCurve.fromCsv` on `data/reference/koyna_reservoir_curve.csv`):
  - steady state: start 640.0, gates closed, inflow = fixed release = 100, evaporation 0, 24 steps × 1 h → level stays 640.0 within 1e-6.
  - pure fill: start 640.0, inflow 1000 m³/s, no outflow, 1 step of 24 h → storage rises by `1000 · 86400 / 1e6` MCM within 1e-6.
  - evaporation: start 640.0, no flows, 10 mm, 1 step → storage falls by `10e-3 · areaAt(level₁)` within 1e-6 (end-of-step area).
  - spill: start 658.0, inflow 3000, all gates at 9, 48 × 1 h → every step `spillCumecs > 0`, and `spillCumecs` equals `spillwayDischarge(levelM, openings, p).dischargeCumecs` at the step's end level within 1e-6.
  - closure: for every step in the tests above, `|closureMcm| < 1e-6`, where closure = `S₁ − S₀ − (I − spill − fixed)·dt·3600/1e6 + evaporationMcm`.
  - errors: inflow 20000 for 48 h with gates closed from 660.0 → `RangeError` whose message contains the step index; `inflowCumecs: NaN` at step 3 → throws mentioning step 3; `dtHours` 0 → `RangeError`; empty steps → `RangeError`; start level outside the curve → `RangeError`.

- [ ] **Step 2: Run** tests — Expected: FAIL.
- [ ] **Step 3: Implement `routeLevelPool`.** Implicit (end-of-step) outflow and area, solved by bisection on S₁:

```
F(S1) = S1 − S0 − (I − Qspill(h(S1)) − Qfixed)·dt·3600/1e6 + E_mm·1e-3·A(h(S1))
lo = curve.rows[0].capacity, hi = curve.rows.at(-1).capacity
if F(hi) < 0 → RangeError("step i: level would exceed curve top …")
if F(lo) > 0 → RangeError("step i: storage would fall below curve bottom …")
repeat: mid = (lo+hi)/2; if F(mid) > 0 then hi = mid else lo = mid; until hi − lo < 1e-10
S1 = (lo+hi)/2
```
  F is non-decreasing in S1 (spill and area grow with level), so bisection is exact. Keep this exact iteration rule: the Python port must reproduce it.

- [ ] **Step 4: Run** tests and typecheck — Expected: PASS.
- [ ] **Step 5: Commit** `feat(hydrology): mass-closing level-pool routing`

### Task 4: Python port and golden-fixture parity

**Files:**
- Create: `scripts/hydraulics-golden.ts` (writes the fixture), add script `"golden:hydraulics": "tsx hydraulics-golden.ts"` to `scripts/package.json`
- Create: `data/reference/hydraulics_golden.json` (generated, committed — synthetic cases only)
- Create: `models/koyna_model/hydraulics.py`
- Test: `models/tests/test_hydraulics.py`
- Modify: `docs/DECISIONS.md` (append one row: hydraulics hyd-1.0 implemented, TS authoritative, Python port, spillway unvalidated), `AGENTS.md` "Current reality" (one line), `docs/PROJECT_CONTEXT.md` status line for hydraulics.

**Interfaces:**
- Consumes: all TS functions from Tasks 1–3.
- Produces (Python, same semantics and errors as TS, snake_case):
  `load_params(path) -> dict`, `spillway_discharge(level_m, openings_m, p) -> dict`, `outlet_capacity(level_m, p) -> float`, `powerhouse_draw(mu_prev, mu_now, p) -> float`, `route_level_pool(start_level_m, steps, dt_hours, curve, p) -> list[dict]` where `curve` is a pandas DataFrame from `koyna_reservoir_curve.csv` (linear interpolation, `ValueError` outside range), `steps` a list of dicts with the TS field names in snake_case.

- [ ] **Step 1: Write the generator.** 50 cases, deterministic (no randomness): 20 spillway (levels 648–664.4 × opening patterns incl. all-0, all-9, mixed), 10 outlet (608.5–664.4), 5 powerhouse, 15 routing (start levels 620–660, hourly and daily dt, 1–48 steps, with/without spill and evaporation). Each case stores inputs and the TS output. Run `npm run golden:hydraulics -w @koyna/scripts`; Expected: file written, 50 cases.
- [ ] **Step 2: Write the failing Python test** `test_matches_golden`: for every case, Python output equals the stored TS output with relative tolerance 1e-9 (absolute 1e-9 for zeros); plus `test_rejects_out_of_range` (level 664.5 spillway, level 608.0 outlet, NaN inflow) raising `ValueError`.
- [ ] **Step 3: Run** `python models/tests/test_hydraulics.py` — Expected: FAIL (module missing).
- [ ] **Step 4: Implement** `hydraulics.py` mirroring Tasks 1–3 exactly, including the bisection rule.
- [ ] **Step 5: Run** the Python test, `npm test -w @koyna/hydrology`, `python models/tests/test_gr4j.py` — Expected: all PASS.
- [ ] **Step 6: Update docs** (DECISIONS row, AGENTS line, PROJECT_CONTEXT status).
- [ ] **Step 7: Commit** `feat(models): Python hydraulics port with golden parity test`

## Deferred (recorded, not in this plan)

- Spec §5.5 routing back-test study (`studies/006-reservoir-routing/`): meaningful only after the CEA powerhouse draw is ingested (FOL lacks it), so it waits for that work.
- Spec §5.6 API endpoints: built in Phase D.
