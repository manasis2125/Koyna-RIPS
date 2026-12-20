"""Write the accuracy table of the live GR4J calibration to data/reference/calibration_scores.json.

Why: the daily series behind the scores holds CWC data and stays out of the repository, but the aggregate scores may
be published, and the admin accuracy page needs them next to the live forecast scores.

Run after calibrate.py:  cd models && python -m koyna_model.export_calibration_scores ../data/model/gr4j_lumped_ecmwf_sim.csv
"""
import argparse
import datetime as dt
import json
from pathlib import Path

import numpy as np
import pandas as pd

from koyna_model.calibrate import CAL, VAL, mask, scores

REF = Path(__file__).resolve().parents[2] / "data" / "reference"
# target column -> (label of the observation, its source)
TARGETS = {
    "ours_inflow_cumecs": ("derived", "Back-calculated inflow (water balance)"),
    "cwc_inflow_cumecs": ("measured", "CWC FFS 032-UKDPUNE FIN"),
}


def table(d: pd.DataFrame) -> list[dict]:
    """One row per period and observation; scores over June-October days that have the observation."""
    rows = []
    for period, years in (("calibration", CAL), ("validation", VAL)):
        for col, (label, source) in TARGETS.items():
            k = mask(d, years, col)
            sim, obs = d["sim_inflow_cumecs"].to_numpy()[k], d[col].to_numpy()[k]
            s = scores(sim, obs)
            rows.append({
                "period": period, "years": list(years), "observation": source, "observation_label": label,
                "n": int(s["n"]), "rmse_cumecs": round(float(np.sqrt(((sim - obs) ** 2).mean())), 1),
                "mae_cumecs": round(float(np.abs(sim - obs).mean()), 1), "kge": round(float(s["KGE"]), 3),
                "nse": round(float(s["NSE"]), 3), "nse_3day": round(float(s["NSE_3d"]), 3),
                "r": round(float(s["r"]), 3), "pbias_pct": round(float(s["PBIAS_%"]), 1),
            })
    return rows


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("sim_csv", type=Path, help="data/model/gr4j_lumped_ecmwf_sim.csv")
    a = ap.parse_args()
    d = pd.read_csv(a.sim_csv, parse_dates=["date"], index_col="date")
    out = {
        "model": "GR4J, lumped, daily", "forcing": "ECMWF IFS rain x calibrated multiplier",
        "variable": "reservoir inflow, m3/s", "season": "June-October", "method": "models/koyna_model/calibrate.py",
        "generated": dt.date.today().isoformat(), "scores": table(d),
    }
    path = REF / "calibration_scores.json"
    path.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"wrote {path.name}: {len(out['scores'])} rows")


if __name__ == "__main__":
    main()
