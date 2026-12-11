"""Calibrate a lumped GR4J + rain multiplier against back-calculated Koyna inflow (monsoon, daily).

Why a rain multiplier: no forcing product closes the budget (ECMWF IFS runoff ratio 1.09–1.48, IMD 1.8–4.1,
see budget.py / check_imd.py) and there are no catchment gauges. A single multiplicative factor m on the
forcing rain is the standard, documented fix (e.g. Kavetski et al. 2006 "rainfall multipliers"; Vrugt et al.
2008 BATEA/DREAM; the GR family's own bias treatment). It is applied to the SAME product used for the
forecast (ECMWF IFS), so the calibrated m is also the operational bias correction for the 90 h forecast.
Mass stays closed: m changes the input, never the internal fluxes, and the closure residual is checked.

System (catchment 895.25 km², split by the observed lake area A_lake(h) from the mass-consistent curve):
  land  : GR4J on (A − A_lake) with P_land = m·P, PET = ET0
  lake  : direct rain m·P on A_lake enters the lake (the back-calc inflow I = ΔS/Δt + O + E includes it)
  I_sim = [Q_gr4j·(A − A_lake) + m·P·A_lake] · 1e3 / 86400   (m³/s)

Target: our back-calculated inflow (derived, mass-consistent), Jun–Oct only — dry-season back-calc is
biased low by the western powerhouse draw that FOL does not report. Objective: KGE (Gupta et al. 2009).
Split: warm-up 2017–2018, calibration monsoons 2019–2024, validation monsoons 2025–2026.

usage: python -m koyna_model.calibrate [ecmwf|imd]     (run from models/)
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.optimize import differential_evolution

from .gr4j import GR4J, simulate, uh_ordinates
from .paths import data_root

ROOT = Path(__file__).resolve().parents[2]
AREA_KM2 = 895.25
CAL = (2019, 2024)
VAL = (2025, 2026)
MONSOON = (6, 7, 8, 9, 10)
#            x1 (mm)      x3 (mm)    x4 (d)     m (–)
BOUNDS = [(50.0, 1500.0), (10.0, 800.0), (0.5, 4.0), (0.8, 3.0)]


# ---------------------------------------------------------------- inputs
def _catch(path: Path, col: str, area: pd.Series) -> pd.Series:
    d = pd.read_csv(path, parse_dates=["date"])
    d["v"] = d[col] * d["unit"].map(area)
    return d.groupby("date")["v"].sum(min_count=len(area)) / area.sum()


def load_inputs(product: str = "ecmwf") -> pd.DataFrame:
    DATA = data_root()
    gj = json.loads((DATA / "gis/delineation/koyna_units_v2.geojson").read_text())
    area = pd.Series({f["properties"]["code"]: f["properties"]["area_km2"] for f in gj["features"]})
    rain_file = {"ecmwf": "ecmwf_ifs_units_daily.csv", "imd": "imd_units_daily.csv"}[product]
    P = _catch(DATA / "forcing" / rain_file, "precip_mm", area)
    E = _catch(DATA / "forcing/ecmwf_ifs_units_daily_et.csv", "et0_mm", area)
    curve = pd.read_csv(DATA / "reference/koyna_reservoir_curve.csv")
    lvl = pd.read_csv(DATA / "ffs/koyna_daily.csv", parse_dates=["date"]).set_index("date")["level_m"]
    v = pd.read_csv(DATA / "ffs/backcalc_validation.csv", parse_dates=["date"]).set_index("date")
    d = pd.DataFrame({"P": P, "E": E}).dropna()
    d = d.join(lvl.rename("level")).join(v[["ours_inflow_cumecs", "cwc_inflow_cumecs", "flags"]])
    d["level"] = d["level"].interpolate(limit=5).ffill().bfill()  # lake area only; not presented as observed
    d["A_lake"] = np.interp(d["level"], curve["elevation_m"], curve["area_km2"])
    return d


# ---------------------------------------------------------------- fast kernel (same equations as gr4j.GR4J)
def gr4j_q(P: np.ndarray, E: np.ndarray, x1: float, x3: float, x4: float) -> np.ndarray:
    """Scalar GR4J with x2 = 0 for the optimiser loop. Verified against gr4j.simulate in main()."""
    uh1, uh2 = (list(u) for u in uh_ordinates(x4))
    n1, n2 = len(uh1), len(uh2)
    b1, b2 = [0.0] * n1, [0.0] * n2
    S, R = 0.5 * x1, 0.4 * x3
    out = np.empty(len(P))
    tanh = math.tanh
    for t in range(len(P)):
        p, e = P[t], E[t]
        if p >= e:
            pn, en = p - e, 0.0
        else:
            pn, en = 0.0, e - p
        ps = es = 0.0
        if pn > 0:
            tw = tanh(pn / x1); sr = S / x1
            ps = x1 * (1 - sr * sr) * tw / (1 + sr * tw)
        if en > 0:
            te = tanh(en / x1); sr = S / x1
            es = S * (2 - sr) * te / (1 + (1 - sr) * te)
        S += ps - es
        perc = S * (1 - (1 + (4.0 / 9.0 * S / x1) ** 4) ** -0.25)
        S -= perc
        pr = perc + pn - ps
        for i in range(n1): b1[i] += 0.9 * pr * uh1[i]
        for i in range(n2): b2[i] += 0.1 * pr * uh2[i]
        q9, q1 = b1[0], b2[0]
        b1 = b1[1:] + [0.0]; b2 = b2[1:] + [0.0]
        R += q9
        qr = R * (1 - (1 + (R / x3) ** 4) ** -0.25)
        R -= qr
        out[t] = qr + q1
    return out


def inflow_cumecs(d: pd.DataFrame, q_mm: np.ndarray, m: float) -> np.ndarray:
    a_land = AREA_KM2 - d["A_lake"].to_numpy()
    return (q_mm * a_land + m * d["P"].to_numpy() * d["A_lake"].to_numpy()) * 1e3 / 86400


# ---------------------------------------------------------------- metrics
def kge(sim, obs):
    r = np.corrcoef(sim, obs)[0, 1]
    return 1 - math.sqrt((r - 1) ** 2 + (sim.std() / obs.std() - 1) ** 2 + (sim.mean() / obs.mean() - 1) ** 2), r


def scores(sim, obs) -> dict:
    k, r = kge(sim, obs)
    nse = 1 - ((sim - obs) ** 2).sum() / ((obs - obs.mean()) ** 2).sum()
    o3, s3 = (pd.Series(x).rolling(3).mean().dropna().to_numpy() for x in (obs, sim))
    nse3 = 1 - ((s3 - o3) ** 2).sum() / ((o3 - o3.mean()) ** 2).sum()
    return {"KGE": k, "NSE": nse, "NSE_3d": nse3, "r": r, "PBIAS_%": 100 * (sim.sum() - obs.sum()) / obs.sum(), "n": len(obs)}


def mask(d: pd.DataFrame, years, target="ours_inflow_cumecs") -> np.ndarray:
    idx = d.index
    return (idx.month.isin(MONSOON) & (idx.year >= years[0]) & (idx.year <= years[1])
            & d[target].notna().to_numpy())


# ---------------------------------------------------------------- calibration
def calibrate(d: pd.DataFrame, seed: int = 1):
    P, E = d["P"].to_numpy(), d["E"].to_numpy()
    cal = mask(d, CAL)
    obs = d["ours_inflow_cumecs"].to_numpy()[cal]

    def loss(x):
        x1, x3, x4, m = x
        sim = inflow_cumecs(d, gr4j_q(m * P, E, x1, x3, x4), m)[cal]
        return 1 - kge(sim, obs)[0]

    res = differential_evolution(loss, BOUNDS, seed=seed, popsize=12, maxiter=80, tol=1e-6, polish=True)
    return res


def main(product: str = "ecmwf"):
    d = load_inputs(product)
    print(f"forcing: {product}  {d.index.min().date()} → {d.index.max().date()}  ({len(d)} days)")
    res = calibrate(d)
    x1, x3, x4, m = res.x
    print(f"\ncalibrated: x1={x1:.1f} mm  x2=0  x3={x3:.1f} mm  x4={x4:.2f} d  rain multiplier m={m:.3f}"
          f"   (1−KGE={res.fun:.4f}, {res.nfev} evals)")
    hit = [f"{n}" for (lo, hi), v, n in zip(BOUNDS, res.x, ("x1", "x3", "x4", "m")) if min(v - lo, hi - v) < 0.01 * (hi - lo)]
    if hit:
        print("  WARNING: at bound →", ", ".join(hit))

    # full engine run: proves the fast kernel matches and mass closes
    model = GR4J(x1, 0.0, x3, x4)
    Pm, E = m * d["P"].to_numpy(), d["E"].to_numpy()
    run = simulate(model, Pm, E)
    fast = gr4j_q(Pm, E, x1, x3, x4)
    print(f"engine vs kernel max |ΔQ| = {np.abs(run['Q'] - fast).max():.2e} mm;"
          f"  max step closure residual = {np.abs(run['resid']).max():.2e} mm;"
          f"  total: P−Ea−Q−ΔS = {Pm.sum() - run['Ea'].sum() - run['Q'].sum() - run['dS_total']:.2e} mm")

    sim = inflow_cumecs(d, run["Q"], m)
    d["sim_inflow_cumecs"] = sim
    print("\nperiod        target         KGE    NSE   NSE_3d   r     PBIAS%   n")
    for name, yrs in (("calibration", CAL), ("validation ", VAL)):
        for tgt in ("ours_inflow_cumecs", "cwc_inflow_cumecs"):
            k = mask(d, yrs, tgt)
            s = scores(sim[k], d[tgt].to_numpy()[k])
            print(f"{name}  {tgt.split('_')[0]:>5} backcalc/FIN  {s['KGE']:5.2f}  {s['NSE']:5.2f}  {s['NSE_3d']:5.2f}"
                  f"  {s['r']:5.2f}  {s['PBIAS_%']:6.1f}  {s['n']}")

    print("\nmonsoon volume by year (catchment mm): rain×m, sim inflow, back-calc inflow, runoff ratio sim/obs")
    mm = 86400 / (AREA_KM2 * 1e3)
    for y in range(CAL[0], VAL[1] + 1):
        k = mask(d, (y, y))
        if k.sum() < 60:
            continue
        print(f"  {y}  {Pm[k].sum():6.0f}  {sim[k].sum() * mm:6.0f}  {d['ours_inflow_cumecs'][k].sum() * mm:6.0f}"
              f"   RR={d['ours_inflow_cumecs'][k].sum() * mm / Pm[k].sum():.2f}  (n={k.sum()})")

    out = ROOT / f"data/model/gr4j_lumped_{product}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"product": product, "x1": x1, "x2": 0.0, "x3": x3, "x4": x4, "rain_multiplier": m,
                               "objective": "KGE, daily Jun–Oct back-calculated inflow", "calibration": CAL,
                               "validation": VAL, "one_minus_kge": res.fun}, indent=2))
    d[["P", "E", "A_lake", "ours_inflow_cumecs", "cwc_inflow_cumecs", "sim_inflow_cumecs"]].to_csv(
        ROOT / f"data/model/gr4j_lumped_{product}_sim.csv", float_format="%.3f")
    print(f"\nwrote {out.relative_to(ROOT)}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "ecmwf")
