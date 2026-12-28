"""Daily forecast runner (GitHub Actions): ECMWF rain -> GR4J inflow -> two routed level scenarios -> Neon fc.*.

Why the order matters:
  * Everything is computed first; the database sees exactly one write transaction per run (fc.run upsert plus
    one batched insert per child table). A failed run therefore never has child rows, and api.forecast_latest
    (status = 'ok' only) never shows a half-written run.
  * The fc.run row is an upsert that only replaces a non-ok row (`where fc.run.status <> 'ok'`): the same ECMWF
    run triggered twice (cron + manual dispatch) leaves one ok row, the second call is 'skipped'; a previously
    failed run is re-used in place. rifs_forecast has no DELETE, so nothing here ever deletes.
  * GR4J state: the checkpoint (last archive-complete CWC day) is the only state a later run starts from. Days
    the archive lacks yet are advanced on short-lead forecast rain (flagged provisional_forcing) to reach the
    issue day t, but that state is stored only as `run`, so provisional forcing never drifts the checkpoint.

Every number written is a FORECAST. Start level and release are MEASURED (CWC HHS, FOL/FOU via
api.reservoir_daily) and recorded in fc.run.inputs for provenance. Logs and error tags never carry a URL or a
connection string (sanitize()).

CLI: python -m koyna_model.forecast_run [--force]   (reads FORECAST_DATABASE_URL; never prints it)
"""
from __future__ import annotations

import argparse
import hashlib
import logging
import math
import os
import re
import sys
import uuid
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Protocol

import numpy as np
import pandas as pd

from .evaporation import lake_evaporation
from .forecast_core import advance, forecast_inflow, route_scenarios, state_from_json, state_to_json
from .forecast_fetch import FetchError, GetJson, archive_daily, day_run_utc, forecast_window, http_get_json
from .forecast_time import cwc_day_end_utc, last_complete_cwc_day
from .gr4j import GR4J
from .hydraulics import HYDRAULICS_METHOD_VERSION

PIPELINE_VERSION = "fc-1.1"
MODEL = "ecmwf_ifs"  # IFS HRES, native 9 km grid (DECISIONS 2026-12-19; fc-1.0 ran on the 0.25 deg open data)
ARCHIVE_MODEL = "ecmwf_ifs"  # calibration forcing source (warm-up)
SUBBASIN = "catchment"  # lumped unit seeded by revision 0006; the 19 sub-basins by 0009
STALE_START_DAYS = 2  # spec §6.6: start older than 2 days -> inflow only
MAX_GAP_DAYS = 14  # spec §4.2: a checkpoint older than this -> full warm-up
WARMUP_DAYS = 365
MIN_COLD_DAYS = 180  # a cold start needs at least this many contiguous archive days (GR4J stores fill in ~6 months)
MAX_PROVISIONAL_DAYS = 14  # beyond this the archive is broken, not lagging: fail rather than run on forecasts
LEADS = 4
REPO = Path(__file__).resolve().parents[2]

log = logging.getLogger("koyna.forecast")


# ---------------------------------------------------------------- secrets hygiene
_URL_RE = re.compile(r"(?i)\b(?:postgres(?:ql)?|https?)://\S*")
_KV_RE = re.compile(r"(?i)\b(password|passwd|user|host|hostaddr|dbname|sslpassword|clientIpAddress)\s*[=:]\s*\S+")
_IP_RE = re.compile(r"\b\d{1,3}(?:\.\d{1,3}){3}\b")
_HOST_RE = re.compile(r"(?i)\b[\w.-]+\.(?:neon\.tech|open-meteo\.com|amazonaws\.com)\b")
TAG_LIMIT = 160


def sanitize(msg: object, limit: int = TAG_LIMIT) -> str:
    """Strip URLs (postgres/postgresql/http/https), DSN key=value parts, IPs and known hosts; one short line."""
    s = _URL_RE.sub("<url>", str(msg))
    s = _KV_RE.sub(lambda m: f"{m.group(1)}=<redacted>", s)
    s = _IP_RE.sub("<ip>", s)
    s = _HOST_RE.sub("<host>", s)
    s = " ".join(s.split())
    return s[:limit]


