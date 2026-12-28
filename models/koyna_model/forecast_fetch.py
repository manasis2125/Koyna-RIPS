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
SINGLE_RUNS_API = "https://single-runs-api.open-meteo.com/v1/forecast"  # one named run, also after a newer one is out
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


def latest_run_utc(get: GetJson, model: str, *, now_utc: datetime) -> datetime:
    """Initialisation time (UTC) of the newest published run, whatever its hour. Not older than 30 h."""
    if now_utc.tzinfo is None:
        raise ValueError("naive datetime not allowed; pass tz-aware")
    meta = _call(get, meta_url(model))
    try:
        ts = int(meta["last_run_initialisation_time"])  # type: ignore[index]
    except (KeyError, TypeError, ValueError):
        raise FetchError("bad_meta") from None
    run = datetime.fromtimestamp(ts, tz=timezone.utc)
    age = now_utc.astimezone(timezone.utc) - run
    if age > MAX_RUN_AGE or age < timedelta(0):
        raise FetchError("stale_model_run")
    return run


def model_run_utc(get: GetJson, model: str = "ecmwf_ifs025", *, now_utc: datetime) -> datetime:
    """Latest model run initialisation (UTC). Must be a 00 UTC run, not older than 30 h."""
    run = latest_run_utc(get, model, now_utc=now_utc)
    if (run.hour, run.minute, run.second) != (0, 0, 0):
        raise FetchError("stale_model_run")
    return run


def day_run_utc(get: GetJson, model: str, *, now_utc: datetime) -> tuple[datetime, bool]:
    """(00 UTC run of the newest run's day, replaced). replaced: a later run of that day is already out, so the 00 UTC
    run must be requested by name (single_run). Not older than 30 h.

    Why: GitHub can start a scheduled job hours late. The forecast must still use the 00 UTC run, because the bias
    factors, the lead days and the start state all belong to it.
    """
    latest = latest_run_utc(get, model, now_utc=now_utc)
    run = latest.replace(hour=0, minute=0, second=0, microsecond=0)
    if now_utc.astimezone(timezone.utc) - run > MAX_RUN_AGE:
        raise FetchError("stale_model_run")
    return run, latest != run


