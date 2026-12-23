"""test-report.yml の system-tests の job が、ci.yml の system-tests の job の step の写しであることを確かめる。"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import allure
import yaml
from scenario import given_step, then_step, when_step

_WORKFLOWS = Path(__file__).resolve().parents[3] / ".github/workflows"

# 意図して違える所。1: ci.yml だけにある step。前の run の結果（nx のキャッシュ）と、CI の要約・ログを扱う。
_CI_ONLY_STEPS = {
    "Find nx cache source",
    "Download nx cache",
    "Record nx cache download result",
    "Use previous result",
    "Write job summary",
    "Upload logs",
    "Upload nx cache",
}
# 2: test-report.yml だけにある step。レポートのコミットに切り替える。
_REPORT_ONLY_STEPS = {"Check out report commit"}
# 3: 名前だけが違う step（ci.yml の名前: test-report.yml の名前）。
_RENAMED = {"Run checks": "Run tests"}
# 4: tests の job と同じ形にする step。test_report_workflow.py が確かめる。
_SAME_AS_TESTS_JOB = {"Checkout", "Stage results", "Upload results"}
# 5: run が違う step。番号は PR でなく run の id から求め、テストは nx run で実行する。
_DIFFERENT_RUN = {"Set sandbox number", "Run tests"}
_DIFFERENT_ENV = {"Set sandbox number"}
# 6: 前の run の結果を使用する条件。
_PREVIOUS = " && steps.previous.outputs.used != 'true'"
_PREVIOUS_ONLY = "steps.previous.outputs.used != 'true'"
# 7: テストが失敗しても job を失敗させず、結果をレポートに載せる。
_ADDED_KEYS = {"Run tests": {"continue-on-error": True}}
# 8: コンテナに渡さない変数。nx のキャッシュと Scenario の指定と、ci.yml の artifact の名前。
_CI_ONLY_VARIABLES = {
    "CHECKS_NAME",
    "CHECKS_SLUG",
    "PECOT_CI_NX_CACHE",
    "PECOT_TEST_FEATURES_CACHE_ONLY",
    "PECOT_TEST_FEATURES_SCENARIOS",
}


def _job(workflow: str) -> dict[str, Any]:
    text = (_WORKFLOWS / workflow).read_text(encoding="utf-8")
    return yaml.safe_load(text)["jobs"]["system-tests"]


def _ci_steps() -> dict[str, dict[str, Any]]:
    steps: dict[str, dict[str, Any]] = {}
    for step in _job("ci.yml")["steps"]:
        if step["name"] not in _CI_ONLY_STEPS:
            name = str(step["name"])
            steps[_RENAMED.get(name) or name] = step
    return steps


def _copied_steps() -> dict[str, dict[str, Any]]:
    steps = _job("test-report.yml")["steps"]
    return {s["name"]: s for s in steps if s["name"] not in _REPORT_ONLY_STEPS}


def _condition(step: dict[str, Any]) -> str | None:
    condition = str(step.get("if", "")).replace(_PREVIOUS, "")
    return None if condition in ("", _PREVIOUS_ONLY) else condition


def _compared(name: str, step: dict[str, Any]) -> dict[str, Any]:
    env = step.get("env", {})
    return {
        "uses": step.get("uses"),
        "with": step.get("with"),
        "run": None if name in _DIFFERENT_RUN else step.get("run"),
        "env": None if name in _DIFFERENT_ENV else env,
        "if": _condition(step),
        "continue-on-error": step.get("continue-on-error"),
    }


@allure.title("テストレポートの system-tests の job は、ci.yml と同じ step を同じ順に持つ")
def test_report_system_tests_has_the_ci_steps_in_order() -> None:
    """`test-report.yml` の `system-tests` の job の step の並びのテストです。`ci.yml` だけの step を除いた名前の並びが、写しの step の並びと一致することを確認します。"""
    with given_step("ci.yml と test-report.yml の system-tests の job がある"):
        pass
    with when_step("両方の job の step の名前を読む"):
        ci, copied = list(_ci_steps()), list(_copied_steps())
    with then_step("step の名前と順番が一致する"):
        assert copied == ci


@allure.title("テストレポートが写した step は、action の版・run・env が ci.yml と一致する")
def test_report_system_tests_steps_match_ci() -> None:
    """`ci.yml` から写した step の内容のテストです。`uses`・`with`・`run`・`env`・`if` が、このファイルの先頭に並ぶ違いを除いて一致することを確認します。"""
    with given_step("ci.yml と test-report.yml の system-tests の job がある"):
        ci, copied = _ci_steps(), _copied_steps()
    with when_step("tests の job と同じ形の step を除いて、step ごとの内容を読む"):
        names = [name for name in copied if name not in _SAME_AS_TESTS_JOB]
        expected = {n: _compared(n, {**ci[n], **_ADDED_KEYS.get(n, {})}) for n in names}
        actual = {n: _compared(n, copied[n]) for n in names}
    with then_step("内容が一致し、env のキーを比べた step が 1 つ以上ある"):
        assert actual == expected
        assert any(step["env"] for step in actual.values())


@allure.title("テストレポートが開発用のコンテナに渡すテスト環境の変数は、ci.yml と一致する")
def test_report_system_tests_passes_the_ci_variables() -> None:
    """`system-tests` の job の `DEVCONTAINER_ENV` のテストです。`ci.yml` の並びから、nx のキャッシュと Scenario の指定の変数を除いたものと一致することを確認します。"""
    with given_step("ci.yml と test-report.yml の system-tests の job がある"):
        pass
    with when_step("両方の job の DEVCONTAINER_ENV を読む"):
        ci = _job("ci.yml")["env"]["DEVCONTAINER_ENV"].split()
        copied = _job("test-report.yml")["env"]["DEVCONTAINER_ENV"].split()
    with then_step("除く変数のほかは、同じ名前が同じ順に並ぶ"):
        assert copied == [name for name in ci if name not in _CI_ONLY_VARIABLES]
