"""Lead-time- and model-dependent rain bias correction for the 90 h forecast, verified on inflow.

Why: the rain multiplier m (calibrate.py) was fitted on the ECMWF IFS *archive* (short-lead stitched
forecasts). A real forecast at +72 h has a different bias, and GFS has its own. Without correcting each
model at each lead time, the forecast inflow inherits that bias.

Data: Open-Meteo Previous Runs API. For a valid hour, `precipitation` is the latest run (lead day 0) and
`precipitation_previous_dayN` is the run issued N days earlier (lead day N). Lead days 0–3 cover 0–96 h ⊇ 90 h.
Availability (checked 2026-12-06): ecmwf_ifs (9 km HRES) from ~2026-01, ecmwf_ifs025 (0.25° open data) and
gfs_global (GFS 0.25°) from 2024-04, ecmwf_aifs025_single from 2025-07.

Reference rain ("truth" for the model): calibrated archive rain m·P_archive — the forcing under which the
calibrated GR4J reproduces observed inflow. Correction: multiplicative k[model, lead] = Σ truth / Σ forecast
over Jun–Oct of the training years; tested on the held-out monsoon.

Verification on inflow: for every issue day t, the GR4J state is taken from the run on truth rain up to t
(a perfect initial state), then the model runs 4 days on the forecast rain (lead 0..3). Compared with
back-calculated inflow at each lead, against two baselines: persistence (I_t) and perfect rain (truth rain).

usage: python -m koyna_model.forecast_bias            (run from models/)
"""
from __future__ import annotations

import copy
import json
import urllib.parse
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

from .calibrate import AREA_KM2, MONSOON, load_inputs
from .forcing import _get, cwc_day
from .paths import data_root
from .gr4j import GR4J

ROOT = Path(__file__).resolve().parents[2]
DATA = data_root()
CACHE = DATA / "forcing/prevruns"
API = "https://previous-runs-api.open-meteo.com/v1/forecast"
LEADS = (0, 1, 2, 3)
MODELS = {  # name: (first usable day, training monsoons, test monsoon)
    "ecmwf_ifs025": (date(2024, 4, 1), (2024, 2025), 2026),
    "gfs_global": (date(2024, 4, 1), (2024, 2025), 2026),
    "ecmwf_aifs025_single": (date(2025, 7, 1), (2025, 2025), 2026),
    "ecmwf_ifs": (date(2026, 1, 15), (2026, 2026), 2026),  # one monsoon only: in-sample, reported as such
}
VARS = ["precipitation"] + [f"precipitation_previous_day{k}" for k in LEADS[1:]]


def catchment_points() -> pd.DataFrame:
    """Grid points (lat, lon) with their weight cw in the catchment-mean rain; cw sums to 1."""
    w = pd.read_csv(DATA / "forcing/unit_weights.csv")
    gj = json.loads((DATA / "gis/delineation/koyna_units_v2.geojson").read_text())
    area = pd.Series({x["properties"]["code"]: x["properties"]["area_km2"] for x in gj["features"]})
    w["cw"] = w["weight"] * w["unit"].map(area) / area.sum()  # point weight in the catchment mean
    return w.groupby(["lat", "lon"], as_index=False)["cw"].sum()


def fetch(model: str, start: date, end: date) -> pd.DataFrame:
    """Daily (CWC day) catchment-mean rain per lead for one model, cached."""
    f = CACHE / f"{model}_{start}_{end}.csv"
    if f.exists():
        return pd.read_csv(f, parse_dates=["date"]).set_index("date")
    CACHE.mkdir(parents=True, exist_ok=True)
    pts = catchment_points()
    frames = []
    for i in range(0, len(pts), 25):
        ch = pts.iloc[i:i + 25]
        q = urllib.parse.urlencode({
            "latitude": ",".join(f"{v:.6f}" for v in ch.lat), "longitude": ",".join(f"{v:.6f}" for v in ch.lon),
            "start_date": start.isoformat(), "end_date": end.isoformat(), "hourly": ",".join(VARS),
            "models": model, "timezone": "Asia/Kolkata"})
        data = _get(f"{API}?{q}")
        for (_, p), o in zip(ch.iterrows(), data if isinstance(data, list) else [data]):
            h = pd.DataFrame(o["hourly"])
            h["time"] = pd.to_datetime(h["time"]) + pd.Timedelta(hours=1)  # Open-Meteo labels the hour start
            for v in VARS:
                h[v] = h[v] * p.cw
            frames.append(h)
    hr = pd.concat(frames).groupby("time")[VARS].sum(min_count=1)
    # a day counts only if all its hours exist for every point (min_count per hour = 1 → check coverage)
    cover = pd.concat(frames).groupby("time")[VARS].count().min(axis=1) == len(pts)
    hr = hr[cover]
    hr["date"] = cwc_day(hr.index.to_series())
    day = hr.groupby("date")[VARS].agg(["sum", "count"])
    out = pd.DataFrame({f"lead{k}": day[(v, "sum")].where(day[(v, "count")] == 24) for k, v in zip(LEADS, VARS)})
    out.index.name = "date"
    out.to_csv(f, float_format="%.3f")
    return out


