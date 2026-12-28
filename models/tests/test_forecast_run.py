"""Daily forecast runner: idempotent, one transaction, failed runs have no rows, no secrets in output.
Offline: an in-memory store and a fake Open-Meteo. The live store test skips without TEST_DATABASE_URL.
Run: python models/tests/test_forecast_run.py"""
import copy
import io
import json
import os
import sys
from contextlib import redirect_stderr, redirect_stdout
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from koyna_model import forecast_run as fr  # noqa: E402
from koyna_model.forecast_fetch import ARCHIVE_API, SINGLE_RUNS_API, FetchError  # noqa: E402
from koyna_model.forecast_refs import load_forecast_refs  # noqa: E402
from koyna_model.hydraulics import load_params  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
REFS = load_forecast_refs(REPO)
CURVE = pd.read_csv(REPO / "data/reference/koyna_reservoir_curve.csv")
HYD = load_params(REPO / "data/reference/koyna_hydraulics.json")
MODEL = "ecmwf_ifs"
RUN = datetime(2026, 7, 15, 0, 0, tzinfo=timezone.utc)
NOW = datetime(2026, 7, 15, 8, 30, tzinfo=timezone.utc)
T = date(2026, 7, 15)
SECRET_URL = "postgresql://rifs_forecast_worker:s3cretPW@ep-example.neon.tech/neondb?sslmode=require"


# ------------------------------------------------------------------ fakes
class FakeOM:
    """Fake Open-Meteo. Archive hours end at archive_until (labels <= it); forecast past/leads are constant."""

    def __init__(self, run=RUN, now=NOW, archive_until=datetime(2026, 7, 13, 2, 0), rain=5.0, et=3.0,
                 fc_rain=20.0, fc_et=2.5, fail_forecast=None, archive_gaps=(), fail_evap=None, newer_rain=None):
        self.newer_rain = newer_rain  # rain of the stitched series when a newer run has replaced `run`
        self.fail_evap = fail_evap
        self.run, self.now, self.archive_until = run, now, archive_until
        self.archive_gaps = {g.strftime("%Y-%m-%dT%H:%M") for g in archive_gaps}  # archive hour labels left out
        self.rain, self.et, self.fc_rain, self.fc_et = rain, et, fc_rain, fc_et
        self.fail_forecast = fail_forecast
        self.urls: list[str] = []

    def __call__(self, url):
        self.urls.append(url)
        if url.endswith("/static/meta.json"):
            return {"last_run_initialisation_time": int(self.run.timestamp())}
        q = parse_qs(urlparse(url).query)
        n = len(q["latitude"][0].split(","))
        if url.startswith(ARCHIVE_API):
            first = datetime.combine(date.fromisoformat(q["start_date"][0]), datetime.min.time())
            last = datetime.combine(date.fromisoformat(q["end_date"][0]), datetime.min.time()) + timedelta(hours=23)
            last = min(last, self.archive_until)
            r, e = self.rain, self.et
        else:
            if self.fail_forecast is not None:
                raise self.fail_forecast
            today = datetime.combine(self.now.date(), datetime.min.time())
            if url.startswith(SINGLE_RUNS_API):
                today = first = datetime.fromisoformat(q["run"][0])
            else:
                first = today - timedelta(days=int(q["past_days"][0]))
            last = today + timedelta(days=int(q["forecast_days"][0])) - timedelta(hours=1)
            r, e = self.fc_rain, self.fc_et
            if self.newer_rain is not None and not url.startswith(SINGLE_RUNS_API):
                r = self.newer_rain
        times = []
        t = first
        while t <= last:
            times.append(t.strftime("%Y-%m-%dT%H:%M"))
            t += timedelta(hours=1)
        if url.startswith(ARCHIVE_API):
            times = [x for x in times if x not in self.archive_gaps]
        if "temperature_2m" in q["hourly"][0]:
            if self.fail_evap is not None:
                raise self.fail_evap
            met = {"temperature_2m": 25.0, "relative_humidity_2m": 60.0, "wind_speed_10m": 2.0, "shortwave_radiation": 220.0,
                   "surface_pressure": 940.0}
            return [{"hourly": {"time": times, **{k: [v] * len(times) for k, v in met.items()}}} for _ in range(n)]
        h = {"time": times, "precipitation": [r / 24] * len(times), "et0_fao_evapotranspiration": [e / 24] * len(times)}
        return [{"hourly": h} for _ in range(n)]

    def archive_requests(self):
        return [parse_qs(urlparse(u).query) for u in self.urls if u.startswith(ARCHIVE_API)]

    def forecast_requests(self):
        return [u for u in self.urls if "/v1/forecast" in u and "temperature_2m" not in u]