def _tag(e: BaseException) -> str:
    """Short error tag for logs and fc.run.inputs.error_tag. Database errors give their class name only."""
    if isinstance(e, (FetchError, RunError)):
        return sanitize(e)
    if type(e).__module__.startswith("psycopg"):
        return type(e).__name__  # driver messages can name the host and role
    return sanitize(f"{type(e).__name__}: {e}")


class RunError(Exception):
    """A pipeline condition that fails the run; the message is a short tag."""


# ---------------------------------------------------------------- store
class Store(Protocol):
    """The runner's only door to the database (fake in tests, PgStore live)."""

    def latest_cwc(self, on_or_before: date) -> dict | None: ...
    def run_status(self, model: str, model_run_utc: datetime, pipeline_version: str) -> str | None: ...
    def pipeline_versions(self, model: str, model_run_utc: datetime) -> list[str]: ...
    def last_ok_state(self, model: str) -> dict | None: ...
    def write_ok(self, run: dict, rain: list[tuple], inflow: list[tuple], level: list[tuple], evap: list[tuple]) -> int | None: ...
    def write_failed(self, run: dict) -> None: ...


SQL_LATEST_CWC = (
    "select day, level_m, outflow_cumecs from api.reservoir_daily "
    "where level_m is not null and day <= %s order by day desc limit 1")
SQL_RUN_STATUS = "select status from fc.run where model = %s and model_run_utc = %s and pipeline_version = %s"
SQL_PIPELINE_VERSIONS = "select pipeline_version from fc.run where model = %s and model_run_utc = %s"
SQL_LAST_OK_STATE = (
    "select state from fc.run where model = %s and status = 'ok' and state is not null "
    "order by model_run_utc desc, id desc limit 1")
SQL_OK_RUN = (
    "select state, inputs from fc.run where model = %s and model_run_utc = %s and status = 'ok' and state is not null "
    "order by id desc limit 1")
SQL_UPSERT_OK = (
    "insert into fc.run (model, issued_at, pipeline_version, status, model_run_utc, state, inputs) "
    "values (%s, %s, %s, 'ok', %s, %s, %s) "
    "on conflict (model, model_run_utc, pipeline_version) do update "
    "set issued_at = excluded.issued_at, status = excluded.status, state = excluded.state, inputs = excluded.inputs "
    "where fc.run.status <> 'ok' "
    "returning id")
SQL_INSERT_RAIN = "insert into fc.rain (run_id, subbasin, valid_time, quantile_pct, value_mm) values (%s, %s, %s, %s, %s)"
SQL_INSERT_INFLOW = "insert into fc.inflow (run_id, valid_time, quantile_pct, value_cumecs) values (%s, %s, %s, %s)"
SQL_INSERT_LEVEL = (
    "insert into fc.level (run_id, valid_time, quantile_pct, level_m, storage_mcm, release_plan, flags) "
    "values (%s, %s, %s, %s, %s, %s, %s)")
SQL_INSERT_EVAP = "insert into fc.lake_evaporation (run_id, valid_time, ew_mm, volume_mcm) values (%s, %s, %s, %s)"
SQL_LEVELS = "select day, level_m from api.reservoir_daily where level_m is not null and day between %s and %s"
SQL_UPSERT_LAKE_EVAP = (
    "insert into der.lake_evaporation (day, ew_mm, lake_area_km2, volume_mcm, method_version) "
    "values (%s, %s, %s, %s, %s) on conflict (day, method_version) do update "
    "set ew_mm = excluded.ew_mm, lake_area_km2 = excluded.lake_area_km2, volume_mcm = excluded.volume_mcm, computed_at = now()")
SQL_UPSERT_FAILED = (
    "insert into fc.run (model, issued_at, pipeline_version, status, model_run_utc, state, inputs) "
    "values (%s, %s, %s, 'failed', %s, null, %s) "
    "on conflict (model, model_run_utc, pipeline_version) do update "
    "set issued_at = excluded.issued_at, status = 'failed', state = null, inputs = excluded.inputs "
    "where fc.run.status <> 'ok'")


