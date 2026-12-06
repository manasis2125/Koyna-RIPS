"""Python hydraulics port must equal the authoritative TypeScript. Run: python models/tests/test_hydraulics.py

Cases in data/reference/hydraulics_golden.json are synthetic and carry the TypeScript output
(regenerate with `npm run golden:hydraulics -w @koyna/scripts`).
"""
import json
import math
import re
import sys
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from koyna_model.hydraulics import (  # noqa: E402
    curve_segment, load_params, outlet_capacity, powerhouse_draw, route_level_pool, spillway_discharge,
)

REF = Path(__file__).resolve().parents[2] / "data" / "reference"
P = load_params(REF / "koyna_hydraulics.json")
CURVE = pd.read_csv(REF / "koyna_reservoir_curve.csv")
GOLDEN = json.loads((REF / "hydraulics_golden.json").read_text())

REL, ABS = 1e-9, 1e-9


def _close(a: float, b: float) -> bool:
    return math.isclose(a, b, rel_tol=REL, abs_tol=ABS)


def _expect(py, ts, where: str) -> None:
    if isinstance(ts, dict):
        assert set(ts) == set(py), f"{where}: keys {sorted(py)} != {sorted(ts)}"
        for k in ts:
            _expect(py[k], ts[k], f"{where}.{k}")
    elif isinstance(ts, list):
        assert len(py) == len(ts), f"{where}: length {len(py)} != {len(ts)}"
        for i, (a, b) in enumerate(zip(py, ts)):
            _expect(a, b, f"{where}[{i}]")
    elif isinstance(ts, bool):
        assert py is ts, f"{where}: {py!r} != {ts!r}"
    elif isinstance(ts, str):
        assert py == ts, f"{where}: {py!r} != {ts!r}"
    else:
        assert _close(py, ts), f"{where}: {py!r} != {ts!r}"


def _camelize(x):
    """Python outputs are snake_case; the TypeScript fixture is camelCase."""
    if isinstance(x, dict):
        return {re.sub(r"_([a-z0-9])", lambda m: m.group(1).upper(), k): _camelize(v) for k, v in x.items()}
    if isinstance(x, list):
        return [_camelize(v) for v in x]
    return x


def _run(case: dict):
    i, k = case["input"], case["kind"]
    if k == "spillway":
        return _camelize(spillway_discharge(i["levelM"], i["openingsM"], P))
    if k == "outlet":
        return {"dischargeCumecs": outlet_capacity(i["levelM"], P), "methodVersion": P["methodVersion"], "label": "derived"}
    if k == "powerhouse":
        return {"drawMcm": powerhouse_draw(i["muPrev"], i["muNow"], P), "methodVersion": P["methodVersion"], "label": "derived"}
    steps = [{"inflow_cumecs": s["inflowCumecs"], "gate_openings_m": s["gateOpeningsM"],
              "fixed_release_cumecs": s["fixedReleaseCumecs"], "evaporation_mm": s["evaporationMm"]} for s in i["steps"]]
    res = route_level_pool(i["startLevelM"], steps, i["dtHours"], CURVE, P)
    return {"steps": [_camelize(r) for r in res], "methodVersion": P["methodVersion"], "label": "derived", "validated": False}


def test_golden_has_50_cases():
    assert len(GOLDEN["cases"]) == 50


def test_matches_golden():
    for n, case in enumerate(GOLDEN["cases"]):
        _expect(_run(case), case["output"], f"case {n} ({case['kind']})")


def _raises(fn, *a):
    try:
        fn(*a)
    except ValueError:
        return True
    return False


def test_rejects_out_of_range():
    assert _raises(spillway_discharge, 664.5, [0] * 6, P)
    assert _raises(outlet_capacity, 608.0, P)
    assert _raises(powerhouse_draw, 10.0, 9.0, P)
    step = {"inflow_cumecs": float("nan"), "gate_openings_m": [0] * 6, "fixed_release_cumecs": 0.0, "evaporation_mm": 0.0}
    assert _raises(route_level_pool, 640.0, [step], 24.0, CURVE, P)
    assert _raises(route_level_pool, 700.0, [{**step, "inflow_cumecs": 1.0}], 24.0, CURVE, P)