class FakeStore:
    """In-memory fc.run / fc.rain / fc.inflow / fc.level with the PgStore's transaction semantics."""

    def __init__(self, cwc=None, fail_in_tx=None):
        self.cwc = cwc if cwc is not None else [{"day": T, "level_m": 640.0, "outflow_cumecs": 60.0}]
        self.runs: list[dict] = []
        self.rain: list[tuple] = []
        self.inflow: list[tuple] = []
        self.level: list[tuple] = []
        self.evap: list[tuple] = []
        self.fail_in_tx = fail_in_tx  # exception raised after the run upsert, before the child inserts commit
        self.tx_count = 0

    def _find(self, model, mru, pv):
        return next((r for r in self.runs if (r["model"], r["model_run_utc"], r["pipeline_version"]) == (model, mru, pv)), None)

    def latest_cwc(self, on_or_before):
        rows = [r for r in self.cwc if r["day"] <= on_or_before and r["level_m"] is not None]
        return dict(max(rows, key=lambda r: r["day"])) if rows else None

    def run_status(self, model, mru, pv):
        r = self._find(model, mru, pv)
        return r["status"] if r else None

    def pipeline_versions(self, model, mru):
        return [r["pipeline_version"] for r in self.runs if r["model"] == model and r["model_run_utc"] == mru]

    def last_ok_state(self, model):
        ok = [r for r in self.runs if r["model"] == model and r["status"] == "ok" and r["state"] is not None]
        if not ok:
            return None
        return copy.deepcopy(max(ok, key=lambda r: (r["model_run_utc"], r["id"]))["state"])

    def write_ok(self, run, rain, inflow, level, evap):
        self.tx_count += 1
        snapshot = copy.deepcopy((self.runs, self.rain, self.inflow, self.level, self.evap))
        try:
            ex = self._find(run["model"], run["model_run_utc"], run["pipeline_version"])
            if ex is not None and ex["status"] == "ok":
                return None
            if ex is None:
                ex = {"id": len(self.runs) + 1, **{k: run[k] for k in ("model", "model_run_utc", "pipeline_version")}}
                self.runs.append(ex)
            ex.update(status="ok", issued_at=run["issued_at"], state=json.loads(json.dumps(run["state"])),
                      inputs=json.loads(json.dumps(run["inputs"])))
            rid = ex["id"]
            self.rain += [(rid, *r) for r in rain]
            self.inflow += [(rid, *r) for r in inflow]
            if self.fail_in_tx is not None:
                raise self.fail_in_tx
            self.level += [(rid, *r) for r in level]
            self.evap += [(rid, *r) for r in evap]
            return rid
        except BaseException:
            self.runs, self.rain, self.inflow, self.level, self.evap = snapshot  # rollback
            raise

    def write_failed(self, run):
        self.tx_count += 1
        ex = self._find(run["model"], run["model_run_utc"], run["pipeline_version"])
        if ex is not None and ex["status"] == "ok":
            return
        if ex is None:
            ex = {"id": len(self.runs) + 1, **{k: run[k] for k in ("model", "model_run_utc", "pipeline_version")}}
            self.runs.append(ex)
        ex.update(status="failed", issued_at=run["issued_at"], state=None, inputs=json.loads(json.dumps(run["inputs"])))


def go(store, om=None, now=NOW, force=False):
    return fr.run(store, om or FakeOM(now=now), now, REFS, CURVE, HYD, force=force)


