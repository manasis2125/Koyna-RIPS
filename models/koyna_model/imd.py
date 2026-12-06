"""IMD gridded daily rainfall (0.25°, Pai et al. 2014) on the 19 Koyna units, via imdlib.

Why: ECMWF IFS catchment rain is too low to close the water budget (runoff ratio > 1), and there are no
catchment gauges. IMD's gridded product is interpolated from the dense Indian gauge network and runs from
1901, so it is the observed-rain reference for bias correction.

Day convention: IMD date D = 24 h ending 08:30 IST on D+1. CWC FFS dates are the 24 h ending 08:00 IST on
the labelled date, but lag correlation against the dam gauge (check_imd) peaks at zero shift (r 0.85 vs 0.67),
so IMD date D is kept as CWC date D.

Weights: exact area of each unit inside each 0.25° cell (polygon overlay in UTM 43N), not nearest point.

usage: python -m koyna_model.imd          (run from models/; raw files in data/forcing/imd/)
"""
import json
from pathlib import Path

import geopandas as gpd
import imdlib as imd
import numpy as np
import pandas as pd
from shapely.geometry import box

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data/forcing/imd"
RES = 0.25


def cell_weights(res: float = RES) -> pd.DataFrame:
    """Fraction of each unit's area in each IMD cell (rows: unit, lat, lon, weight; weights sum to 1)."""
    units = gpd.read_file(ROOT / "data/gis/delineation/koyna_units_v2.geojson")[["code", "geometry"]]
    w, s, e, n = units.total_bounds
    lats = np.arange(np.floor(s / res) * res, n + res, res)
    lons = np.arange(np.floor(w / res) * res, e + res, res)
    # IMD 0.25° centres sit on multiples of 0.25 (6.5, 6.75, ...); a cell spans centre ± res/2
    cells = gpd.GeoDataFrame(
        [{"lat": round(la, 3), "lon": round(lo, 3), "geometry": box(lo - res / 2, la - res / 2, lo + res / 2, la + res / 2)}
         for la in lats for lo in lons], crs=4326)
    ov = gpd.overlay(units.to_crs(32643), cells.to_crs(32643), how="intersection")
    ov["a"] = ov.area
    ov["weight"] = ov["a"] / ov.groupby("code")["a"].transform("sum")
    return ov.rename(columns={"code": "unit"})[["unit", "lat", "lon", "weight"]]


def load(var: str, y0: int, y1: int):
    ds = imd.open_data(var, y0, y1, "yearwise", str(RAW)).get_xarray()
    return ds[var].where(ds[var] > -900)  # -999 = outside India mask


def build(y0: int = 2016, y1: int = 2025) -> pd.DataFrame:
    wts = cell_weights()
    rain = load("rain", y0, y1)
    out = []
    for u, g in wts.groupby("unit"):
        series = sum(rain.sel(lat=la, lon=lo, method="nearest", tolerance=0.01).values * wt
                     for la, lo, wt in zip(g.lat, g.lon, g.weight))
        out.append(pd.DataFrame({"date": pd.to_datetime(rain.time.values), "unit": u, "precip_mm": series}))
    df = pd.concat(out).sort_values(["date", "unit"])
    df.to_csv(ROOT / "data/forcing/imd_units_daily.csv", index=False, float_format="%.2f")
    wts.to_csv(ROOT / "data/forcing/imd_unit_weights.csv", index=False)
    return df


if __name__ == "__main__":
    d = build()
    print(d.groupby("unit")["precip_mm"].apply(lambda s: s.isna().sum()).sum(), "missing unit-days")
    print(d.tail())
