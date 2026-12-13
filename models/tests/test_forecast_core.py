"""Forecast core (pure): GR4J lead run, inflow band, two routed scenarios.
Run: python models/tests/test_forecast_core.py   (reads only data/reference, no local data)"""
import copy
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from koyna_model.forecast_core import (  # noqa: E402
    AREA_KM2, FRL_M, MONSOON, advance, forecast_inflow, inflow_band, route_scenarios, state_from_json, state_to_json,
)
from koyna_model.forecast_refs import load_forecast_refs  # noqa: E402
from koyna_model.gr4j import GR4J  # noqa: E402
from koyna_model.hydraulics import _Curve, load_params  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
REFS = load_forecast_refs(REPO)
CURVE = pd.read_csv(REPO / "data/reference/koyna_reservoir_curve.csv")
HYD = load_params(REPO / "data/reference/koyna_hydraulics.json")
MODEL = "ecmwf_ifs025"


def _warm_state():
    """A realistic monsoon state: 60 days of m-scaled rain on a fresh store."""
    g = GR4J(REFS.x1, 0.0, REFS.x3, REFS.x4)
    rng = np.random.default_rng(7)
    P = list(REFS.m * rng.gamma(0.8, 25.0, 60))
    return advance(REFS, g.initial_state(), P, [3.0] * 60)


def test_constants_match_calibration():
    from koyna_model import calibrate
    assert AREA_KM2 == calibrate.AREA_KM2 and tuple(MONSOON) == tuple(calibrate.MONSOON)
    assert FRL_M == 659.43


def test_state_roundtrip():
    s = _warm_state()
    d = state_to_json(s)
    import json
    d2 = json.loads(json.dumps(d))  # survives a real JSON trip
    r = state_from_json(d2)
    assert r.S == s.S and r.R == s.R
    assert isinstance(r.buf1, np.ndarray) and isinstance(r.buf2, np.ndarray)
    assert r.buf1.tolist() == s.buf1.tolist() and r.buf2.tolist() == s.buf2.tolist()
    assert state_to_json(r) == d


def test_advance_does_not_mutate_and_matches_steps():
    g = GR4J(REFS.x1, 0.0, REFS.x3, REFS.x4)
    s0 = g.initial_state()
    before = state_to_json(s0)
    P, E = [10.0, 0.0, 55.0], [4.0, 4.0, 2.0]
    s1 = advance(REFS, s0, P, E)
    assert state_to_json(s0) == before
    m = copy.deepcopy(s0)
    for p, e in zip(P, E):
        g.step(m, p, e)  # P is already m-scaled: advance must NOT multiply by m again
    assert state_to_json(m) == state_to_json(s1)
    try:
        advance(REFS, s0, [1.0, float("nan")], [1.0, 1.0])
    except ValueError:
        pass
    else:
        raise AssertionError("NaN warm-up rain must raise, never be filled")


def test_inflow_matches_manual_steps():
    s = _warm_state()
    before = state_to_json(s)
    rain, et, a = [12.0, 40.0, 0.0, 85.0], [3.0, 2.5, 4.0, 2.0], 95.0
    got = forecast_inflow(REFS, s, rain, et, a, MODEL)
    assert state_to_json(s) == before  # caller's state untouched
    g = GR4J(REFS.x1, 0.0, REFS.x3, REFS.x4)
    m = copy.deepcopy(s)
    for k in range(4):
        p = REFS.factors[MODEL][k] * rain[k]  # factor only, never also m
        q = g.step(m, p, et[k])["Q"]
        want = (q * (895.25 - a) + p * a) * 1e3 / 86400
        assert abs(got[k] - want) < 1e-9, (k, got[k], want)


def test_nan_rain_stops_the_chain():
    s = _warm_state()
    got = forecast_inflow(REFS, s, [5.0, float("nan"), 20.0, 30.0], [3.0] * 4, 95.0, MODEL)
    assert got[0] is not None and math.isfinite(got[0])
    assert got[1:] == [None, None, None]
    got = forecast_inflow(REFS, s, [None, 1.0, 1.0, 1.0], [3.0] * 4, 95.0, MODEL)
    assert got == [None, None, None, None]