def _step(**kw):
    return {"inflow_cumecs": 0.0, "gate_openings_m": [0] * 6, "fixed_release_cumecs": 0.0, "evaporation_mm": 0.0, **kw}


def _raises_msg(fn, pattern, *a):
    try:
        fn(*a)
    except ValueError as e:
        return re.search(pattern, str(e)) is not None
    return False


def test_spillway_step_convention_and_labels():
    q = lambda lvl, a: spillway_discharge(lvl, [a, 0, 0, 0, 0, 0], P)["discharge_cumecs"]
    assert q(664.4, 9.0) > q(664.4, 8.999)
    assert abs(q(659.0, 9.0) - q(659.0, 8.999)) / q(659.0, 9.0) < 1e-6
    r = spillway_discharge(657.9, [4] * 6, P)
    assert r["label"] == "derived" and r["validated"] is False


def test_curve_segment_and_routing_flags():
    assert curve_segment(640, P) == "fitted"
    assert curve_segment(609.6, P) == "fitted" and curve_segment(659.4, P) == "fitted"
    assert curve_segment(609.5999, P) == "estimated_dead_storage"
    assert curve_segment(659.4001, P) == "extrapolated"
    r = route_level_pool(659.3, [_step(inflow_cumecs=3000.0)], 24.0, CURVE, P)
    assert r[0]["level_m"] > 659.4 and r[0]["curve_segment"] == "extrapolated"
    assert route_level_pool(609.0, [_step()], 1.0, CURVE, P)[0]["curve_segment"] == "estimated_dead_storage"


def test_routing_rejects_negative_release_and_evaporation():
    steps = lambda **kw: [_step(), _step(), _step(**kw)]
    assert _raises_msg(route_level_pool, r"step 2.*fixedReleaseCumecs", 640.0, steps(fixed_release_cumecs=-1.0), 1.0, CURVE, P)
    assert _raises_msg(route_level_pool, r"step 2.*evaporationMm", 640.0, steps(evaporation_mm=-0.1), 1.0, CURVE, P)
    route_level_pool(640.0, steps(inflow_cumecs=-5.0), 1.0, CURVE, P)  # negative inflow allowed


def test_load_params_rejects_invalid(tmp_path=None):
    import tempfile
    raw = json.loads((REF / "koyna_hydraulics.json").read_text())

    def bad(mut, pattern):
        d = json.loads(json.dumps(raw))
        mut(d)
        with tempfile.TemporaryDirectory() as t:
            f = Path(t) / "p.json"
            f.write_text(json.dumps(d))
            return _raises_msg(load_params, pattern, f)

    assert bad(lambda d: d["spillway"].update(gates=0), r"spillway\.gates.*0")
    assert bad(lambda d: d["spillway"].update(gates=2.5), r"spillway\.gates.*2\.5")
    assert bad(lambda d: d["powerhouse"].update(muPerMcm=0), r"muPerMcm.*0")
    assert bad(lambda d: d["spillway"].update(designHeadM=-1), r"designHeadM.*-1")
    assert bad(lambda d: d["spillway"].update(crestM=665), r"crestM.*topOfBundM")
    assert bad(lambda d: d["outlet"].update(inletM=660), r"inletM.*topOfBundM")
    assert bad(lambda d: d["reservoirCurve"].update(deadStorageBelowM=700), r"deadStorageBelowM")
    assert bad(lambda d: d["outlet"].update(entranceK=-0.1), r"entranceK")
    assert not bad(lambda d: d["outlet"].update(entranceK=0), r".")


def test_curve_validation():
    df = CURVE.copy()
    df.iloc[5, 1] = df.iloc[4, 1]  # non-increasing capacity
    assert _raises_msg(route_level_pool, r"capacity", 640.0, [_step()], 1.0, df, P)
    df = CURVE.copy()
    df.iloc[5, 0] = float("nan")
    assert _raises_msg(route_level_pool, r"finite|numeric|NaN|nan", 640.0, [_step()], 1.0, df, P)
    df = CURVE.copy()
    df.iloc[5, 0] = df.iloc[4, 0]
    assert _raises_msg(route_level_pool, r"elevation", 640.0, [_step()], 1.0, df, P)


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
