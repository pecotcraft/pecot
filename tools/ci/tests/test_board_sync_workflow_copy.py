"""このリポの board sync のワークフローが、packages/pecot-actions/workflows/pecot-board-sync.yml の写しであることを確かめる。"""

from __future__ import annotations

import re
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

_REPO_ROOT = Path(__file__).resolve().parents[3]
_TEMPLATE = "packages/pecot-actions/workflows/pecot-board-sync.yml"
_COPY = ".github/workflows/pecot-board-sync.yml"

# pecot の action のタグと前のパス（actions/）は、リリースが書き換える。タグは伏せ、前のパスは新しいパスに読み替える。
# ほかの action は版まで比べる（Dependabot が上げた写しの版は、dependabot-commit.yml が配布する側へ書き写す）
_ACTION_REF = re.compile(
    r"^(\s*(?:- )?uses: pecotcraft/pecot/)(?:packages/pecot-)?actions/([a-z-]+)@.*$", re.MULTILINE
)
# 写しは同じリポの pecot の action を `./packages/pecot-actions/<処理>` で呼ぶ。
# 配布する側の `pecotcraft/pecot/packages/pecot-actions/<処理>@<ref>` に読み替えて比べる
_LOCAL_ACTION = re.compile(r"^(\s*(?:- )?uses: )\./packages/pecot-actions/([a-z-]+)$", re.MULTILINE)
# このリポだけの step。前のコメントの行から空行の前までを比べない
_LOCAL_STEP = re.compile(
    r"^      # [^\n]*\n      - name: Use the previous path of the pecot actions\n(?:        [^\n]*\n)+\n",
    re.MULTILINE,
)
_USES_LINE = re.compile(r"^\s*(?:- )?uses: (\S+)(.*)$", re.MULTILINE)
_PINNED_USES = re.compile(r"^[^@\s]+@[0-9a-f]{40}$")
_TEMPLATE_PECOT_ACTION = re.compile(
    r"^pecotcraft/pecot/(?:packages/pecot-)?actions/[a-z-]+@pecot-actions/v\d+\.\d+\.\d+$"
)


def _mask_refs(text: str) -> str:
    return _ACTION_REF.sub(r"\1packages/pecot-actions/\2@<ref>", text)


def _to_template_uses(text: str) -> str:
    return _LOCAL_ACTION.sub(r"\1pecotcraft/pecot/packages/pecot-actions/\2@<ref>", text)


def _masked(path: str) -> str:
    return _to_template_uses(
        _mask_refs(_LOCAL_STEP.sub("", (_REPO_ROOT / path).read_text(encoding="utf-8")))
    )


@allure.title(
    "pecot の action の行は、@ の後ろのタグを伏せ字に、前のパスを新しいパスにし、ほかの action の版は残す"
)
def test_ignores_only_the_tag_of_a_pecot_action() -> None:
    """配布するワークフローとの比較で使う、pecot の action のタグを伏せる関数（`_mask_refs`）のテストです。pecot の action の行は、`@` 以降が `<ref>` に、前のパスが新しいパスに置き換わります。ほかの action の行と `run:` の行は変わらないことを確認します。"""
    with given_step("pecot の action・ほかの action・run の行がある"):
        pecot = "        uses: pecotcraft/pecot/actions/board-sync@pecot-actions/v1.3.1\n"
        dashed = "      - uses: pecotcraft/pecot/packages/pecot-actions/board-sync@pecot-actions/v1.3.1\n"
        other = "        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n"
        run = "        run: echo uses: x@y\n"
    with when_step("pecot の action のタグを伏せる関数を、それぞれの行に呼び出す"):
        masked_pecot = _mask_refs(pecot)
        masked_dashed = _mask_refs(dashed)
        masked_other = _mask_refs(other)
        masked_run = _mask_refs(run)
    with then_step("pecot の action のタグが伏せられ、パスが新しいパスになることを確かめる"):
        assert (
            masked_pecot
            == "        uses: pecotcraft/pecot/packages/pecot-actions/board-sync@<ref>\n"
        )
        assert (
            masked_dashed
            == "      - uses: pecotcraft/pecot/packages/pecot-actions/board-sync@<ref>\n"
        )
        assert masked_other == other
        assert masked_run == run


