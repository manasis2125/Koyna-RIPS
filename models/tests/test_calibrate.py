"""Calibration kernel must be the same model as the mass-checked engine. Run: python models/tests/test_calibrate.py"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from koyna_model.calibrate import AREA_KM2, gr4j_q, inflow_cumecs  # noqa: E402
from koyna_model.gr4j import GR4J, simulate  # noqa: E402


def _forcing(n=1200, seed=3):
    rng = np.random.default_rng(seed)
    P = np.where(rng.random(n) < 0.45, rng.gamma(0.7, 40.0, n), 0.0)
    E = 2 + 3 * (1 + np.sin(np.arange(n) * 2 * np.pi / 365)) / 2
    return P, E


def test_fast_kernel_matches_engine():
    P, E = _forcing()
    for x1, x3, x4 in ((581.5, 20.4, 1.86), (120.0, 300.0, 0.7), (1400.0, 15.0, 3.9)):
        eng = simulate(GR4J(x1, 0.0, x3, x4), P, E)["Q"]
        assert np.abs(eng - gr4j_q(P, E, x1, x3, x4)).max() < 1e-9


def test_rain_multiplier_conserves_mass():
    """m scales the input only: the land balance still closes on m·P, and lake rain is m·P·A_lake exactly."""
    P, E = _forcing()
    m = 1.49
    r = simulate(GR4J(581.5, 0.0, 20.4, 1.86), m * P, E)
    assert abs((m * P).sum() - r["Ea"].sum() - r["Q"].sum() - r["dS_total"]) < 1e-8
    a_lake = np.full(len(P), 100.0)
    d = pd.DataFrame({"P": P, "A_lake": a_lake})
    q = inflow_cumecs(d, r["Q"], m)
    land = r["Q"] * (AREA_KM2 - 100.0) * 1e3 / 86400
    lake = m * P * 100.0 * 1e3 / 86400
    assert np.allclose(q, land + lake, atol=1e-9)


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
