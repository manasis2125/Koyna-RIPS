"""Open-Meteo fetchers: UTC bucketing, partial days, run-age guard, chunking, error hygiene.
Offline: recorded fixtures in tests/fixtures (2 points). Run: python models/tests/test_forecast_fetch.py"""
import copy
import json
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from koyna_model import forecast_fetch as ff  # noqa: E402
from koyna_model.forecast_fetch import FetchError  # noqa: E402

FIX = Path(__file__).resolve().parent / "fixtures"
RUN = datetime(2026, 12, 11, 0, 0, tzinfo=timezone.utc)
PTS = pd.DataFrame({"lat": [17.398945, 17.398945], "lon": [73.6837, 73.77049], "cw": [0.25, 0.75]})


def load(name):
    return json.loads((FIX / f"openmeteo_{name}.json").read_text())


def forecast_payload(rain_a=1.0, rain_b=2.0, et_a=0.1, et_b=0.2):
    """Fixture shape with known constant values: day sum = 24*(0.25*a + 0.75*b)."""
    d = load("forecast")
    for o, r, e in zip(d, (rain_a, rain_b), (et_a, et_b)):
        n = len(o["hourly"]["time"])
        o["hourly"]["precipitation"] = [r] * n
        o["hourly"]["et0_fao_evapotranspiration"] = [e] * n
    return d


def test_fixture_shape_parses():
    out = ff.forecast_daily(lambda u: load("forecast"), PTS, "ecmwf_ifs025", RUN)
    assert list(out.columns) == ["rain_mm", "et0_mm", "lead_day"]
    assert list(out["lead_day"]) == [0, 1, 2, 3]
    assert out.index[0] == date(2026, 12, 12)


def test_requests_gmt():
    urls = []

    def get(u):
        urls.append(u)
        return forecast_payload()
    ff.forecast_daily(get, PTS, "ecmwf_ifs025", RUN)
    assert urls and all("timezone=GMT" in u and "Asia" not in u for u in urls)
    assert "models=ecmwf_ifs025" in urls[0] and "forecast_days=6" in urls[0]
    urls.clear()
    ff.archive_daily(lambda u: (urls.append(u), load("archive"))[1], PTS, date(2026, 12, 1), date(2026, 12, 3))
    assert all("timezone=GMT" in u and "models=ecmwf_ifs&" in u for u in urls)
    assert urls[0].startswith("https://archive-api.open-meteo.com/v1/archive?")


def test_daily_sums_from_fixture():
    out = ff.forecast_daily(lambda u: forecast_payload(), PTS, "ecmwf_ifs025", RUN)
    assert abs(out["rain_mm"].iloc[0] - 24 * (0.25 * 1.0 + 0.75 * 2.0)) < 1e-9
    assert abs(out["et0_mm"].iloc[0] - 24 * (0.25 * 0.1 + 0.75 * 0.2)) < 1e-9


def test_day_boundary_is_0230_utc():
    # label = hour end: labels 12-11T03:00 .. 12-12T02:00 are CWC day 12-12.
    d = forecast_payload(0.0, 0.0)
    for o in d:
        t = o["hourly"]["time"]
        o["hourly"]["precipitation"] = [1.0 if "2026-12-11T03:00" <= x <= "2026-12-12T02:00" else 0.0 for x in t]
    out = ff.forecast_daily(lambda u: d, PTS, "ecmwf_ifs025", RUN)
    assert abs(out["rain_mm"].iloc[0] - 24.0) < 1e-9
    assert out["rain_mm"].iloc[1] == 0.0


def test_label_is_hour_end():
    def only(label):
        d = forecast_payload(0.0, 0.0)
        for o in d:
            o["hourly"]["precipitation"] = [1.0 if x == label else 0.0 for x in o["hourly"]["time"]]
        return ff.forecast_daily(lambda u: d, PTS, "ecmwf_ifs025", RUN)["rain_mm"]
    a, b, c = only("2026-12-12T01:00"), only("2026-12-12T02:00"), only("2026-12-12T03:00")
    assert a.iloc[0] == 1.0 and b.iloc[0] == 1.0 and b.iloc[1] == 0.0  # 01:00, 02:00 same day
    assert c.iloc[0] == 0.0 and c.iloc[1] == 1.0                        # 03:00 next day


