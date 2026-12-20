"""Simplified catchment map for the website -> apps/web/src/data/map.json and apps/web/public/map/relief.webp,
and the rain of the last monsoon per sub-basin -> apps/web/src/data/monsoon-rain.json.

Shapes are UTM 43N kilometres turned into a fixed picture frame (1 unit = 50 m, y down), so the page draws them as
plain SVG without a map library or outside tile servers. Run delineate.py first. Reads the git-ignored GIS outputs from KOYNA_DATA_DIR;
needs geopandas, rasterio, scipy and Pillow (not in requirements.txt).

usage: python -m koyna_model.export_web_map      (run from models/)
"""
from __future__ import annotations

import json
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import rasterio
import shapely
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter

from .forecast_refs import load_forecast_refs
from .paths import data_root

UTM = 32643
UNIT = 50.0  # m per picture unit
PAD = 2500.0  # m of terrain around the catchment
# Orientation only: town centre to the nearest ~1 km, not a data point.
TOWNS = [("Mahabaleshwar", 17.924, 73.658)]


MONSOON = ("06-01", "10-31")


def monsoon_rain(csv: Path, factor: float) -> dict:
    """Newest complete monsoon: ECMWF IFS rain per sub-basin times the calibrated multiplier, i.e. what GR4J sees."""
    d = pd.read_csv(csv)
    for year in sorted({s[:4] for s in d["date"]}, reverse=True):
        start, end = (f"{year}-{m}" for m in MONSOON)
        p = d[d["date"].between(start, end)].pivot(index="date", columns="unit", values="precip_mm")
        if len(p) == len(pd.date_range(start, end)) and p.notna().all().all():
            return {"start": start, "factor": factor, "codes": list(p.columns),
                    "mm": [[round(v * factor, 1) for v in row] for row in p.to_numpy().tolist()]}
    raise SystemExit("no complete monsoon in " + str(csv))


def main() -> None:
    root = Path(__file__).resolve().parents[2]
    data = data_root() / "gis"
    web = root / "apps/web"
    units = gpd.read_file(root / "data/gis/v3/units.gpkg").sort_values("code")
    x0, y0, x1, y1 = units.total_bounds
    x0, y0, x1, y1 = x0 - PAD, y0 - PAD, x1 + PAD, y1 + PAD

    def xy(x: float, y: float) -> tuple[int, int]:
        return round((x - x0) / UNIT), round((y1 - y) / UNIT)

    def path(g, close: bool) -> str:
        """Relative moves: about half the size of absolute coordinates."""
        out = []
        for part in shapely.get_parts(g):
            for line in ([part.exterior, *part.interiors] if close else [part]):
                pts = [xy(*c[:2]) for c in line.coords]
                pts = [p for i, p in enumerate(pts) if i == 0 or p != pts[i - 1]]
                if len(pts) < (4 if close else 2):
                    continue
                steps = [f"{b[0] - a[0]},{b[1] - a[1]}" for a, b in zip(pts, pts[1:])]
                out.append(f"M{pts[0][0]},{pts[0][1]}l{' '.join(steps)}" + ("z" if close else ""))
        return "".join(out)

    with rasterio.open(data / "dem/koyna_cop30_utm43.tif") as src:
        win = src.window(x0, y0, x1, y1).round_offsets().round_lengths()
        dem = src.read(1, window=win).astype(float)
        full, inv = src.read(1), ~src.transform

    def elev(c) -> float:
        col, row = inv * c[:2]
        return float(full[int(row), int(col)])

    # a shared border is simplified once, so neighbours never overlap or leave slivers
    shape = shapely.coverage_simplify(units.geometry.to_numpy(), 90)
    names = json.loads((root / "data/reference/subbasin_names.json").read_text(encoding="utf8"))["names"]
    out_units = []
    for r, g in zip(units.itertuples(), shape):
        c = shapely.maximum_inscribed_circle(g).coords[0]
        out_units.append({"code": r.code, "name": names[r.code]["name"], "d": path(g, True), "at": xy(*c), "areaKm2": round(r.area_km2, 1), "elevM": int(r.elev_mean_m),
                          "slopeDeg": round(r.slope_mean_deg, 1), "cn": round(r.cn_area_weighted_land, 1), "lakeKm2": round(r.submerged_frl_km2, 2)})

    streams = gpd.read_file(root / "data/gis/v3/streams.gpkg")
    out_streams = []
    for order, g in streams[(streams["order"] > 1) | (streams["area_km2"] > 4)].groupby("order"):
        lines = []
        for line in shapely.get_parts(g.geometry.to_numpy()):
            # drawn downstream, so a moving dash shows where the water goes
            lines.append(line if elev(line.coords[0]) >= elev(line.coords[-1]) else line.reverse())
        out_streams.append({"order": int(order), "d": path(shapely.multilinestrings([l.simplify(60) for l in lines]), False)})

    lake = gpd.read_file(data / "delineation/koyna_submergence_frl.geojson")
    level = float(lake["level_m"].iloc[0])
    body = lake.to_crs(UTM).union_all().simplify(45)
    body = shapely.multipolygons([p for p in shapely.get_parts(body) if p.area > 2e5])
    dam = gpd.read_file(data / "delineation/koyna_outlets_v2.geojson").to_crs(UTM).set_index("code").geometry["U-01"]
    towns = gpd.GeoSeries.from_xy([t[2] for t in TOWNS], [t[1] for t in TOWNS], crs=4326).to_crs(UTM)

    doc = {
        "width": round((x1 - x0) / UNIT), "height": round((y1 - y0) / UNIT), "kmPerUnit": UNIT / 1000,
        "units": out_units, "streams": out_streams,
        "lake": {"d": path(body, True), "levelM": level, "areaKm2": float(lake["area_km2"].iloc[0])},
        "dam": xy(dam.x, dam.y), "towns": [{"name": t[0], "at": xy(p.x, p.y)} for t, p in zip(TOWNS, towns)],
    }
    (web / "src/data").mkdir(exist_ok=True)
    (web / "src/data/map.json").write_text(json.dumps(doc, separators=(",", ":")) + "\n", encoding="utf8")

    rain = monsoon_rain(data_root() / "forcing/ecmwf_ifs_units_daily.csv", load_forecast_refs(root).m)
    (web / "src/data/monsoon-rain.json").write_text(json.dumps(rain, separators=(",", ":")) + "\n", encoding="utf8")

    # hillshade, sun from the north-west at 45 degrees; fades out where the terrain file ends
    known = dem > 0
    z = gaussian_filter(np.where(known, dem, dem[known].min()), 1.0)
    gy, gx = np.gradient(z, 30.0)
    slope, aspect = np.arctan(np.hypot(gx, gy)), np.arctan2(-gx, gy)
    az, alt = np.radians(315), np.radians(45)
    shade = np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect)
    grey = np.clip(255 * (0.25 + 0.72 * shade), 0, 255)
    alpha = np.clip((distance_transform_edt(known) - 6) / 28, 0, 1) * 255
    size = (doc["width"], doc["height"])
    g, a = (Image.fromarray(x.astype("uint8")).resize(size, Image.Resampling.LANCZOS) for x in (grey, alpha))
    (web / "public/map").mkdir(parents=True, exist_ok=True)
    Image.merge("RGBA", (g, g, g, a)).save(web / "public/map/relief.webp", quality=60, method=6)


if __name__ == "__main__":
    main()
