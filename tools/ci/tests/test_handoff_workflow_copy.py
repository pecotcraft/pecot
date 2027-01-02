"""このリポの引き継ぎのワークフローが、packages/pecot-actions/workflows/pecot-handoff.yml の写しであることを確かめる。"""

from __future__ import annotations

import re
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

pytestmark = [allure.feature("CI-WORKFLOW-SANDBOX_SYNC"), pytest.mark.component]

_REPO_ROOT = Path(__file__).resolve().parents[3]
_TEMPLATE = "packages/pecot-actions/workflows/pecot-handoff.yml"
_COPY = ".github/workflows/pecot-handoff.yml"

# pecot の action のタグと前のパス（actions/）は、リリースが書き換える。タグは伏せ、前のパスは新しいパスに読み替える。
# ほかの action は版まで比べる（Dependabot が上げた写しの版は、dependabot-commit.yml が配布する側へ書き写す）
_ACTION_REF = re.compile(
    r"^(\s*(?:- )?uses: pecotcraft/pecot/)(?:packages/pecot-)?actions/([a-z-]+)@.*$", re.MULTILINE
)
_USES_LINE = re.compile(r"^\s*(?:- )?uses: (\S+)", re.MULTILINE)
_PINNED_USES = re.compile(r"^[^@\s]+@[0-9a-f]{40}$")


def _masked(path: str) -> str:
    return _ACTION_REF.sub(
        r"\1packages/pecot-actions/\2@<ref>", (_REPO_ROOT / path).read_text(encoding="utf-8")
    )


@allure.title(
    "引き継ぎのワークフローは、pecot の action のタグを除いて packages/pecot-actions/workflows/pecot-handoff.yml と一致する"
)
def test_workflow_is_a_copy_of_the_template() -> None:
    """`.github/workflows/pecot-handoff.yml` が、配布するワークフローの写しであることのテストです。pecot の action のタグを伏せた内容が一致することを確認します。"""
    with given_step(
        "引き継ぎの写しと packages/pecot-actions/workflows/pecot-handoff.yml のファイルがある"
    ):
        pass
    with when_step(
        "写しと packages/pecot-actions/workflows/pecot-handoff.yml を、pecot の action のタグを伏せて読む"
    ):
        copy = _masked(_COPY)
        template = _masked(_TEMPLATE)
    with then_step(
        "写しが packages/pecot-actions/workflows/pecot-handoff.yml と同じことを確かめる"
    ):
        assert copy == template, (
            f"{_COPY} が {_TEMPLATE} と違う。action の版だけが違うなら、`pnpm --dir packages/pecot-actions run sync-template-pins --write` で書き写す。"
            f"ほかの違いは `cp {_TEMPLATE} {_COPY}` で写し直す"
        )


@allure.title("{path} の action は、すべて 40 桁の SHA で固定する")
@pytest.mark.parametrize("path", [_COPY, _TEMPLATE])
def test_every_action_is_pinned_to_a_full_sha(path: str) -> None:
    """写しと packages/pecot-actions/workflows/pecot-handoff.yml の、`uses:` の行のテストです。`uses:` の行が 1 件以上あり、すべての action が 40 桁の SHA で固定されていることを確認します。"""
    with given_step(f"{path} のワークフローのファイルがある"):
        pass
    with when_step("ワークフローの uses の行を集める"):
        text = (_REPO_ROOT / path).read_text(encoding="utf-8")
        uses = _USES_LINE.findall(text)
    with then_step("すべての action が 40 桁の SHA で固定されていることを確かめる"):
        assert uses, (
            f"{path} に `uses:` の行が無い。正規表現 _USES_LINE が当たらなくなっていないか確かめる"
        )
        unpinned = [u for u in uses if not _PINNED_USES.match(u)]
        assert not unpinned, (
            f"{path} の action が 40 桁の SHA で固定されていない: {unpinned}。`owner/repo@<40 桁の hex>` にそろえる"
        )
