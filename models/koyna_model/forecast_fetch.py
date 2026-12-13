"""Open-Meteo fetchers for the forecast pipeline: the pipeline's only door to the network.

Why UTC: requests use timezone=GMT so hourly stamps never depend on a local zone. Convention: Open-Meteo
documents hourly precipitation/et0 as the sum of the PRECEDING hour, so the label IS the hour end; no
shift (same as forcing.py). Labels are bucketed straight into CWC days (Task 1 rules).
A day is a value only if all 24 hours exist at every grid point, per variable; otherwise NaN
(never a partial sum). Errors carry a short tag only: no URL, no response body.
"""
from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from typing import Callable

import pandas as pd

from koyna_model.forecast_time import cwc_day_of, lead_of

FORECAST_API = "https://api.open-meteo.com/v1/forecast"
ARCHIVE_API = "https://archive-api.open-meteo.com/v1/archive"
META_URL = "https://api.open-meteo.com/data/{model}/static/meta.json"
VARS = ("precipitation", "et0_fao_evapotranspiration")
OUT_COLS = {"precipitation": "rain_mm", "et0_fao_evapotranspiration": "et0_mm"}
CHUNK = 25
MAX_RUN_AGE = timedelta(hours=30)
BACKOFF_S = (2, 4, 8)

GetJson = Callable[[str], object]


class FetchError(Exception):
    """Message is a short tag (e.g. http_503, timeout, bad_json). Never a URL or body."""


def http_get_json(url: str, sleep: Callable[[float], None] = time.sleep) -> object:
    """GET + parse JSON. 30 s timeout; retry network/5xx/429 errors after 2, 4, 8 s."""
    tag = "network"
    for attempt in range(len(BACKOFF_S) + 1):
        try:
            with urllib.request.urlopen(url, timeout=30) as r:
                body = r.read()
        except urllib.error.HTTPError as e:
            tag = f"http_{e.code}"
            if e.code < 500 and e.code != 429:
                raise FetchError(tag) from None
        except TimeoutError:
            tag = "timeout"
        except (urllib.error.URLError, OSError) as e:
            reason = getattr(e, "reason", e)
            tag = "timeout" if isinstance(reason, TimeoutError) or "timed out" in str(reason) else "network"
        else:
            try:
                return json.loads(body)
            except ValueError:
                raise FetchError("bad_json") from None
        if attempt < len(BACKOFF_S):
            sleep(BACKOFF_S[attempt])
    raise FetchError(tag)


def meta_url(model: str) -> str:
    return META_URL.format(model=model)


def _call(get: GetJson, url: str) -> object:
    try:
        return get(url)
    except FetchError:
        raise
    except Exception:  # message may embed the URL; keep only a tag
        raise FetchError("fetch_failed") from None


def model_run_utc(get: GetJson, model: str = "ecmwf_ifs025", *, now_utc: datetime) -> datetime:
    """Latest model run initialisation (UTC). Must be a 00 UTC run, not older than 30 h."""
    if now_utc.tzinfo is None:
        raise ValueError("naive datetime not allowed; pass tz-aware")
    meta = _call(get, meta_url(model))
    try:
        ts = int(meta["last_run_initialisation_time"])  # type: ignore[index]
    except (KeyError, TypeError, ValueError):
        raise FetchError("bad_meta") from None
    run = datetime.fromtimestamp(ts, tz=timezone.utc)
    age = now_utc.astimezone(timezone.utc) - run
    if (run.hour, run.minute, run.second) != (0, 0, 0) or age > MAX_RUN_AGE or age < timedelta(0):
        raise FetchError("stale_model_run")
    return run