class PgStore:
    """psycopg 3 store, autocommit for reads; each write is one explicit transaction. Parameterised SQL only."""

    def __init__(self, url: str):
        import psycopg  # local import: the tests and the pure modules never need the driver
        from psycopg.types.json import Jsonb
        self._Jsonb = Jsonb
        self.conn = psycopg.connect(url, autocommit=True, connect_timeout=15, application_name="koyna-forecast")

    def close(self) -> None:
        self.conn.close()

    def _one(self, sql: str, params: tuple) -> tuple | None:
        with self.conn.cursor() as cur:
            cur.execute(sql, params)
            return cur.fetchone()

    def latest_cwc(self, on_or_before: date) -> dict | None:
        r = self._one(SQL_LATEST_CWC, (on_or_before,))
        return None if r is None else {"day": r[0], "level_m": r[1], "outflow_cumecs": r[2]}

    def run_status(self, model, model_run_utc, pipeline_version):
        r = self._one(SQL_RUN_STATUS, (model, model_run_utc, pipeline_version))
        return None if r is None else r[0]

    def pipeline_versions(self, model, model_run_utc):
        with self.conn.cursor() as cur:
            cur.execute(SQL_PIPELINE_VERSIONS, (model, model_run_utc))
            return [r[0] for r in cur.fetchall()]

    def last_ok_state(self, model):
        r = self._one(SQL_LAST_OK_STATE, (model,))
        return None if r is None else r[0]

    def ok_run(self, model: str, model_run_utc: datetime) -> dict | None:
        r = self._one(SQL_OK_RUN, (model, model_run_utc))
        return None if r is None else {"state": r[0], "inputs": r[1]}

    def levels(self, start: date, end: date) -> dict[date, float]:
        with self.conn.cursor() as cur:
            cur.execute(SQL_LEVELS, (start, end))
            return {r[0]: float(r[1]) for r in cur.fetchall()}

    def write_lake_evaporation(self, rows):
        with self.conn.transaction(), self.conn.cursor() as cur:
            cur.executemany(SQL_UPSERT_LAKE_EVAP, rows)

    def write_ok(self, run, rain, inflow, level, evap):
        with self.conn.transaction():  # any exception rolls the whole run back
            with self.conn.cursor() as cur:
                cur.execute(SQL_UPSERT_OK, (run["model"], run["issued_at"], run["pipeline_version"],
                                            run["model_run_utc"], None if run["state"] is None else self._Jsonb(run["state"]), self._Jsonb(run["inputs"])))
                row = cur.fetchone()
                if row is None:
                    return None  # an ok run already exists: write nothing
                rid = row[0]
                if rain:
                    cur.executemany(SQL_INSERT_RAIN, [(rid, *r) for r in rain])
                if inflow:
                    cur.executemany(SQL_INSERT_INFLOW, [(rid, *r) for r in inflow])
                if level:
                    cur.executemany(SQL_INSERT_LEVEL, [(rid, *r) for r in level])
                if evap:
                    cur.executemany(SQL_INSERT_EVAP, [(rid, *r) for r in evap])
                return rid

    def step_begin(self, key, step):
        return self._one("select ops.step_begin('forecast', %s, null, %s)", (key, step))[0]

    def step_end(self, step_id, status, detail, error):
        self._one("select ops.step_end(%s, %s, %s, %s)", (step_id, status, self._Jsonb(detail) if detail else None, error))

    def step_link(self, key, run_id):
        self._one("select ops.step_link(%s, %s)", (key, run_id))

    def write_failed(self, run):
        with self.conn.transaction():
            with self.conn.cursor() as cur:
                cur.execute(SQL_UPSERT_FAILED, (run["model"], run["issued_at"], run["pipeline_version"],
                                                run["model_run_utc"], self._Jsonb(run["inputs"])))


