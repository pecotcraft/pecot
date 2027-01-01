"""CI のテストスイートの target の名前の決まりを、.githooks/src/nx-lanes.sh から読む。"""

from __future__ import annotations

import re
from pathlib import Path

_NX_LANES = Path(__file__).resolve().parents[3] / ".githooks" / "src" / "nx-lanes.sh"


def _names(variable: str) -> frozenset[str]:
    match = re.search(
        rf'^{variable}="([^"]*)"$',
        _NX_LANES.read_text(encoding="utf-8"),
        re.MULTILINE,
    )
    assert match, f"{_NX_LANES} に {variable} が無い"
    return frozenset(match.group(1).split())


def excluded_lane_targets() -> frozenset[str]:
    """nx-lanes.sh の `NX_LANE_EXCLUDED_TARGETS` の名前。"""
    return _names("NX_LANE_EXCLUDED_TARGETS")


def extra_test_targets() -> frozenset[str]:
    """nx-lanes.sh の `NX_LANE_EXTRA_TEST_TARGETS` の名前。"""
    return _names("NX_LANE_EXTRA_TEST_TARGETS")


def outside_lane_targets() -> frozenset[str]:
    """nx-lanes.sh の `NX_LANE_OUTSIDE_TARGETS` の名前。"""
    return _names("NX_LANE_OUTSIDE_TARGETS")