def _hourly(get: GetJson, base: str, pts: pd.DataFrame, extra: dict) -> pd.DataFrame:
    """Weighted catchment hourly series (index = hour END, UTC). NaN where any point lacks the hour."""
    parts: list[pd.DataFrame] = []
    for i in range(0, len(pts), CHUNK):
        ch = pts.iloc[i:i + CHUNK]
        q = urllib.parse.urlencode({
            "latitude": ",".join(f"{v:.6f}" for v in ch.lat),
            "longitude": ",".join(f"{v:.6f}" for v in ch.lon),
            "hourly": ",".join(VARS), "timezone": "GMT", **extra})
        data = _call(get, f"{base}?{q}")
        objs = data if isinstance(data, list) else [data]
        if len(objs) != len(ch):
            raise FetchError("bad_shape")
        for cw, o in zip(ch.cw, objs):
            try:
                h = o["hourly"]  # type: ignore[index]
                t = pd.to_datetime(h["time"], utc=True)  # label = hour end
                frame = pd.DataFrame({v: pd.to_numeric(pd.Series(h[v], dtype="float64")).to_numpy()
                                      for v in VARS}, index=t)
            except (KeyError, TypeError, ValueError):
                raise FetchError("bad_shape") from None
            parts.append(frame.assign(_cw=float(cw)))
    allp = pd.concat(parts)
    out = {}
    for v in VARS:
        w = allp[v] * allp["_cw"]
        n = allp[v].notna().groupby(level=0).sum()
        s = w.groupby(level=0).sum(min_count=1)
        out[v] = s.where(n == len(pts))  # every point must have the hour
    return pd.DataFrame(out).sort_index()


def _daily(hr: pd.DataFrame) -> pd.DataFrame:
    """Hour-end series -> CWC-day sums; NaN unless all 24 hours present (per variable)."""
    if hr.empty:
        return pd.DataFrame(columns=list(VARS), index=pd.Index([], name="date"))
    day = cwc_day_of(pd.Series(hr.index, index=hr.index))
    g = hr.groupby(day.to_numpy())
    s = g.sum(min_count=1)
    c = g.count()
    out = s.where(c == 24)
    out.index.name = "date"
    return out


def forecast_window(get: GetJson, points: pd.DataFrame, model: str, run_init: datetime,
                    past_days: int = 1) -> tuple[pd.DataFrame, pd.DataFrame]:
    """One forecast request -> (leads, past).

    leads: CWC-day rain/ET0 for leads 0..3 (columns rain_mm, et0_mm, lead_day; NaN where incomplete).
    past: CWC days up to and including the run's UTC date (columns rain_mm, et0_mm; NaN where incomplete).
    The past days are what Open-Meteo stitches from the earliest hours of recent runs, i.e. short-lead
    forecast rain: the pipeline uses them, flagged provisional_forcing, only for days the archive lacks yet.
    past_days >= 1 so a late run still sees lead 0's first hours.
    """
    if past_days < 1:
        raise ValueError("past_days must be >= 1")
    hr = _hourly(get, FORECAST_API, points,
                 {"models": model, "past_days": int(past_days), "forecast_days": 6})
    day = _daily(hr).rename(columns=OUT_COLS)
    base = run_init.astimezone(timezone.utc).date()
    idx = [base + timedelta(days=1 + k) for k in range(4)]
    out = day.reindex(idx)
    out.index.name = "date"
    out["lead_day"] = [lead_of(run_init, d) for d in idx]
    past = day[day.index <= base][["rain_mm", "et0_mm"]]
    return out[["rain_mm", "et0_mm", "lead_day"]], past


def forecast_daily(get: GetJson, points: pd.DataFrame, model: str, run_init: datetime) -> pd.DataFrame:
    """CWC-day rain/ET0 for leads 0..3 of one run. Columns rain_mm, et0_mm, lead_day."""
    return forecast_window(get, points, model, run_init, past_days=1)[0]


def archive_daily(get: GetJson, points: pd.DataFrame, start: date, end: date) -> pd.DataFrame:
    """Archive (ecmwf_ifs) CWC-day rain/ET0 for days in [start, end]; incomplete days are absent."""
    # a CWC day d needs labels (hour ends) d-1 03:00 .. d 02:00 UTC: widen the request by one day
    hr = _hourly(get, ARCHIVE_API, points, {
        "models": "ecmwf_ifs",
        "start_date": (start - timedelta(days=1)).isoformat(), "end_date": end.isoformat()})
    day = _daily(hr).rename(columns=OUT_COLS).dropna()
    day = day[(day.index >= start) & (day.index <= end)]
    return day[["rain_mm", "et0_mm"]]
