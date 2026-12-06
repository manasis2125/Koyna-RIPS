"""Lead-factor arithmetic. Run: python models/tests/test_forecast_bias.py"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from koyna_model.forecast_bias import lead_factor  # noqa: E402


def test_factor_restores_volume():
    rng = np.random.default_rng(1)
    truth = pd.Series(rng.gamma(0.8, 30.0, 150))
    fc = truth * 0.4 * rng.uniform(0.5, 1.5, 150)  # dry, noisy forecast
    k = lead_factor(fc, truth)
    assert abs((k * fc).sum() - truth.sum()) < 1e-9


def test_factor_ignores_missing_days():
    truth = pd.Series([10.0, 20.0, 30.0, 40.0])
    fc = pd.Series([5.0, np.nan, 15.0, 20.0])  # day 2 missing: must not count on either side
    assert abs(lead_factor(fc, truth) - 80.0 / 40.0) < 1e-12


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
