"""Catchment above the dam crest line, its streams and HAND, from the Copernicus 30 m terrain model -> data/gis/v3/.

Why a third version: the v2 boundary crossed the lake just above the dam, so the valley that joins it from the right bank
beside the wall (about 6 km2) was left out. Here the outlet is the whole upstream face of the dam.

Steps: raise the dam as a wall, fill the terrain by priority flood from the upstream face and from the map edge, let every
cell drain to its steepest lower neighbour (across flats: back the way the flood came), and keep what reaches the face.
Streams start where 1 km2 drains. HAND is the height of a cell above the stream or lake cell it drains to.
The 18 divides between the sub-basins are those of v2; only the outer boundary moved.

Needs geopandas, rasterio, scipy and numba (not in requirements.txt). Reads KOYNA_DATA_DIR, writes inside this checkout.
usage: python -m koyna_model.delineate      (run from models/)
"""
from __future__ import annotations

import heapq
import json
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import rasterio
import shapely
from numba import njit
from rasterio.features import rasterize, shapes
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject
from scipy.ndimage import binary_dilation, distance_transform_edt, label

from .paths import data_root

UTM = 32643
CELL = 30.0
MESH = 4  # the website's terrain mesh step, in cells; the frame is a whole number of steps
PAD = {"w": 9000.0, "e": 9000.0, "s": 8000.0, "n": 2400.0}  # the terrain tile ends 3 km north of the catchment
LAKE_BASE = 641.0  # the lake in the terrain model
STREAM_KM2 = 1.0
WALL = 900.0
# Dam crest line: the long upstream edge of OpenStreetMap way 113579925 (ODbL).
DAM_AXIS = ((367065.0, 1924662.0), (367684.0, 1924310.0))
STEPS = np.array([(-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)])


@njit(cache=True)
def priority_flood(z, seed):
    """Filled heights, the cell each one was reached from, and the order in which cells were settled."""
    h, w = z.shape
    f, back, order = z.copy(), np.full(h * w, -1, np.int64), np.empty(h * w, np.int64)
    done = np.zeros(h * w, np.bool_)
    heap = [(0.0, 0, 0)]
    heap.pop()
    n = 0
    for r in range(h):
        for c in range(w):
            if seed[r, c] or r in (0, h - 1) or c in (0, w - 1):
                heapq.heappush(heap, (z[r, c], n, r * w + c))
                done[r * w + c] = True
                n += 1
    k = 0
    while heap:
        v, _, i = heapq.heappop(heap)
        order[k] = i
        k += 1
        r, c = i // w, i % w
        for s in range(8):
            a, b = r + STEPS[s, 0], c + STEPS[s, 1]
            j = a * w + b
            if 0 <= a < h and 0 <= b < w and not done[j]:
                done[j] = True
                back[j] = i
                f[a, b] = max(z[a, b], v)
                heapq.heappush(heap, (f[a, b], n, j))
                n += 1
    return f, back, order


@njit(cache=True)
def drain(f, back, order, seed, base, cell):
    """Downstream cell, share of cells above (count), and whether the water reaches the dam face."""
    h, w = f.shape
    down = back.copy()
    for r in range(1, h - 1):
        for c in range(1, w - 1):
            i = r * w + c
            if back[i] < 0:
                continue
            best = 0.0
            for s in range(8):
                a, b = r + STEPS[s, 0], c + STEPS[s, 1]
                g = (f[r, c] - f[a, b]) / (1.0 if s < 4 else np.sqrt(2.0))
                if g > best:
                    best, down[i] = g, a * w + b
    area, dam = np.ones(h * w, np.int64), np.zeros(h * w, np.bool_)
    for k in range(h * w - 1, -1, -1):
        i = order[k]
        if down[i] >= 0:
            area[down[i]] += area[i]
    for k in range(h * w):
        i = order[k]
        dam[i] = seed.flat[i] if down[i] < 0 else dam[down[i]]
    return down, area, dam


@njit(cache=True)
def above_drainage(f, down, order, channel):
    out, base, at = np.zeros(f.size), np.zeros(f.size), np.full(f.size, -1, np.int64)
    z = f.ravel()
    for k in range(f.size):
        i = order[k]
        base[i] = z[i] if channel[i] or down[i] < 0 else base[down[i]]
        at[i] = i if channel[i] or down[i] < 0 else at[down[i]]
        out[i] = z[i] - base[i]
    return out, at


