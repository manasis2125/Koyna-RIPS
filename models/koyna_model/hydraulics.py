"""Koyna reservoir hydraulics (hyd-1.0): spillway rating, dam-foot outlet capacity, powerhouse draw, level-pool routing.

Python port of packages/hydrology/src/{spillway,outlet,powerhouse,routing}.ts. The TypeScript is
authoritative; this port is held equal to it by data/reference/hydraulics_golden.json
(models/tests/test_hydraulics.py), so the arithmetic order and the bisection rule are copied on
purpose, not "improved". Every output here is DERIVED and design-based (the spillway rating has no
gate-opening records to validate against) -- never present it as measured.

Units: m, m3/s, MCM, km2, mm. Out-of-range or non-finite input raises ValueError (never clamped);
the TypeScript raises RangeError/TypeError for the same cases.
"""
from __future__ import annotations

import json
import math
from bisect import bisect_right
from pathlib import Path
from typing import Any, Sequence

import pandas as pd

HYDRAULICS_METHOD_VERSION = "hyd-1.0"
CLOSURE_TOL_MCM = 1e-6
BISECT_TOL_MCM = 1e-10

_SPILLWAY_KEYS = ("crestM", "gates", "gateWidthM", "gateHeightM", "designDischargeCumecs", "designHeadM", "gateCd", "topOfBundM")
_OUTLET_KEYS = ("inletM", "outletM", "diameterM", "lengthM", "manningN", "entranceK")


def _section(d: Any, name: str) -> dict:
    if not isinstance(d, dict):
        raise ValueError(f"hydraulics params: {name} must be an object")
    return d


def _num(o: dict, key: str, name: str) -> float:
    v = o.get(key)
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        raise ValueError(f"hydraulics params: {name}.{key} must be a finite number, got {v!r}")
    return v


def _str(o: dict, key: str, name: str) -> str:
    v = o.get(key)
    if not isinstance(v, str):
        raise ValueError(f"hydraulics params: {name}.{key} must be a string")
    return v


def _pos(o: dict, key: str, name: str) -> float:
    v = _num(o, key, name)
    if not v > 0:
        raise ValueError(f"hydraulics params: {name}.{key} must be > 0, got {v}")
    return v


def load_params(path: str | Path) -> dict:
    """Read and validate data/reference/koyna_hydraulics.json (same keys and checks as the TypeScript, camelCase)."""
    r = _section(json.loads(Path(path).read_text(encoding="utf-8")), "root")
    s, o, h = _section(r.get("spillway"), "spillway"), _section(r.get("outlet"), "outlet"), _section(r.get("powerhouse"), "powerhouse")
    c = _section(r.get("reservoirCurve"), "reservoirCurve")
    gates = _num(s, "gates", "spillway")
    if gates != int(gates) or gates <= 0:
        raise ValueError(f"hydraulics params: spillway.gates must be a positive integer, got {gates}")
    spillway = {"source": _str(s, "source", "spillway"), **{k: _num(s, k, "spillway") for k in _SPILLWAY_KEYS}}
    for k in ("gateWidthM", "gateHeightM", "designDischargeCumecs", "designHeadM", "gateCd"):
        _pos(s, k, "spillway")
    spillway["gates"] = int(gates)
    outlet = {"source": _str(o, "source", "outlet"), **{k: _num(o, k, "outlet") for k in _OUTLET_KEYS}}
    for k in ("diameterM", "lengthM", "manningN"):
        _pos(o, k, "outlet")
    if outlet["entranceK"] < 0:
        raise ValueError(f"hydraulics params: outlet.entranceK must be >= 0, got {outlet['entranceK']}")
    rc = {"source": _str(c, "source", "reservoirCurve"), "deadStorageBelowM": _num(c, "deadStorageBelowM", "reservoirCurve"),
          "extrapolatedAboveM": _num(c, "extrapolatedAboveM", "reservoirCurve")}
    top = spillway["topOfBundM"]
    if not spillway["crestM"] < top:
        raise ValueError(f"hydraulics params: spillway.crestM {spillway['crestM']} must be < spillway.topOfBundM {top}")
    if not outlet["inletM"] + outlet["diameterM"] < top:
        raise ValueError(f"hydraulics params: outlet.inletM + outlet.diameterM {outlet['inletM'] + outlet['diameterM']} must be < spillway.topOfBundM {top}")
    if not rc["deadStorageBelowM"] < rc["extrapolatedAboveM"]:
        raise ValueError(f"hydraulics params: reservoirCurve.deadStorageBelowM {rc['deadStorageBelowM']} must be < extrapolatedAboveM {rc['extrapolatedAboveM']}")
    return {
        "methodVersion": _str(r, "methodVersion", "root"),
        "g": _pos(r, "g", "root"),
        "spillway": spillway,
        "outlet": outlet,
        "powerhouse": {"source": _str(h, "source", "powerhouse"), "muPerMcm": _pos(h, "muPerMcm", "powerhouse")},
        "reservoirCurve": rc,
    }