def test_late_run_still_has_lead0():
    seen = []

    def get(u):
        seen.append(u)
        d = forecast_payload()
        start = pd.Timestamp("2026-12-11" if "past_days=1" in u else "2026-12-12")  # now = 12-12
        t = [(start + pd.Timedelta(hours=i)).strftime("%Y-%m-%dT%H:%M") for i in range(168)]
        for o in d:
            o["hourly"] = {"time": t, "precipitation": [1.0] * 168, "et0_fao_evapotranspiration": [0.1] * 168}
        return d
    out = ff.forecast_daily(get, PTS, "ecmwf_ifs025", RUN)
    assert "past_days=1" in seen[0] and abs(out["rain_mm"].iloc[0] - 24.0) < 1e-9


def test_partial_day_is_nan():
    d = forecast_payload()
    for o in d:  # truncate: lead 3 (12-15, needs idx 75..98) keeps only 16 of 24 hours
        for k in ("time", "precipitation", "et0_fao_evapotranspiration"):
            o["hourly"][k] = o["hourly"][k][:90]
    out = ff.forecast_daily(lambda u: d, PTS, "ecmwf_ifs025", RUN)
    assert out["rain_mm"].iloc[0] > 0
    assert pd.isna(out["rain_mm"].iloc[3]) and pd.isna(out["et0_mm"].iloc[3])


def test_missing_hour_at_one_point_and_per_variable():
    d = forecast_payload()
    d[1]["hourly"]["precipitation"][10] = None  # day 12-12 (labels idx 3..26), rain only
    out = ff.forecast_daily(lambda u: d, PTS, "ecmwf_ifs025", RUN)
    assert pd.isna(out["rain_mm"].iloc[0]) and not pd.isna(out["et0_mm"].iloc[0])
    assert not pd.isna(out["rain_mm"].iloc[1])


def test_rejects_non_00z_and_old_runs():
    now = datetime(2026, 12, 11, 10, 0, tzinfo=timezone.utc)
    ok = lambda u: {"last_run_initialisation_time": int(RUN.timestamp())}  # noqa: E731
    assert ff.model_run_utc(ok, now_utc=now) == RUN
    assert "api.open-meteo.com/data/ecmwf_ifs025/static/meta.json" in (
        lambda s: s)(ff.meta_url("ecmwf_ifs025"))
    for ts in (datetime(2026, 12, 11, 6, 0, tzinfo=timezone.utc),   # not 00 UTC
               datetime(2026, 12, 9, 0, 0, tzinfo=timezone.utc)):   # older than 30 h
        try:
            ff.model_run_utc(lambda u, ts=ts: {"last_run_initialisation_time": int(ts.timestamp())}, now_utc=now)
        except FetchError as e:
            assert str(e) == "stale_model_run"
        else:
            raise AssertionError("expected FetchError")
    try:
        ff.model_run_utc(ok, now_utc=datetime(2026, 12, 12, 7, 0, tzinfo=timezone.utc))  # 31 h
    except FetchError as e:
        assert str(e) == "stale_model_run"
    else:
        raise AssertionError("expected FetchError")


def test_chunks_of_25():
    pts = pd.DataFrame({"lat": [17.0 + i * 0.01 for i in range(60)], "lon": [73.0] * 60, "cw": [1 / 60] * 60})
    calls = []

    def get(u):
        calls.append(u)
        n = len(urllib.parse.parse_qs(urllib.parse.urlparse(u).query)["latitude"][0].split(","))
        return [copy.deepcopy(forecast_payload()[0]) for _ in range(n)]
    out = ff.forecast_daily(get, pts, "ecmwf_ifs025", RUN)
    assert len(calls) == 3
    assert abs(out["rain_mm"].iloc[0] - 24.0) < 1e-9  # weights sum to 1, rain_a=1.0 at every point


def test_error_has_no_url():
    def boom(u):
        raise RuntimeError(f"failed for {u} body=secret")
    for call in (lambda: ff.forecast_daily(boom, PTS, "ecmwf_ifs025", RUN),
                 lambda: ff.model_run_utc(boom, now_utc=RUN),
                 lambda: ff.archive_daily(boom, PTS, date(2026, 12, 1), date(2026, 12, 2))):
        try:
            call()
        except FetchError as e:
            assert "http" not in str(e) and "secret" not in str(e)
        else:
            raise AssertionError("expected FetchError")