# ------------------------------------------------------------------ brief tests
def test_happy_path_writes_ok_run():
    st = FakeStore()
    res = go(st)
    assert res.status == "ok" and res.tag is None and res.run_id == 1, res
    assert len(st.runs) == 1 and st.runs[0]["status"] == "ok"
    assert st.runs[0]["pipeline_version"] == fr.PIPELINE_VERSION == "fc-1.1"
    assert st.runs[0]["model_run_utc"] == RUN
    det = [r for r in st.inflow if r[2] == -1]
    assert len(det) == 4 and len(st.inflow) == 4  # percentiles come from the ensemble run, never from this one
    assert all(v is not None and v > 0 for *_, v in det)
    assert len(st.level) == 8
    assert {r[5] for r in st.level} == {"current_release", "no_spill"}
    units = {r[1] for r in st.rain} - {"catchment"}
    assert units == {f"U-{i:02d}" for i in range(1, 20)} and len(st.rain) == 80 and all(r[3] == -1 for r in st.rain)
    k0 = REFS.factors[MODEL][0]
    vt0 = datetime(2026, 7, 16, 2, 30, tzinfo=timezone.utc)
    assert all(abs(r[4] - k0 * 20.0) < 1e-3 for r in st.rain if r[2] == vt0)  # uniform rain: every unit equals the catchment
    assert len(st.evap) == 4 and all(2 < r[2] < 10 and r[3] > 0 for r in st.evap)
    # valid_time = 02:30 UTC of the lead's CWC day; lead 0 = t + 1
    assert sorted({r[1] for r in st.inflow}) == [datetime(2026, 7, 16 + k, 2, 30, tzinfo=timezone.utc) for k in range(4)]
    # no_spill >= current_release by construction
    lv = {(r[1], r[5]): r[3] for r in st.level}
    for vt in {r[1] for r in st.level}:
        assert lv[(vt, "no_spill")] >= lv[(vt, "current_release")]
    inp = st.runs[0]["inputs"]
    assert inp["cwc_day"] == "2026-07-15" and inp["hhs_m"] == 640.0 and inp["fol_cumecs"] == 60.0
    assert inp["stale_start"] is False and inp["missing_release"] is False
    assert inp["provisional_forcing"] is True and inp["provisional_days"] == ["2026-07-14", "2026-07-15"]
    assert inp["cold_start"] is True
    assert inp["flags"] == ["provisional_forcing"]
    assert all(r[6] is None or set(r[6]) <= {"above_frl", "off_curve", "curve_extrapolated"} for r in st.level)
    assert st.tx_count == 1


def test_second_run_is_skipped():
    st = FakeStore()
    assert go(st).status == "ok"
    om = FakeOM()
    res = go(st, om)
    assert res.status == "skipped" and res.tag == "already_ok" and res.run_id is None
    assert len(st.runs) == 1 and len(st.inflow) == 4
    assert om.forecast_requests() == [] and om.archive_requests() == []  # skip before any data fetch


def test_fetch_failure_leaves_failed_and_no_rows():
    st = FakeStore()
    res = go(st, FakeOM(fail_forecast=FetchError("http_503")))
    assert res.status == "failed" and res.tag == "http_503"
    assert len(st.runs) == 1 and st.runs[0]["status"] == "failed"
    assert st.runs[0]["inputs"] == {"error_tag": "http_503"} and st.runs[0]["state"] is None
    assert st.rain == [] and st.inflow == [] and st.level == []


def test_stale_start_writes_inflow_only():
    st = FakeStore(cwc=[{"day": T - timedelta(days=3), "level_m": 640.0, "outflow_cumecs": 60.0}])
    res = go(st)
    assert res.status == "ok", res
    assert st.level == [] and len([r for r in st.inflow if r[2] == -1]) == 4
    inp = st.runs[0]["inputs"]
    assert inp["stale_start"] is True and inp["cwc_day"] == "2026-07-12"
    assert inp["start_lag"] is False and inp["flags"] == ["provisional_forcing", "stale_start"]


def test_start_lag_zero_writes_levels():
    st = FakeStore()  # CWC day == t
    assert go(st).status == "ok"
    inp = st.runs[0]["inputs"]
    assert len(st.level) == 8 and inp["start_lag_days"] == 0 and inp["start_lag"] is False
    assert "start_lag" not in inp["flags"] and "stale_start" not in inp["flags"]


