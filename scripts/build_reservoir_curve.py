"""Build the mass-consistent Shivsagar reservoir curve: data/reference/koyna_reservoir_curve.csv

Why: a strict mass balance needs area A(h) = dV/dh exactly. The official EAC area column is ~7.5% below the
salient water spread (115.35 km² at FRL) while the capacity column matches three salient values (live storage,
crest→FRL storage, water spread via its slope). So area is DERIVED from the capacity data, never taken from the
area column.

Method
  A(h) is piecewise-linear on 1 m knots, non-decreasing with level (bounded least squares), lightly smoothed.
  Live storage V(h) = ∫ A dh from MDDL (609.6 m), where live storage is 0 by definition.
  Fitted to: official EAC capacity (622.55–659.40 m) + CWC FFS STR readings below the table (618–622.5 m).
  Above 659.40 m: A continues at its fitted trend up to top of bund (664.48 m), flagged 'extrapolated'.
  Below MDDL (dead storage, 145 MCM down to riverbed 579.1 m): power-law area, flagged 'estimated'.

usage: python scripts/build_reservoir_curve.py
"""
import json
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.optimize import lsq_linear

root = Path(__file__).resolve().parents[1]
ref = root / "data" / "reference"
sal = json.loads((ref / "koyna_salient_features.json").read_text())
lv = sal["levels_m"]
MDDL, BED, TBL = lv["mddl"], lv["lowest_riverbed"], lv["top_of_bund"]
FRL_D, FRL_OP = lv["frl_design"], lv["frl_cwc_ffs_operational"]
DEAD = sal["storage"]["dead_mcm"]

eac = pd.read_csv(ref / "koyna_eac.csv")
obs_h = list(eac["elevation_m"]); obs_v = list(eac["capacity_mcm"]); obs_w = [1.0] * len(eac)
src_low = "none"
daily = root / "data" / "ffs" / "koyna_daily.csv"
if daily.exists():  # CWC storage readings below the official table (QC: plausible range only)
    d = pd.read_csv(daily).dropna(subset=["level_m", "storage_mcm"])
    low = d[(d["level_m"] < eac["elevation_m"].min()) & (d["level_m"] > MDDL) &
            (d["storage_mcm"] > 0) & (d["storage_mcm"] < 400)]
    obs_h += list(low["level_m"]); obs_v += list(low["storage_mcm"]); obs_w += [3.0] * len(low)
    src_low = f"{len(low)} CWC STR readings {low['level_m'].min():.2f}–{low['level_m'].max():.2f} m"
obs_h, obs_v, obs_w = map(np.asarray, (obs_h, obs_v, obs_w))

# unknowns: A at the first knot (>= 0) and the increments between knots (>= 0) → non-decreasing area
FIT_TOP = 659.40
knots = np.arange(MDDL, FIT_TOP + 1.0, 1.0)
n = len(knots)


def area_basis(h):
    """Row(s) mapping parameters → A(h) (piecewise-linear interpolation of knot areas)."""
    h = np.atleast_1d(h)
    W = np.zeros((len(h), n))
    for i, x in enumerate(h):
        j = np.clip(np.searchsorted(knots, x) - 1, 0, n - 2)
        t = (x - knots[j]) / (knots[j + 1] - knots[j])
        W[i, j] += 1 - t; W[i, j + 1] += t
    return W @ np.tril(np.ones((n, n)))  # knot areas = cumulative sums of parameters


def volume_basis(h):
    """Row(s) mapping parameters → V(h) = ∫_MDDL^h A (exact for piecewise-linear A)."""
    h = np.atleast_1d(h)
    W = np.zeros((len(h), n))
    for i, x in enumerate(h):
        for j in range(n - 1):
            a, b = knots[j], knots[j + 1]
            if x <= a:
                break
            u = min(x, b) - a
            L = b - a
            # ∫_a^{a+u} [(1-s/L) A_j + (s/L) A_{j+1}] ds
            W[i, j] += u - u * u / (2 * L)
            W[i, j + 1] += u * u / (2 * L)
    return W @ np.tril(np.ones((n, n)))


Aobs = volume_basis(obs_h) * obs_w[:, None]
bobs = obs_v * obs_w
# light smoothing: penalise second differences of knot areas
D2 = np.diff(np.eye(n), 2, axis=0) @ np.tril(np.ones((n, n)))
LAMBDA = 20.0
# official water spread at design FRL as a soft constraint on area (1 km² misfit weighs like 10 MCM)
W_SPREAD = 10.0
spread = sal["storage"]["water_spread_at_frl_km2"]
A = np.vstack([Aobs, LAMBDA * D2, W_SPREAD * area_basis(FRL_D)])
b = np.concatenate([bobs, np.zeros(len(D2)), [W_SPREAD * spread]])
res = lsq_linear(A, b, bounds=(0, np.inf), lsmr_tol="auto", max_iter=5000)
p = res.x

