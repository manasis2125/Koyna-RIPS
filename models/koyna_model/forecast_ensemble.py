"""Uncertainty range of the forecast: 51 ECMWF ensemble members -> rain and inflow percentiles (p10, p50, p90).

A separate run (model ENSEMBLE in fc.run) because the ensemble is published about four hours after HRES: the main
forecast must not wait for it. It starts from the GR4J state, ET0 and lake area stored by the main run of the same
00 UTC cycle, so the two differ only in rain.

What the range is and is not: it is the spread of the weather forecast. It leaves out errors of the rainfall-runoff
model and of the start state, and it has not been checked against past monsoons (no archive of past ensembles
exists; study 005), so real errors are probably larger. The HRES line can lie outside it.

Member rain is scaled with the ECMWF IFS 0.25 deg factors (study 004), the ensemble's own grid.

usage (from models/; needs FORECAST_DATABASE_URL): python -m koyna_model.forecast_ensemble
"""
from __future__ import annotations

import os
import sys
from datetime import datetime, timedelta, timezone

import numpy as np
import pandas as pd

from .forecast_core import forecast_inflow, state_from_json
from .forecast_fetch import FetchError, GetJson, daily_sums, fetch_points, http_get_json, model_run_utc, point_frame, weighted
from .forecast_run import LEADS, MODEL, PIPELINE_VERSION as MAIN_VERSION, REPO, SUBBASIN, PgStore, RunError, RunResult, _f, _tag
from .forecast_time import cwc_day_end_utc

ENSEMBLE_API = "https://ensemble-api.open-meteo.com/v1/ensemble"
ENSEMBLE = "ecmwf_ifs025_ensemble"  # name in fc.run and in the provider's run metadata
API_MODEL = "ecmwf_ifs025"
FACTOR_KEY = "ecmwf_ifs025"
PIPELINE_VERSION = "ens-1.0"
QUANTILES = (10, 50, 90)
MEMBERS = 51
MIN_MEMBERS = 45  # fewer complete members: no range rather than a misleading one


def member_rain(get: GetJson, points: pd.DataFrame, run_init: datetime) -> pd.DataFrame:
    """Raw catchment rain (mm per CWC day): index = leads 0..3, one column per member."""
    hourly = fetch_points(get, ENSEMBLE_API, points, {"models": API_MODEL, "past_days": 1, "forecast_days": 6}, ("precipitation",))
    cols = sorted(k for k in hourly[0] if k == "precipitation" or k.startswith("precipitation_member"))
    day = daily_sums(weighted([point_frame(h, cols) for h in hourly], points.cw))
    return day.reindex([run_init.date() + timedelta(days=1 + k) for k in range(LEADS)])


def percentiles(values: np.ndarray) -> dict[int, list[float]]:
    """Per lead (rows) over members (columns). Quantiles of each day on its own, not of one storyline."""
    return {q: [float(v) for v in np.percentile(values, q, axis=1)] for q in QUANTILES}


def compute(get: GetJson, refs, main_run: dict, run_init: datetime) -> tuple[dict, list, list]:
    """(inputs, rain rows, inflow rows) from the stored main run {state, inputs} of the same cycle."""
    inp = main_run["inputs"]
    day = run_init.date()
    if main_run["state"]["run"]["day"] != day.isoformat():
        raise RunError("main_run_other_day")
    et0 = inp.get("et0_mm") or []
    if len(et0) != LEADS or any(v is None for v in et0):
        raise RunError("main_run_without_et0")
    raw = member_rain(get, refs.points, run_init).dropna(axis=1)
    if raw.shape[1] < MIN_MEMBERS:
        raise RunError("too_few_members")
    state = state_from_json(main_run["state"]["run"]["state"])
    flow = np.array([forecast_inflow(refs, state, [float(v) for v in raw[m]], et0, inp["lake_area_km2"], FACTOR_KEY)
                     for m in raw.columns], dtype=float).T
    rain = raw.to_numpy() * np.array([[refs.factors[FACTOR_KEY][k]] for k in range(LEADS)])
    vt = [cwc_day_end_utc(d) for d in raw.index]
    pr, pq = percentiles(rain), percentiles(flow)
    rain_rows = [(SUBBASIN, vt[k], q, _f(pr[q][k])) for q in QUANTILES for k in range(LEADS)]
    inflow_rows = [(vt[k], q, _f(pq[q][k])) for q in QUANTILES for k in range(LEADS)]
    return {"members": int(raw.shape[1]), "factor_key": FACTOR_KEY, "flags": []}, rain_rows, inflow_rows


def run(db, get: GetJson, now_utc: datetime, refs) -> RunResult:
    """One ensemble run. Too early (ensemble or main run not there yet) is `skipped`: a later trigger retries."""
    today = now_utc.astimezone(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    try:
        if db.run_status(ENSEMBLE, today, PIPELINE_VERSION) == "ok":
            return RunResult("skipped", None, "already_ok", today)
        if model_run_utc(get, ENSEMBLE, now_utc=now_utc) != today:
            return RunResult("skipped", None, "ensemble_not_published", today)
        main_run = db.ok_run(MODEL, today)
        if main_run is None:
            return RunResult("skipped", None, "no_main_run", today)
        inputs, rain, inflow = compute(get, refs, main_run, today)
        rid = db.write_ok({"model": ENSEMBLE, "model_run_utc": today, "issued_at": now_utc, "pipeline_version": PIPELINE_VERSION,
                           "state": None, "inputs": {**inputs, "main_version": MAIN_VERSION}}, rain, inflow, [], [])
        return RunResult("ok", rid, None, today)
    except FetchError as e:
        if str(e) == "stale_model_run":  # the latest ensemble is not a 00 UTC run: not out yet, or already replaced
            return RunResult("skipped", None, "ensemble_not_published", today)
        return RunResult("failed", None, _tag(e), today)
    except Exception as e:
        return RunResult("failed", None, _tag(e), today)


def main() -> int:
    from .forecast_refs import load_forecast_refs
    url = os.environ.get("FORECAST_DATABASE_URL")
    if not url:
        print("ensemble failed - missing_database_url")
        return 1
    try:
        db = PgStore(url)
        try:
            res = run(db, http_get_json, datetime.now(timezone.utc), load_forecast_refs(REPO))
        finally:
            db.close()
    except Exception as e:
        res = RunResult("failed", None, _tag(e))
    print(f"ensemble {res.status} {res.tag or '-'}")
    return 1 if res.status == "failed" else 0


if __name__ == "__main__":
    sys.exit(main())