def test_start_lag_one_day_writes_no_levels():
    st = FakeStore(cwc=[{"day": T - timedelta(days=1), "level_m": 640.0, "outflow_cumecs": 60.0}])
    assert go(st).status == "ok"
    inp = st.runs[0]["inputs"]
    assert st.level == [] and len(st.inflow) == 4  # inflow only
    assert inp["start_lag"] is True and inp["start_lag_days"] == 1 and inp["stale_start"] is False
    assert inp["flags"] == ["provisional_forcing", "start_lag"]
    assert inp["missing_release"] is False


def test_two_day_old_start_is_start_lag_not_stale():
    st = FakeStore(cwc=[{"day": T - timedelta(days=2), "level_m": 640.0, "outflow_cumecs": 60.0}])
    assert go(st).status == "ok"
    inp = st.runs[0]["inputs"]
    assert st.level == [] and inp["stale_start"] is False and inp["start_lag"] is True and inp["start_lag_days"] == 2


def test_log_line_has_no_url_or_secret():
    out, err = io.StringIO(), io.StringIO()

    class Boom(FakeStore):
        def write_ok(self, *a):
            raise RuntimeError(f"connection to {SECRET_URL} failed via https://api.open-meteo.com/v1/forecast?x=1")

    store = Boom()
    os.environ["FORECAST_DATABASE_URL"] = SECRET_URL
    try:
        with redirect_stdout(out), redirect_stderr(err):
            code = fr.main([], store_factory=lambda url: store, get=FakeOM(), now=NOW)
    finally:
        del os.environ["FORECAST_DATABASE_URL"]
    text = out.getvalue() + err.getvalue()
    assert code == 1
    lines = out.getvalue().strip().splitlines()
    assert len(lines) == 1 and lines[0].startswith("forecast failed 2026-07-15T00:00:00Z "), lines
    for bad in ("s3cretPW", "postgresql://", "postgres://", "http://", "https://", "neon.tech", "open-meteo"):
        assert bad not in text, bad
    tag = store.runs[0]["inputs"]["error_tag"]
    for bad in ("s3cretPW", "postgresql://", "https://", "neon.tech"):
        assert bad not in tag, (bad, tag)


def test_checkpoint_not_moved_by_provisional_days():
    st = FakeStore()
    go(st)
    s = st.runs[0]["state"]
    assert s["checkpoint"]["day"] == "2026-07-13"  # last archive-complete day
    assert s["run"]["day"] == "2026-07-15"  # issue day t, reached on provisional forcing
    assert s["checkpoint"]["state"] != s["run"]["state"]
    # next day: the archive has caught up one day; the new run re-advances from the stored checkpoint
    now2, run2 = NOW + timedelta(days=1), RUN + timedelta(days=1)
    st.cwc.append({"day": T + timedelta(days=1), "level_m": 640.5, "outflow_cumecs": 60.0})
    om2 = FakeOM(run=run2, now=now2, archive_until=datetime(2026, 7, 14, 2, 0))
    assert go(st, om2, now=now2).status == "ok"
    (q,) = om2.archive_requests()
    assert q["start_date"] == ["2026-07-13"] and q["end_date"] == ["2026-07-16"]  # CWC days 07-14..07-16 (+1 day of hours)
    s2 = st.runs[1]["state"]
    assert s2["checkpoint"]["day"] == "2026-07-14" and st.runs[1]["inputs"]["cold_start"] is False
    assert st.runs[1]["inputs"]["provisional_days"] == ["2026-07-15", "2026-07-16"]
    (fq,) = om2.forecast_requests()
    assert "past_days=2" in fq


# ------------------------------------------------------------------ binding decisions
def test_rerun_of_failed_run_becomes_ok_with_same_row():
    st = FakeStore()
    assert go(st, FakeOM(fail_forecast=FetchError("timeout"))).status == "failed"
    res = go(st)
    assert res.status == "ok" and res.run_id == 1
    assert len(st.runs) == 1 and st.runs[0]["status"] == "ok" and "error_tag" not in st.runs[0]["inputs"]
    assert len(st.inflow) == 4 and len(st.level) == 8


