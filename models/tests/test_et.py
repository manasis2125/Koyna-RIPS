"""ET checks against FAO-56 worked examples. Run: python -m pytest models/tests  (or python models/tests/test_et.py)"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from koyna_model import et  # noqa: E402


def test_fao56_example19_core_equation():
    # FAO-56 Example 19 (N'Diaye, Senegal, 1 Oct, 14–15 h): T 38 °C, RH 52 %, u2 3.3 m/s, Rn 1.749, G 0.175 → ET0 0.63 mm/h
    t = 38.0; es = et.sat_vp(t); ea = es * 0.52; gamma = 0.0673
    got = et.fao56_hourly(np.array([t]), es, ea, np.array([3.3]), np.array([1.749]), np.array([0.175]), gamma)[0]
    assert abs(got - 0.63) < 0.01, got


def test_extraterrestrial_radiation_example19():
    # same example: Ra = 3.543 MJ m⁻² h⁻¹ for 14:00–15:00 local standard time, lat 16°13'N, lon 16°15'W, Lz 15°W
    time = pd.Series(pd.to_datetime(["2026-10-01 15:00"]))
    ra = et.extraterrestrial_hourly(time, 16 + 13 / 60, -(16 + 15 / 60), tz_hours=-1.0)[0]
    assert abs(ra - 3.543) < 0.05, ra


def test_night_and_daily_totals_are_plausible():
    # 24 clear-ish hours at Koyna in April: daily ET0 should be ~5–8 mm, lake evaporation of similar order
    time = pd.Series(pd.date_range("2026-04-15 01:00", periods=24, freq="h"))
    hour = time.dt.hour.to_numpy()
    sw = np.clip(900 * np.sin(np.pi * (hour - 6.5) / 13), 0, None)
    t2m = 24 + 8 * np.sin(np.pi * (hour - 9) / 12)
    args = dict(t2m=t2m, rh=np.full(24, 45.0), wind10=np.full(24, 3.0), sw=sw, pressure_hpa=np.full(24, 930.0),
                time=time, lat=17.6, lon=73.7, elev=700.0)
    et0 = et.reference_et_hourly(**args).sum()
    ew = et.open_water_evap_hourly(**args).sum()
    # synthetic hot, dry, clear pre-monsoon day (≈27 MJ m⁻² d⁻¹ shortwave, RH 45 %):
    # Deccan April pan evaporation is ~10–12 mm/d, so open water above grass ET0 and below ~15 mm/d
    assert 4.5 < et0 < 9.5, et0
    assert et0 < ew < 15.0, (et0, ew)
    assert (et.reference_et_hourly(**args)[hour < 5] < 0.1).all()


def test_daily_penman_open_water_ratio_to_et0():
    # Open-water Penman is typically 1.0–1.5 × grass ET0. A unit slip (forgetting ÷λ on the 6.43 wind
    # function) inflates it to ~1.9×, which this test catches.
    time = pd.Series(pd.date_range("2026-04-15 01:00", periods=24, freq="h"))
    hour = time.dt.hour.to_numpy()
    g = pd.DataFrame({"time": time, "temperature_2m": 24 + 8 * np.sin(np.pi * (hour - 9) / 12),
                      "relative_humidity_2m": 45.0, "wind_speed_10m": 3.0,
                      "shortwave_radiation": np.clip(900 * np.sin(np.pi * (hour - 6.5) / 13), 0, None),
                      "surface_pressure": 930.0, "date": "d"})
    ew = et.open_water_evap_daily(g, 17.6, 73.7, 700.0)["ew_mm"].iloc[0]
    et0 = et.reference_et_hourly(g.temperature_2m, g.relative_humidity_2m, g.wind_speed_10m, g.shortwave_radiation,
                                 g.surface_pressure, g.time, 17.6, 73.7, 700.0).sum()
    assert 1.0 < ew / et0 < 1.5, (ew, et0)


if __name__ == "__main__":
    for name, f in list(globals().items()):
        if name.startswith("test_"):
            f(); print("ok", name)