class Steps:
    """Writes what the run is doing to ops.run_step. Watching a run must never break it: every error is swallowed."""

    def __init__(self, store: Any):
        self._store = store if hasattr(store, "step_begin") else None
        self._key, self._open = str(uuid.uuid4()), None

    def _try(self, f: Callable[[Any], Any]) -> Any:
        if self._store is None:
            return None
        try:
            return f(self._store)
        except Exception as e:  # e.g. the database does not have the table yet: stop trying
            log.info("run steps not recorded: %s", _tag(e))
            self._store = None
            return None

    def begin(self, step: str) -> None:
        self.end()
        self._open = self._try(lambda s: s.step_begin(self._key, step))

    def end(self, detail: dict | None = None, error: str | None = None) -> None:
        sid, self._open = self._open, None
        if sid is not None:
            self._try(lambda s: s.step_end(sid, "failed" if error else "ok", detail, error))

    def link(self, run_id: int) -> None:
        self._try(lambda s: s.step_link(self._key, run_id))


# ---------------------------------------------------------------- run
@dataclass
class RunResult:
    status: str  # ok | skipped | failed
    run_id: int | None
    tag: str | None
    model_run_utc: datetime | None = None


def _f(v) -> float | None:
    """Finite float or None (NaN is never written; missing stays missing)."""
    if v is None:
        return None
    v = float(v)
    return v if math.isfinite(v) else None


def _round(v) -> float | None:
    v = _f(v)
    return None if v is None else round(v, 2)


def _scaled(factor: float, v) -> float | None:
    v = _f(v)
    return None if v is None else factor * v


def _volume(ew_mm, area_km2: float) -> float | None:
    """mm over km2 -> MCM (1 mm on 1 km2 = 1000 m3)."""
    v = _f(ew_mm)
    return None if v is None else v * area_km2 / 1e3


def _iso(d: date) -> str:
    return d.isoformat()


def _pipeline_version(store: Store, model_run: datetime, force: bool) -> str:
    if not force:
        return PIPELINE_VERSION
    n = 0
    for v in store.pipeline_versions(MODEL, model_run):
        m = re.fullmatch(re.escape(PIPELINE_VERSION) + r"\+force(\d+)", v)
        if m:
            n = max(n, int(m.group(1)))
    return f"{PIPELINE_VERSION}+force{n + 1}"


def _warm_state(refs, store: Store, t: date, get: GetJson):
    """Advance to the newest archive-complete day <= t. Returns (state, checkpoint_day, cold_start, warm-up first day or None).

    Warm start: only the contiguous days right after the checkpoint (the state cannot jump a gap).
    Cold start: the longest contiguous run of complete archive days that ends at the newest archive day, at least
    MIN_COLD_DAYS long. One missing archive hour far back must not fail every run, and starting the warm-up after
    the gap (from the initial state) is the same thing a shorter warm-up would do. Shorter -> `archive_short`.
    """
    prior = store.last_ok_state(MODEL)
    ck = (prior or {}).get("checkpoint") or None
    ck_day = date.fromisoformat(ck["day"]) if ck else None
    if ck_day is not None and 0 <= (t - ck_day).days <= MAX_GAP_DAYS:
        state, start, cold = state_from_json(ck["state"]), ck_day + timedelta(days=1), False
    else:
        state, start, cold = GR4J(refs.x1, 0.0, refs.x3, refs.x4).initial_state(), t - timedelta(days=WARMUP_DAYS - 1), True
    if start > t:
        return state, ck_day, cold, None  # checkpoint is already t: nothing to fetch
    arc = archive_daily(get, refs.points, start, t)  # one request, only the days since the checkpoint
    if cold:
        days = _cold_days(set(arc.index), start, t)
    else:
        days, d = [], start
        while d <= t and d in arc.index:  # contiguous prefix only: the state cannot jump a gap
            days.append(d)
            d += timedelta(days=1)
        if not days:
            return state, ck_day, cold, None
    P = [refs.m * float(arc.at[x, "rain_mm"]) for x in days]  # calibration truth = m·P_archive
    E = [float(arc.at[x, "et0_mm"]) for x in days]
    return advance(refs, state, P, E), days[-1], cold, days[0]


