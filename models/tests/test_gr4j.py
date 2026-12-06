"""GR4J engine: strict mass balance. Run: python models/tests/test_gr4j.py"""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from koyna_model.gr4j import GR4J, simulate, uh_ordinates  # noqa: E402


def _forcing(n=1500, seed=1):
    rng = np.random.default_rng(seed)
    wet = rng.random(n) < 0.4
    P = np.where(wet, rng.gamma(0.8, 25.0, n), 0.0)  # includes heavy days
    E = 2 + 3 * (1 + np.sin(np.arange(n) * 2 * np.pi / 365)) / 2
    return P, E


def test_unit_hydrographs_conserve_mass():
    for x4 in (0.6, 1.0, 1.7, 3.3):
        uh1, uh2 = uh_ordinates(x4)
        assert abs(uh1.sum() - 1) < 1e-12 and abs(uh2.sum() - 1) < 1e-12


def test_step_balance_closes_without_exchange():
    P, E = _forcing()
    r = simulate(GR4J(x1=140, x2=0.0, x3=60, x4=1.4), P, E)
    assert np.abs(r["resid"]).max() < 1e-10
    assert np.all(r["X"] == 0)
    total = P.sum() - r["Ea"].sum() - r["Q"].sum() + r["X"].sum() - r["dS_total"]
    assert abs(total) < 1e-8 * P.sum()


def test_balance_closes_with_exchange_and_truncation():
    # strong negative exchange forces the classic max(0, ·) truncations — the applied exchange must be tracked
    P, E = _forcing(seed=7)
    r = simulate(GR4J(x1=300, x2=-8.0, x3=20, x4=2.2), P, E)
    assert np.abs(r["resid"]).max() < 1e-10
    assert r["X"].sum() < 0


def test_no_negative_flows_or_stores():
    P, E = _forcing(seed=3)
    m = GR4J(x1=120, x2=0.0, x3=80, x4=1.1)
    r = simulate(m, P, E)
    assert (r["Q"] >= 0).all() and (r["Ea"] >= 0).all()
    st = r["state"]
    assert 0 <= st.S <= m.x1 and st.R >= 0


if __name__ == "__main__":
    for name, f in list(globals().items()):
        if name.startswith("test_"):
            f(); print("ok", name)
