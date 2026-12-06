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
    load_params, outlet_capacity, powerhouse_draw, route_level_pool, spillway_discharge,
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
        return {"dischargeCumecs": outlet_capacity(i["levelM"], P), "methodVersion": P["methodVersion"]}
    if k == "powerhouse":
        return {"drawMcm": powerhouse_draw(i["muPrev"], i["muNow"], P), "methodVersion": P["methodVersion"]}
    steps = [{"inflow_cumecs": s["inflowCumecs"], "gate_openings_m": s["gateOpeningsM"],
              "fixed_release_cumecs": s["fixedReleaseCumecs"], "evaporation_mm": s["evaporationMm"]} for s in i["steps"]]
    res = route_level_pool(i["startLevelM"], steps, i["dtHours"], CURVE, P)
    return {"steps": [_camelize(r) for r in res], "methodVersion": P["methodVersion"]}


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


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