# ── tabulate at 0.05 m ───────────────────────────────────────────────────────
h_fit = np.round(np.arange(MDDL, FIT_TOP + 1e-9, 0.05), 2)
A_fit = area_basis(h_fit) @ p
V_fit = volume_basis(h_fit) @ p
# above the fitted range: continue the last 5 m area trend (linear) up to top of bund
trend = np.polyfit(h_fit[h_fit >= FIT_TOP - 5], A_fit[h_fit >= FIT_TOP - 5], 1)
h_up = np.round(np.arange(FIT_TOP + 0.05, TBL + 1e-9, 0.05), 2)
A_up = np.polyval(trend, h_up)
V_up = V_fit[-1] + np.cumsum((np.r_[A_fit[-1], A_up[:-1]] + A_up) / 2 * 0.05)
# dead storage: A(h) = A_mddl * ((h - bed)/(mddl - bed))^q with ∫ = DEAD
A_mddl = A_fit[0]
q = A_mddl * (MDDL - BED) / DEAD - 1
h_dn = np.round(np.arange(BED, MDDL - 1e-9, 0.05), 2)
A_dn = A_mddl * ((h_dn - BED) / (MDDL - BED)) ** q
V_dn_gross = A_mddl * (MDDL - BED) / (q + 1) * ((h_dn - BED) / (MDDL - BED)) ** (q + 1)

out = pd.DataFrame({
    "elevation_m": np.r_[h_dn, h_fit, h_up],
    "capacity_mcm": np.r_[V_dn_gross - DEAD, V_fit, V_up],          # LIVE storage (same convention as the EAC table)
    "area_km2": np.r_[A_dn, A_fit, A_up],
    "gross_mcm": np.r_[V_dn_gross, V_fit + DEAD, V_up + DEAD],
    "source": ["estimated_dead_storage"] * len(h_dn) + ["fitted"] * len(h_fit) + ["extrapolated"] * len(h_up),
})
out["capacity_mcm"] = out["capacity_mcm"].round(6)
out["gross_mcm"] = out["gross_mcm"].round(6)
out["area_km2"] = out["area_km2"].round(4)
out.to_csv(ref / "koyna_reservoir_curve.csv", index=False)

# ── report ───────────────────────────────────────────────────────────────────
def at(h, col):
    return float(np.interp(h, out["elevation_m"], out[col]))

resid = obs_v - volume_basis(obs_h) @ p
in_tab = obs_h >= eac["elevation_m"].min()
print(f"low-level data: {src_low}; dead-storage exponent q = {q:.2f}; A(MDDL) = {A_mddl:.1f} km²")
print(f"fit residual vs official EAC: RMS {np.sqrt(np.mean(resid[in_tab] ** 2)):.1f} MCM, max |{np.abs(resid[in_tab]).max():.1f}| MCM"
      + (f"; vs CWC low-level STR: RMS {np.sqrt(np.mean(resid[~in_tab] ** 2)):.1f} MCM" if (~in_tab).any() else ""))
checks = [
    ("live storage at design FRL 657.90", at(FRL_D, "capacity_mcm"), sal["storage"]["live_mcm"], "MCM"),
    ("gross storage at design FRL", at(FRL_D, "gross_mcm"), sal["storage"]["gross_mcm"], "MCM"),
    ("water spread at design FRL", at(FRL_D, "area_km2"), sal["storage"]["water_spread_at_frl_km2"], "km²"),
    ("crest 650.3 → design FRL storage", at(FRL_D, "capacity_mcm") - at(lv["spillway_crest"], "capacity_mcm"),
     sal["storage"]["spillway_crest_to_gate_top_mcm"], "MCM"),
]
for name, got, ref_v, u in checks:
    print(f"  {name}: {got:.1f} {u} vs salient {ref_v} ({100 * (got - ref_v) / ref_v:+.2f}%)")
print(f"  live storage at operational FRL {FRL_OP}: {at(FRL_OP, 'capacity_mcm'):.1f} MCM; area {at(FRL_OP, 'area_km2'):.1f} km²")
dv = np.gradient(out["capacity_mcm"].to_numpy(), out["elevation_m"].to_numpy())
inner = slice(1, -1)
print(f"mass consistency |dV/dh − A| max {np.abs(dv - out['area_km2'].to_numpy())[inner].max():.3f} km² (should be ~0)")
print(f"wrote {len(out)} rows {out['elevation_m'].min()}–{out['elevation_m'].max()} m → data/reference/koyna_reservoir_curve.csv")
