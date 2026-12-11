"""Data root: KOYNA_DATA_DIR if set, else <repo>/data. Lets CI/worktrees read the git-ignored local data."""
from __future__ import annotations

import os
from pathlib import Path


def data_root() -> Path:
    v = os.environ.get("KOYNA_DATA_DIR")
    return Path(v) if v else Path(__file__).resolve().parents[2] / "data"