def test_band_ordering_and_inversion():
    inflow = [1000.0, 500.0, None, -20.0]
    b = inflow_band(inflow, REFS, 8)
    assert set(b) == {10, 90}
    for k in range(2):
        r10, r90 = REFS.band[k]
        assert abs(b[10][k] - inflow[k] / r90) < 1e-9  # low truth = forecast / high ratio
        assert abs(b[90][k] - inflow[k] / r10) < 1e-9
        assert b[10][k] <= inflow[k] <= b[90][k]
    assert b[10][2] is None and b[90][2] is None
    assert b[10][3] is None and b[90][3] is None  # negative inflow gives no band


def test_band_none_outside_monsoon():
    for month in (1, 2, 3, 4, 5, 11, 12):
        assert inflow_band([100.0] * 4, REFS, month) is None
    for month in (6, 7, 8, 9, 10):
        assert inflow_band([100.0] * 4, REFS, month) is not None


def test_band_months_per_lead():
    # each lead's own CWC-day month decides its band: 31 Oct, 1-3 Nov -> lead 0 only; all November -> None
    b = inflow_band([100.0] * 4, REFS, [10, 11, 11, 11])
    assert b[10][0] is not None and b[90][0] is not None
    assert b[10][1:] == [None] * 3 and b[90][1:] == [None] * 3
    assert inflow_band([100.0] * 4, REFS, [11, 11, 11, 11]) is None
    b = inflow_band([100.0] * 4, REFS, [5, 6, 6, 6])
    assert b[10][0] is None and all(v is not None for v in b[10][1:])
    try:
        inflow_band([100.0] * 4, REFS, [6, 6])
        raise AssertionError("month list must match the leads")
    except ValueError:
        pass


def test_no_spill_ge_current():
    for inflow in ([800.0, 1200.0, 2500.0, 900.0], [50.0, 20.0, 10.0, 5.0], [-30.0, 40.0, -10.0, 200.0]):
        r = route_scenarios(640.0, inflow, 150.0, CURVE, HYD)
        assert set(r) == {"current_release", "no_spill"}
        for c, n in zip(r["current_release"], r["no_spill"]):
            assert n["level_m"] >= c["level_m"], (inflow, c, n)
            assert set(c) == {"level_m", "storage_mcm", "flags"}


def test_mass_closes():
    cv = _Curve(CURVE)
    inflow, release, start = [800.0, -40.0, 2500.0, 300.0], 210.0, 645.0
    r = route_scenarios(start, inflow, release, CURVE, HYD)
    for key, q_out in (("current_release", release), ("no_spill", 0.0)):
        s_prev = cv.capacity_at(start)
        for i, step in zip(inflow, r[key]):
            closure = step["storage_mcm"] - s_prev - (i - q_out) * 86400 / 1e6  # gates shut, no evaporation
            assert abs(closure) < 1e-6, (key, closure)
            s_prev = step["storage_mcm"]


def test_above_frl_flagged_not_capped():
    r = route_scenarios(659.0, [1000.0] * 4, 0.0, CURVE, HYD)
    lv = [s["level_m"] for s in r["no_spill"]]
    assert lv[-1] > FRL_M
    for s in r["no_spill"]:
        assert ("above_frl" in s["flags"]) == (s["level_m"] > FRL_M)
    assert lv == sorted(lv)  # keeps rising; never clipped at FRL


def test_missing_fol_routes_no_spill_only():
    r = route_scenarios(640.0, [500.0] * 4, None, CURVE, HYD)
    assert set(r) == {"no_spill"}
    assert all(s is not None for s in r["no_spill"])


def test_none_inflow_stops_routing():
    r = route_scenarios(640.0, [500.0, None, 500.0, 500.0], 100.0, CURVE, HYD)
    for key in r:
        assert r[key][0] is not None and r[key][1:] == [None, None, None]
    r = route_scenarios(640.0, [None] * 4, 100.0, CURVE, HYD)
    assert r == {"current_release": [None] * 4, "no_spill": [None] * 4}


def test_off_curve_marks_rest_not_fail():
    # 664.3 m with a huge inflow leaves the curve (top 664.45 m) on day 1
    r = route_scenarios(664.3, [200.0, 20000.0, 500.0, 500.0], 0.0, CURVE, HYD)
    ns = r["no_spill"]
    assert ns[0]["level_m"] is not None and "above_frl" in ns[0]["flags"]
    for s in ns[1:]:
        assert s == {"level_m": None, "storage_mcm": None, "flags": ["off_curve"]}


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
