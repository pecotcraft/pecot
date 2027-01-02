"""配布の都合でプロジェクトごとに持つ tsc.mjs が、pecot-visual/cli のものと逐語で一致することを確かめる。"""

from __future__ import annotations

from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

pytestmark = [allure.feature("CI-WORKFLOW-RELEASE"), pytest.mark.component]

_REPO_ROOT = Path(__file__).resolve().parents[3]
_REFERENCE = "plugins/pecot-visual/cli/bin/tsc.mjs"
_COPIES = (
    "plugins/pecot-visual/assets/slidev/scripts/tsc.mjs",
    "plugins/pecot-tools/cli/bin/tsc.mjs",
    "plugins/pecot-workflow/cli/bin/tsc.mjs",
    "libs/text-rules/bin/tsc.mjs",
    "libs/workflow-core/bin/tsc.mjs",
    "tools/docs-site/bin/tsc.mjs",
    "tools/living-docs/bin/tsc.mjs",
)


@allure.title("{relative} の tsc.mjs は、pecot-visual/cli の tsc.mjs と逐語で一致する")
@pytest.mark.parametrize("relative", _COPIES)
def test_tsc_mjs_は_pecot_visual_cli_と逐語一致する(relative: str) -> None:
    """配布の都合でプロジェクトごとに持つ `tsc.mjs` のテストです。各プロジェクトの写しが、`plugins/pecot-visual/cli/bin/tsc.mjs` とバイト単位で一致することを確認します。"""
    with given_step(f"{relative} の tsc.mjs と、pecot-visual/cli の tsc.mjs がある"):
        copy_path = _REPO_ROOT / relative
        reference_path = _REPO_ROOT / _REFERENCE
    with when_step("2 つの tsc.mjs をバイト列で読む"):
        copy = copy_path.read_bytes()
        reference = reference_path.read_bytes()
    with then_step("2 つの中身が逐語で一致する"):
        assert copy == reference