def run_params(run_init: datetime) -> dict:
    """Query parameters that pin a SINGLE_RUNS_API request to one run."""
    return {"run": run_init.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M"), "forecast_days": 6}


def fetch_points(get: GetJson, base: str, pts: pd.DataFrame, extra: dict, hourly: tuple[str, ...] = VARS) -> list[dict]:
    """The raw `hourly` object of every point, in the order of pts."""
    out: list[dict] = []
    for i in range(0, len(pts), CHUNK):
        ch = pts.iloc[i:i + CHUNK]
        q = urllib.parse.urlencode({
            "latitude": ",".join(f"{v:.6f}" for v in ch.lat),
            "longitude": ",".join(f"{v:.6f}" for v in ch.lon),
            "hourly": ",".join(hourly), "timezone": "GMT", **extra})
        data = _call(get, f"{base}?{q}")
        objs = data if isinstance(data, list) else [data]
        if len(objs) != len(ch):
            raise FetchError("bad_shape")
        for o in objs:
            if not isinstance(o, dict) or not isinstance(o.get("hourly"), dict):
                raise FetchError("bad_shape")
            out.append(o["hourly"])
    return out


def point_frame(h: dict, cols: tuple[str, ...] | list[str]) -> pd.DataFrame:
    """Hourly columns of one point as floats, index = hour END (UTC)."""
    try:
        return pd.DataFrame({v: pd.to_numeric(pd.Series(h[v], dtype="float64")).to_numpy() for v in cols},
                            index=pd.to_datetime(h["time"], utc=True))
    except (KeyError, TypeError, ValueError):
        raise FetchError("bad_shape") from None


def weighted(frames: list[pd.DataFrame], weights) -> pd.DataFrame:
    """Weighted sum over points per hour and column. NaN where any point lacks the hour."""
    allp = pd.concat([f.assign(_w=float(w)) for f, w in zip(frames, weights)])
    cols = [c for c in allp.columns if c != "_w"]
    g = allp[cols].mul(allp["_w"], axis=0).groupby(level=0).sum(min_count=1)
    return g.where(allp[cols].notna().groupby(level=0).sum() == len(frames)).sort_index()


def _hourly(get: GetJson, base: str, pts: pd.DataFrame, extra: dict) -> pd.DataFrame:
    """Weighted catchment hourly series (index = hour END, UTC). NaN where any point lacks the hour."""
    return weighted([point_frame(h, VARS) for h in fetch_points(get, base, pts, extra)], pts.cw)


def daily_sums(hr: pd.DataFrame) -> pd.DataFrame:
    """Hour-end series -> CWC-day sums; NaN unless all 24 hours present (per variable)."""
    if hr.empty:
        return pd.DataFrame(columns=list(hr.columns), index=pd.Index([], name="date"))
    day = cwc_day_of(pd.Series(hr.index, index=hr.index))
    g = hr.groupby(day.to_numpy())
    s = g.sum(min_count=1)
    c = g.count()
    out = s.where(c == 24)
    out.index.name = "date"
    return out


def forecast_window(get: GetJson, points: pd.DataFrame, model: str, run_init: datetime,
                    past_days: int = 1, units: pd.DataFrame | None = None, single_run: bool = False,
                    ) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame | None]:
    """One forecast request -> (leads, past, unit_rain).

    single_run: a newer run has replaced run_init, so the leads and unit_rain come from a second request that names
    run_init. The past days still come from the stitched series: a single run has no hours before its own start.

    leads: CWC-day rain/ET0 for leads 0..3 (columns rain_mm, et0_mm, lead_day; NaN where incomplete).
    past: CWC days up to and including the run's UTC date (columns rain_mm, et0_mm; NaN where incomplete).
    The past days are what Open-Meteo stitches from the earliest hours of recent runs, i.e. short-lead
    forecast rain: the pipeline uses them, flagged provisional_forcing, only for days the archive lacks yet.
    past_days >= 1 so a late run still sees lead 0's first hours.
    unit_rain: raw lead rain (mm) per sub-basin, index = CWC day, one column per unit code; None without `units`
    (columns unit, lat, lon, weight; the weights of one unit sum to 1 and use the same grid points).
    """
    if past_days < 1:
        raise ValueError("past_days must be >= 1")
    frames = [point_frame(h, VARS) for h in fetch_points(
        get, FORECAST_API, points, {"models": model, "past_days": int(past_days), "forecast_days": 6})]
    day = stitched = daily_sums(weighted(frames, points.cw)).rename(columns=OUT_COLS)
    if single_run:
        frames = [point_frame(h, VARS) for h in fetch_points(
            get, SINGLE_RUNS_API, points, {"models": model, **run_params(run_init)})]
        day = daily_sums(weighted(frames, points.cw)).rename(columns=OUT_COLS)
    base = run_init.astimezone(timezone.utc).date()
    idx = [base + timedelta(days=1 + k) for k in range(4)]
    out = day.reindex(idx)
    out.index.name = "date"
    out["lead_day"] = [lead_of(run_init, d) for d in idx]
    past = stitched[stitched.index <= base][["rain_mm", "et0_mm"]]
    return out[["rain_mm", "et0_mm", "lead_day"]], past, _unit_rain(frames, points, units, idx)


def _unit_rain(frames: list[pd.DataFrame], points: pd.DataFrame, units: pd.DataFrame | None, days: list[date]) -> pd.DataFrame | None:
    if units is None:
        return None
    at = {(round(la, 6), round(lo, 6)): i for i, (la, lo) in enumerate(zip(points.lat, points.lon))}
    out = {}
    for code, g in units.groupby("unit"):
        idx = [at[(round(la, 6), round(lo, 6))] for la, lo in zip(g.lat, g.lon)]
        out[code] = daily_sums(weighted([frames[i][["precipitation"]] for i in idx], g.weight))["precipitation"].reindex(days)
    return pd.DataFrame(out)


def forecast_daily(get: GetJson, points: pd.DataFrame, model: str, run_init: datetime) -> pd.DataFrame:
    """CWC-day rain/ET0 for leads 0..3 of one run. Columns rain_mm, et0_mm, lead_day."""
    return forecast_window(get, points, model, run_init, past_days=1)[0]


def archive_daily(get: GetJson, points: pd.DataFrame, start: date, end: date) -> pd.DataFrame:
    """Archive (ecmwf_ifs) CWC-day rain/ET0 for days in [start, end]; incomplete days are absent."""
    # a CWC day d needs labels (hour ends) d-1 03:00 .. d 02:00 UTC: widen the request by one day
    hr = _hourly(get, ARCHIVE_API, points, {
        "models": "ecmwf_ifs",
        "start_date": (start - timedelta(days=1)).isoformat(), "end_date": end.isoformat()})
    day = daily_sums(hr).rename(columns=OUT_COLS).dropna()
    day = day[(day.index >= start) & (day.index <= end)]
    return day[["rain_mm", "et0_mm"]]
