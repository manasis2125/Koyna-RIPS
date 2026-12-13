"""Committed forecast inputs. Reads only data/reference/forecast (no local data needed).
Run: python models/tests/test_forecast_refs.py"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from koyna_model.forecast_refs import load_forecast_refs  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
REF = REPO / "data/reference/forecast"


def test_refs_load():
    r = load_forecast_refs(REPO)
    assert 0.5 < r.x4 < 4.0 and 0.8 < r.m < 3.0 and r.x1 > 0 and r.x3 > 0
    assert set(r.factors["ecmwf_ifs025"]) == {0, 1, 2, 3}
    assert abs(r.points["cw"].sum() - 1) < 1e-6
    assert list(r.points.columns) == ["lat", "lon", "cw"]


def test_band_ordered():
    r = load_forecast_refs(REPO)
    assert set(r.band) == {0, 1, 2, 3}
    for lead, (p10, p90) in r.band.items():
        assert p10 < 1 < p90, (lead, p10, p90)


def test_no_cwc_columns():
    files = list(REF.iterdir())
    assert len(files) == 4
    for f in files:
        t = f.read_text(encoding="utf-8")
        for bad in ("cwc_", "FIN", "HHS", "clientIpAddress"):
            assert bad not in t, (f.name, bad)


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