def lead_factor(fc: pd.Series, truth: pd.Series) -> float:
    """k = Σ truth / Σ forecast over days where both exist. A volume ratio, not a mean of daily ratios:
    daily ratios blow up on near-zero forecast days and would overweight drizzle."""
    a = pd.concat([fc, truth], axis=1).dropna()
    return float(a.iloc[:, 1].sum() / a.iloc[:, 0].sum())


def kge(s, o):
    r = np.corrcoef(s, o)[0, 1]
    return 1 - np.sqrt((r - 1) ** 2 + (s.std() / o.std() - 1) ** 2 + (s.mean() / o.mean() - 1) ** 2)


def nse(s, o):
    return 1 - ((s - o) ** 2).sum() / ((o - o.mean()) ** 2).sum()


def hindcast_days(d: pd.DataFrame, par: dict, fc: pd.DataFrame, k_by_lead: dict[int, float]) -> pd.DataFrame:
    """Per-day monsoon hindcast for one model: forecast inflow per lead next to derived inflow. No file writes.

    d = calibrate.load_inputs(); fc = fetch(...); k_by_lead = bias factor per lead. For every issue day t the GR4J
    state comes from the run on truth rain (m*P) up to t, then leads 0..3 run on k*forecast rain (valid t+1+k).
    Returns columns valid, lead, fc_inflow_cumecs, derived_inflow_cumecs (monsoon valid days, derived present)."""
    model = GR4J(par["x1"], 0.0, par["x3"], par["x4"])
    st = model.initial_state()
    states = {}
    for t, row in d.iterrows():
        model.step(st, par["rain_multiplier"] * row.P, row.E)
        states[t] = copy.deepcopy(st)
    j = d.join(fc, how="inner")
    out = []
    for t in j.index:
        valid = [t + pd.Timedelta(days=1 + k) for k in LEADS]
        if t not in states or not all(v in j.index for v in valid):
            continue
        rains = [j.at[v, f"lead{k}"] * k_by_lead[k] for k, v in zip(LEADS, valid)]
        if any(pd.isna(rains)):
            continue
        s = copy.deepcopy(states[t])
        for k, v, p in zip(LEADS, valid, rains):
            q = model.step(s, p, j.at[v, "E"])["Q"]
            o = d["ours_inflow_cumecs"].get(v, np.nan)
            if v.month in MONSOON and pd.notna(o):
                out.append({"valid": v, "lead": k, "fc_inflow_cumecs": (q * (AREA_KM2 - j.at[v, "A_lake"]) + p * j.at[v, "A_lake"]) * 1e3 / 86400,
                            "derived_inflow_cumecs": float(o)})
    return pd.DataFrame(out, columns=["valid", "lead", "fc_inflow_cumecs", "derived_inflow_cumecs"])