def reaches(streams: np.ndarray, down: np.ndarray, area: np.ndarray, order: np.ndarray) -> list[tuple[int, float, list[int]]]:
    """(Strahler order, km2 at the lower end, cells downstream) between sources, junctions and the lake."""
    ups: dict[int, list[int]] = {}
    for i in np.nonzero(streams)[0]:
        if down[i] >= 0 and streams[down[i]]:
            ups.setdefault(int(down[i]), []).append(int(i))
    rank: dict[int, int] = {}
    for i in order[::-1]:
        if streams[i]:
            o = sorted((rank[u] for u in ups.get(int(i), [])), reverse=True)
            rank[int(i)] = 1 if not o else o[0] + (len(o) > 1 and o[1] == o[0])
    out = []
    for i in rank:
        if len(ups.get(i, [])) == 1:
            continue  # inside a reach
        cells, j = [i], int(down[i])
        while j in rank:
            cells.append(j)
            if len(ups[j]) > 1:
                break
            j = int(down[j])
        else:
            if j >= 0:
                cells.append(j)  # the first lake cell, so the line meets the shore
        if len(cells) > 1:
            out.append((rank[i], float(area[cells[-2]]) * CELL**2 / 1e6, cells))
    return out


def main() -> None:
    gis = data_root() / "gis"
    root = Path(__file__).resolve().parents[2]
    out = root / "data/gis/v3"
    out.mkdir(parents=True, exist_ok=True)
    old = gpd.read_file(gis / "cn/koyna_units_cn.geojson").to_crs(UTM).sort_values("code").reset_index(drop=True)
    bx0, by0, bx1, by1 = old.total_bounds
    step = CELL * MESH
    x0, y1 = np.floor((bx0 - PAD["w"]) / step) * step, np.ceil((by1 + PAD["n"]) / step) * step
    cols, rows = int(np.ceil((bx1 + PAD["e"] - x0) / step)) * MESH + 1, int(np.ceil((y1 - by0 + PAD["s"]) / step)) * MESH + 1
    tf = from_origin(x0, y1, CELL, CELL)
    dem = np.full((rows, cols), np.nan, np.float32)
    with rasterio.open(gis / "dem/Copernicus_DSM_COG_10_N17_00_E073_00_DEM.tif") as src:
        reproject(rasterio.band(src, 1), dem, dst_transform=tf, dst_crs=UTM, dst_nodata=np.nan, resampling=Resampling.bilinear)
    if np.isnan(dem).any():
        raise SystemExit("the terrain tile does not cover the frame")

    a, b = (np.array(p) for p in DAM_AXIS)
    along = (b - a) / np.hypot(*(b - a))
    wall = rasterize([shapely.LineString([a - along * 250, b + along * 250])], dem.shape, transform=tf, all_touched=True, dtype="uint8") == 1
    yy, xx = np.mgrid[0:rows, 0:cols]
    px, py = x0 + (xx + 0.5) * CELL, y1 - (yy + 0.5) * CELL
    t, s = (px - a[0]) * along[0] + (py - a[1]) * along[1], (px - a[0]) * along[1] - (py - a[1]) * along[0]
    face = (t > 0) & (t < np.hypot(*(b - a))) & (s > -100) & (s < 0) & ~wall
    z = dem.astype(np.float64)
    z[wall], z[face] = WALL, LAKE_BASE - 1
    f, back, order = priority_flood(z, face)
    down, area, dam = drain(f, back, order, face, LAKE_BASE, CELL)
    inside = dam.reshape(dem.shape)

    flat = inside & (np.abs(dem - LAKE_BASE) < 0.6)
    parts, _ = label(flat | face, np.ones((3, 3)))
    lake = parts == np.bincount(parts[flat]).argmax()
    stream = (area * CELL**2 / 1e6 >= STREAM_KM2) & ~lake.ravel() & ~wall.ravel()
    hand, at = above_drainage(f, down, order, stream | lake.ravel())
    # below the dam only the Koyna itself is followed, to the edge of the map
    foot = (t > 0) & (t < np.hypot(*(b - a))) & (s > 120) & (s < 400)
    stem, i = np.zeros(dem.size, bool), int(np.where(foot, dem, np.inf).argmin())
    while i >= 0:
        stem[i] = True
        i = int(down[i])
    side = (stream & ~stem)[at]  # a small stream beside the river keeps its own heights
    hand = np.where(inside.ravel() | (stem[at] & ~side), hand, np.inf).reshape(dem.shape)

    ids = rasterize([(g, i + 1) for i, g in enumerate(old.geometry)], dem.shape, transform=tf, dtype="uint8")
    was = ids > 0
    gained, count = label(inside & ~was)
    near = distance_transform_edt(~was, return_distances=False, return_indices=True)
    ids = np.where(inside, ids[tuple(near)], 0).astype("uint8")
    for k in range(1, count + 1):  # a whole valley goes to one sub-basin: the one it touches most
        m = gained == k
        if m.sum() * CELL**2 > 5e5:
            ring = ids[binary_dilation(m) & was & inside]
            ids[m] = np.bincount(ring[ring > 0]).argmax()
            print("gained", round(m.sum() * CELL**2 / 1e6, 2), "km2 ->", old.code[ids[m][0] - 1])

    geo: dict[int, list] = {}
    for g, v in shapes(ids, mask=ids > 0, transform=tf):
        geo.setdefault(int(v), []).append(shapely.geometry.shape(g))
    slope = np.degrees(np.arctan(np.hypot(*np.gradient(dem.astype(float), CELL))))
    with rasterio.open(gis / "cn/koyna_cn_eq_30m_utm43.tif") as src:
        cn = np.full(dem.shape, np.nan, np.float32)
        reproject(rasterio.band(src, 1), cn, dst_transform=tf, dst_crs=UTM, dst_nodata=np.nan, resampling=Resampling.nearest)
    before = rasterize([(g, i + 1) for i, g in enumerate(old.geometry)], dem.shape, transform=tf, dtype="uint8")
    new = old.copy()
    new["geometry"] = [shapely.union_all(geo[i + 1]) for i in range(len(old))]
    new["area_v2_km2"] = old.area_km2
    for i in range(len(old)):
        m, w = ids == i + 1, before == i + 1
        new.loc[i, "area_km2"] = round(float(m.sum()) * CELL**2 / 1e6, 2)
        new.loc[i, ["elev_min_m", "elev_mean_m", "elev_max_m"]] = [round(float(q)) for q in (dem[m].min(), dem[m].mean(), dem[m].max())]
        new.loc[i, "slope_mean_deg"] = round(float(old.slope_mean_deg[i] + slope[m].mean() - slope[w].mean()), 1)
        new.loc[i, "cn_area_weighted_land"] = round(float(old.cn_area_weighted_land[i] + np.nanmean(cn[m & ~lake]) - np.nanmean(cn[w & ~lake])), 1)
    new["S_mm"] = (25400 / new.cn_area_weighted_land - 254).round()
    # the whole sub-basin boundary check: water that leaves a sub-basin for one it should not drain to
    to = {c: d for c, d in zip(old.code, old.drains_to_code)}
    flatids, dn = ids.ravel(), np.where(down >= 0, down, 0)
    cross = (flatids > 0) & (flatids[dn] > 0) & (flatids[dn] != flatids) & ~lake.ravel()
    leak = pd.DataFrame({"a": flatids[cross], "b": flatids[dn][cross], "km2": area[cross] * CELL**2 / 1e6})
    leak = leak[[to[old.code[x - 1]] != old.code[y - 1] for x, y in zip(leak.a, leak.b)]]
    print("largest drainage across a divide, km2:", leak.sort_values("km2", ascending=False).head(6).to_string())

    new.to_file(out / "units.gpkg")
    rr = [r for r in reaches(stream, down, area, order) if inside.ravel()[r[2][0]]]
    line = lambda cells: shapely.LineString([(x0 + (c % cols + 0.5) * CELL, y1 - (c // cols + 0.5) * CELL) for c in cells])  # noqa: E731
    gpd.GeoDataFrame({"order": [r[0] for r in rr], "area_km2": [round(r[1], 2) for r in rr]}, geometry=[line(r[2]) for r in rr], crs=UTM).to_file(out / "streams.gpkg")
    cells = np.nonzero(stem)[0]
    cells = cells[np.argsort(-order.argsort()[cells])]
    gpd.GeoDataFrame({"name": ["Koyna below the dam"]}, geometry=[line(cells)], crs=UTM).to_file(out / "below.gpkg")
    np.savez_compressed(out / "grids.npz", dem=dem, ids=ids, lake=lake, wall=wall, hand=hand.astype(np.float32), x0=x0, y1=y1, t=t.astype(np.float32), s=s.astype(np.float32), length=np.hypot(*(b - a)))
    meta = {"catchment_km2": round(float(inside.sum()) * CELL**2 / 1e6, 2), "v2_km2": round(float(old.area_km2.sum()), 2), "official_km2": 891.78,
            "gained_km2": round(float((inside & ~was).sum()) * CELL**2 / 1e6, 2), "lost_km2": round(float((was & ~inside).sum()) * CELL**2 / 1e6, 2),
            "reaches": len(rr), "stream_km": round(sum(line(r[2]).length for r in rr) / 1000, 1), "max_order": max(r[0] for r in rr), "stream_from_km2": STREAM_KM2}
    (out / "meta.json").write_text(json.dumps(meta, indent=1) + "\n", encoding="utf8")
    print(meta)
    print(new[["code", "area_v2_km2", "area_km2", "elev_min_m", "elev_mean_m", "slope_mean_deg", "cn_area_weighted_land"]].to_string())


if __name__ == "__main__":
    main()
