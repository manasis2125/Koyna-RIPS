"""Is IMD gridded rain good enough to close the Koyna water budget where ECMWF IFS is not?

1. Timing: lag correlation of IMD (catchment and dam unit) with the dam gauge (CWC `MPS`) — confirms the
   IMD→CWC day shift in imd.py.
2. Volume: monsoon totals IMD vs ECMWF vs gauge.
3. Budget: monsoon runoff ratio with IMD rain (must be < 1, and rain − inflow should be of the order of ET).

usage: python -m koyna_model.check_imd     (run from models/)
"""
import json
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
AREA_KM2 = 895.25
gj = json.loads((ROOT / "data/gis/delineation/koyna_units_v2.geojson").read_text())
area = pd.Series({f["properties"]["code"]: f["properties"]["area_km2"] for f in gj["features"]})


def wide(path):
    return pd.read_csv(path, parse_dates=["date"]).pivot(index="date", columns="unit", values="precip_mm")


def catch(w):
    return (w * area.reindex(w.columns)).sum(axis=1, min_count=len(area)) / area.sum()


imd_w = wide(ROOT / "data/forcing/imd_units_daily.csv")
ec_w = wide(ROOT / "data/forcing/ecmwf_ifs_units_daily.csv")
gauge = pd.read_csv(ROOT / "data/ffs/koyna_daily.csv", parse_dates=["date"]).set_index("date")["rain_mm"]
v = pd.read_csv(ROOT / "data/ffs/backcalc_validation.csv", parse_dates=["date"]).set_index("date")
et0 = pd.read_csv(ROOT / "data/forcing/ecmwf_ifs_units_daily_et.csv", parse_dates=["date"])
et0["v"] = et0["et0_mm"] * et0["unit"].map(area)
et0 = et0.groupby("date")["v"].sum() / area.sum()

d = pd.DataFrame({"imd": catch(imd_w), "imd_dam": imd_w["U-01"], "ecmwf": catch(ec_w), "gauge": gauge,
                  "q": v["ours_inflow_cumecs"] * 86400 / (AREA_KM2 * 1e3), "et0": et0})
mons = d[d.index.month.isin([6, 7, 8, 9, 10])]

print("1. Timing vs dam gauge (monsoon days), r by shift of IMD dam-unit series:")
both = mons[["imd_dam", "gauge"]].dropna()
for lag in (-1, 0, 1):
    s = d["imd_dam"].shift(lag).reindex(both.index)
    ok = s.notna()
    print(f"   shift {lag:+d} day: r = {np.corrcoef(s[ok], both['gauge'][ok])[0, 1]:.3f}")

print("\n2. Monsoon (Jun–Oct) totals, mm — days where gauge, IMD and ECMWF all exist:")
print("year  gauge  IMD dam-unit  ratio | IMD catchment  ECMWF catchment  IMD/ECMWF")
for y, s in mons.dropna(subset=["gauge", "imd", "ecmwf"]).groupby(lambda t: t.year):
    if len(s) < 100:
        continue
    print(f"{y}  {s.gauge.sum():6.0f}  {s.imd_dam.sum():8.0f}     {s.imd_dam.sum() / s.gauge.sum():5.2f} |"
          f" {s.imd.sum():8.0f}       {s.ecmwf.sum():8.0f}        {s.imd.sum() / s.ecmwf.sum():5.2f}")

print("\n3. Monsoon budget with back-calculated inflow (catchment mm):")
print("year  days  IMD rain  ECMWF rain  inflow  RR(IMD)  RR(ECMWF)  IMD−inflow  ET0")
for y, s in mons.dropna(subset=["imd", "ecmwf", "q"]).groupby(lambda t: t.year):
    if len(s) < 100:
        continue
    print(f"{y}  {len(s):4d}  {s.imd.sum():7.0f}   {s.ecmwf.sum():7.0f}   {s.q.sum():6.0f}   {s.q.sum() / s.imd.sum():5.2f}"
          f"     {s.q.sum() / s.ecmwf.sum():5.2f}     {s.imd.sum() - s.q.sum():7.0f}  {s.et0.sum():5.0f}")

full = imd_w[(imd_w.index.year >= 2016) & (imd_w.index.year <= 2025)]
print("\nMean annual IMD rain by unit, mm:")
print(full.groupby(full.index.year).sum().mean().round(0).sort_values(ascending=False).to_string())
