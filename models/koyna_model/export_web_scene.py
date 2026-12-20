"""3D catchment scene for the website -> apps/web/public/scene/, and the GIS tables we share -> data/reference/, apps/web/public/data/.

The frame is UTM 43N metres with its origin at the top left corner. The page builds the terrain from these files, so
it works without a tile server; basemap tiles are laid over it when they load. Run delineate.py first: this reads
data/gis/v3/. Needs geopandas, scipy and Pillow (not in requirements.txt).

Lake: the terrain model is flat at about 641 m where the lake was when it was surveyed, so the shoreline below that
level is unknown and is never drawn. Above it, a cell is under water at level L when it is joined to the lake by
cells no higher than L; the dam is a wall, and the water stays inside the catchment.

usage: python -m koyna_model.export_web_scene      (run from models/)
"""
from __future__ import annotations

import gzip
import heapq
import json
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely
from PIL import Image
from pyproj import Transformer
from scipy.ndimage import binary_dilation, gaussian_filter, map_coordinates

from .delineate import CELL, DAM_AXIS, LAKE_BASE, MESH, UTM

FLOOD_STEP = 0.1  # m per grey value in flood.png; 255 = not under water below 666 m
HAND_STEP = 0.05  # m per grey value in hand.png; 255 = more than 12.7 m above the stream
STAGES = [0.5, 1, 1.5, 2, 3, 4, 5, 6, 7, 8, 9, 10]
DAM_PATCH = 2400.0  # half side of the fine terrain around the dam, m
LEVELS = [641.05, 642, 643, 644, 645, 646, 647, 648, 649, 650, 651, 652, 653, 654, 655, 656, 657, 657.9, 658, 659, 659.43, 660, 661, 661.337]


def flood_level(dem: np.ndarray, inside: np.ndarray, wall: np.ndarray) -> np.ndarray:
    """Lowest lake level at which each cell is under water (inf if never): a minimax flood fill from the flat lake."""
    out = np.full(dem.shape, np.inf)
    ok = inside & ~wall
    heap: list[tuple[float, int, int]] = []
    for r, c in zip(*np.nonzero(ok & (np.abs(dem - LAKE_BASE) < 0.6))):
        out[r, c] = LAKE_BASE
        heap.append((LAKE_BASE, int(r), int(c)))
    heapq.heapify(heap)
    h, w = dem.shape
    while heap:
        v, r, c = heapq.heappop(heap)
        if v > out[r, c]:
            continue
        for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            i, j = r + dr, c + dc
            if 0 <= i < h and 0 <= j < w and ok[i, j]:
                n = max(v, float(dem[i, j]))
                if n < out[i, j] and n < 670:
                    out[i, j] = n
                    heapq.heappush(heap, (n, i, j))
    return out


def pack(a: np.ndarray) -> bytes:
    """Row-wise differences of whole decimetres or metres as int16, gzip: about a third of the plain size."""
    d = np.diff(a.astype(np.int32), axis=1, prepend=0)
    return gzip.compress(d.astype("<i2").tobytes(), 9, mtime=0)


