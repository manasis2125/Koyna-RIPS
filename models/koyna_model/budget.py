"""Catchment water-budget check: can the forcing rain produce the observed inflow?

For each monsoon (Jun–Oct), over days where both are available:
  runoff ratio  = observed inflow volume / rain volume on the land+lake catchment
  implied loss  = rain − inflow (mm)  must cover actual ET (≤ ET0) and any storage gain
If inflow ≥ rain, or rain − inflow is far below ET, the rain is too low: a strict mass-balance model cannot
reproduce the inflow without inventing water, so bias-correct the rain first.

usage: python -m koyna_model.budget      (run from models/)
"""
import json
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
AREA_KM2 = 895.25
gj = json.loads((ROOT / "data/gis/delineation/koyna_units_v2.geojson").read_text())
area = pd.Series({f["properties"]["code"]: f["properties"]["area_km2"] for f in gj["features"]})


def catchment_mean(path, col):
    d = pd.read_csv(path, parse_dates=["date"])
    d["v"] = d[col] * d["unit"].map(area)
    return d.groupby("date")["v"].sum(min_count=len(area)) / area.sum()


rain = catchment_mean(ROOT / "data/forcing/ecmwf_ifs_units_daily.csv", "precip_mm")
et0 = catchment_mean(ROOT / "data/forcing/ecmwf_ifs_units_daily_et.csv", "et0_mm")
v = pd.read_csv(ROOT / "data/ffs/backcalc_validation.csv", parse_dates=["date"]).set_index("date")
gauge = pd.read_csv(ROOT / "data/ffs/koyna_daily.csv", parse_dates=["date"]).set_index("date")["rain_mm"]
mm_per_cumec_day = 86400 / (AREA_KM2 * 1e3)  # 1 m³/s for a day = this many mm over the catchment

d = pd.DataFrame({"rain": rain, "et0": et0, "q_ours": v["ours_inflow_cumecs"] * mm_per_cumec_day,
                  "q_cwc": v["cwc_inflow_cumecs"] * mm_per_cumec_day, "gauge": gauge})
mons = d[d.index.month.isin([6, 7, 8, 9, 10])]
print("Monsoon water budget (catchment-mean mm, days with back-calculated inflow):")
print("year  days  ECMWF rain  gauge rain  inflow   runoff ratio(ECMWF)  (gauge)   rain−inflow  ET0")
for y, s in mons.groupby(mons.index.year):
    s = s.dropna(subset=["rain", "q_ours"])
    if len(s) < 100:
        continue
    g = s["gauge"].dropna()
    rr_g = s.loc[g.index, "q_ours"].sum() / g.sum() if len(g) > 100 else float("nan")
    print(f"{y}  {len(s):4d}   {s.rain.sum():7.0f}     {g.sum() if len(g) > 100 else float('nan'):7.0f}   {s.q_ours.sum():7.0f}"
          f"       {s.q_ours.sum() / s.rain.sum():5.2f}            {rr_g:5.2f}     {s.rain.sum() - s.q_ours.sum():7.0f}   {s.et0.sum():5.0f}")
