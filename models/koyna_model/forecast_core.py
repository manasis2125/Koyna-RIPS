"""Forecast core (pure, no I/O): GR4J lead run, inflow band and the two routed release scenarios.

Every number this module produces is a FORECAST. It reads nothing from disk and writes nothing; the
pipeline passes in the refs (forecast_refs.py), the curve DataFrame and the hydraulic params.

Rain scaling, the one trap here:
  * warm-up (archive) rain is the calibration truth m·P_archive, so `advance` takes P ALREADY times m;
  * forecast rain uses factor[model][lead]·P_forecast only. The factors in forecast_rain_factors.json
    were fitted against the m-scaled truth (forecast_bias.py: `factors[name][k] if corr else m`), so
    multiplying by m as well would double-count the bias correction.

Inflow (m³/s), the same split as calibrate.py / forecast_bias.py:
    I = (Q_mm·(895.25 − A_lake) + P_mm·A_lake)·1e3/86400
"""
from __future__ import annotations

import copy
import math
import re
from typing import Sequence

import numpy as np
import pandas as pd

from .gr4j import GR4J, GR4JState
from .hydraulics import route_level_pool

# Copied, not imported, so the forecast job does not pull scipy in via calibrate.py; the test asserts they match.
AREA_KM2 = 895.25
MONSOON = (6, 7, 8, 9, 10)
FRL_M = 659.43
LEADS = 4
# Only these route_level_pool errors mean "the level left the curve / spillway range"; anything else
# (mass not closing, bad input) must still fail the run.
_OFF_CURVE_RE = re.compile(r"routing step (\d+): (level would exceed curve top|storage would fall below curve bottom|spillway: level .* above top of bund)")


def _model(refs) -> GR4J:
    return GR4J(refs.x1, 0.0, refs.x3, refs.x4)  # x2 = 0: no exchange evidenced (gr4j.py)


def _bad(v) -> bool:
    return v is None or not math.isfinite(float(v))


# ---------------------------------------------------------------- state
def state_to_json(s: GR4JState) -> dict:
    """JSON-safe state. Python floats repr round-trip exactly, so state_from_json(state_to_json(s)) == s."""
    return {"S": float(s.S), "R": float(s.R),
            "buf1": [float(v) for v in s.buf1], "buf2": [float(v) for v in s.buf2]}


def state_from_json(d: dict) -> GR4JState:
    return GR4JState(S=float(d["S"]), R=float(d["R"]),
                     buf1=np.array(d["buf1"], dtype=float), buf2=np.array(d["buf2"], dtype=float))


def advance(refs, state: GR4JState, P_mm: Sequence[float], E_mm: Sequence[float]) -> GR4JState:
    """Run GR4J over observed (archive) days and return the new state; the input state is not changed.

    P_mm must ALREADY be multiplied by refs.m (calibration truth). A missing day raises: the state cannot
    advance through a gap, and filling it would present invented rain as forcing.
    """
    if len(P_mm) != len(E_mm):
        raise ValueError(f"advance: {len(P_mm)} rain days but {len(E_mm)} ET days")
    g, st = _model(refs), copy.deepcopy(state)
    for i, (p, e) in enumerate(zip(P_mm, E_mm)):
        if _bad(p) or _bad(e):
            raise ValueError(f"advance: missing rain or ET on warm-up day {i}")
        g.step(st, float(p), float(e))
    return st


# ---------------------------------------------------------------- inflow
def forecast_inflow(refs, state: GR4JState, rain_by_lead: list[float], et_by_lead: list[float],
                    a_lake_km2: float, model: str) -> list[float | None]:
    """Forecast inflow (m³/s) per lead from the issue state; the input state is not changed.

    Rain is bias-corrected as factor[model][lead]·rain (no m, see module docstring). A missing rain or ET
    value makes that lead and every later lead None, because the state cannot advance past it.
    a_lake_km2 is held constant over the 4 leads (the lake area at the start level): the level moves
    little in 4 days and the lake is ~10–19 % of the catchment, so the error is second order.
    """
    g, st = _model(refs), copy.deepcopy(state)
    out: list[float | None] = []
    for k in range(len(rain_by_lead)):
        if (out and out[-1] is None) or _bad(rain_by_lead[k]) or _bad(et_by_lead[k]):
            out.append(None)
            continue
        p = refs.factors[model][k] * float(rain_by_lead[k])
        q = g.step(st, p, float(et_by_lead[k]))["Q"]
        out.append((q * (AREA_KM2 - a_lake_km2) + p * a_lake_km2) * 1e3 / 86400)
    return out