def test_failure_inside_transaction_rolls_back_children():
    st = FakeStore(fail_in_tx=ValueError(f"insert failed on {SECRET_URL}"))
    res = go(st)
    assert res.status == "failed"
    assert st.rain == [] and st.inflow == [] and st.level == []
    assert len(st.runs) == 1 and st.runs[0]["status"] == "failed"
    assert "s3cret" not in res.tag and "postgresql://" not in res.tag and res.tag.startswith("ValueError")


def test_force_bumps_pipeline_version():
    st = FakeStore()
    go(st)
    r2 = go(st, force=True)
    r3 = go(st, force=True)
    assert r2.status == r3.status == "ok"
    assert [r["pipeline_version"] for r in st.runs] == ["fc-1.1", "fc-1.1+force1", "fc-1.1+force2"]


def test_missing_release_routes_no_spill_only():
    st = FakeStore(cwc=[{"day": T, "level_m": 640.0, "outflow_cumecs": None}])
    assert go(st).status == "ok"
    assert len(st.level) == 4 and {r[5] for r in st.level} == {"no_spill"}
    assert st.runs[0]["inputs"]["missing_release"] is True
    assert st.runs[0]["inputs"]["flags"] == ["missing_release", "provisional_forcing"]


def test_above_frl_flag_is_stored_on_the_level_row():
    st = FakeStore(cwc=[{"day": T, "level_m": 659.3, "outflow_cumecs": 0.0}])
    assert go(st, FakeOM(fc_rain=150.0)).status == "ok"
    high = [r for r in st.level if r[3] is not None and r[3] > 659.43]
    assert high and all(r[6] is not None and "above_frl" in r[6] for r in high)
    assert all(r[6] is None or "above_frl" not in r[6] for r in st.level if r[3] is not None and r[3] <= 659.43)
    assert st.runs[0]["inputs"]["above_frl"] is True


def test_warm_start_fetches_only_missing_days():
    st = FakeStore()
    go(st)
    st2 = FakeStore()
    st2.runs = copy.deepcopy(st.runs)
    st2.runs[0]["model_run_utc"] = RUN - timedelta(days=3)
    st2.runs[0]["pipeline_version"] = "fc-1.1"
    om = FakeOM()
    assert go(st2, om).status == "ok"
    (q,) = om.archive_requests()
    assert q["start_date"] == ["2026-07-13"]  # checkpoint 07-13 -> days 07-14.. requested (+1 day of hours)
    assert st2.runs[1]["inputs"]["cold_start"] is False


def test_old_checkpoint_falls_back_to_cold_start():
    st = FakeStore()
    st.runs.append({"id": 1, "model": MODEL, "model_run_utc": RUN - timedelta(days=20), "pipeline_version": "fc-1.1",
                    "status": "ok", "issued_at": NOW, "inputs": {},
                    "state": {"checkpoint": {"day": "2026-06-20", "state": {"S": 1.0, "R": 1.0, "buf1": [0, 0], "buf2": [0, 0, 0, 0]}}}})
    om = FakeOM()
    assert go(st, om).status == "ok"
    (q,) = om.archive_requests()
    assert q["start_date"] == [(T - timedelta(days=365)).isoformat()]
    assert st.runs[1]["inputs"]["cold_start"] is True


def _gap(d: date) -> datetime:
    """An archive hour label that belongs to CWC day d (hour ends in (d-1 02:30, d 02:30] UTC)."""
    return datetime.combine(d, datetime.min.time())


NEWEST_ARCHIVE_DAY = date(2026, 7, 13)  # FakeOM default archive_until = 07-13 02:00 UTC


def test_cold_start_runs_past_one_missing_archive_day():
    # one missing hour 250 days back used to fail every cold start (contiguous 365-day prefix); now the warm-up
    # is the contiguous run that ends at the newest archive day
    gap_day = NEWEST_ARCHIVE_DAY - timedelta(days=250)
    st = FakeStore()
    res = go(st, FakeOM(archive_gaps=[_gap(gap_day)]))
    assert res.status == "ok", res
    inp = st.runs[0]["inputs"]
    assert inp["cold_start"] is True and inp["checkpoint_day"] == NEWEST_ARCHIVE_DAY.isoformat()
    assert inp["warmup_from"] == (gap_day + timedelta(days=1)).isoformat()


