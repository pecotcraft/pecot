"""Claude Code 用と Copilot CLI 用の marketplace.json の name・owner・plugins が対応することの確認。

Copilot の更新案内（plugin-update-notice.sh）は、Copilot キャッシュの marketplace.json の name を見る。
導入先の名前と違うと、案内は何も出さずに止まる。
pecot-c は claude.ai のプロジェクトの coordinator 向けで、Copilot CLI に当たる場所が無いので、Claude Code 用にだけ載せる。
"""

from __future__ import annotations

import json
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

_CLAUDE = ".claude-plugin/marketplace.json"
_COPILOT = ".github/plugin/marketplace.json"


@pytest.fixture
def manifests(script_dir: Path) -> tuple[dict, dict]:
    root = script_dir.parents[1]
    return (
        json.loads((root / _CLAUDE).read_text()),
        json.loads((root / _COPILOT).read_text()),
    )


@allure.title("Claude Code 用と Copilot CLI 用の marketplace.json は、name が pecot で一致する")
def test_name_matches(manifests) -> None:
    """`.claude-plugin/marketplace.json` と `.github/plugin/marketplace.json` の `name` のテストです。どちらも `pecot` で、2 つが一致していることを確認します。"""
    with given_step("Claude Code 用と Copilot CLI 用の marketplace.json がある"):
        manifest_pair = manifests
    with when_step("2 つの marketplace.json の内容を取り出す"):
        claude, copilot = manifest_pair
    with then_step("name が一致し、どちらも pecot になる"):
        assert claude["name"] == copilot["name"] == "pecot"


@allure.title("Claude Code 用と Copilot CLI 用の marketplace.json は、owner が一致する")
def test_owner_matches(manifests) -> None:
    """`.claude-plugin/marketplace.json` と `.github/plugin/marketplace.json` の `owner` のテストです。2 つが一致し、`owner.name` が `pecot` であることを確認します。"""
    with given_step("Claude Code 用と Copilot CLI 用の marketplace.json がある"):
        manifest_pair = manifests
    with when_step("2 つの marketplace.json の内容を取り出す"):
        claude, copilot = manifest_pair
    with then_step("owner が一致し、owner.name が pecot になる"):
        assert claude["owner"] == copilot["owner"]
        assert claude["owner"]["name"] == "pecot"


@allure.title(
    "Claude Code 用の marketplace.json の plugins は、Copilot CLI 用の plugins の後ろへ pecot-c を 1 つ加えた形と一致する"
)
def test_claude_plugins_are_copilot_plugins_plus_pecot_c(manifests) -> None:
    """`.claude-plugin/marketplace.json` と `.github/plugin/marketplace.json` の `plugins` のテストです。Claude Code 用が、Copilot CLI 用の `pecot-w`・`pecot-v`・`pecot-t` の後ろに `pecot-c` だけを加えた形であることを確認します。"""
    with given_step("Claude Code 用と Copilot CLI 用の marketplace.json がある"):
        manifest_pair = manifests
    with when_step("2 つの marketplace.json の内容を取り出す"):
        claude, copilot = manifest_pair
    with then_step(
        "Claude 用の plugins は、Copilot 用の plugins の後ろに pecot-c だけを加えた形になる"
    ):
        assert [p["name"] for p in copilot["plugins"]] == ["pecot-w", "pecot-v", "pecot-t"]
        assert claude["plugins"][:-1] == copilot["plugins"]
        assert claude["plugins"][-1]["name"] == "pecot-c"
        assert claude["plugins"][-1]["source"] == "./plugins/pecot-coordinator"
