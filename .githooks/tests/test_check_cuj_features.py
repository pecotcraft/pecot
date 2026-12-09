"""check-cuj-features.mjs のテスト。

一時ディレクトリの `cuj/` に .feature を書き、hook を node で動かす。
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import allure
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import run_attached  # noqa: E402
from scenario import given_step, then_step, when_step  # noqa: E402

_HOOK = Path(__file__).resolve().parents[1] / "pre-commit" / "check-cuj-features.mjs"
_SEE = '(see "CUJ のテストの書式" in .claude/rules/test-conventions.md)'
_DOC = ('      """', "      依頼の文", '      """')
_WHEN = ("    When 利用者が次の依頼を送る", *_DOC)
_COMPLETE = (
    "Feature: w-help",
    "",
    "  Scenario: 着手の方法を尋ねると、w-help が答える",
    "    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる",
    "    And 流す先に手元を使う",
    *_WHEN,
    "    Then 子のセッションが w-help スキルを呼び出す",
    "    And 答えにエラーが無い",
)


def _feature(tmp_path: Path, lines: tuple[str, ...], name: str = "sample.feature") -> Path:
    path = tmp_path / "tests" / "cuj" / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path


def _run(*paths: Path) -> subprocess.CompletedProcess[str]:
    return run_attached(
        ["node", str(_HOOK), *map(str, paths)], capture_output=True, text=True, check=False
    )


@allure.title("{param_id}は、止めない")
@pytest.mark.parametrize(
    "lines",
    [
        _COMPLETE,
        (
            "Feature: w-help",
            "  Background:",
            "    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる",
            "  Scenario: 着手の方法を尋ねる",
            *_WHEN,
            "    Then 子のセッションが w-help スキルを呼び出す",
        ),
        (
            "Feature: w-help",
            "  Rule: 着手の方法",
            "    Background:",
            "      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる",
            "    Scenario: 着手の方法を尋ねる",
            *_WHEN,
            "      Then 子のセッションが w-help スキルを呼び出す",
        ),
        (
            "Feature: w-help",
            "  Scenario: 依頼の後にコマンドを実行する",
            "    Given 流す先に手元を使う",
            *_WHEN,
            "    And 利用者が次のコマンドを実行する",
            *_DOC,
            "    But 利用者が次の依頼を送る",
            *_DOC,
            "    Then 子のセッションが w-help スキルを呼び出す",
            "    But 答えにエラーが無い",
        ),
        (
            "Feature: w-help",
            "  Scenario Outline: <名前> を尋ねる",
            "    Given 流す先に手元を使う",
            *_WHEN,
            "    Then 子のセッションが <スキル> スキルを呼び出す",
            "    Examples:",
            "      | 名前 | スキル |",
            "      | 着手 | w-help |",
        ),
    ],
    ids=[
        "Given・When・Then がそろい、And で続けた文書",
        "Given を Background に書いた文書",
        "Rule の中の Background と Scenario が 1 つずつの文書",
        "When の後の And・But にも doc string がある文書",
        "Examples が 1 行の Scenario Outline の文書",
    ],
)
def test_passes_a_feature_in_format(tmp_path: Path, lines: tuple[str, ...]) -> None:
    """CUJ のテストの書式に合う `.feature` を hook に渡すテストです。Background・Rule・`And`・`But`・Examples が 1 行の Scenario Outline を含む形でも、終了コード 0 で終わり、何も出力しないことを確認します。"""
    with given_step("書式に合う .feature がある"):
        target = _feature(tmp_path, lines)
    with when_step("hook を動かす"):
        result = _run(target)
    with then_step("終了コード 0 で終わり、標準エラー出力に何も表示しない"):
        assert (result.returncode, result.stderr) == (0, "")


_TWO_SCENARIOS = (
    *_COMPLETE,
    "",
    "  Scenario: 2 つ目",
    "    Given 流す先に手元を使う",
    *_WHEN,
    "    Then 子のセッションが w-help スキルを呼び出す",
)
_FOUND_TWO = "found 2 scenarios; write exactly 1 Scenario"


@allure.title("{param_id}を、場所と欠けた部分を添えて止める")
@pytest.mark.parametrize(
    ("lines", "expected"),
    [
        (_TWO_SCENARIOS, [f"1: {_FOUND_TWO}"]),
        (
            (
                "Feature: w-help",
                "  Scenario Outline: <名前> を尋ねる",
                "    Given 流す先に手元を使う",
                *_WHEN,
                "    Then 子のセッションが <スキル> スキルを呼び出す",
                "    Examples:",
                "      | 名前 | スキル |",
                "      | 着手 | w-help |",
                "      | 作成 | w-help |",
            ),
            [f"1: {_FOUND_TWO}"],
        ),
        (
            (
                "Feature: w-help",
                "  Rule: 1 つ目",
                "    Scenario: 1 つ目",
                "      Given 流す先に手元を使う",
                *_WHEN,
                "      Then 答えが届く",
                "  Rule: 2 つ目",
                "    Scenario: 2 つ目",
                "      Given 流す先に手元を使う",
                *_WHEN,
                "      Then 答えが届く",
            ),
            [f"1: {_FOUND_TWO}"],
        ),
        (("Feature: w-help",), ["1: found 0 scenarios; write exactly 1 Scenario"]),
        (("# 中身の無い文書",), ["1: no Feature"]),
        (
            ("Feature: w-help", "  Scenario: a", "    Given x", "  文法に合わない行"),
            ["4: cannot parse:"],
        ),
        (
            ("Feature: w-help", "  Scenario: a", *_WHEN, "    Then 答えが届く"),
            ["2: missing Given step"],
        ),
        (
            ("Feature: w-help", "  Scenario: a", "    Given 流す先に手元を使う"),
            ["2: missing When and Then steps"],
        ),
        (
            (
                "Feature: w-help",
                "  Scenario: a",
                "    Given 流す先に手元を使う",
                "    Then 答えが届く",
                *_WHEN,
            ),
            ["2: steps out of order: Given, Then, When; expected Given, When, Then"],
        ),
        (
            (*_COMPLETE, *_WHEN, "    Then 2 回目の答えが届く"),
            [
                "3: steps out of order: Given, When, Then, When, Then; expected Given, When, Then",
            ],
        ),
        (
            (
                "Feature: w-help",
                "  Background:",
                *_WHEN,
                "  Scenario: a",
                "    Given 流す先に手元を使う",
                "    Then 答えが届く",
            ),
            ["7: steps out of order: When, Given, Then; expected Given, When, Then"],
        ),
        (
            (
                "Feature: w-help",
                "  Scenario: a",
                "    Given 流す先に手元を使う",
                "    When 利用者が次の依頼を送る",
                "    Then 答えが届く",
            ),
            ["4: When step 'When 利用者が次の依頼を送る' has no doc string"],
        ),
        (
            (
                "Feature: w-help",
                "  Scenario: a",
                "    Given 流す先に手元を使う",
                *_WHEN,
                "    And 利用者が次のコマンドを実行する",
                "    Then 答えが届く",
            ),
            ["8: When step 'And 利用者が次のコマンドを実行する' has no doc string"],
        ),
        (
            (
                "Feature: w-help",
                "  Scenario: a",
                "    * 流す先に手元を使う",
                *_WHEN,
                "    Then 答えが届く",
            ),
            [
                "2: missing Given step",
                "3: step '* 流す先に手元を使う' has no Given, When or Then kind",
            ],
        ),
        (
            (
                "Feature: w-help",
                "  Scenario: a",
                "    And 流す先に手元を使う",
                "    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる",
                *_WHEN,
                "    Then 答えが届く",
            ),
            ["3: step 'And 流す先に手元を使う' has no Given, When or Then kind"],
        ),
    ],
    ids=[
        "Scenario が 2 つある文書",
        "Examples が 2 行の Scenario Outline の文書",
        "Rule ごとに Scenario が 1 つずつある文書",
        "Scenario が無い文書",
        "Feature が無い文書",
        "Gherkin として読めない文書",
        "Given が無い文書",
        "When と Then が無い文書",
        "Then の後に When がある文書",
        "When・Then の後に When・Then をまた並べた文書",
        "Background の When が Scenario の Given より前に並ぶ文書",
        "When に doc string が無い文書",
        "When の後の And に doc string が無い文書",
        "* で書いた step がある文書",
        "And で始まる文書",
    ],
)
def test_stops_a_feature_out_of_format(
    tmp_path: Path, lines: tuple[str, ...], expected: list[str]
) -> None:
    """CUJ のテストの書式に合わない `.feature` を hook に渡すテストです。終了コード 1 で終わり、ファイルと行・欠けた部分・`.claude/rules/test-conventions.md` の節を、問題ごとに 1 行ずつ表示することを確認します。"""
    with given_step("書式に合わない .feature がある"):
        target = _feature(tmp_path, lines)
    with when_step("hook を動かす"):
        result = _run(target)
    with then_step("終了コード 1 で、問題ごとに場所と決まりの節を表示する"):
        assert result.returncode == 1
        errors = result.stderr.splitlines()
        assert len(errors) == len(expected), result.stderr
        for error, found in zip(errors, expected, strict=True):
            assert error.startswith(f"error: {target}:{found}"), error
            assert error.endswith(_SEE), error


@allure.title("複数のファイルを渡すと、書式に合わないファイルだけを表示して止める")
def test_reports_only_the_files_out_of_format(tmp_path: Path) -> None:
    """書式に合う `.feature` と合わない `.feature` を 1 回の hook の実行に渡すテストです。終了コード 1 で終わり、合わないファイルの問題だけを表示することを確認します。"""
    with given_step("書式に合うファイルと、Scenario が 2 つあるファイルがある"):
        good = _feature(tmp_path, _COMPLETE, "good.feature")
        bad = _feature(tmp_path, _TWO_SCENARIOS, "bad.feature")
    with when_step("2 つのファイルを hook に渡す"):
        result = _run(good, bad)
    with then_step("終了コード 1 で、Scenario が 2 つあるファイルだけを表示する"):
        assert result.returncode == 1
        assert (
            result.stderr
            == f"error: {bad}:1: {_FOUND_TWO} (each Examples row of a Scenario Outline counts as one) {_SEE}\n"
        )