def test_cold_start_without_gap_uses_the_full_warmup():
    st = FakeStore()
    assert go(st).status == "ok"
    assert st.runs[0]["inputs"]["warmup_from"] == (T - timedelta(days=fr.WARMUP_DAYS - 1)).isoformat()


def test_cold_start_needs_180_contiguous_days():
    assert fr.MIN_COLD_DAYS == 180
    # exactly 180 contiguous days ending at the newest archive day: runs
    st = FakeStore()
    ok = go(st, FakeOM(archive_gaps=[_gap(NEWEST_ARCHIVE_DAY - timedelta(days=180))]))
    assert ok.status == "ok", ok
    assert st.runs[0]["inputs"]["warmup_from"] == (NEWEST_ARCHIVE_DAY - timedelta(days=179)).isoformat()
    # 179 days: fails with a clear tag, writes no forecast rows
    st = FakeStore()
    res = go(st, FakeOM(archive_gaps=[_gap(NEWEST_ARCHIVE_DAY - timedelta(days=179))]))
    assert res.status == "failed" and res.tag == "archive_short", res
    assert [r["status"] for r in st.runs] == ["failed"] and st.runs[0]["inputs"] == {"error_tag": "archive_short"}
    assert st.inflow == [] and st.level == [] and st.rain == []


def test_warm_start_still_stops_at_a_gap():
    # a warm start never jumps a gap: it advances only to the day before it; later days run provisional
    st = FakeStore()
    go(st)
    st2 = FakeStore()
    st2.runs = copy.deepcopy(st.runs)
    st2.runs[0]["model_run_utc"] = RUN - timedelta(days=5)
    st2.runs[0]["state"]["checkpoint"]["day"] = "2026-07-10"
    res = go(st2, FakeOM(archive_gaps=[_gap(date(2026, 7, 12))]))
    assert res.status == "ok", res
    inp = st2.runs[1]["inputs"]
    assert inp["cold_start"] is False and inp["checkpoint_day"] == "2026-07-11", inp
    assert inp["provisional_days"] == ["2026-07-12", "2026-07-13", "2026-07-14", "2026-07-15"]


def test_stale_model_run_fails_without_row():
    st = FakeStore()
    res = go(st, FakeOM(run=RUN - timedelta(days=2)))
    assert res.status == "failed" and res.tag == "stale_model_run" and st.runs == []


def test_late_trigger_skips_when_todays_run_is_ok():
    """GitHub delays the 12:30 UTC cron past ~13:50, when Open-Meteo already serves the 06 UTC run."""
    late = RUN + timedelta(hours=14)
    newer = FakeOM(run=RUN + timedelta(hours=6), now=late)
    st = FakeStore()
    assert go(st, FakeOM()).status == "ok"
    res = go(st, newer, now=late)
    assert (res.status, res.tag, res.model_run_utc) == ("skipped", "already_ok", RUN), res
    assert len(st.runs) == 1
    # a failed row is not done, and --force asks for a new run
    st.runs[0]["status"] = "failed"
    assert go(st, newer, now=late).status == "ok"
    assert go(st, newer, now=late, force=True).status == "ok" and len(st.runs) == 2


def test_late_trigger_still_forecasts_from_the_00_utc_run():
    """23 to 27 Dec 2026: GitHub started every trigger after 15:00 UTC and each day was lost."""
    on_time = FakeStore()
    assert go(on_time).status == "ok"
    for late, newest in ((timedelta(hours=16), timedelta(hours=6)), (timedelta(hours=20), timedelta(hours=12)),
                         (timedelta(hours=24, minutes=30), timedelta(hours=18)),  # after midnight UTC
                         (timedelta(hours=28, minutes=30), timedelta(hours=18))):  # the 04:30 trigger, on time
        st, now = FakeStore(), RUN + late
        om = FakeOM(run=RUN + newest, now=now)
        res = go(st, om, now=now)
        assert (res.status, res.model_run_utc) == ("ok", RUN), (late, res)
        assert st.runs[0]["issued_at"] == now and st.runs[0]["inputs"]["late_start"] is True
        assert (st.rain, st.inflow, st.level, st.evap) == (on_time.rain, on_time.inflow, on_time.level, on_time.evap)
    assert on_time.runs[0]["inputs"]["late_start"] is False
    # the days ahead never come from the newer run
    now = RUN + timedelta(hours=16)
    st = FakeStore()
    assert go(st, FakeOM(run=RUN + timedelta(hours=6), now=now, newer_rain=90.0), now=now).status == "ok"
    assert st.rain == on_time.rain


