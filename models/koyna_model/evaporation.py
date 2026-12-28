"""Lake evaporation of the Koyna reservoir: Penman open water (et.py) on ECMWF IFS weather over the lake.

Not a measurement: no evaporation pan is public for this dam. Past days are `derived` (model weather x CWC level),
future days are `forecast` and are written by forecast_run.py. Known weakness (MODEL_MASS_BALANCE): no lake heat
storage, so October to February is probably too low.

usage (from models/; needs FORECAST_DATABASE_URL, role rifs_forecast):
    python -m koyna_model.evaporation                    last 10 complete days (daily job)
    python -m koyna_model.evaporation --since 2017-01-02 backfill from the weather archive
"""
from __future__ import annotations

import argparse
import os
import sys
from datetime import date, datetime, timedelta, timezone

import numpy as np
import pandas as pd

from . import et
from .forecast_fetch import ARCHIVE_API, FORECAST_API, SINGLE_RUNS_API, GetJson, fetch_points, http_get_json, point_frame, run_params
from .forecast_time import cwc_day_of, last_complete_cwc_day

METHOD_VERSION = "ew-1.0"  # Penman 1956 daily, albedo 0.06, no heat storage
MODEL = "ecmwf_ifs"
MET_VARS = ("temperature_2m", "relative_humidity_2m", "wind_speed_10m", "shortwave_radiation", "surface_pressure")
RECENT_DAYS = 10


def lake_evaporation(get: GetJson, lake: pd.DataFrame, model: str = MODEL, *, past_days: int = 1,
                     window: tuple[date, date] | None = None, single_run: datetime | None = None) -> dict[date, float]:
    """mm per CWC day over the lake. A day exists only if every point has all 24 hours of every variable.

    window: past days from the archive. single_run: the days ahead from that model run, not from the newest one.
    """
    api = ARCHIVE_API if window else SINGLE_RUNS_API if single_run else FORECAST_API
    extra = {"models": model, "wind_speed_unit": "ms", "elevation": ",".join(f"{v:.0f}" for v in lake.elev_m)}
    if window:
        a, b = window
        extra |= {"start_date": (a - timedelta(days=1)).isoformat(), "end_date": b.isoformat()}
    elif single_run:
        extra |= run_params(single_run)
    else:
        extra |= {"past_days": past_days, "forecast_days": 6}
    hourly = fetch_points(get, api, lake, extra, MET_VARS)
    total: dict[date, float] = {}
    count: dict[date, int] = {}
    for p, h in zip(lake.itertuples(), hourly):
        g = point_frame(h, MET_VARS).dropna()
        g["date"] = cwc_day_of(pd.Series(g.index, index=g.index)).to_numpy()
        g["time"] = g.index.tz_convert("Asia/Kolkata").tz_localize(None)  # et.py works on the local clock
        d = et.open_water_evap_daily(g, p.lat, p.lon, p.elev_m)
        for r in d[d["n"] == 24].itertuples():
            total[r.date] = total.get(r.date, 0.0) + p.weight * float(r.ew_mm)
            count[r.date] = count.get(r.date, 0) + 1
    return {d: v for d, v in total.items() if count[d] == len(lake)}


def derived_rows(ew: dict[date, float], levels: dict[date, float], curve: pd.DataFrame, upto: date) -> list[tuple]:
    """(day, ew_mm, lake area, volume, method). No CWC level that day: the depth is kept, area and volume stay empty."""
    lo, hi = float(curve["elevation_m"].min()), float(curve["elevation_m"].max())
    out = []
    for d in sorted(x for x in ew if x <= upto):
        lvl = levels.get(d)
        area = float(np.interp(lvl, curve["elevation_m"], curve["area_km2"])) if lvl is not None and lo <= lvl <= hi else None
        out.append((d, ew[d], area, None if area is None else ew[d] * area / 1e3, METHOD_VERSION))
    return out


def main(argv: list[str] | None = None) -> int:
    from .forecast_refs import load_forecast_refs
    from .forecast_run import REPO, PgStore, _tag
    ap = argparse.ArgumentParser(prog="koyna_model.evaporation")
    ap.add_argument("--since", type=date.fromisoformat, help="backfill from this CWC day")
    args = ap.parse_args(argv)
    url = os.environ.get("FORECAST_DATABASE_URL")
    if not url:
        print("evaporation failed - missing_database_url")
        return 1
    try:
        lake = load_forecast_refs(REPO).lake_points
        curve = pd.read_csv(REPO / "data/reference/koyna_reservoir_curve.csv")
        last = last_complete_cwc_day(datetime.now(timezone.utc))
        ew: dict[date, float] = {}
        if args.since:
            a = args.since
            while a <= last:  # one year per request
                b = min(last, a + timedelta(days=365))
                ew |= lake_evaporation(http_get_json, lake, window=(a, b))
                a = b + timedelta(days=1)
        else:
            ew = lake_evaporation(http_get_json, lake, past_days=RECENT_DAYS)
        db = PgStore(url)
        try:
            rows = derived_rows(ew, db.levels(min(ew), last), curve, last) if ew else []
            if rows:
                db.write_lake_evaporation(rows)
        finally:
            db.close()
    except Exception as e:  # tag only, never the URL
        print(f"evaporation failed - {_tag(e)}")
        return 1
    print(f"evaporation ok {len(rows)} days")
    return 0


if __name__ == "__main__":
    sys.exit(main())