def main() -> None:
    root = Path(__file__).resolve().parents[2]
    gis = root / "data/gis/v3"
    out, shared, ref = root / "apps/web/public/scene", root / "apps/web/public/data", root / "data/reference"
    for p in (out, shared):
        p.mkdir(parents=True, exist_ok=True)
    names = json.loads((ref / "subbasin_names.json").read_text(encoding="utf8"))["names"]

    units = gpd.read_file(gis / "units.gpkg").sort_values("code").reset_index(drop=True)
    g = np.load(gis / "grids.npz")
    dem, ids, wall, hand, t, s, x0, y1 = g["dem"], g["ids"], g["wall"], g["hand"], g["t"], g["s"], float(g["x0"]), float(g["y1"])
    rows, cols = dem.shape
    step = CELL * MESH
    bx0, by0, bx1, by1 = units.total_bounds
    shape = shapely.coverage_simplify(units.geometry.to_numpy(), 60)
    a, b = (np.array(p) for p in DAM_AXIS)
    span = (t > 0) & (t < float(g["length"]))
    flood = flood_level(dem, ids > 0, wall)
    # the water reaches the upstream face; the terrain model has the crest smeared over these cells
    face = span & (s > -100) & (s < 40)
    flood[face] = LAKE_BASE
    dem[span & (s > -100) & (s < 0)] = LAKE_BASE

    low = np.where(hand / HAND_STEP < 255, hand / HAND_STEP, 255)
    Image.fromarray(np.round(low).astype("uint8")).save(out / "hand.png", optimize=True)
    # land a stream covers when it stands this much higher; the lake at full level is left out
    dry = ~(flood <= 659.43)
    km2 = lambda m: round(float(m.sum()) * CELL**2 / 1e6, 2)  # noqa: E731
    by_stage = {c: [km2((ids == i + 1) & dry & (hand <= h)) for h in STAGES] for i, c in enumerate(units.code)}
    total = [km2((ids > 0) & dry & (hand <= h)) for h in STAGES]
    meta = json.loads((gis / "meta.json").read_text(encoding="utf8"))
    (root / "apps/web/src/data/hand.json").write_text(json.dumps({"stages": STAGES, "total": total, "units": by_stage, "meta": meta}, separators=(",", ":")) + "\n", encoding="utf8")
    pd.DataFrame({"stage_m": STAGES, "catchment_km2": total, **{names[c]["name"]: v for c, v in by_stage.items()}}).to_csv(ref / "koyna_stream_flooding.csv", index=False, lineterminator="\n")

    # dry cells beside the water carry their height, so the shore is a smooth line and not a staircase
    wet = np.isfinite(flood)
    value = np.clip((np.where(wet, flood, np.maximum(dem, LAKE_BASE + 12)) - LAKE_BASE) / FLOOD_STEP, 0, 255)
    value[~binary_dilation(wet, iterations=3)] = 255
    soft = gaussian_filter(value, 0.8)
    soft[value < 1] = np.minimum(soft[value < 1], 1.4)
    grey = np.round(np.where(binary_dilation(wet, iterations=3), soft, 255)).astype("uint8")
    Image.fromarray(grey).save(out / "flood.png", optimize=True)
    Image.fromarray(ids * 12).save(out / "units.png", optimize=True)

    z = gaussian_filter(dem.astype(float), 0.7)
    gy, gx = np.gradient(z, CELL)
    slope, aspect = np.arctan(1.6 * np.hypot(gx, gy)), np.arctan2(-gx, gy)
    az, alt = np.radians(315), np.radians(42)
    shade = np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect)
    Image.fromarray(np.clip(255 * (0.12 + 0.92 * shade), 0, 255).astype("uint8")).save(out / "shade.webp", quality=58, method=6)

    mesh = gaussian_filter(dem.astype(float), 1.1)[::MESH, ::MESH]
    (out / "terrain.bin").write_bytes(pack(np.round(mesh)))
    mid = (a + b) / 2
    pc, pr = int(round((mid[0] - DAM_PATCH - x0) / step)) * MESH, int(round((y1 - mid[1] - DAM_PATCH) / step)) * MESH
    n = int(2 * DAM_PATCH / step) * MESH + 1
    (out / "dam.bin").write_bytes(pack(np.round(dem[pr:pr + n, pc:pc + n] * 10)))

    def xy(c) -> list[int]:
        return [round(c[0] - x0), round(y1 - c[1])]

    def elev(c) -> float:
        return float(map_coordinates(dem, [[(y1 - c[1]) / CELL - 0.5], [(c[0] - x0) / CELL - 0.5]], order=1, mode="nearest")[0])

    streams = gpd.read_file(gis / "streams.gpkg")
    streams["length_km"] = (streams.length / 1000).round(2)
    below = gpd.read_file(gis / "below.gpkg").geometry.iloc[0].simplify(25)
    rivers = []
    for r in streams.sort_values("order").itertuples():
        for line in shapely.get_parts(r.geometry):
            line = line.simplify(25)
            if elev(line.coords[0]) < elev(line.coords[-1]):
                line = line.reverse()  # drawn downstream, so moving dashes show where the water goes
            rivers.append([int(r.order), [v for c in line.coords for v in xy(c)]])

    borders = [[v for c in line.coords for v in xy(c)] for line in shapely.get_parts(shapely.line_merge(shapely.union_all(shapely.boundary(shape))))]
    # web mercator (0 to 1 across the world) as a quadratic in km east and south of the corner, for laying tiles on the land
    ge, gs = (v.ravel() for v in np.meshgrid(np.linspace(0, cols * CELL / 1000, 25), np.linspace(0, rows * CELL / 1000, 25)))
    mx, my = Transformer.from_crs(UTM, 3857, always_xy=True).transform(x0 + ge * 1000, y1 - gs * 1000)
    world = 2 * np.pi * 6378137
    terms = np.stack([np.ones_like(ge), ge, gs, ge * gs, ge**2, gs**2], 1)
    merc = [np.linalg.lstsq(terms, v, rcond=None)[0] for v in (0.5 + mx / world, 0.5 - my / world)]
    print("tile fit error, m:", max(np.abs(terms @ m - v).max() for m, v in zip(merc, (0.5 + mx / world, 0.5 - my / world))) * world)
    centre = [shapely.maximum_inscribed_circle(g).coords[0] for g in shape]
    scene = {
        "widthM": (cols - 1) * CELL, "heightM": (rows - 1) * CELL, "cellM": CELL,
        "mesh": {"cols": mesh.shape[1], "rows": mesh.shape[0], "stepM": step, "perM": 1},
        "damPatch": {"cols": n, "rows": n, "stepM": CELL, "perM": 10, "at": [pc * CELL, pr * CELL]},
        "flood": {"baseM": LAKE_BASE, "stepM": FLOOD_STEP}, "idStep": 12,
        "catchment": [*xy((bx0, by1)), *xy((bx1, by0))],
        "units": [{"code": c, "at": xy(p)} for c, p in zip(units.code, centre)],
        "dam": {"a": xy(a), "b": xy(b)}, "rivers": rivers, "borders": borders, "below": [v for c in below.coords for v in xy(c)],
        "hand": {"stepM": HAND_STEP}, "mercator": [[float(v) for v in m] for m in merc],
    }
    (out / "scene.json").write_text(json.dumps(scene, separators=(",", ":")) + "\n", encoding="utf8")

    # tables and layers people can download
    table = pd.DataFrame({
        "code": units.code, "name": [names[c]["name"] for c in units.code], "drains_to": units.drains_to_code,
        "area_km2": units.area_km2, "elev_min_m": units.elev_min_m, "elev_mean_m": units.elev_mean_m, "elev_max_m": units.elev_max_m,
        "slope_mean_deg": units.slope_mean_deg, "curve_number": units.cn_area_weighted_land, "retention_mm": units.S_mm,
        "time_of_concentration_h": units.tc_kirpich_h, "under_lake_at_full_km2": units.submerged_frl_km2,
    })
    table.to_csv(ref / "koyna_subbasins.csv", index=False, lineterminator="\n")
    eac = pd.read_csv(ref / "koyna_eac.csv")
    spread = pd.DataFrame({"level_m": LEVELS})
    spread["terrain_model_km2"] = [round(float(((flood <= lv) & (ids > 0)).sum()) * CELL**2 / 1e6, 1) for lv in LEVELS]
    spread["official_table_km2"] = np.interp(LEVELS, eac.iloc[:, 0], eac.iloc[:, 2], right=np.nan).round(1)
    spread.to_csv(ref / "koyna_lake_spread.csv", index=False, lineterminator="\n")
    print(spread.to_string())
    gj = gpd.GeoDataFrame(table[["code", "name", "area_km2", "curve_number"]], geometry=shape, crs=UTM).to_crs(4326)
    gj.to_file(shared / "koyna-subbasins.geojson", COORDINATE_PRECISION=5)
    rv = streams[["order", "length_km", "geometry"]].copy()
    rv["geometry"] = rv.geometry.simplify(15)
    rv.to_crs(4326).to_file(shared / "koyna-rivers.geojson", COORDINATE_PRECISION=5)
    for p in (*out.iterdir(), *shared.iterdir()):
        print(p.name, p.stat().st_size // 1024, "KB")
    print(cols, rows, mesh.shape, n, dem.min(), dem.max())


if __name__ == "__main__":
    main()