def _cold_days(present: set, start: date, t: date) -> list[date]:
    """Cold-start warm-up days: the contiguous run of archive days ending at the newest one in [start, t]."""
    have = [d for d in present if start <= d <= t]
    if not have:
        raise RunError("archive_missing")
    d, days = max(have), []
    while d >= start and d in present:
        days.append(d)
        d -= timedelta(days=1)
    if len(days) < MIN_COLD_DAYS:
        raise RunError("archive_short")
    return days[::-1]


def compute(store: Store, get: GetJson, now_utc: datetime, refs, curve: pd.DataFrame, hyd: dict,
            model_run: datetime, cwc: dict | None, versions: dict, steps: Steps | None = None,
            replaced: bool = False) -> tuple[dict, list, list, list, list]:
    """All network reads and model work for one run; returns (run state+inputs, rain, inflow, level, evaporation rows).

    replaced: a newer weather run is already out, so model_run is requested by name.
    """
    steps = steps or Steps(None)
    t = model_run.astimezone(timezone.utc).date()  # issue day: lead k = t+1+k (spec §6.1)
    if last_complete_cwc_day(now_utc) < t:
        raise RunError("issue_day_incomplete")
    if cwc is None or _f(cwc.get("level_m")) is None:
        raise RunError("no_cwc_level")
    cwc_day: date = cwc["day"]
    hhs = float(cwc["level_m"])
    fol = _f(cwc.get("outflow_cumecs"))
    lag = (t - cwc_day).days
    stale = lag > STALE_START_DAYS
    # Levels only from a start at the end of t itself: a 1-2 day old HHS would skip those days' water balance
    # and stamp every lead a day or two late. start_lag (1..2 d) and stale_start (> 2 d) are exclusive reasons.
    start_lag = 1 <= lag <= STALE_START_DAYS
    route = lag == 0

    steps.begin("Warm up GR4J")
    ck_state, ck_day, cold, warm_from = _warm_state(refs, store, t, get)
    prov_start = (ck_day + timedelta(days=1)) if ck_day is not None else t
    prov_days = [prov_start + timedelta(days=i) for i in range((t - prov_start).days + 1)] if ck_day is not None else []
    if len(prov_days) > MAX_PROVISIONAL_DAYS:
        raise RunError("archive_lag")

    steps.end({"cold_start": cold, "archive_until": _iso(ck_day) if ck_day else None, "provisional_days": len(prov_days)})

    steps.begin("Fetch forecast rain")
    # one forecast request: leads 0..3 plus, if needed, the provisional days' short-lead rain
    now_d = now_utc.astimezone(timezone.utc).date()
    past_days = max(1, (now_d - prov_days[0]).days + 1) if prov_days else 1  # hours of day d start at d-1 02:30 UTC
    leads, past, unit_rain = forecast_window(get, refs.points, MODEL, model_run, past_days=past_days, units=refs.units,
                                             single_run=replaced)

    steps.end({"rain_mm": [_round(v) for v in leads["rain_mm"]]})

    steps.begin("Run GR4J")
    run_state = ck_state
    if prov_days:
        pp = past.reindex(prov_days)
        if pp.isna().any().any():
            raise RunError("provisional_forcing_missing")
        k0 = refs.factors[MODEL][0]  # lead-0 factor maps forecast rain onto the m-scaled calibration truth
        run_state = advance(refs, ck_state, [k0 * float(v) for v in pp["rain_mm"]], [float(v) for v in pp["et0_mm"]])

    lead_days = list(leads.index)
    rain = [float(v) for v in leads["rain_mm"]]
    et = [float(v) for v in leads["et0_mm"]]
    a_lake = float(np.interp(hhs, curve["elevation_m"], curve["area_km2"]))  # lake area at the start level
    inflow = forecast_inflow(refs, run_state, rain, et, a_lake, MODEL)
    steps.end({"corrected_rain_mm": [_round(_scaled(refs.factors[MODEL][k], rain[k])) for k in range(LEADS)],
               "inflow_cumecs": [_round(v) for v in inflow]})
    steps.begin("Route the lake")
    scen = route_scenarios(hhs, inflow, fol, curve, hyd) if route else {}
    steps.end({"start_level_m": hhs, "scenarios": sorted(scen)} if route else {"not_routed": "lake level is not from the issue day"})

    vt = [cwc_day_end_utc(d) for d in lead_days]
    rain_rows = [(SUBBASIN, vt[k], -1, _scaled(refs.factors[MODEL][k], rain[k]))
                 for k in range(LEADS)]
    # the catchment factor is applied to every sub-basin: no gauge network exists to fit one per sub-basin
    rain_rows += [(code, vt[k], -1, _scaled(refs.factors[MODEL][k], unit_rain[code].iloc[k]))
                  for code in unit_rain.columns for k in range(LEADS)]
    inflow_rows = [(vt[k], -1, _f(inflow[k])) for k in range(LEADS)]
    evap_rows, evap_tag = [], None
    steps.begin("Lake evaporation")
    try:  # the lake evaporation is a side product: its weather request must not fail the inflow forecast
        ew = lake_evaporation(get, refs.lake_points, MODEL, past_days=1, single_run=model_run if replaced else None)
        evap_rows = [(vt[k], _f(ew.get(d)), _volume(ew.get(d), a_lake)) for k, d in enumerate(lead_days)]
    except Exception as e:
        evap_tag = _tag(e)
        log.error("evaporation forecast not written: %s", evap_tag)
    steps.end(error=evap_tag)
    level_rows, level_flags = [], {}
    for plan, steps in scen.items():
        level_flags[plan] = []
        for k in range(LEADS):
            s = steps[k]
            fl = list(s["flags"]) if s else []
            level_rows.append((vt[k], -1, _f(s["level_m"]) if s else None, _f(s["storage_mcm"]) if s else None, plan,
                               fl or None))
            level_flags[plan].append(fl)

    missing_release = route and fol is None
    run_flags = {"stale_start": stale, "start_lag": start_lag, "provisional_forcing": bool(prov_days),
                 "missing_release": missing_release}
    inputs = {
        "issue_day": _iso(t), "cwc_day": _iso(cwc_day), "start_lag_days": lag,
        "hhs_m": hhs, "fol_cumecs": fol, "lake_area_km2": a_lake,
        "model": MODEL, "factor_key": MODEL, "archive_model": ARCHIVE_MODEL,
        "rain_stored": "bias_corrected", "versions": versions, "hydraulics": HYDRAULICS_METHOD_VERSION,
        "cold_start": cold, "warmup_from": _iso(warm_from) if warm_from else None, "checkpoint_day": _iso(ck_day) if ck_day else None,
        "provisional_forcing": bool(prov_days), "provisional_days": [_iso(d) for d in prov_days],
        "stale_start": stale, "start_lag": start_lag, "missing_release": missing_release,
        # stable public key: api.forecast_latest shows only whitelisted entries of this list
        "flags": sorted(k for k, v in run_flags.items() if v),
        "above_frl": any("above_frl" in f for fl in level_flags.values() for f in fl),
        "level_flags": level_flags, "late_start": replaced, "et0_mm": [_f(v) for v in et], "evaporation_tag": evap_tag,
    }
    state = {"checkpoint": {"day": _iso(ck_day), "state": state_to_json(ck_state)} if ck_day else None,
             "run": {"day": _iso(t), "state": state_to_json(run_state)}}
    return {"state": state, "inputs": inputs}, rain_rows, inflow_rows, level_rows, evap_rows


