"""Forecast time rules (UTC, CWC day, lead day). Run: python models/tests/test_forecast_time.py"""
import sys
from datetime import date, datetime, timezone
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from koyna_model.forcing import cwc_day  # noqa: E402
from koyna_model.forecast_time import (  # noqa: E402
    cwc_day_end_utc, cwc_day_of, last_complete_cwc_day, lead_of,
)


def _utc(*a):
    return datetime(*a, tzinfo=timezone.utc)


def test_edges():
    t = pd.Series(pd.to_datetime(["2026-07-10T02:29", "2026-07-10T02:30", "2026-07-10T02:31"], utc=True))
    assert list(cwc_day_of(t)) == [date(2026, 7, 10), date(2026, 7, 10), date(2026, 7, 11)]


def test_end_utc():
    assert cwc_day_end_utc(date(2026, 7, 10)) == _utc(2026, 7, 10, 2, 30)


def test_last_complete():
    assert last_complete_cwc_day(_utc(2026, 7, 10, 2, 29)) == date(2026, 7, 9)
    assert last_complete_cwc_day(_utc(2026, 7, 10, 2, 30)) == date(2026, 7, 10)
    assert last_complete_cwc_day(_utc(2026, 7, 10, 8, 30)) == date(2026, 7, 10)


def test_lead():
    run = _utc(2026, 7, 10, 0)
    assert lead_of(run, date(2026, 7, 11)) == 0
    assert lead_of(run, date(2026, 7, 14)) == 3


def test_naive_rejected():
    for f in (lambda: cwc_day_of(pd.Series(pd.to_datetime(["2026-07-10T02:30"]))),
              lambda: last_complete_cwc_day(datetime(2026, 7, 10)),
              lambda: lead_of(datetime(2026, 7, 10), date(2026, 7, 11))):
        try:
            f()
        except ValueError:
            continue
        raise AssertionError("naive input not rejected")


def test_matches_ist_bucketing():
    ist = pd.Series(pd.date_range("2026-07-10 01:00", periods=48, freq="h"))
    old = cwc_day(ist).dt.date
    new = cwc_day_of(ist.dt.tz_localize("Asia/Kolkata").dt.tz_convert("UTC"))
    assert list(old) == list(new)


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
