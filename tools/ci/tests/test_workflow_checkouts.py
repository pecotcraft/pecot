"""`.github/workflows/*.yml` の全履歴の checkout が、blob を読むものだけ取る形であることを固定する。

`fetch-depth: 0` は全部のブランチを取り、保管ブランチ pages-store（展開で数百 MB）も含む。
actions/checkout の入力 `filter: blob:none` で、blob は後から読むものだけ取る。
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import allure
import pytest
import yaml
from scenario import given_step, then_step, when_step

pytestmark = [allure.feature("CI-WORKFLOW-CI"), pytest.mark.component]

_WORKFLOWS = Path(__file__).resolve().parents[3] / ".github/workflows"


def _checkouts_with_full_history() -> list[tuple[str, dict[str, Any]]]:
    found: list[tuple[str, dict[str, Any]]] = []
    for path in sorted(_WORKFLOWS.glob("*.yml")):
        data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
        for job_id, job in (data.get("jobs") or {}).items():
            for step in job.get("steps") or []:
                if not str(step.get("uses", "")).startswith("actions/checkout@"):
                    continue
                with_ = step.get("with") or {}
                if with_.get("fetch-depth") == 0:
                    found.append((f"{path.name}:{job_id}:{step.get('name', '')}", with_))
    return found


@allure.title("全履歴を取得する checkout が、ワークフローに 1 つ以上存在する")
def test_full_history_checkouts_exist() -> None:
    """`.github/workflows/*.yml` に `fetch-depth: 0` の checkout が存在することを確認するテストです。存在しない場合は、次のテストが何も検証しないまま通ってしまうのを防ぎます。"""
    with given_step("ワークフローのファイルがリポにある"):
        pass
    with when_step("ワークフローから、全履歴を取得する checkout を集める"):
        found = _checkouts_with_full_history()
    with then_step("全履歴の checkout が 1 つ以上あることを確かめる"):
        assert found


@allure.title("全履歴を取得する checkout は、すべて `filter: blob:none` を指定している")
def test_full_history_checkouts_filter_blobs() -> None:
    """`fetch-depth: 0` で全履歴を取得する checkout のテストです。すべての checkout が `filter: blob:none` を指定し、指定が漏れているものが 1 件も存在しないことを確認します。"""
    with given_step("ワークフローのファイルがリポにある"):
        pass
    with when_step("全履歴の checkout のうち、filter: blob:none の無いものを集める"):
        missing = [
            label
            for label, with_ in _checkouts_with_full_history()
            if with_.get("filter") != "blob:none"
        ]
    with then_step("filter の無い checkout が無いことを確かめる"):
        assert missing == []
