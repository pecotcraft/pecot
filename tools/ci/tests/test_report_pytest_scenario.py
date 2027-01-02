"""シナリオの補助（src/test_report/pytest/scenario.py）のテスト。

補助を使うテストを pytest の子プロセスで `--alluredir` を付けて動かし、Allure の結果の step を読む。
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import allure
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import read_output, run_attached  # noqa: E402
from scenario import given_step, then_step, when_step  # noqa: E402

pytestmark = [allure.feature("CI-WORKFLOW-TEST_REPORT"), pytest.mark.component_integration]

_SCENARIO_DIR = Path(__file__).resolve().parents[1] / "src" / "test_report" / "pytest"

_HEADER = ("import allure", "from scenario import given_step, then_step, when_step", "", "")

_PASSING = (
    "def test_passing() -> None:",
    '    with given_step("値が 1 ある"):',
    "        value = 1",
    '    with when_step("値に 1 を足す"):',
    '        with allure.step("足し算をする"):',
    "            value += 1",
    '    with then_step("値が 2 になる"):',
    "        assert value == 2",
)

_FAILING = (
    "def test_failing() -> None:",
    '    with given_step("値が 1 ある"):',
    "        value = 1",
    '    with when_step("値に 1 を足す"):',
    "        value += 1",
    '    with then_step("値が 3 になる"):',
    "        assert value == 3",
)


def _run(tmp_path: Path, body: tuple[str, ...]) -> dict[str, Any]:
    suite = tmp_path / "suite"
    suite.mkdir()
    (suite / "test_sample.py").write_text("\n".join((*_HEADER, *body, "")), encoding="utf-8")
    results = tmp_path / "allure-results"
    run_attached(
        [
            sys.executable, "-m", "pytest", str(suite), "-q", "-p", "no:cacheprovider",
            "--rootdir", str(suite), "--alluredir", str(results),
            "-o", f"pythonpath='{_SCENARIO_DIR}'",
        ],
        cwd=tmp_path, capture_output=True, text=True, check=False,
    )  # fmt: skip
    [result] = [json.loads(read_output(path)) for path in results.glob("*-result.json")]
    return result


def _shape(steps: list[dict[str, Any]]) -> list[tuple[str, str, list[Any]]]:
    return [(step["name"], step["status"], _shape(step.get("steps", []))) for step in steps]


@allure.title("3 つの補助は、目印の付いた step を順に作り、入れ子の step を When の内側に入れる")
def test_helpers_make_marked_steps_in_order(tmp_path: Path) -> None:
    """`given_step`・`when_step`・`then_step` を順に使い、When の中で `allure.step` を入れ子にしたテストを、pytest の子プロセスで実行するテストです。Allure の結果の step が `Given:`・`When:`・`Then:` の目印付きの名前でこの順に並び、入れ子の step は目印なしで When の内側に入ります。どれも passed になることも確認します。"""
    with given_step(
        "3 つの補助を使い、When の中で allure.step を入れ子にした成功するテストのコードがある"
    ):
        pass
    with when_step("そのテストを、--alluredir を付けて子の pytest で実行する"):
        result = _run(tmp_path, _PASSING)
    with then_step(
        "step が目印付きの名前でこの順に並び、入れ子の step は目印なしで When の内側に入る"
    ):
        assert result["status"] == "passed"
        assert _shape(result["steps"]) == [
            ("Given: 値が 1 ある", "passed", []),
            ("When: 値に 1 を足す", "passed", [("足し算をする", "passed", [])]),
            ("Then: 値が 2 になる", "passed", []),
        ]


@allure.title("Then の中で assert が失敗すると、Then の step だけが failed になる")
def test_failed_assert_marks_only_the_then_step(tmp_path: Path) -> None:
    """Then の step の中で assert を失敗させたテストを、pytest の子プロセスで実行するテストです。テストの結果が failed になり、Then の step が failed、その前の Given と When の step が passed になることを確認します。"""
    with given_step("Then の中で assert が失敗するテストのコードがある"):
        pass
    with when_step("そのテストを、--alluredir を付けて子の pytest で実行する"):
        result = _run(tmp_path, _FAILING)
    with then_step("テストの結果が failed になり、Then の step だけが failed になる"):
        assert result["status"] == "failed"
        assert _shape(result["steps"]) == [
            ("Given: 値が 1 ある", "passed", []),
            ("When: 値に 1 を足す", "passed", []),
            ("Then: 値が 3 になる", "failed", []),
        ]
