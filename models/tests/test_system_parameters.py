"""The admin Parameters page must show the settings the system really uses. Run: python models/tests/test_system_parameters.py"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from koyna_model.export_system_parameters import OUT, render  # noqa: E402


def test_file_matches_the_live_settings():
    assert OUT.read_text(encoding="utf-8") == render(), "stale: cd models && python -m koyna_model.export_system_parameters"


if __name__ == "__main__":
    test_file_matches_the_live_settings()
    print("ok test_file_matches_the_live_settings")