def run(db: Store, get: GetJson, now_utc: datetime, refs, curve: pd.DataFrame, hyd: dict, force: bool = False,
        versions: dict | None = None) -> RunResult:
    """One daily forecast run. Never raises for pipeline failures: returns status failed with a short tag."""
    if now_utc.tzinfo is None:
        raise ValueError("naive datetime not allowed; pass tz-aware")
    steps = Steps(db)
    steps.begin("Find weather run")
    try:
        mru, replaced = day_run_utc(get, MODEL, now_utc=now_utc)
        steps.end({"weather_run": mru.isoformat(), "late_start": replaced})
    except Exception as e:  # no model run time: fc.run.model_run_utc is NOT NULL, so no row can be written
        tag = _tag(e)
        steps.end(error=tag)
        # No usable weather run loses nothing if today's 00 UTC run is already stored.
        if tag == "stale_model_run" and not force:
            today = now_utc.astimezone(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
            try:
                if db.run_status(MODEL, today, PIPELINE_VERSION) == "ok":
                    log.info("skip: already ok")
                    return RunResult("skipped", None, "already_ok", today)
            except Exception as e2:
                log.error("run status not read: %s", _tag(e2))
        return RunResult("failed", None, tag)
    base = {"model": MODEL, "model_run_utc": mru, "issued_at": now_utc.astimezone(timezone.utc)}
    try:
        pv = _pipeline_version(db, mru, force)
        base["pipeline_version"] = pv
        if db.run_status(MODEL, mru, pv) == "ok":
            log.info("skip: already ok")
            return RunResult("skipped", None, "already_ok", mru)
        steps.begin("Read lake level")
        cwc = db.latest_cwc(mru.astimezone(timezone.utc).date())
        steps.end({"cwc_day": _iso(cwc["day"]), "level_m": _f(cwc.get("level_m"))} if cwc else None)
        body, rain, inflow, level, evap = compute(db, get, now_utc, refs, curve, hyd, mru, cwc, versions or {}, steps, replaced)
        steps.begin("Save results")
        rid = db.write_ok({**base, **body}, rain, inflow, level, evap)
        if rid is None:
            log.info("skip: already ok")
            steps.end()
            return RunResult("skipped", None, "already_ok", mru)
        steps.end({"rain_rows": len(rain), "inflow_rows": len(inflow), "level_rows": len(level)})
        steps.link(rid)
        return RunResult("ok", rid, None, mru)
    except Exception as e:
        tag = _tag(e)
        steps.end(error=tag)
        if "pipeline_version" in base:
            try:
                db.write_failed({**base, "inputs": {"error_tag": tag}})
            except Exception as e2:
                log.error("failed run row not written: %s", _tag(e2))
        return RunResult("failed", None, tag, mru)


# ---------------------------------------------------------------- CLI
def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:12]


