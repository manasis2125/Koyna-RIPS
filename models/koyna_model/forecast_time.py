"""Time rules for the forecast pipeline: all inputs are tz-aware, computed in UTC.

Lead is defined in lead_of.
"""
from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone

import pandas as pd

_CUTOFF = timedelta(hours=2, minutes=30)


def _require_aware(dt: datetime) -> datetime:
    if dt.tzinfo is None or dt.utcoffset() is None:
        raise ValueError("naive datetime not allowed; pass tz-aware")
    return dt.astimezone(timezone.utc)


def cwc_day_of(hour_end_utc: pd.Series) -> pd.Series:
    """Hour-end timestamps (tz-aware, any zone) -> CWC day as python dates."""
    if getattr(hour_end_utc.dt, "tz", None) is None:
        raise ValueError("naive timestamps not allowed; pass tz-aware")
    t = hour_end_utc.dt.tz_convert("UTC")
    # (d-1 02:30, d 02:30] -> d : shift so the boundary lands on midnight, step back 1 s
    shifted = (t - _CUTOFF - pd.Timedelta(seconds=1)).dt.tz_localize(None)
    return (shifted.dt.normalize() + pd.Timedelta(days=1)).dt.date


def cwc_day_end_utc(d: date) -> datetime:
    """End of CWC day d: d 02:30 UTC (tz-aware)."""
    return datetime.combine(d, time(2, 30), tzinfo=timezone.utc)


def last_complete_cwc_day(now_utc: datetime) -> date:
    """Latest CWC day whose end is <= now."""
    now = _require_aware(now_utc)
    d = now.date()
    return d if now >= cwc_day_end_utc(d) else d - timedelta(days=1)


def lead_of(run_init_utc: datetime, d: date) -> int:
    """Lead day of CWC day d for a run initialised on its UTC date: (d - date).days - 1."""
    return (d - _require_aware(run_init_utc).date()).days - 1