def test_too_old_day_still_fails_without_row():
    """The next morning, before that day's 00 UTC run is out: yesterday's run is over 30 h old."""
    st, now = FakeStore(), RUN + timedelta(hours=31)
    res = go(st, FakeOM(run=RUN + timedelta(hours=18), now=now), now=now)
    assert (res.status, res.tag) == ("failed", "stale_model_run") and st.runs == []


def test_evaporation_failure_does_not_fail_the_forecast():
    st = FakeStore()
    assert go(st, FakeOM(fail_evap=FetchError("http_503"))).status == "ok"
    assert st.evap == [] and len(st.inflow) == 4 and st.runs[0]["inputs"]["evaporation_tag"] == "http_503"


def test_nan_forecast_rain_writes_null_not_zero():
    class Partial(FakeOM):
        def __call__(self, url):
            d = super().__call__(url)
            if "/v1/forecast" in url:  # drop the last forecast hours so lead 3 is incomplete
                for o in d:
                    for k in o["hourly"]:
                        o["hourly"][k] = [v for v, t in zip(o["hourly"][k], o["hourly"]["time"]) if t < "2026-07-19T01:00"] \
                            if k != "time" else [t for t in o["hourly"][k] if t < "2026-07-19T01:00"]
            return d
    st = FakeStore()
    assert go(st, Partial()).status == "ok"
    det = sorted((r for r in st.inflow if r[2] == -1), key=lambda r: r[1])
    assert det[3][3] is None and all(r[3] is not None for r in det[:3])
    lv3 = [r for r in st.level if r[1] == datetime(2026, 7, 19, 2, 30, tzinfo=timezone.utc)]
    assert len(lv3) == 2 and all(r[3] is None and r[4] is None for r in lv3)
    rain3 = [r for r in st.rain if r[2] == datetime(2026, 7, 19, 2, 30, tzinfo=timezone.utc)]
    assert len(rain3) == 20 and all(r[4] is None for r in rain3)


def test_sanitize_strips_urls_and_dsn_parts():
    s = fr.sanitize(f"boom {SECRET_URL} and http://a.b/c?d=1 and https://x.y and postgres://u:p@h/db "
                    "host=ep-x.neon.tech password=hunter2 user=bob clientIpAddress=1.2.3.4")
    for bad in ("s3cretPW", "postgresql://", "postgres://", "http://", "https://", "hunter2", "ep-x.neon.tech",
                "1.2.3.4", "bob"):
        assert bad not in s, (bad, s)
    assert s.startswith("boom ")
    assert len(fr.sanitize("x" * 1000)) <= 160


def test_cli_missing_url_fails_quietly():
    os.environ.pop("FORECAST_DATABASE_URL", None)
    out = io.StringIO()
    with redirect_stdout(out):
        code = fr.main([])
    assert code == 1 and out.getvalue().strip() == "forecast failed - missing_database_url"


def test_cli_ok_line():
    st = FakeStore()
    os.environ["FORECAST_DATABASE_URL"] = SECRET_URL
    out = io.StringIO()
    try:
        with redirect_stdout(out):
            code = fr.main([], store_factory=lambda url: st, get=FakeOM(), now=NOW)
            code2 = fr.main([], store_factory=lambda url: st, get=FakeOM(), now=NOW)
    finally:
        del os.environ["FORECAST_DATABASE_URL"]
    assert code == 0 and code2 == 0
    assert out.getvalue().splitlines() == ["forecast ok 2026-07-15T00:00:00Z -", "forecast skipped 2026-07-15T00:00:00Z already_ok"]
    assert st.runs[0]["inputs"]["versions"]["params"] and st.runs[0]["inputs"]["versions"]["factors"]


def test_live_store_read_only():
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        print("skip test_live_store_read_only (no TEST_DATABASE_URL)")
        return
    store = fr.PgStore(url)
    try:
        store.latest_cwc(T)
        store.run_status(MODEL, RUN, "fc-1.1")
    finally:
        store.close()


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
