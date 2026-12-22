"""CI のテストスイートとキャッシュの対象にしない target の名前を、.githooks/src/nx-lanes.sh から読む。"""

from __future__ import annotations

import re
from pathlib import Path

_NX_LANES = Path(__file__).resolve().parents[3] / ".githooks" / "src" / "nx-lanes.sh"


def excluded_lane_targets() -> frozenset[str]:
    """nx-lanes.sh の `NX_LANE_EXCLUDED_TARGETS` の名前。"""
    match = re.search(
        r'^NX_LANE_EXCLUDED_TARGETS="([^"]*)"$',
        _NX_LANES.read_text(encoding="utf-8"),
        re.MULTILINE,
    )
    assert match, f"{_NX_LANES} に NX_LANE_EXCLUDED_TARGETS が無い"
    return frozenset(match.group(1).split())