@allure.title(
    "同じリポの pecot の action の行は、配布するワークフローの pecot の action の行に読み替える"
)
def test_reads_a_local_pecot_action_as_the_one_of_the_template() -> None:
    """配布するワークフローとの比較で使う、pecot の action の参照を読み替える関数（`_to_template_uses`）のテストです。このリポのパスの行が、配布する形の行になることを確認します。"""
    with given_step("同じリポの pecot の action を呼ぶ行がある"):
        line = "        uses: ./packages/pecot-actions/board-sync\n"
    with when_step(
        "同じリポの pecot の action の行を、packages/pecot-actions/workflows/pecot-board-sync.yml の形に読み替える"
    ):
        read = _to_template_uses(line)
    with then_step(
        "packages/pecot-actions/workflows/pecot-board-sync.yml の pecot の action の行になることを確かめる"
    ):
        assert read == "        uses: pecotcraft/pecot/packages/pecot-actions/board-sync@<ref>\n"


@allure.title(
    "board sync のワークフローは、pecot の action のタグを除いて、配布するワークフローと一致する"
)
def test_workflow_is_a_copy_of_the_template() -> None:
    """`.github/workflows/pecot-board-sync.yml` が、配布するワークフローの写しであることのテストです。pecot の action のタグを伏せ、その参照を配布する形に読み替えると、両者が一致することを確認します。"""
    with given_step(
        "写しと packages/pecot-actions/workflows/pecot-board-sync.yml のファイルがある"
    ):
        pass
    with when_step(
        "写しと packages/pecot-actions/workflows/pecot-board-sync.yml を、pecot の action のタグを伏せて読む"
    ):
        copy = _masked(_COPY)
        template = _masked(_TEMPLATE)
    with then_step(
        "写しが packages/pecot-actions/workflows/pecot-board-sync.yml と同じことを確かめる"
    ):
        assert copy == template, (
            f"{_COPY} が {_TEMPLATE} と違う。action の版だけが違うなら、`pnpm --dir packages/pecot-actions run sync-template-pins --write` で書き写す。"
            f"ほかの違いは `cp {_TEMPLATE} {_COPY}` で写し直し、pecot の action を `./packages/pecot-actions/<処理>` に替える"
        )


@allure.title("{path} は、npm のパッケージを呼ぶ step を持たない")
@pytest.mark.parametrize("path", [_COPY, _TEMPLATE])
def test_no_step_runs_the_npm_package(path: str) -> None:
    """写しと packages/pecot-actions/workflows/pecot-board-sync.yml で、pecot の処理の呼び方のテストです。`@pecot/workflow-mcp` を npx で呼ぶ行が存在しないことを確認します。"""
    with given_step(f"{path} のワークフローのファイルがある"):
        pass
    with when_step("ワークフローを読む"):
        text = (_REPO_ROOT / path).read_text(encoding="utf-8")
    with then_step("npm の package を呼ぶ行が無いことを確かめる"):
        assert "@pecot/workflow-mcp" not in text


@allure.title("{path} は pecot の action を呼び、ほかの action を 40 桁の SHA で固定する")
@pytest.mark.parametrize(
    ("path", "pecot_action"),
    [
        (_COPY, re.compile(r"^\./packages/pecot-actions/[a-z-]+$")),
        (_TEMPLATE, _TEMPLATE_PECOT_ACTION),
    ],
)
def test_every_action_is_pinned(path: str, pecot_action: re.Pattern[str]) -> None:
    """写しと packages/pecot-actions/workflows/pecot-board-sync.yml の、`uses:` の行のテストです。pecot の action を呼ぶ行があり、ほかの action がすべて 40 桁の SHA で固定されていることを確認します。"""
    with given_step(f"{path} のワークフローのファイルがある"):
        pass
    with when_step("ワークフローの uses の行を集める"):
        text = (_REPO_ROOT / path).read_text(encoding="utf-8")
        uses = [match[0] for match in _USES_LINE.findall(text)]
    with then_step(
        "pecot の action を呼び、ほかの action が 40 桁の SHA で固定されていることを確かめる"
    ):
        assert uses, (
            f"{path} に `uses:` の行が無い。正規表現 _USES_LINE が当たらなくなっていないか確かめる"
        )
        assert any(pecot_action.match(u) for u in uses), f"{path} が pecot の action を呼んでいない"
        unpinned = [u for u in uses if not (_PINNED_USES.match(u) or pecot_action.match(u))]
        assert not unpinned, (
            f"{path} の action が 40 桁の SHA で固定されていない: {unpinned}。`owner/repo@<40 桁の hex>` にそろえる"
        )
