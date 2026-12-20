"""Loader for the committed forecast inputs in data/reference/forecast (no git-ignored data needed)."""
from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

import pandas as pd


@dataclass
class ForecastRefs:
    x1: float
    x3: float
    x4: float
    m: float
    factors: dict[str, dict[int, float]]
    points: pd.DataFrame  # lat, lon, cw (cw sums to 1)
    band: dict[int, tuple[float, float]]  # lead -> (p10, p90) of forecast/derived inflow (0.25 deg rain; not used live)
    units: pd.DataFrame  # unit, lat, lon, weight: grid-point weights of the 19 sub-basins (sum to 1 per unit)
    lake_points: pd.DataFrame  # lat, lon, weight, elev_m: grid points over the lake surface (weights sum to 1)


def load_forecast_refs(root: Path) -> ForecastRefs:
    d = Path(root) / "data/reference/forecast"
    par = json.loads((d / "gr4j_lumped_ecmwf.json").read_text(encoding="utf-8"))
    fac = json.loads((d / "forecast_rain_factors.json").read_text(encoding="utf-8"))["factors"]
    band = json.loads((d / "inflow_band.json").read_text(encoding="utf-8"))["leads"]
    return ForecastRefs(
        x1=par["x1"], x3=par["x3"], x4=par["x4"], m=par["rain_multiplier"],
        factors={mod: {int(k): float(v) for k, v in f.items()} for mod, f in fac.items()},
        points=pd.read_csv(d / "catchment_points.csv"),
        band={int(k): (float(v[0]), float(v[1])) for k, v in band.items()},
        units=pd.read_csv(d / "unit_weights.csv"), lake_points=pd.read_csv(d / "lake_points.csv"))
