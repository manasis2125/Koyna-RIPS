"""Ensemble range and lake evaporation. Offline. Run: python models/tests/test_forecast_ensemble.py"""
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from koyna_model import evaporation as ev  # noqa: E402
from koyna_model import forecast_ensemble as fe  # noqa: E402
from koyna_model.forecast_core import forecast_inflow, state_from_json  # noqa: E402
from koyna_model.forecast_refs import load_forecast_refs  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
REFS = load_forecast_refs(REPO)
CURVE = pd.read_csv(REPO / "data/reference/koyna_reservoir_curve.csv")
RUN = datetime(2026, 7, 15, tzinfo=timezone.utc)
NOW = RUN + timedelta(hours=12, minutes=30)
STATE = {"S": 400.0, "R": 12.0, "buf1": [1.0, 0.5], "buf2": [1.0, 0.5, 0.2, 0.1]}
MAIN = {"state": {"run": {"day": "2026-07-15", "state": STATE}}, "inputs": {"et0_mm": [3.0] * 4, "lake_area_km2": 90.0}}
HOURS = [(RUN - timedelta(days=1) + timedelta(hours=h)).strftime("%Y-%m-%dT%H:%M") for h in range(24 * 7)]


def api(run=RUN, members=51, broken=0):
    """Member i rains i mm per day everywhere; the first `broken` members lack one hour."""
    def get(url):
        if url.endswith("meta.json"):
            return {"last_run_initialisation_time": int(run.timestamp())}
        n = len(parse_qs(urlparse(url).query)["latitude"][0].split(","))
        h = {"time": HOURS}
        for i in range(members):
            v = [i / 24] * len(HOURS)
            if i < broken:
                v[40] = None
            h["precipitation" if i == 0 else f"precipitation_member{i:02d}"] = v
        return [{"hourly": h}] * n
    return get


class Store:
    def __init__(self, main=MAIN, status=None):
        self.main, self.status, self.written = main, status, None

    def run_status(self, *a):
        return self.status

    def ok_run(self, model, mru):
        assert model == "ecmwf_ifs" and mru == RUN
        return self.main

    def write_ok(self, run, rain, inflow, level, evap):
        self.written = (run, rain, inflow, level, evap)
        return 7


def test_percentiles_of_rain_and_inflow():
    db = Store()
    res = fe.run(db, api(), NOW, REFS)
    assert res.status == "ok", res
    run, rain, inflow, level, evap = db.written
    assert run["model"] == "ecmwf_ifs025_ensemble" and run["state"] is None and run["inputs"]["members"] == 51
    assert level == [] and evap == [] and len(rain) == len(inflow) == 12
    k0 = REFS.factors["ecmwf_ifs025"][0]
    got = {r[2]: r[3] for r in rain if r[1] == datetime(2026, 7, 16, 2, 30, tzinfo=timezone.utc)}
    for q, mm in ((10, 5.0), (50, 25.0), (90, 45.0)):  # members 0..50 mm
        assert abs(got[q] - k0 * mm) < 1e-6, (q, got[q])
    # inflow rises with rain, so the median inflow is the median member's inflow
    mid = forecast_inflow(REFS, state_from_json(STATE), [25.0] * 4, [3.0] * 4, 90.0, "ecmwf_ifs025")
    med = [r[2] for r in inflow if r[1] == 50]
    assert np.allclose(med, mid)
    lo, hi = [r[2] for r in inflow if r[1] == 10], [r[2] for r in inflow if r[1] == 90]
    assert all(a < b < c for a, b, c in zip(lo, med, hi))


def test_incomplete_members_are_dropped_and_too_few_fail():
    db = Store()
    assert fe.run(db, api(broken=6), NOW, REFS).status == "ok" and db.written[0]["inputs"]["members"] == 45
    db = Store()
    res = fe.run(db, api(broken=7), NOW, REFS)
    assert (res.status, res.tag) == ("failed", "too_few_members") and db.written is None


def test_waits_for_the_ensemble_and_the_main_run():
    assert fe.run(Store(), api(run=RUN - timedelta(hours=12)), NOW, REFS).tag == "ensemble_not_published"
    assert fe.run(Store(), api(run=RUN - timedelta(days=1)), NOW, REFS).tag == "ensemble_not_published"
    res = fe.run(Store(main=None), api(), NOW, REFS)
    assert (res.status, res.tag) == ("skipped", "no_main_run")
    assert fe.run(Store(status="ok"), api(), NOW, REFS).tag == "already_ok"


def test_lake_evaporation_needs_every_hour_and_every_point():
    n = len(REFS.lake_points)
    assert abs(REFS.lake_points.weight.sum() - 1) < 1e-4
    met = {"temperature_2m": 25.0, "relative_humidity_2m": 60.0, "wind_speed_10m": 2.0, "shortwave_radiation": 220.0, "surface_pressure": 940.0}

    def get(url):
        out = [{"hourly": {"time": HOURS, **{k: [v] * len(HOURS) for k, v in met.items()}}} for _ in range(n)]
        out[0]["hourly"]["temperature_2m"][40] = None  # one hour of one point: that CWC day is gone
        return out
    ew = ev.lake_evaporation(get, REFS.lake_points)
    gone = date(2026, 7, 16)  # 2026-07-15T16:00 UTC
    assert gone not in ew and date(2026, 7, 17) in ew and all(2 < v < 10 for v in ew.values()), ew


def test_derived_rows_keep_depth_when_the_level_is_missing():
    d1, d2, d3 = date(2026, 7, 14), date(2026, 7, 15), date(2026, 7, 16)
    rows = ev.derived_rows({d1: 4.0, d2: 5.0, d3: 6.0}, {d1: 650.0}, CURVE, d2)
    assert [r[0] for r in rows] == [d1, d2]  # a day that is not over is a forecast, not derived
    assert abs(rows[0][3] - 4.0 * rows[0][2] / 1e3) < 1e-12 and 60 < rows[0][2] < 130
    assert rows[1][1] == 5.0 and rows[1][2] is None and rows[1][3] is None


if __name__ == "__main__":
    for name, f in list(globals().items()):
        if name.startswith("test_"):
            f()
            print("ok", name)
