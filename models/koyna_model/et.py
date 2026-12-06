"""Hourly evapotranspiration.

  reference_et_hourly()   FAO-56 Penman–Monteith, hourly form (Allen et al. 1998, eq. 53):
                          short grass, albedo 0.23, G = 0.1·Rn (day) / 0.5·Rn (night).
                          Land potential ET for the rainfall–runoff model = ET0 (crop coefficients later, from LULC).
  open_water_evap_hourly() Penman (1948/1956) open-water evaporation: albedo 0.06, wind function
                          f(u) = 6.43·(1 + 0.536·u2) MJ m⁻² d⁻¹ kPa⁻¹ (÷ λ for mm). Used for the reservoir surface × A(h).
                          v1 assumes no lake heat storage (G = 0); a deep reservoir releases stored heat after the
                          monsoon, so v1 is expected to underestimate Oct–Feb lake evaporation (see MODEL_MASS_BALANCE).

Inputs per hour (Open-Meteo conventions — values describe the PRECEDING hour):
  t2m °C, rh %, wind10 m/s (10 m), sw W m⁻² (mean shortwave), pressure hPa, time (IST hour-end), lat °, elev m.
All outputs in mm per hour.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

SIGMA_H = 2.043e-10  # Stefan–Boltzmann, MJ m⁻² K⁻⁴ h⁻¹
GSC = 0.0820         # solar constant, MJ m⁻² min⁻¹
LAMBDA = 2.45        # latent heat, MJ kg⁻¹


def sat_vp(t):
    return 0.6108 * np.exp(17.27 * t / (t + 237.3))


def slope_vp(t):
    return 4098.0 * sat_vp(t) / (t + 237.3) ** 2


def wind_2m(u10):
    return u10 * 4.87 / np.log(67.8 * 10.0 - 5.42)


def extraterrestrial_hourly(time: pd.Series, lat_deg: float, lon_deg: float, tz_hours: float = 5.5) -> np.ndarray:
    """Ra for the hour ENDING at `time` (FAO-56 eq. 28–33), MJ m⁻² h⁻¹."""
    t = pd.to_datetime(time)
    J = t.dt.dayofyear.to_numpy()
    mid = (t.dt.hour.to_numpy() + t.dt.minute.to_numpy() / 60.0) - 0.5  # midpoint of the hour, local clock
    phi = np.radians(lat_deg)
    dr = 1 + 0.033 * np.cos(2 * np.pi * J / 365)
    delta = 0.409 * np.sin(2 * np.pi * J / 365 - 1.39)
    b = 2 * np.pi * (J - 81) / 364
    sc = 0.1645 * np.sin(2 * b) - 0.1255 * np.cos(b) - 0.025 * np.sin(b)
    lz = -tz_hours * 15.0 % 360  # FAO convention: degrees west of Greenwich
    lm = -lon_deg % 360
    w = np.pi / 12 * ((mid + 0.06667 * (lz - lm) + sc) - 12)
    w1, w2 = w - np.pi / 24, w + np.pi / 24
    ws = np.arccos(np.clip(-np.tan(phi) * np.tan(delta), -1, 1))
    w1 = np.clip(w1, -ws, ws); w2 = np.clip(w2, -ws, ws)
    ra = 12 * 60 / np.pi * GSC * dr * ((w2 - w1) * np.sin(phi) * np.sin(delta) + np.cos(phi) * np.cos(delta) * (np.sin(w2) - np.sin(w1)))
    return np.maximum(ra, 0.0)


def net_radiation_hourly(sw_wm2, t2m, ea, ra, elev, albedo):
    """Rn (MJ m⁻² h⁻¹) from measured/forecast shortwave; night-time cloudiness from the last daylight ratio."""
    rs = np.asarray(sw_wm2, dtype=float) * 0.0036
    rso = (0.75 + 2e-5 * elev) * np.asarray(ra, dtype=float)
    ratio = np.where(rso > 0.05, np.clip(rs / np.where(rso > 0, rso, 1), 0.25, 1.0), np.nan)
    ratio = pd.Series(ratio).ffill().fillna(0.7).to_numpy()  # carry daytime cloud ratio through the night
    rnl = SIGMA_H * (np.asarray(t2m) + 273.16) ** 4 * (0.34 - 0.14 * np.sqrt(ea)) * (1.35 * ratio - 0.35)
    return (1 - albedo) * rs - rnl


def reference_et_hourly(t2m, rh, wind10, sw, pressure_hpa, time, lat, lon, elev) -> np.ndarray:
    t2m = np.asarray(t2m, float); es = sat_vp(t2m); ea = es * np.clip(np.asarray(rh, float), 0, 100) / 100
    u2 = wind_2m(np.asarray(wind10, float)); gamma = 0.000665 * np.asarray(pressure_hpa, float) / 10
    ra = extraterrestrial_hourly(time, lat, lon)
    rn = net_radiation_hourly(sw, t2m, ea, ra, elev, albedo=0.23)
    day = ra > 0
    g = np.where(day, 0.1, 0.5) * rn
    return fao56_hourly(t2m, es, ea, u2, rn, g, gamma)


def fao56_hourly(t2m, es, ea, u2, rn, g, gamma):
    """FAO-56 eq. 53 (mm h⁻¹)."""
    d = slope_vp(t2m)
    et0 = (0.408 * d * (rn - g) + gamma * 37.0 / (t2m + 273.0) * u2 * (es - ea)) / (d + gamma * (1 + 0.34 * u2))
    return np.maximum(et0, 0.0)


SIGMA_D = 4.903e-9  # MJ m⁻² K⁻⁴ d⁻¹


def open_water_evap_daily(g: pd.DataFrame, lat: float, lon: float, elev: float, day_col: str = "date") -> pd.DataFrame:
    """Penman (1956) open-water evaporation on DAILY means — the form its wind function was calibrated for.

    g: hourly rows for one grid point with columns time, temperature_2m, relative_humidity_2m, wind_speed_10m,
       shortwave_radiation, surface_pressure and a day key `day_col`. Returns day_col, ew_mm (mm/day).
    """
    g = g.copy()
    t = g["temperature_2m"].to_numpy(float)
    g["ea"] = sat_vp(t) * np.clip(g["relative_humidity_2m"].to_numpy(float), 0, 100) / 100
    g["ra"] = extraterrestrial_hourly(g["time"], lat, lon)
    g["rs"] = g["shortwave_radiation"].to_numpy(float) * 0.0036
    d = g.groupby(day_col).agg(tmax=("temperature_2m", "max"), tmin=("temperature_2m", "min"), tmean=("temperature_2m", "mean"),
                               ea=("ea", "mean"), u10=("wind_speed_10m", "mean"), p=("surface_pressure", "mean"),
                               rs=("rs", "sum"), ra=("ra", "sum"), n=("time", "size"))
    es = (sat_vp(d["tmax"]) + sat_vp(d["tmin"])) / 2
    rso = (0.75 + 2e-5 * elev) * d["ra"]
    ratio = np.clip(d["rs"] / rso.where(rso > 0), 0.25, 1.0)
    rnl = SIGMA_D * (((d["tmax"] + 273.16) ** 4 + (d["tmin"] + 273.16) ** 4) / 2) * (0.34 - 0.14 * np.sqrt(d["ea"])) * (1.35 * ratio - 0.35)
    rn = (1 - 0.06) * d["rs"] - rnl
    gamma = 0.000665 * d["p"] / 10
    delta = slope_vp(d["tmean"])
    u2 = wind_2m(d["u10"])
    # Shuttleworth (1993): E = [Δ·Rn + γ·6.43·(1 + 0.536·u2)·(es − ea)] / [λ·(Δ + γ)], 6.43 in MJ m⁻² d⁻¹ kPa⁻¹
    ew = (delta * rn + gamma * 6.43 * (1 + 0.536 * u2) * (es - d["ea"])) / (LAMBDA * (delta + gamma))
    out = pd.DataFrame({day_col: d.index, "ew_mm": np.maximum(ew.to_numpy(), 0.0), "n": d["n"].to_numpy()})
    return out


def open_water_evap_hourly(t2m, rh, wind10, sw, pressure_hpa, time, lat, lon, elev) -> np.ndarray:
    t2m = np.asarray(t2m, float); es = sat_vp(t2m); ea = es * np.clip(np.asarray(rh, float), 0, 100) / 100
    u2 = wind_2m(np.asarray(wind10, float)); gamma = 0.000665 * np.asarray(pressure_hpa, float) / 10
    ra = extraterrestrial_hourly(time, lat, lon)
    rn = net_radiation_hourly(sw, t2m, ea, ra, elev, albedo=0.06)
    d = slope_vp(t2m)
    rad = d / (d + gamma) * rn / LAMBDA                                   # mm h⁻¹
    aero = gamma / (d + gamma) * 6.43 * (1 + 0.536 * u2) * (es - ea) / (24 * LAMBDA)  # mm h⁻¹ (6.43 is MJ-based)
    return np.maximum(rad + aero, 0.0)