def curve_segment(level_m: float, p: dict) -> str:
    """Which part of the reservoir curve a level falls on: estimated_dead_storage, fitted or extrapolated."""
    if level_m < p["reservoirCurve"]["deadStorageBelowM"]:
        return "estimated_dead_storage"
    if level_m > p["reservoirCurve"]["extrapolatedAboveM"]:
        return "extrapolated"
    return "fitted"


def free_flow_coefficient(p: dict) -> float:
    """Weir coefficient C in Q = C*b*H^1.5 so that all gates give the design discharge at the design head."""
    s = p["spillway"]
    return s["designDischargeCumecs"] / (s["gates"] * s["gateWidthM"] * s["designHeadM"] ** 1.5)


def spillway_discharge(level_m: float, openings_m: Sequence[float], p: dict) -> dict:
    """Radial-gate discharge at a level. Per gate: free flow if open to/above the surface, else min(free, orifice).

    Q is continuous and non-decreasing in level for a fixed opening, and continuous in opening for heads
    below about 10.5 m. Above that, "opening = gate height means fully raised = free flow" is a stated
    convention with an upward step at a = 9 m (about 2.7 % per gate at MWL 661.337 m, about 18 % at
    664.4 m). Unvalidated (no gate records). Result carries label "derived" and validated False.
    """
    s = p["spillway"]
    if not math.isfinite(level_m):
        raise ValueError(f"spillway: level {level_m} is not finite")
    if level_m > s["topOfBundM"]:
        raise ValueError(f"spillway: level {level_m} m above top of bund {s['topOfBundM']} m")
    if len(openings_m) != s["gates"]:
        raise ValueError(f"spillway: expected {s['gates']} gate openings, got {len(openings_m)}")
    for a in openings_m:
        if not math.isfinite(a) or a < 0 or a > s["gateHeightM"]:
            raise ValueError(f"spillway: opening {a} m outside 0-{s['gateHeightM']} m")
    c = free_flow_coefficient(p)
    b = s["gateWidthM"]
    head = level_m - s["crestM"]
    per_gate = []
    for opening in openings_m:
        if head <= 0:
            per_gate.append({"opening": opening, "regime": "closed" if opening == 0 else "free", "discharge_cumecs": 0.0})
            continue
        if opening == 0:
            per_gate.append({"opening": opening, "regime": "closed", "discharge_cumecs": 0.0})
            continue
        free = c * b * head ** 1.5
        if opening >= s["gateHeightM"] or opening >= head:
            per_gate.append({"opening": opening, "regime": "free", "discharge_cumecs": free})
            continue
        orifice = s["gateCd"] * b * opening * math.sqrt(2 * p["g"] * (head - opening / 2))
        if orifice < free:
            per_gate.append({"opening": opening, "regime": "orifice", "discharge_cumecs": orifice})
        else:
            per_gate.append({"opening": opening, "regime": "free", "discharge_cumecs": free})
    total = 0.0
    for g in per_gate:  # same left-to-right order as the TypeScript reduce
        total += g["discharge_cumecs"]
    return {"discharge_cumecs": total, "per_gate": per_gate, "method_version": HYDRAULICS_METHOD_VERSION, "label": "derived", "validated": False}


