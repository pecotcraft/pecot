"""test-report.yml の system-tests の job の step が、system-integration.yml の同じ名前の job の写しであることを確かめる。"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import allure
import pytest
import yaml
from scenario import given_step, then_step, when_step

pytestmark = [allure.feature("CI-WORKFLOW-TEST_REPORT"), pytest.mark.component]

_WORKFLOWS = Path(__file__).resolve().parents[3] / ".github/workflows"

# 意図して違える所。1: system-integration.yml だけにある step。要約とログを扱う。
_MAIN_ONLY_STEPS = {"Write job summary", "Upload logs"}
# 2: test-report.yml だけにある step。レポートのコミットに切り替える。
_REPORT_ONLY_STEPS = {"Check out report commit"}
# 3: 名前だけが違う step（system-integration.yml の名前: test-report.yml の名前）。
_RENAMED = {"Run checks": "Run tests"}
# 4: tests の job と同じ形にする step。test_report_workflow.py が確かめる。
_SAME_AS_TESTS_JOB = {"Checkout", "Stage results", "Upload results", "Upload Cucumber Messages"}
# 5: run が違う step。テストは nx run で実行する。
_DIFFERENT_RUN = {"Run tests"}
# 6: テストが失敗しても job を失敗させず、結果をレポートに載せる。
_ADDED_KEYS = {"Run tests": {"continue-on-error": True}}
# 7: コンテナに渡さない変数。テストレベルと Scenario の指定と、system-integration.yml の artifact の名前。
_MAIN_ONLY_VARIABLES = {
    "CHECKS_NAME",
    "CHECKS_SLUG",
    "PECOT_TEST_LEVELS",
    "PECOT_TEST_FEATURES_SCENARIOS",
}
# 8: CI の処理のディレクトリ。リリースのコミットで場所が違うので、変数で参照する。
_CI_SCRIPT = re.compile(r'bash "\$CI_DIR/(bin/[a-z-]+\.sh)"')


def _job(workflow: str) -> dict[str, Any]:
    text = (_WORKFLOWS / workflow).read_text(encoding="utf-8")
    return yaml.safe_load(text)["jobs"]["system-tests"]


def _main_steps() -> dict[str, dict[str, Any]]:
    steps: dict[str, dict[str, Any]] = {}
    for step in _job("system-integration.yml")["steps"]:
        if step["name"] not in _MAIN_ONLY_STEPS:
            name = str(step["name"])
            steps[_RENAMED.get(name) or name] = step
    return steps


def _copied_steps() -> dict[str, dict[str, Any]]:
    steps = _job("test-report.yml")["steps"]
    return {s["name"]: s for s in steps if s["name"] not in _REPORT_ONLY_STEPS}


def _compared(name: str, step: dict[str, Any]) -> dict[str, Any]:
    return {
        "uses": step.get("uses"),
        "with": step.get("with"),
        "run": None
        if name in _DIFFERENT_RUN
        else _CI_SCRIPT.sub(r"tools/ci/\1", step.get("run", "")),
        "env": step.get("env", {}),
        "if": step.get("if"),
        "continue-on-error": step.get("continue-on-error"),
    }


@allure.title(
    "テストレポートの system-tests の job は、system-integration.yml と同じ step を同じ順に持つ"
)
def test_report_system_tests_has_the_main_steps_in_order() -> None:
    """`test-report.yml` の `system-tests` の job の step の並びのテストです。`system-integration.yml` だけの step を除いた名前の並びが、写しの step の並びと一致することを確認します。"""
    with given_step("system-integration.yml と test-report.yml の system-tests の job がある"):
        pass
    with when_step("両方の job の step の名前を読む"):
        source, copied = list(_main_steps()), list(_copied_steps())
    with then_step("step の名前と順番が一致する"):
        assert copied == source


@allure.title(
    "テストレポートが写した step は、action の版・run・env が system-integration.yml と一致する"
)
def test_report_system_tests_steps_match_main() -> None:
    """`system-integration.yml` から写した step の内容のテストです。`uses`・`with`・`run`・`env`・`if` が、このファイルの先頭に並ぶ違いを除いて一致することを確認します。"""
    with given_step("system-integration.yml と test-report.yml の system-tests の job がある"):
        source, copied = _main_steps(), _copied_steps()
    with when_step("tests の job と同じ形の step を除いて、step ごとの内容を読む"):
        names = [name for name in copied if name not in _SAME_AS_TESTS_JOB]
        expected = {n: _compared(n, {**source[n], **_ADDED_KEYS.get(n, {})}) for n in names}
        actual = {n: _compared(n, copied[n]) for n in names}
    with then_step("内容が一致し、env のキーを比べた step が 1 つ以上ある"):
        assert actual == expected
        assert any(step["env"] for step in actual.values())


@allure.title(
    "テストレポートが開発用のコンテナに渡すテスト環境の変数は、system-integration.yml と一致する"
)
def test_report_system_tests_passes_the_main_variables() -> None:
    """`system-tests` の job の `DEVCONTAINER_ENV` のテストです。`system-integration.yml` の並びから、テストレベルと Scenario の指定の変数を除いたものと一致することを確認します。"""
    with given_step("system-integration.yml と test-report.yml の system-tests の job がある"):
        pass
    with when_step("両方の job の DEVCONTAINER_ENV を読む"):
        source = _job("system-integration.yml")["env"]["DEVCONTAINER_ENV"].split()
        copied = _job("test-report.yml")["env"]["DEVCONTAINER_ENV"].split()
    with then_step("除く変数のほかは、同じ名前が同じ順に並ぶ"):
        assert copied == [name for name in source if name not in _MAIN_ONLY_VARIABLES]
