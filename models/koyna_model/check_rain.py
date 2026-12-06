"""Compare ECMWF IFS unit rainfall with the dam rain gauge (CWC FFS `MPS`, 24 h to 08:30 IST).

usage: python -m koyna_model.check_rain     (run from models/)
"""
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
f = pd.read_csv(ROOT / "data" / "forcing" / "ecmwf_ifs_units_daily.csv", parse_dates=["date"])
g = pd.read_csv(ROOT / "data" / "ffs" / "koyna_daily.csv", parse_dates=["date"])[["date", "rain_mm"]].dropna()
import json

_gj = json.loads((ROOT / "data" / "gis" / "delineation" / "koyna_units_v2.geojson").read_text())
units = pd.DataFrame([ft["properties"] for ft in _gj["features"]])[["code", "area_km2"]]

wide = f.pivot(index="date", columns="unit", values="precip_mm")
area = units.set_index("code")["area_km2"].reindex(wide.columns)
catch = (wide * area).sum(axis=1, min_count=len(area)) / area.sum()
dam = wide["U-01"]  # the unit containing the dam
d = pd.DataFrame({"ecmwf_dam_unit": dam, "ecmwf_catchment": catch}).join(g.set_index("date"), how="inner")
d = d.dropna()
mons = d[d.index.month.isin([6, 7, 8, 9, 10])]

print(f"days compared: {len(d)} (monsoon {len(mons)}), {d.index.min().date()} → {d.index.max().date()}")
print("\nMonsoon (Jun–Oct) totals, mm — only days with a gauge reading:")
print("year  gauge  ECMWF(dam unit)  ratio   ECMWF(catchment)  ratio   r(daily, dam unit)")
for y, s in mons.groupby(mons.index.year):
    if len(s) < 30:
        continue
    r = np.corrcoef(s["rain_mm"], s["ecmwf_dam_unit"])[0, 1]
    print(f"{y}  {s['rain_mm'].sum():6.0f}  {s['ecmwf_dam_unit'].sum():8.0f}       {s['ecmwf_dam_unit'].sum() / s['rain_mm'].sum():5.2f}"
          f"   {s['ecmwf_catchment'].sum():8.0f}        {s['ecmwf_catchment'].sum() / s['rain_mm'].sum():5.2f}   {r:5.2f}  (n={len(s)})")
r_all = np.corrcoef(mons["rain_mm"], mons["ecmwf_dam_unit"])[0, 1]
print(f"\nall monsoon days: ratio dam-unit/gauge {mons['ecmwf_dam_unit'].sum() / mons['rain_mm'].sum():.2f}, r = {r_all:.2f}")
for lag in (-1, 1):
    r = np.corrcoef(mons["rain_mm"].iloc[max(lag, 0):len(mons) + min(lag, 0)],
                    mons["ecmwf_dam_unit"].shift(lag).dropna().iloc[:len(mons) - abs(lag)])[0, 1]
    print(f"  timing check: r with ECMWF shifted {lag:+d} day = {r:.2f}")
heavy = mons[mons["rain_mm"] >= 100]
if len(heavy):
    print(f"heavy gauge days (≥100 mm): {len(heavy)}; ECMWF dam-unit captures {heavy['ecmwf_dam_unit'].sum() / heavy['rain_mm'].sum():.2f} of their volume")

# annual climatology per unit (full years)
full = f[f["date"].dt.year.between(2017, 2025)]
ann = full.groupby([full["date"].dt.year, "unit"])["precip_mm"].sum().unstack().mean()
print("\nMean annual rainfall 2017–2025 by unit (ECMWF IFS), mm:")
print(ann.round(0).sort_values(ascending=False).to_string())