def outlet_capacity(level_m: float, p: dict) -> float:
    """Pressurised capacity (m3/s) of the dam-foot conduit: an upper bound, not the actual release.

    Label is "derived" (returns a float; the golden test wraps it with the label).
    """
    o = p["outlet"]
    lo = o["inletM"] + o["diameterM"]
    hi = p["spillway"]["topOfBundM"]
    if not math.isfinite(level_m) or level_m < lo or level_m > hi:
        raise ValueError(f"outlet: level {level_m} m outside {lo}-{hi} m")
    d = o["diameterM"]
    area = math.pi * d * d / 4
    r = d / 4
    f = 8 * p["g"] * o["manningN"] * o["manningN"] / r ** (1 / 3)
    z = o["outletM"] + d / 2
    return area * math.sqrt(2 * p["g"] * (level_m - z) / (o["entranceK"] + f * o["lengthM"] / d + 1))


def powerhouse_draw(mu_prev: float, mu_now: float, p: dict) -> float:
    """Powerhouse water draw (MCM) = delta cumulative MU / MU per MCM. A decreasing counter is an error.

    Label is "derived" (returns a float; the golden test wraps it with the label).
    """
    if not math.isfinite(mu_prev) or not math.isfinite(mu_now):
        raise ValueError(f"powerhouse: cumulative MU must be finite, got {mu_prev} and {mu_now}")
    if mu_now < mu_prev:
        raise ValueError(f"powerhouse: cumulative MU decreased from {mu_prev} to {mu_now} (counter reset or data error)")
    return (mu_now - mu_prev) / p["powerhouse"]["muPerMcm"]


class _Curve:
    """Linear interpolation over (elevation, capacity, area) rows, mirroring EacCurve; raises outside the range.

    Plain lists and the TypeScript's bracket search/formula are used (not numpy.interp, which clamps)
    so results are bit-identical to the TypeScript.
    """

    def __init__(self, df: pd.DataFrame):
        cols = df.iloc[:, :3]
        self.elev = [float(v) for v in cols.iloc[:, 0]]
        self.cap = [float(v) for v in cols.iloc[:, 1]]
        self.area = [float(v) for v in cols.iloc[:, 2]]
        if len(self.elev) < 2:
            raise ValueError("EAC curve needs at least 2 rows")
        if not all(math.isfinite(v) for col in (self.elev, self.cap, self.area) for v in col):
            raise ValueError("curve: non-finite value in elevation/capacity/area")
        for i in range(1, len(self.elev)):
            if not self.elev[i] > self.elev[i - 1]:
                raise ValueError(f"curve: elevation not increasing at row {i + 1} ({self.elev[i]} m)")
            if not self.cap[i] > self.cap[i - 1]:
                raise ValueError(f"curve: capacity not increasing at {self.elev[i]} m")
            if not self.area[i] > 0:
                raise ValueError(f"curve: non-positive area at {self.elev[i]} m")

    def _interp(self, x: float, xs: list[float], ys: list[float], name: str) -> float:
        if not (xs[0] <= x <= xs[-1]):
            raise ValueError(f"curve: {name} {x} outside curve range {xs[0]}-{xs[-1]}")
        a = min(max(bisect_right(xs, x) - 1, 0), len(xs) - 2)
        b = a + 1
        t = (x - xs[a]) / (xs[b] - xs[a])
        return ys[a] + t * (ys[b] - ys[a])

    def capacity_at(self, elevation: float) -> float:
        return self._interp(elevation, self.elev, self.cap, "elevation")

    def area_at(self, elevation: float) -> float:
        return self._interp(elevation, self.elev, self.area, "elevation")

    def elevation_at(self, capacity: float) -> float:
        return self._interp(capacity, self.cap, self.elev, "capacity")