def test_archive_absent_days():
    out = ff.archive_daily(lambda u: load("archive"), PTS, date(2026, 12, 1), date(2026, 12, 3))
    assert list(out.columns) == ["rain_mm", "et0_mm"]
    assert list(out.index) == [date(2026, 12, 2), date(2026, 12, 3)]  # 12-01 and 12-04 hours incomplete


class _Resp:
    def __init__(self, body): self.body = body
    def read(self): return self.body
    def __enter__(self): return self
    def __exit__(self, *a): return False


def test_http_retries_then_tags(monkeypatch=None):
    orig = urllib.request.urlopen
    sleeps, n = [], [0]

    def fake(req, timeout=None):
        n[0] += 1
        assert timeout == 30
        raise urllib.error.HTTPError(req.full_url if hasattr(req, "full_url") else req, 503, "x", {}, None)
    urllib.request.urlopen = fake
    try:
        try:
            ff.http_get_json("https://example.invalid/secret?x=1", sleep=sleeps.append)
        except FetchError as e:
            assert str(e) == "http_503"
        else:
            raise AssertionError("expected FetchError")
    finally:
        urllib.request.urlopen = orig
    assert n[0] == 4 and sleeps == [2, 4, 8]


def test_http_429_is_retried():
    orig = urllib.request.urlopen
    sleeps, n = [], [0]

    def f(req, timeout=None):
        n[0] += 1
        if n[0] < 3:
            raise urllib.error.HTTPError("u", 429, "x", {}, None)
        return _Resp(b"[1]")
    urllib.request.urlopen = f
    try:
        assert ff.http_get_json("https://x.invalid/", sleep=sleeps.append) == [1]
    finally:
        urllib.request.urlopen = orig
    assert n[0] == 3 and sleeps == [2, 4]


def test_http_4xx_no_retry_and_bad_json():
    orig = urllib.request.urlopen
    n = [0]

    def f400(req, timeout=None):
        n[0] += 1
        raise urllib.error.HTTPError("u", 400, "x", {}, None)
    urllib.request.urlopen = f400
    try:
        try:
            ff.http_get_json("https://x.invalid/", sleep=lambda s: None)
        except FetchError as e:
            assert str(e) == "http_400" and n[0] == 1
        urllib.request.urlopen = lambda req, timeout=None: _Resp(b"<html>not json")
        try:
            ff.http_get_json("https://x.invalid/", sleep=lambda s: None)
        except FetchError as e:
            assert str(e) == "bad_json"
        urllib.request.urlopen = lambda req, timeout=None: _Resp(b'{"a":1}')
        assert ff.http_get_json("https://x.invalid/") == {"a": 1}
    finally:
        urllib.request.urlopen = orig


def test_unit_rain_uses_each_units_own_points():
    w = pd.DataFrame({"unit": ["U-01", "U-02", "U-02"], "lat": [17.398945] * 3, "lon": [73.6837, 73.6837, 73.77049],
                      "weight": [1.0, 0.5, 0.5]})
    units = ff.forecast_window(lambda u: forecast_payload(1.0, 2.0), PTS, "ecmwf_ifs", RUN, units=w)[2]
    assert list(units.index) == [date(2026, 12, 12 + k) for k in range(4)]
    assert abs(units["U-01"].iloc[0] - 24.0) < 1e-9 and abs(units["U-02"].iloc[0] - 36.0) < 1e-9


def test_forecast_window_past_days():
    # fixture starts at label 12-11T00:00: CWC day 12-11 lacks its first hours (NaN), lead rows unchanged
    urls = []
    leads, past, units = ff.forecast_window(lambda u: (urls.append(u), forecast_payload())[1], PTS, "ecmwf_ifs025", RUN, past_days=3)
    assert "past_days=3" in urls[0]
    assert units is None
    assert list(leads["lead_day"]) == [0, 1, 2, 3] and leads.equals(ff.forecast_daily(lambda u: forecast_payload(), PTS, "ecmwf_ifs025", RUN))
    assert list(past.columns) == ["rain_mm", "et0_mm"] and max(past.index) == date(2026, 12, 11)
    assert past["rain_mm"].isna().all()


if __name__ == "__main__":
    for k, v in list(globals().items()):
        if k.startswith("test_"):
            v()
            print("ok", k)
