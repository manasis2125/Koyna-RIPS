"""Historical forcing per model unit: ECMWF IFS (Open-Meteo archive, ~9 km native grid).

Why ECMWF IFS: it is the same model family as the operational forecast (IFS HRES), so calibrating on it lets the
rainfall-runoff model learn ECMWF's own behaviour over the Ghats. (Open-Meteo's ERA5-Land returns no data here;
ERA5 at 0.25° smooths the orographic peaks: 227 mm vs 397 mm for 21–23 Jul 2021 at the same location.)

Steps
  1. native grid points around the catchment (data/forcing/ecmwf_ifs_gridpoints.json, probed once)
  2. unit weights: share of each unit nearest to each grid point (Voronoi, sampled every 200 m)
  3. hourly precipitation + FAO-56 reference ET, 2017-01-01 → yesterday, cached per year
  4. aggregation to the CWC day: the value for date d is the sum over (d−1 08:00, d 08:00] IST,
     the same window as CWC's 08:00 level/inflow readings

usage: python -m koyna_model.forcing            (run from models/)
outputs: data/forcing/unit_weights.csv, data/forcing/ecmwf_ifs_units_daily.csv
"""
from __future__ import annotations

import json
import sys
import time
import urllib.parse
import urllib.request
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.spatial import cKDTree

ROOT = Path(__file__).resolve().parents[2]
FORCING = ROOT / "data" / "forcing"
UNITS = ROOT / "data" / "gis" / "delineation" / "koyna_units_v2.geojson"
UTM = "EPSG:32643"
API = "https://archive-api.open-meteo.com/v1/archive"
START = date(2017, 1, 2)  # first full CWC day (archive starts 2017-01-01 05:00 IST)
VARS = ["precipitation", "et0_fao_evapotranspiration"]


def unit_weights(sample_m: float = 200.0) -> pd.DataFrame:
    """weight[unit, point] = fraction of the unit's area whose nearest grid point is `point`."""
    # GIS imports are lazy: the forecast job and CI import this module only for its time helpers.
    import geopandas as gpd
    from shapely import contains_xy
    pts = pd.DataFrame(json.loads((FORCING / "ecmwf_ifs_gridpoints.json").read_text()))
    gp = gpd.GeoSeries.from_xy(pts["lon"], pts["lat"], crs=4326).to_crs(UTM)
    tree = cKDTree(np.c_[gp.x, gp.y])
    units = gpd.read_file(UNITS).to_crs(UTM)
    rows = []
    for _, u in units.iterrows():
        x0, y0, x1, y1 = u.geometry.bounds
        xs, ys = np.meshgrid(np.arange(x0, x1, sample_m), np.arange(y0, y1, sample_m))
        inside = contains_xy(u.geometry, xs.ravel(), ys.ravel())
        _, idx = tree.query(np.c_[xs.ravel()[inside], ys.ravel()[inside]])
        counts = np.bincount(idx, minlength=len(pts))
        for k in np.flatnonzero(counts):
            rows.append({"unit": u["code"], "lat": pts.lat[k], "lon": pts.lon[k], "weight": counts[k] / counts.sum()})
    w = pd.DataFrame(rows)
    w.to_csv(FORCING / "unit_weights.csv", index=False)
    return w


def _get(url: str, tries: int = 4) -> object:
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "koyna-rifs/0.1"}), timeout=180) as r:
                return json.load(r)
        except Exception as e:  # network hiccup or rate limit: back off
            if k == tries - 1:
                raise
            print(f"  retry after error: {e}")
            time.sleep(10 * (k + 1))


def fetch_hourly(points: pd.DataFrame, start: date, end: date, chunk: int = 25) -> pd.DataFrame:
    """Hourly values (IST) for the given grid points. Columns: time, lat, lon, precipitation, et0."""
    frames = []
    for i in range(0, len(points), chunk):
        ch = points.iloc[i:i + chunk]
        q = urllib.parse.urlencode({
            "latitude": ",".join(f"{v:.6f}" for v in ch.lat), "longitude": ",".join(f"{v:.6f}" for v in ch.lon),
            "start_date": start.isoformat(), "end_date": end.isoformat(),
            "hourly": ",".join(VARS), "models": "ecmwf_ifs", "timezone": "Asia/Kolkata",
        })
        data = _get(f"{API}?{q}")
        for (_, p), o in zip(ch.iterrows(), data if isinstance(data, list) else [data]):
            h = o["hourly"]
            frames.append(pd.DataFrame({"time": pd.to_datetime(h["time"]), "lat": p.lat, "lon": p.lon,
                                        "precipitation": h["precipitation"], "et0": h["et0_fao_evapotranspiration"]}))
        time.sleep(1.0)  # be polite to the free API
    return pd.concat(frames, ignore_index=True)


