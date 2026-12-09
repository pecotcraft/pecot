"""配布の都合でプロジェクトごとに持つ scripts/tsc.mjs が、pecot-visual/cli のものと逐語で一致することを確かめる。"""

from __future__ import annotations

from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

_REPO_ROOT = Path(__file__).resolve().parents[2]
_REFERENCE = "plugins/pecot-visual/cli/scripts/tsc.mjs"
# .nx/nx-release/scripts/tsc.mjs は別の中身なので、この一覧に入れない。
_COPIES = (
    "plugins/pecot-visual/assets/slidev/scripts/tsc.mjs",
    "plugins/pecot-tools/cli/scripts/tsc.mjs",
    "plugins/pecot-workflow/cli/scripts/tsc.mjs",
    "libs/text-rules/scripts/tsc.mjs",
    "libs/workflow-core/scripts/tsc.mjs",
    "libs/interface-spec/scripts/tsc.mjs",
    "plugins/pecot-coordinator/scripts/tsc.mjs",
)


@allure.title("{relative} の tsc.mjs は、pecot-visual/cli の tsc.mjs と逐語で一致する")
@pytest.mark.parametrize("relative", _COPIES)
def test_tsc_mjs_は_pecot_visual_cli_と逐語一致する(relative: str) -> None:
    """配布の都合でプロジェクトごとに持つ `scripts/tsc.mjs` のテストです。各プロジェクトの写しが、`plugins/pecot-visual/cli/scripts/tsc.mjs` とバイト単位で一致することを確認します。"""
    with given_step(f"{relative} の tsc.mjs と、pecot-visual/cli の tsc.mjs がある"):
        copy_path = _REPO_ROOT / relative
        reference_path = _REPO_ROOT / _REFERENCE
    with when_step("2 つの tsc.mjs をバイト列で読む"):
        copy = copy_path.read_bytes()
        reference = reference_path.read_bytes()
    with then_step("2 つの中身が逐語で一致する"):
        assert copy == reference