def inflow_band(inflow: list[float | None], refs, month: int | Sequence[int]) -> dict[int, list[float | None]] | None:
    """Empirical 10/90 band of the true (derived) inflow given the forecast, Jun–Oct only, else None.

    refs.band[lead] = (r10, r90) are quantiles of r = forecast/derived. Truth = forecast/r, which is
    decreasing in r, so the LOW truth (q10) is forecast/r90 and the HIGH truth (q90) is forecast/r10.
    A negative or missing forecast has no meaningful ratio band: None.

    `month` is one month for every lead, or one month per lead (the month of each lead's own CWC day): the band
    was fitted on monsoon days only, so a lead that falls in November has no band even if lead 0 is in October.
    A lead outside Jun–Oct gives None; if no lead is in Jun–Oct the whole band is None.
    """
    months = [month] * len(inflow) if isinstance(month, int) else list(month)
    if len(months) != len(inflow):
        raise ValueError("one month per lead")
    if not any(m in MONSOON for m in months):
        return None
    lo: list[float | None] = []
    hi: list[float | None] = []
    for k, v in enumerate(inflow):
        if months[k] not in MONSOON or _bad(v) or v < 0:
            lo.append(None); hi.append(None)
            continue
        r10, r90 = refs.band[k]
        a, b = v / r90, v / r10
        lo.append(min(a, b)); hi.append(max(a, b))
    return {10: lo, 90: hi}


# ---------------------------------------------------------------- routing
def _route_one(start_level_m: float, inflow: list[float | None], release: float, curve: pd.DataFrame, hyd: dict) -> list[dict | None]:
    """One scenario: gates shut, no evaporation, fixed release. Stops at the first None inflow.

    If the level would leave the curve (or the spillway's valid range), route_level_pool raises naming the
    step; that step and the rest are marked off_curve with no numbers, the earlier steps are kept.
    """
    n = len(inflow)
    k = next((i for i, v in enumerate(inflow) if _bad(v)), n)
    steps = [{"inflow_cumecs": float(v), "gate_openings_m": [0.0] * hyd["spillway"]["gates"],
              "fixed_release_cumecs": float(release), "evaporation_mm": 0.0} for v in inflow[:k]]
    routed: list[dict] = []
    off = k
    if steps:
        try:
            routed = route_level_pool(start_level_m, steps, 24, curve, hyd)
        except ValueError as e:
            m = _OFF_CURVE_RE.match(str(e))
            if m is None:
                raise  # bad start level or params: a real failure, not an off-curve forecast
            off = int(m.group(1))
            routed = route_level_pool(start_level_m, steps[:off], 24, curve, hyd) if off > 0 else []
    out: list[dict | None] = []
    for r in routed:
        flags = []
        if r["level_m"] > FRL_M:
            flags.append("above_frl")
        if r["curve_segment"] == "extrapolated":
            flags.append("curve_extrapolated")
        out.append({"level_m": r["level_m"], "storage_mcm": r["storage_mcm"], "flags": flags})
    out += [{"level_m": None, "storage_mcm": None, "flags": ["off_curve"]} for _ in range(off, k)]
    out += [None] * (n - k)
    return out


def route_scenarios(start_level_m: float, inflow: list[float | None], release_cumecs: float | None,
                    curve: pd.DataFrame, hyd: dict) -> dict[str, list[dict | None]]:
    """Level forecast for current_release (last FOL/FOU held) and no_spill (release 0), gates shut, evap 0.

    A missing release (no FOL or FOU) cannot be routed: only no_spill is returned. Levels above FRL are
    kept and flagged above_frl, never capped.
    """
    out = {}
    if not _bad(release_cumecs):
        if release_cumecs < 0:
            raise ValueError(f"route_scenarios: release {release_cumecs} m3/s must be >= 0")
        out["current_release"] = _route_one(start_level_m, inflow, float(release_cumecs), curve, hyd)
    out["no_spill"] = _route_one(start_level_m, inflow, 0.0, curve, hyd)
    return out