def ref_versions(root: Path = REPO) -> dict:
    """Content hashes of the committed inputs: the provenance of a run's parameters, factors, band and curve."""
    f = root / "data/reference/forecast"
    return {"params": _sha(f / "gr4j_lumped_ecmwf.json"), "factors": _sha(f / "forecast_rain_factors.json"),
            "units": _sha(f / "unit_weights.csv"), "points": _sha(f / "catchment_points.csv"),
            "curve": _sha(root / "data/reference/koyna_reservoir_curve.csv"),
            "hydraulics": _sha(root / "data/reference/koyna_hydraulics.json")}


def main(argv: list[str] | None = None, *, store_factory: Callable[[str], Any] | None = None,
         get: GetJson | None = None, now: datetime | None = None) -> int:
    ap = argparse.ArgumentParser(prog="koyna_model.forecast_run", description="Daily ECMWF forecast run -> Neon fc.*")
    ap.add_argument("--force", action="store_true", help="write a new pipeline_version even if an ok run exists")
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s", stream=sys.stderr)
    url = os.environ.get("FORECAST_DATABASE_URL")
    if not url:
        print("forecast failed - missing_database_url")
        return 1
    from .forecast_refs import load_forecast_refs
    from .hydraulics import load_params
    store = None
    try:
        refs = load_forecast_refs(REPO)
        curve = pd.read_csv(REPO / "data/reference/koyna_reservoir_curve.csv")
        hyd = load_params(REPO / "data/reference/koyna_hydraulics.json")
        store = (store_factory or PgStore)(url)
        res = run(store, get or http_get_json, now or datetime.now(timezone.utc), refs, curve, hyd,
                  force=args.force, versions=ref_versions())
    except Exception as e:  # e.g. cannot connect: tag only, never the URL
        res = RunResult("failed", None, _tag(e))
    finally:
        if store is not None and hasattr(store, "close"):
            try:
                store.close()
            except Exception:
                pass
    mru = res.model_run_utc.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if res.model_run_utc else "-"
    print(f"forecast {res.status} {mru} {sanitize(res.tag) if res.tag else '-'}")
    return 1 if res.status == "failed" else 0


if __name__ == "__main__":
    sys.exit(main())