def main(end: date | None = None):
    par = json.loads((DATA / "model/gr4j_lumped_ecmwf.json").read_text())
    m = par["rain_multiplier"]
    d = load_inputs("ecmwf")
    d["truth"] = m * d["P"]
    end = end or d.index.max().date()
    mm2cms = AREA_KM2 * 1e3 / 86400

    # perfect-initial-state GR4J run on truth rain; keep the state at the end of every day
    model = GR4J(par["x1"], 0.0, par["x3"], par["x4"])
    st = model.initial_state()
    states, q_truth = {}, {}
    for t, row in d.iterrows():
        f = model.step(st, row.truth, row.E)
        q_truth[t] = f["Q"]
        states[t] = copy.deepcopy(st)

    def run_from(t0, rains, evap):
        s = copy.deepcopy(states[t0])
        return [model.step(s, p, e)["Q"] for p, e in zip(rains, evap)]

    def to_inflow(q_mm, p_mm, a_lake):
        return (q_mm * (AREA_KM2 - a_lake) + p_mm * a_lake) * 1e3 / 86400

    report, factors = [], {}
    for name, (start, train, test) in MODELS.items():
        fc = fetch(name, start, end)
        j = d.join(fc, how="inner")
        mon = j[j.index.month.isin(MONSOON)]
        tr = mon[(mon.index.year >= train[0]) & (mon.index.year <= train[1])]
        te = mon[mon.index.year == test]
        factors[name] = {}
        for k in LEADS:
            c = f"lead{k}"
            a, b = tr[[c, "truth"]].dropna(), te[[c, "truth"]].dropna()
            kf = lead_factor(a[c], a["truth"])
            factors[name][k] = kf
            report.append({"model": name, "lead_day": k, "k": kf, "n_train": len(a), "n_test": len(b),
                           "test_ratio_raw": b[c].sum() / b["truth"].sum(),
                           "test_ratio_corr": kf * b[c].sum() / b["truth"].sum(),
                           "test_r": np.corrcoef(b[c], b["truth"])[0, 1]})
    rain = pd.DataFrame(report)
    print("Rain vs calibrated truth (m·archive), Jun–Oct. k = Σtruth/Σforecast on training monsoons;")
    print("test = held-out monsoon 2026 (ecmwf_ifs and AIFS: train=test, in-sample).")
    print(rain.round(3).to_string(index=False))

    # inflow hindcast: issue t (state at end of day t), lead k valid on t+1+k
    print("\nInflow hindcast, monsoon 2026, vs back-calculated inflow (KGE / NSE by lead day; +24h … +96h):")
    rows = []
    for name in MODELS:
        fc = fetch(name, MODELS[name][0], end)
        j = d.join(fc, how="inner")
        for corr in (False, True):
            sims = {k: {} for k in LEADS}
            for t in j.index:
                if t.year != 2026 or t not in states:
                    continue
                valid = [t + pd.Timedelta(days=1 + k) for k in LEADS]
                if not all(v in j.index for v in valid):
                    continue
                rains = [j.at[v, f"lead{k}"] * (factors[name][k] if corr else m) for k, v in zip(LEADS, valid)]
                if any(pd.isna(rains)):
                    continue
                q = run_from(t, rains, [j.at[v, "E"] for v in valid])
                for k, v, qq, p in zip(LEADS, valid, q, rains):
                    if v.month in MONSOON:
                        sims[k][v] = to_inflow(qq, p, j.at[v, "A_lake"])
            for k in LEADS:
                s = pd.Series(sims[k]).dropna()
                o = d["ours_inflow_cumecs"].reindex(s.index)
                ok = o.notna()
                if ok.sum() < 30:
                    continue
                rows.append({"model": name, "rain": "lead-corrected k" if corr else "archive m only", "lead_day": k,
                             "KGE": kge(s[ok], o[ok]), "NSE": nse(s[ok], o[ok]),
                             "PBIAS%": 100 * (s[ok].sum() / o[ok].sum() - 1), "n": int(ok.sum())})
    # baselines on the same 2026 monsoon days
    obs = d["ours_inflow_cumecs"]
    for k in LEADS:
        days = [t for t in d.index if t.year == 2026 and t.month in MONSOON]
        per = obs.shift(1 + k).reindex(days)
        perfect = {}
        for v in days:
            t = v - pd.Timedelta(days=1 + k)
            if t not in states:
                continue
            seq = [v - pd.Timedelta(days=k - i) for i in range(k + 1)]
            q = run_from(t, d.loc[seq, "truth"], d.loc[seq, "E"])
            perfect[v] = to_inflow(q[-1], d.at[v, "truth"], d.at[v, "A_lake"])
        for lab, s in (("persistence", per), ("perfect rain", pd.Series(perfect))):
            s = s.dropna(); o = obs.reindex(s.index); ok = o.notna()
            rows.append({"model": "baseline", "rain": lab, "lead_day": k, "KGE": kge(s[ok], o[ok]),
                         "NSE": nse(s[ok], o[ok]), "PBIAS%": 100 * (s[ok].sum() / o[ok].sum() - 1), "n": int(ok.sum())})
    hind = pd.DataFrame(rows)
    print(hind.pivot_table(index=["model", "rain"], columns="lead_day", values=["KGE", "NSE"]).round(2).to_string())

    out = DATA / "model/forecast_rain_factors.json"
    out.write_text(json.dumps({"reference": f"calibrated archive rain, m={m:.3f}", "leads_days": list(LEADS),
                               "factors": factors, "note": "multiply forecast lead-day rain by k[model][lead]"},
                              indent=2))
    rain.to_csv(DATA / "model/forecast_rain_bias.csv", index=False, float_format="%.4f")
    hind.to_csv(DATA / "model/forecast_inflow_hindcast.csv", index=False, float_format="%.4f")
    print(f"\nwrote {out}")


if __name__ == "__main__":
    main()
