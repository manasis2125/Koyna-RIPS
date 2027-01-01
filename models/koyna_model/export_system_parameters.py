"""Write every setting of the live system to data/reference/system_parameters.json for the admin Parameters page.

Why a file: the settings live in Python, TypeScript, YAML and reference files, and the Worker cannot read the first
and third. The values are read from their real home here, and test_system_parameters.py fails when the file is stale.

Run: cd models && python -m koyna_model.export_system_parameters
"""
from __future__ import annotations

import json
import re
from pathlib import Path

from . import calibrate, forecast_core, forecast_fetch, forecast_run
from .forecast_refs import load_forecast_refs

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data/reference/system_parameters.json"


def _read(path: str) -> str:
    return (ROOT / path).read_text(encoding="utf-8")


def _find(path: str, pattern: str) -> list[str]:
    found = re.findall(pattern, _read(path), re.M)
    if not found:
        raise ValueError(f"{path}: no match for {pattern}")
    return found


def build() -> dict:
    refs = load_forecast_refs(ROOT)
    model = forecast_run.MODEL
    run, core, fetch = "models/koyna_model/forecast_run.py", "models/koyna_model/forecast_core.py", "models/koyna_model/forecast_fetch.py"
    gr4j, cal = "data/reference/forecast/gr4j_lumped_ecmwf.json", "models/koyna_model/calibrate.py"
    band = json.loads(_read("data/reference/forecast/inflow_band.json"))
    hyd = json.loads(_read("data/reference/koyna_hydraulics.json"))

    def p(name: str, value: object, unit: str, meaning: str, source: str) -> dict:
        return {"name": name, "value": value, "unit": unit, "meaning": meaning, "source": source}

    groups = [
        {"name": "Hydrology model (GR4J)", "parameters": [
            p("X1", round(refs.x1, 2), "mm", "Size of the soil moisture store", gr4j),
            p("X2", json.loads(_read(gr4j))["x2"], "mm/day", "Water exchange with groundwater; fixed at 0 so the mass balance closes", gr4j),
            p("X3", round(refs.x3, 2), "mm", "Size of the routing store", gr4j),
            p("X4", round(refs.x4, 3), "days", "Delay between rain and the flow peak", gr4j),
            p("Rain multiplier", round(refs.m, 3), "", "Correction of the archive rain, fitted with the model", gr4j),
        ]},
        {"name": "Calibration", "parameters": [
            p("Calibration years", "–".join(map(str, calibrate.CAL)), "", "Monsoons the model was fitted on", cal),
            p("Validation years", "–".join(map(str, calibrate.VAL)), "", "Monsoons kept aside to test it", cal),
            *[p(f"Search range {n}", f"{lo:g} to {hi:g}", u, "Values the fit was allowed to try", cal)
              for n, u, (lo, hi) in zip(("X1", "X3", "X4", "rain multiplier"), ("mm", "mm", "days", ""), calibrate.BOUNDS)],
        ]},
        {"name": "Forecast rain correction", "parameters": [
            p(f"Lead day {k}", round(refs.factors[model][k], 3), "×", f"Multiplier on {model} rain",
              "data/reference/forecast/forecast_rain_factors.json") for k in range(forecast_run.LEADS)]},
        {"name": "Forecast band", "parameters": [
            p(f"Lead day {k}", f"{band['leads'][str(k)][0]} to {band['leads'][str(k)][1]}", "×",
              "p10 and p90 as a multiple of the main inflow, monsoon only", "data/reference/forecast/inflow_band.json")
            for k in range(forecast_run.LEADS)]},
        {"name": "Forecast run options", "parameters": [
            p("Weather model", model, "", "Rain and evaporation input", run),
            p("Warm-up model", forecast_run.ARCHIVE_MODEL, "", "Archive rain that brings the soil to today", run),
            p("Pipeline version", forecast_run.PIPELINE_VERSION, "", "Stored with every run", run),
            p("Lead days", forecast_run.LEADS, "days", "CWC days forecast by each run", run),
            p("Warm-up", forecast_run.WARMUP_DAYS, "days", "Archive days used when there is no saved state", run),
            p("Shortest warm-up", forecast_run.MIN_COLD_DAYS, "days", "Fewer than this fails the run", run),
            p("Oldest saved state", forecast_run.MAX_GAP_DAYS, "days", "Older than this starts a full warm-up", run),
            p("Most provisional days", forecast_run.MAX_PROVISIONAL_DAYS, "days", "Days filled with forecast rain before the run fails", run),
            p("Oldest start level", forecast_run.STALE_START_DAYS, "days", "Beyond this the run is marked stale", run),
            p("Oldest weather run", fetch_hours(forecast_fetch.MAX_RUN_AGE), "hours", "Beyond this the run fails", fetch),
            p("Retry waits", ", ".join(map(str, forecast_fetch.BACKOFF_S)), "s", "Pauses between tries when Open-Meteo fails", fetch),
            p("Force", "off", "", "On writes a second run for the same weather run", run),
        ]},
        {"name": "Reservoir", "parameters": [
            p("Full reservoir level", forecast_core.FRL_M, "m", "Level flags compare with this", core),
            p("Hydraulics version", hyd.get("method_version", forecast_run.HYDRAULICS_METHOD_VERSION), "", "Spillway and outlet rating; design values, not validated", "data/reference/koyna_hydraulics.json"),
        ]},
        {"name": "Schedule and ingest", "parameters": [
            p("Forecast times", ", ".join(_find(".github/workflows/forecast.yml", r'cron: "([^"]+)"')), "cron, UTC", "GitHub Actions; the first good run of the day counts", ".github/workflows/forecast.yml"),
            p("Forecast start by the Worker", _find("apps/api/src/cron.ts", r"FORECAST_START_HOURS_UTC = \[([\d, ]+)\]")[0], "hour, UTC", "Hourly runs (at 20 past) that also start the forecast on GitHub", "apps/api/src/cron.ts"),
            p("Health check start by the Worker", _find("apps/api/src/cron.ts", r"HEALTH_CHECK_HOURS_UTC = \[([\d, ]+)\]")[0], "hour, UTC", "Hourly runs (at 20 past) that also start the health check on GitHub", "apps/api/src/cron.ts"),
            p("Forecast time limit", int(_find(".github/workflows/forecast.yml", r"timeout-minutes: (\d+)")[0]), "min", "The job is stopped after this", ".github/workflows/forecast.yml"),
            p("CWC ingest time", _find("apps/api/wrangler.toml", r'crons = \["([^"]+)"\]')[0], "cron, UTC", "Cloudflare Worker, every hour", "apps/api/wrangler.toml"),
            p("Ingest window", int(_find("apps/api/src/cron.ts", r"windowStart\(now, (\d+)\)")[0]), "days", "Days read again each hour, because CWC revises values", "apps/api/src/cron.ts"),
        ]},
    ]
    return {"note": "Generated by koyna_model.export_system_parameters. Do not edit.", "groups": groups}


def fetch_hours(d) -> int:
    return int(d.total_seconds() // 3600)


def render() -> str:
    return json.dumps(build(), indent=1, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    OUT.write_text(render(), encoding="utf-8", newline="\n")
    print(f"wrote {OUT.relative_to(ROOT)}")
