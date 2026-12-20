"""Grid-point weights of the 19 sub-basins and of the lake -> data/reference/forecast/ (committed, derived, small).

Reads the git-ignored GIS outputs from KOYNA_DATA_DIR. Needs geopandas (not in requirements.txt: the
daily job reads only the exported CSVs).

usage: python -m koyna_model.export_map_refs      (run from models/)
"""
from __future__ import annotations

from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
from scipy.spatial import cKDTree
from shapely import contains_xy

from .paths import data_root

UTM = 32643
SAMPLE_M = 200.0


def lake_points(data: Path, points: pd.DataFrame) -> pd.DataFrame:
    """Share of the full-level lake surface nearest to each HRES grid point. Elevation = FRL: the water surface."""
    lake = gpd.read_file(data / "gis/delineation/koyna_submergence_frl.geojson").to_crs(UTM)
    level = float(lake["level_m"].iloc[0])
    area = lake.union_all()
    x0, y0, x1, y1 = area.bounds
    xs, ys = np.meshgrid(np.arange(x0, x1, SAMPLE_M), np.arange(y0, y1, SAMPLE_M))
    inside = contains_xy(area, xs.ravel(), ys.ravel())
    gp = gpd.GeoSeries.from_xy(points["lon"], points["lat"], crs=4326).to_crs(UTM)
    _, idx = cKDTree(np.c_[gp.x, gp.y]).query(np.c_[xs.ravel()[inside], ys.ravel()[inside]])
    share = np.bincount(idx, minlength=len(points)) / len(idx)
    out = points[["lat", "lon"]].assign(weight=share, elev_m=level)
    return out[out["weight"] > 0]


def main() -> None:
    data = data_root()
    out = Path(__file__).resolve().parents[2] / "data/reference/forecast"
    w = pd.read_csv(data / "forcing/unit_weights.csv")
    w.to_csv(out / "unit_weights.csv", index=False, float_format="%.6f", lineterminator="\n")
    pts = pd.read_csv(out / "catchment_points.csv")
    lake_points(data, pts).to_csv(out / "lake_points.csv", index=False, float_format="%.6f", lineterminator="\n")


if __name__ == "__main__":
    main()
