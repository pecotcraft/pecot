"""このリポの github-ops のワークフローが、actions/workflows/pecot-github-ops.yml の写しであることを確かめる。"""

from __future__ import annotations

import re
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

_REPO_ROOT = Path(__file__).resolve().parents[3]
_TEMPLATE = "actions/workflows/pecot-github-ops.yml"
_COPY = ".github/workflows/pecot-github-ops.yml"

# pecot の action のタグはリリースが書き換えるので伏せる。ほかの action は版まで比べる（Dependabot が上げた写しの版は、dependabot-commit.yml が actions/workflows/ へ書き写す）
_ACTION_REF = re.compile(r"^(\s*(?:- )?uses: pecotcraft/pecot/actions/[a-z-]+)@.*$", re.MULTILINE)
# 写しは同じリポの pecot の action を `./actions/<処理>` で呼ぶ。actions/workflows/pecot-github-ops.yml の `pecotcraft/pecot/actions/<処理>@<ref>` に読み替えて比べる
_LOCAL_ACTION = re.compile(r"^(\s*(?:- )?uses: )\./actions/([a-z-]+)$", re.MULTILINE)
_USES_LINE = re.compile(r"^\s*(?:- )?uses: (\S+)(.*)$", re.MULTILINE)
_PINNED_USES = re.compile(r"^[^@\s]+@[0-9a-f]{40}$")
_TEMPLATE_PECOT_ACTION = re.compile(
    r"^pecotcraft/pecot/actions/[a-z-]+@pecot-actions/v\d+\.\d+\.\d+$"
)


def _mask_refs(text: str) -> str:
    return _ACTION_REF.sub(r"\1@<ref>", text)


def _to_template_uses(text: str) -> str:
    return _LOCAL_ACTION.sub(r"\1pecotcraft/pecot/actions/\2@<ref>", text)


def _masked(path: str) -> str:
    return _to_template_uses(_mask_refs((_REPO_ROOT / path).read_text(encoding="utf-8")))


@allure.title("pecot の action の行は、@ の後ろのタグだけを伏せ字にし、ほかの action の版は残す")
def test_ignores_only_the_tag_of_a_pecot_action() -> None:
    """actions/workflows/pecot-github-ops.yml との比較で使う、pecot の action のタグを伏せる関数（`_mask_refs`）のテストです。pecot の action の行の `@` 以降だけが `<ref>` に置き換わり、ほかの action の行と `run:` の行は変わらないことを確認します。"""
    with given_step("pecot の action・ほかの action・run の行がある"):
        pecot = "        uses: pecotcraft/pecot/actions/github-ops@pecot-actions/v1.3.1\n"
        dashed = "      - uses: pecotcraft/pecot/actions/github-ops@pecot-actions/v1.3.1\n"
        other = "        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n"
        run = "        run: echo uses: x@y\n"
    with when_step("pecot の action のタグを伏せる関数を、それぞれの行に呼び出す"):
        masked_pecot = _mask_refs(pecot)
        masked_dashed = _mask_refs(dashed)
        masked_other = _mask_refs(other)
        masked_run = _mask_refs(run)
    with then_step("pecot の action のタグだけが伏せられることを確かめる"):
        assert masked_pecot == "        uses: pecotcraft/pecot/actions/github-ops@<ref>\n"
        assert masked_dashed == "      - uses: pecotcraft/pecot/actions/github-ops@<ref>\n"
        assert masked_other == other
        assert masked_run == run


@allure.title(
    "同じリポの pecot の action の行は、actions/workflows/pecot-github-ops.yml の pecot の action の行に読み替える"
)
def test_reads_a_local_pecot_action_as_the_one_of_the_template() -> None:
    """actions/workflows/pecot-github-ops.yml との比較で使う、pecot の action の参照を読み替える関数（`_to_template_uses`）のテストです。`./actions/github-ops` の行が、配布する形の `pecotcraft/pecot/actions/github-ops@<ref>` になることを確認します。"""
    with given_step("同じリポの pecot の action を呼ぶ行がある"):
        line = "        uses: ./actions/github-ops\n"
    with when_step(
        "同じリポの pecot の action の行を、actions/workflows/pecot-github-ops.yml の形に読み替える"
    ):
        read = _to_template_uses(line)
    with then_step(
        "actions/workflows/pecot-github-ops.yml の pecot の action の行になることを確かめる"
    ):
        assert read == "        uses: pecotcraft/pecot/actions/github-ops@<ref>\n"


@allure.title(
    "github-ops のワークフローは、pecot の action のタグを除いて actions/workflows/pecot-github-ops.yml と一致する"
)
def test_workflow_is_a_copy_of_the_template() -> None:
    """`.github/workflows/pecot-github-ops.yml` が、actions/workflows/pecot-github-ops.yml の写しであることのテストです。pecot の action のタグを伏せ、その参照を配布する形に読み替えると、両者が一致することを確認します。"""
    with given_step("写しと actions/workflows/pecot-github-ops.yml のファイルがある"):
        pass
    with when_step(
        "写しと actions/workflows/pecot-github-ops.yml を、pecot の action のタグを伏せて読む"
    ):
        copy = _masked(_COPY)
        template = _masked(_TEMPLATE)
    with then_step("写しが actions/workflows/pecot-github-ops.yml と同じことを確かめる"):
        assert copy == template, (
            f"{_COPY} が {_TEMPLATE} と違う。action の版だけが違うなら、`pnpm --dir libs/actions run sync-template-pins --write` で actions/workflows/ へ書き写す。ほかの違いは `cp {_TEMPLATE} {_COPY}` で写し直し、pecot の action を `./actions/<処理>` に替える"
        )


@allure.title("{path} は、npm のパッケージを呼ぶ step を持たない")
@pytest.mark.parametrize("path", [_COPY, _TEMPLATE])
def test_no_step_runs_the_npm_package(path: str) -> None:
    """写しと actions/workflows/pecot-github-ops.yml で、pecot の処理の呼び方のテストです。`@pecot/workflow-mcp` を npx で呼ぶ行が存在しないことを確認します。"""
    with given_step(f"{path} のワークフローのファイルがある"):
        pass
    with when_step("ワークフローを読む"):
        text = (_REPO_ROOT / path).read_text(encoding="utf-8")
    with then_step("npm の package を呼ぶ行が無いことを確かめる"):
        assert "@pecot/workflow-mcp" not in text


@allure.title("{path} は pecot の action を呼び、ほかの action を 40 桁の SHA で固定する")
@pytest.mark.parametrize(
    ("path", "pecot_action"),
    [(_COPY, re.compile(r"^\./actions/[a-z-]+$")), (_TEMPLATE, _TEMPLATE_PECOT_ACTION)],
)
def test_every_action_is_pinned(path: str, pecot_action: re.Pattern[str]) -> None:
    """写しと actions/workflows/pecot-github-ops.yml の、`uses:` の行のテストです。pecot の action を呼ぶ行があり、ほかの action がすべて 40 桁の SHA で固定されていることを確認します。"""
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