def cwc_day(t: pd.Series) -> pd.Series:
    """Hour-ending timestamps → CWC day: (d−1 08:00, d 08:00] belongs to d."""
    return (t - pd.Timedelta(hours=8) - pd.Timedelta(seconds=1)).dt.normalize() + pd.Timedelta(days=1)


def build(end: date | None = None) -> pd.DataFrame:
    FORCING.mkdir(parents=True, exist_ok=True)
    raw_dir = FORCING / "raw"; raw_dir.mkdir(exist_ok=True)
    w = unit_weights()
    pts = w[["lat", "lon"]].drop_duplicates().reset_index(drop=True)
    print(f"{w['unit'].nunique()} units use {len(pts)} ECMWF IFS grid points")
    end = end or (date.today() - timedelta(days=2))
    daily_parts = []
    for year in range(START.year, end.year + 1):
        f = raw_dir / f"ecmwf_ifs_hourly_{year}.csv.gz"
        y0 = max(date(year, 1, 1) - timedelta(days=1), START - timedelta(days=1))
        y1 = min(date(year, 12, 31), end)
        if f.exists() and year < end.year:
            hourly = pd.read_csv(f, parse_dates=["time"])
        else:
            print(f"  downloading {year} ({y0} → {y1})")
            hourly = fetch_hourly(pts, y0, y1)
            hourly.to_csv(f, index=False)
        hourly["date"] = cwc_day(hourly["time"])
        day = hourly.groupby(["date", "lat", "lon"], as_index=False).agg(
            precipitation=("precipitation", lambda s: s.sum(min_count=24)),
            et0=("et0", lambda s: s.sum(min_count=24)))
        day = day[(day["date"].dt.year == year) & (day["date"].dt.date >= START)]
        daily_parts.append(day)
    day = pd.concat(daily_parts, ignore_index=True)
    m = day.merge(w, on=["lat", "lon"])
    m["p_w"] = m["precipitation"] * m["weight"]; m["e_w"] = m["et0"] * m["weight"]
    out = m.groupby(["date", "unit"], as_index=False).agg(precip_mm=("p_w", "sum"), pet_mm=("e_w", "sum"),
                                                          wsum=("weight", "sum"), nmiss=("precipitation", lambda s: s.isna().sum()))
    out.loc[out["nmiss"] > 0, ["precip_mm", "pet_mm"]] = np.nan  # incomplete day → missing, never zero
    out = out.drop(columns=["wsum", "nmiss"]).round(3)
    out.to_csv(FORCING / "ecmwf_ifs_units_daily.csv", index=False)
    print(f"wrote {len(out)} unit-days, {out['date'].min().date()} → {out['date'].max().date()}")
    return out


# ── meteorology → hourly evapotranspiration ─────────────────────────────────
MET_VARS = ["temperature_2m", "relative_humidity_2m", "wind_speed_10m", "shortwave_radiation", "surface_pressure"]
DEM = ROOT / "data" / "gis" / "dem" / "koyna_cop30_utm43.tif"


def point_elevations(sample_m: float = 300.0) -> pd.DataFrame:
    """Mean DEM elevation of the catchment area nearest to each grid point (for lapse-rate downscaling).

    ECMWF grid-point terrain is smoothed (e.g. 198 m model elevation for a cell whose catchment part sits ~800 m),
    so temperature/pressure are corrected to the real terrain the point represents."""
    import geopandas as gpd
    import rasterio
    from shapely import contains_xy
    pts = pd.read_csv(FORCING / "unit_weights.csv")[["lat", "lon"]].drop_duplicates().reset_index(drop=True)
    gp = gpd.GeoSeries.from_xy(pts["lon"], pts["lat"], crs=4326).to_crs(UTM)
    tree = cKDTree(np.c_[gp.x, gp.y])
    catch = gpd.read_file(UNITS).to_crs(UTM).union_all()
    x0, y0, x1, y1 = catch.bounds
    xs, ys = np.meshgrid(np.arange(x0, x1, sample_m), np.arange(y0, y1, sample_m))
    inside = contains_xy(catch, xs.ravel(), ys.ravel())
    xi, yi = xs.ravel()[inside], ys.ravel()[inside]
    with rasterio.open(DEM) as d:
        z = np.array([v[0] for v in d.sample(zip(xi, yi))], dtype=float)
    _, idx = tree.query(np.c_[xi, yi])
    pts["elev_m"] = [float(np.nanmean(z[idx == k])) for k in range(len(pts))]
    return pts


