"""Export the small derived forecast inputs into the committed data/reference/forecast/.

Reads the git-ignored local data from KOYNA_DATA_DIR (default <repo>/data); writes only derived parameters,
grid points and aggregate ratio quantiles (no CWC series, no raw forcing). Cache-only: refuses to hit the network.

usage: python -m koyna_model.export_forecast_refs      (run from models/)
"""
from __future__ import annotations

import json
from datetime import date

import numpy as np

from . import forecast_bias as fb
from .calibrate import load_inputs
from .paths import data_root

PRIMARY = "ecmwf_ifs025"
MONTHS = [6, 7, 8, 9, 10]
MIN_DERIVED = 50
END = date(2026, 11, 21)  # end date of the cached Previous-Runs files


def main():
    data, out = data_root(), fb.ROOT / "data/reference/forecast"
    out.mkdir(parents=True, exist_ok=True)
    start = fb.MODELS[PRIMARY][0]
    cache = fb.CACHE / f"{PRIMARY}_{start}_{END}.csv"
    if not cache.exists():
        raise SystemExit(f"cache miss: {cache.name} (refusing network access)")

    par = json.loads((data / "model/gr4j_lumped_ecmwf.json").read_text())
    fac = json.loads((data / "model/forecast_rain_factors.json").read_text())
    fac["primary"] = PRIMARY
    fac["source"] = "copied from data/model/forecast_rain_factors.json (forecast_bias.py); ECMWF IFS 0.25 primary"
    (out / "gr4j_lumped_ecmwf.json").write_text(json.dumps(
        {k: par[k] for k in ("x1", "x2", "x3", "x4", "rain_multiplier") if k in par}, indent=2) + "\n")
    (out / "forecast_rain_factors.json").write_text(json.dumps(fac, indent=2) + "\n")
    fb.catchment_points().to_csv(out / "catchment_points.csv", index=False, float_format="%.6f")

    h = fb.hindcast_days(load_inputs("ecmwf"), par, fb.fetch(PRIMARY, start, END),
                         {k: fac["factors"][PRIMARY][str(k)] for k in fb.LEADS})
    h = h[h.derived_inflow_cumecs > MIN_DERIVED]
    h = h.assign(ratio=h.fc_inflow_cumecs / h.derived_inflow_cumecs)
    leads, n = {}, {}
    for k in fb.LEADS:
        r = h.loc[h.lead == k, "ratio"]
        leads[str(k)] = [round(float(np.quantile(r, 0.1)), 4), round(float(np.quantile(r, 0.9)), 4)]
        n[str(k)] = int(len(r))
    (out / "inflow_band.json").write_text(json.dumps(
        {"model": PRIMARY, "months": MONTHS, "min_derived_cumecs": MIN_DERIVED, "leads": leads, "n": n,
         "note": "p10/p90 of forecast/derived inflow, monsoon hindcast days, perfect initial state, all years"},
        indent=2) + "\n")
    print(json.dumps({"leads": leads, "n": n}))


if __name__ == "__main__":
    main()