def route_level_pool(start_level_m: float, steps: Sequence[dict], dt_hours: float, curve: pd.DataFrame, p: dict) -> list[dict]:
    """Implicit level-pool routing by bisection on the end-of-step storage; mass must close or it raises.

    Each step dict: inflow_cumecs (m3/s, may be negative: back-calculated inflow is flagged elsewhere),
    gate_openings_m (6 values), fixed_release_cumecs (m3/s, >= 0; lumps outlet + powerhouse releases,
    spec 5.4 lists them separately, separate reporting is deferred to the forecast pipeline),
    evaporation_mm (evaporation DEPTH over the step in mm, not per day; >= 0).
    Returns one dict per step: level_m, storage_mcm, area_km2, spill_cumecs, fixed_release_cumecs,
    evaporation_mcm, closure_mcm, curve_segment (estimated_dead_storage | fitted | extrapolated).
    Results are DERIVED and unvalidated. The bisection rule is fixed (same as the TypeScript) so both agree.
    """
    if not math.isfinite(dt_hours) or dt_hours <= 0:
        raise ValueError(f"routing: dtHours {dt_hours} must be finite and > 0")
    if len(steps) == 0:
        raise ValueError("routing: no steps")
    cv = _Curve(curve)
    min_e, max_e = cv.elev[0], cv.elev[-1]
    if not math.isfinite(start_level_m) or start_level_m < min_e or start_level_m > max_e:
        raise ValueError(f"routing: start level {start_level_m} m outside curve {min_e}-{max_e} m")
    dt_s = dt_hours * 3600
    lo_s, hi_s = cv.cap[0], cv.cap[-1]
    out: list[dict] = []
    s0 = cv.capacity_at(start_level_m)

    for i, st in enumerate(steps):
        for k, key in (("inflowCumecs", "inflow_cumecs"), ("fixedReleaseCumecs", "fixed_release_cumecs"), ("evaporationMm", "evaporation_mm")):
            if not math.isfinite(st[key]):
                raise ValueError(f"routing step {i}: {k} {st[key]} is not finite")
        if st["fixed_release_cumecs"] < 0:
            raise ValueError(f"routing step {i}: fixedReleaseCumecs {st['fixed_release_cumecs']} must be >= 0")
        if st["evaporation_mm"] < 0:
            raise ValueError(f"routing step {i}: evaporationMm {st['evaporation_mm']} must be >= 0")
        if any(not math.isfinite(a) for a in st["gate_openings_m"]):
            raise ValueError(f"routing step {i}: gate opening not finite")

        def spill_at(s: float, i=i, st=st) -> tuple[float, float]:
            h = cv.elevation_at(s)
            try:
                return spillway_discharge(h, st["gate_openings_m"], p)["discharge_cumecs"], h
            except ValueError as e:
                raise ValueError(f"routing step {i}: {e}") from e

        def residual(s: float, st=st, s0=s0, spill_at=spill_at) -> float:
            q, h = spill_at(s)
            return s - s0 - ((st["inflow_cumecs"] - q - st["fixed_release_cumecs"]) * dt_s) / 1e6 + st["evaporation_mm"] * 1e-3 * cv.area_at(h)

        if residual(hi_s) < 0:
            raise ValueError(f"routing step {i}: level would exceed curve top {max_e} m")
        if residual(lo_s) > 0:
            raise ValueError(f"routing step {i}: storage would fall below curve bottom {min_e} m")
        lo, hi = lo_s, hi_s
        while True:
            mid = (lo + hi) / 2
            if residual(mid) > 0:
                hi = mid
            else:
                lo = mid
            if not (hi - lo >= BISECT_TOL_MCM):
                break
        s1 = (lo + hi) / 2

        spill, level = spill_at(s1)
        area = cv.area_at(level)
        evap_mcm = st["evaporation_mm"] * 1e-3 * area
        closure = s1 - s0 - ((st["inflow_cumecs"] - spill - st["fixed_release_cumecs"]) * dt_s) / 1e6 + evap_mcm
        if not abs(closure) < CLOSURE_TOL_MCM:
            raise ValueError(f"routing step {i}: mass balance did not close ({closure} MCM)")
        out.append({"level_m": level, "storage_mcm": s1, "area_km2": area, "spill_cumecs": spill,
                    "fixed_release_cumecs": st["fixed_release_cumecs"], "evaporation_mcm": evap_mcm, "closure_mcm": closure, "curve_segment": curve_segment(level, p)})
        s0 = s1
    return out
