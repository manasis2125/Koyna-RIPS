# Phase A — Reservoir hydraulics: design

| | |
|---|---|
| Date | 2026-12-06 |
| Status | approved 2026-12-06; implemented (hyd-1.0) |
| Builds on | `packages/hydrology` (EAC, water balance, QC), `data/reference/koyna_salient_features.json` |
| Feeds | forecast reservoir level (90 h), public/admin API (Phase D), database (Phase B stores outputs) |

## 1. Intent

The platform must turn an inflow forecast into a **forecast reservoir level** and show how releases are managed.
That needs the reservoir's hydraulic relations as tested, versioned code:

1. level ↔ storage ↔ area (exists: `EacCurve`, mass-consistent curve);
2. **spillway rating**: discharge from level and gate opening;
3. **river outlet rating**: discharge through the dam-foot conduit;
4. **powerhouse draw** from reported generation (CEA) — derived volume;
5. **level-pool reservoir routing**: given inflow and a release plan, step the storage forward with exact mass closure.

Who uses it: the forecast pipeline (Python, GitHub Actions), the Worker API (TypeScript), and the ORW thesis
(every relation documented with its source and validity range).

## 2. Goals, non-goals, anti-goals

Goals
- One parameter file (`data/reference/koyna_hydraulics.json`) with every coefficient, its source and validity range.
- TypeScript implementation in `packages/hydrology` (authoritative for the API).
- Python port in `models/koyna_model/hydraulics.py` for the forecast routing, held equal to TypeScript by a shared
  golden-fixture test (`data/reference/hydraulics_golden.json`), tolerance 1e-9 relative.
- Level-pool routing that closes mass every step (same rule as GR4J: a step that does not close fails).
- Every output labelled `derived`, with `method_version`.

Non-goals
- Gate operation policy / release optimisation (release plan is an input).
- Downstream river hydraulics (out of scope per PROJECT_STRUCTURE).
- HEC-RAS (Phase later, precomputed events only).
- Tailwater-dependent submerged flow (no tailwater data).

Anti-goals (failure even if it "works")
- A rating presented as observed. Without gate-opening records the spillway rating is a **design-based derived
  relation, unvalidated**; the API and docs must say so.
- Silent extrapolation outside the validity range (throw `RangeError`, as `EacCurve` does).
- Two implementations that drift apart.

## 3. Constraints and known data (`data/reference/koyna_salient_features.json`)

| Item | Value | Source |
|---|---|---|
| Spillway | ogee, 6 Tainter gates 12.50 m × 9.00 m, crest 650.30 m | salient features (Thatte; WRD) |
| Design discharge / head | 5500 m³/s at 11.037 m | same |
| Gate discharge coefficient | 0.7 | same |
| FRL / MWL / top of bund | 657.90 (design; CWC operational 659.43) / 661.337 / 664.484 m | same |
| River outlet conduit | Ø 7.6 m, inlet 600.9 m, outlet 595.9 m, L 97.66 m, n 0.014 | same |
| Powerhouse | ≈ 1.43 MU per MCM (CEA 3523 MU ↔ 87 TMC) | DECISIONS 2026-12-06 |
| EAC | official + mass-consistent curves | `data/reference/` |

Open: FRL discrepancy (657.90 vs 659.43) — the rating uses levels only, so it is unaffected; QC limits keep using
the CWC operational value. Recorded, not resolved here.

## 4. Approaches considered

| Approach | Trade-off | Verdict |
|---|---|---|
| **A. TypeScript authoritative + Python port + golden fixture** | Two codebases, but each runtime stays native (Worker has no Python; forecast is Python). Fixture catches drift. | **Chosen** |
| B. Python only, API calls a Python service | Needs a server (violates serverless hosting, AGENTS rule 6). | Rejected |
| C. TypeScript only, Python shells out to Node | Fragile in GitHub Actions, slow for 51 members × 90 h. | Rejected |

## 5. Design

### 5.1 Spillway rating (`spillway.ts`)
- **Free flow** (gate bottom above water surface, or gates fully raised): `Q = C · L · H^1.5`,
  `H = level − crest`, `L = n_open · 12.5 m`. `C` is fitted so that `Q(H = 11.037, n = 6) = 5500 m³/s`
  (C ≈ 2.00, SI). Ignores pier/abutment contraction explicitly: they are folded into C at design head.
- **Gated flow** (opening `a` < H): orifice per gate `Q_g = Cd · b · a · sqrt(2g · (H − a/2))`, `Cd = 0.7`,
  `b = 12.5 m`. Transition: use `min(free, gated)` so Q is continuous and never exceeds free flow.
- Inputs: level (m), per-gate openings (m, 0–9). Output: total Q (m³/s), regime per gate, `method_version`.
- Validity: crest ≤ level ≤ top of bund; Q = 0 below crest. Outside → `RangeError`.

### 5.2 River outlet (`outlet.ts`)
- Pipe flow with entrance + friction + exit losses: `Q = A · sqrt(2g·ΔH / (K_e + f·L/D + 1))`,
  f from Manning n; `ΔH = level − outlet_centre` (free outfall assumed, documented).
- Output is a **capacity** (max discharge at full valve opening), used to check FOL plausibility, not to replace FOL.

### 5.3 Powerhouse draw (`powerhouse.ts`)
- `draw_mcm = ΔMU / k`, `k = 1.43 MU/MCM` (parameter file), with optional head correction
  `k(h) = k_ref · (h − tail_ref)/(h_ref − tail_ref)` disabled until tail levels are known.
- Output labelled `derived`, provenance `CEA DGR6`.

### 5.4 Level-pool routing (`routing.ts`)
- State: storage S (MCM). Per step Δt: `S₁ = S₀ + (I − Q_spill(h) − Q_outlet − Q_ph − E·A(h)) · Δt`.
- Spillway depends on h, so solve the step implicitly (bisection on S₁ within the EAC range, tolerance 1e-9 MCM).
- Mass check per step: `|S₁ − S₀ − ΣIn·Δt + ΣOut·Δt| < 1e-6 MCM`, else throw.
- Inputs: initial level, inflow series (m³/s), release plan (gate openings and/or fixed releases), evaporation (mm).
- Outputs per step: level, storage, area, each outflow term, closure residual.
- Hourly Δt for the 90 h forecast; daily for back-tests.

### 5.5 Validation
- Spillway: design point exact; monotonic in level and opening; continuity at the free/gated transition.
- Routing: closure tests; back-test on daily CWC history: route back-calculated inflow with observed FOL as release,
  compare level (expected small drift, report RMSE in metres) — a study, `studies/006-reservoir-routing/`.
- Golden fixture: 50 cases generated by TypeScript, asserted in Python.

### 5.6 API (consumed in Phase D, specified here)
- `GET /api/reservoir/spillway?level=&openings=` → Q and regime (derived, unvalidated).
- `POST /api/reservoir/route` → routed levels for an inflow + release plan (bounded input size, as `/backcalc`).

## 6. Left to the builder
File split inside `packages/hydrology/src/`; test layout; golden-fixture generator script location.

## 7. Calls made by Claude (review these)
- Gated/free transition by `min()` rather than a submergence formula — simplest continuous rule without tailwater data.
- Outlet modelled as capacity only.
- Powerhouse head correction off by default.