def fetch_met(points: pd.DataFrame, start: date, end: date, chunk: int = 25) -> pd.DataFrame:
    frames = []
    for i in range(0, len(points), chunk):
        ch = points.iloc[i:i + chunk]
        q = urllib.parse.urlencode({
            "latitude": ",".join(f"{v:.6f}" for v in ch.lat), "longitude": ",".join(f"{v:.6f}" for v in ch.lon),
            "elevation": ",".join(f"{v:.0f}" for v in ch.elev_m),
            "start_date": start.isoformat(), "end_date": end.isoformat(), "hourly": ",".join(MET_VARS),
            "models": "ecmwf_ifs", "timezone": "Asia/Kolkata", "wind_speed_unit": "ms",
        })
        data = _get(f"{API}?{q}")
        for (_, p), o in zip(ch.iterrows(), data if isinstance(data, list) else [data]):
            h = o["hourly"]
            frames.append(pd.DataFrame({"time": pd.to_datetime(h["time"]), "lat": p.lat, "lon": p.lon, "elev_m": p.elev_m,
                                        **{k: h[k] for k in MET_VARS}}))
        time.sleep(1.0)
    return pd.concat(frames, ignore_index=True)


def build_et(end: date | None = None) -> pd.DataFrame:
    """Hourly ET0 (FAO-56) and open-water evaporation per grid point → per unit, hourly and per CWC day."""
    from . import et
    raw_dir = FORCING / "raw"; raw_dir.mkdir(parents=True, exist_ok=True)
    pts = point_elevations()
    print("grid-point terrain elevations (m):", pts["elev_m"].round(0).astype(int).tolist())
    end = end or (date.today() - timedelta(days=2))
    w = pd.read_csv(FORCING / "unit_weights.csv")
    hourly_units, daily_units = [], []
    for year in range(START.year, end.year + 1):
        f = raw_dir / f"ecmwf_ifs_met_{year}.csv.gz"
        y0 = max(date(year, 1, 1) - timedelta(days=1), START - timedelta(days=1))
        y1 = min(date(year, 12, 31), end)
        if f.exists() and year < end.year:
            met = pd.read_csv(f, parse_dates=["time"])
        else:
            print(f"  downloading met {year} ({y0} → {y1})")
            met = fetch_met(pts, y0, y1)
            met.to_csv(f, index=False)
        parts = []
        for (lat, lon), g in met.groupby(["lat", "lon"]):
            g = g.sort_values("time").copy()
            args = dict(t2m=g.temperature_2m, rh=g.relative_humidity_2m, wind10=g.wind_speed_10m, sw=g.shortwave_radiation,
                        pressure_hpa=g.surface_pressure, time=g.time, lat=lat, lon=lon, elev=g.elev_m.iloc[0])
            g["et0_mm"] = et.reference_et_hourly(**args)
            # lake evaporation: Penman on daily means (its calibrated form), spread over the hours like ET0
            g["date"] = cwc_day(g["time"])
            ewd = et.open_water_evap_daily(g, lat, lon, g.elev_m.iloc[0])
            g = g.merge(ewd[["date", "ew_mm"]], on="date", how="left")
            et0_day = g.groupby("date")["et0_mm"].transform("sum")
            share = np.where(et0_day > 0, g["et0_mm"] / et0_day.where(et0_day > 0, 1), 1 / 24)
            g["ew_mm"] = g["ew_mm"] * share
            parts.append(g[["time", "lat", "lon", "et0_mm", "ew_mm", "temperature_2m"]])
        e = pd.concat(parts).merge(w, on=["lat", "lon"])
        for c in ("et0_mm", "ew_mm", "temperature_2m"):
            e[c + "_w"] = e[c] * e["weight"]
        hu = e.groupby(["time", "unit"], as_index=False).agg(et0_mm=("et0_mm_w", "sum"), ew_mm=("ew_mm_w", "sum"),
                                                             t2m_c=("temperature_2m_w", "sum"))
        hu["date"] = cwc_day(hu["time"])
        du = hu.groupby(["date", "unit"], as_index=False).agg(et0_mm=("et0_mm", "sum"), ew_mm=("ew_mm", "sum"),
                                                              t2m_c=("t2m_c", "mean"), n=("et0_mm", "size"))
        du = du[(du["n"] == 24) & (du["date"].dt.year == year) & (du["date"].dt.date >= START)].drop(columns="n")
        hourly_units.append(hu[hu["time"].dt.year == year].drop(columns="date"))
        daily_units.append(du)
    hu = pd.concat(hourly_units, ignore_index=True).round(4)
    du = pd.concat(daily_units, ignore_index=True).round(3)
    hu.to_csv(FORCING / "ecmwf_ifs_units_hourly_et.csv.gz", index=False)
    du.to_csv(FORCING / "ecmwf_ifs_units_daily_et.csv", index=False)
    print(f"wrote hourly ({len(hu)} rows) and daily ({len(du)} rows) ET per unit")
    return du


if __name__ == "__main__":
    what = sys.argv[1] if len(sys.argv) > 1 else "rain"
    end_arg = date.fromisoformat(sys.argv[2]) if len(sys.argv) > 2 else None
    build_et(end_arg) if what == "et" else build(end_arg)
