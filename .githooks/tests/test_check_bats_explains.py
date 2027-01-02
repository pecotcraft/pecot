"""check-bats-explains.py のテスト。一時ディレクトリに .bats を書き、hook に渡して結果を見る。"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

pytestmark = [allure.feature("GITHOOKS-HOOK-TEST_CODE"), pytest.mark.component_integration]

_HOOK = Path(__file__).resolve().parents[1] / "pre-commit" / "check-bats-explains.py"


def _write(tmp_path: Path, body: str) -> Path:
    target = tmp_path / "sample.bats"
    target.write_text("setup() {\n    bats_load_library pecot-bats\n}\n\n" + body, encoding="utf-8")
    return target


def _check(target: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(_HOOK), str(target)],
        capture_output=True,
        text=True,
        check=False,
    )


@allure.title("本体の先頭で説明の文字列を渡して explains を呼ぶ @test は止めない")
@pytest.mark.parametrize(
    "body",
    [
        '@test "題です" {\n    explains "説明です。"\n    true\n}\n',
        "@test '題です' {\n    explains '説明です。'\n    true\n}\n",
        '@test "題です" {\n    # 前置きのコメント\n    explains "説明です。"\n}\n',
        'check_one() {\n    explains "動的なテストの説明です。"\n    [ -n "$1" ]\n}\n'
        'bats_test_function --description "動的な題" -- check_one a\n',
        'function check_two {\n    explains "動的なテストの説明です。"\n}\n'
        "bats_test_function --tags a -- check_two\n",
        "helper() {\n    true\n}\n",
        '@test "題です" { explains "説明です。"; true; }\n',
        'check_three() { # @test\n    explains "コメントで印を付けたテストの説明です。"\n}\n',
    ],
    ids=[
        "double-quote",
        "single-quote",
        "comment-before",
        "dynamic",
        "dynamic-function",
        "no-test",
        "one-line",
        "test-comment",
    ],
)
def test_passes_when_explains_comes_first(tmp_path: Path, body: str) -> None:
    """bats のテストのファイルを hook に渡すテストです。どの `@test` と `bats_test_function` の関数も本体の先頭で `explains` を呼ぶ場合に、終了コード 0 で終わり、標準エラーに何も出力しないことを確認します。"""
    with given_step("bats のテストのファイルがある"):
        target = _write(tmp_path, body)
    with when_step("check-bats-explains.py をそのファイルに実行する"):
        result = _check(target)
    with then_step("終了コード 0 で終わり、標準エラーに何も出力しない"):
        assert (result.returncode, result.stderr) == (0, "")


@allure.title("{reason}@test を、場所と理由を添えて止める")
@pytest.mark.parametrize(
    ("body", "reason", "message"),
    [
        (
            '@test "題です" {\n    true\n}\n',
            "explains の無い",
            "本体の最初のコマンドが explains（説明）でない",
        ),
        (
            '@test "題です" {\n    run true\n    explains "説明です。"\n}\n',
            "explains が先頭でない",
            "本体の最初のコマンドが explains（説明）でない",
        ),
        (
            '@test "題です" {\n}\n',
            "本体が空の",
            "本体が空で、explains（説明）が無い",
        ),
        (
            '@test "題です" {\n    explains ""\n}\n',
            "空の説明を渡す",
            "explains に、1 行で書いた空でない文字列のリテラルを渡していない",
        ),
        (
            '@test "題です" {\n    explains "$DESCRIPTION"\n}\n',
            "変数で説明を渡す",
            "explains に、1 行で書いた空でない文字列のリテラルを渡していない",
        ),
        (
            '@test "題です" {\n    explains "1 行目です。\n2 行目です。"\n}\n',
            "説明が改行を含む",
            "explains に、1 行で書いた空でない文字列のリテラルを渡していない",
        ),
        (
            '@test "題です" { true; }\n',
            "1 行の本体で explains の無い",
            "本体の最初のコマンドが explains（説明）でない",
        ),
        (
            '@test "題です" {  # 前置きのコメント\n    true\n}\n',
            "題の後ろにコメントがあり、explains の無い",
            "本体の最初のコマンドが explains（説明）でない",
        ),
    ],
    ids=[
        "missing",
        "not-first",
        "empty-body",
        "empty",
        "variable",
        "newline",
        "one-line",
        "comment-after-brace",
    ],
)
def test_reports_test_without_explains(
    tmp_path: Path, body: str, reason: str, message: str
) -> None:
    """説明の付け方が決まりに合わない `@test` を hook に渡すテストです。終了コード 1 で終わり、`ファイル:行: 題: 理由` の形の行と、規約のファイルへの案内を出力することを確認します。"""
    with given_step("bats のテストのファイルがある"):
        target = _write(tmp_path, body)
    with when_step("check-bats-explains.py をそのファイルに実行する"):
        result = _check(target)
    with then_step("終了コード 1 で終わり、場所と理由の行と規約への案内を出力する"):
        assert result.returncode == 1
        assert result.stderr.splitlines()[0] == f"{tmp_path / 'sample.bats'}:5: 題です: {message}"
        assert ".claude/rules/test-titles.md" in result.stderr


@allure.title("関数で作るテストの本体が explains で始まらないと、関数名を添えて止める")
@pytest.mark.parametrize(
    ("body", "message"),
    [
        (
            'check_one() {\n    true\n}\nbats_test_function --description "題" -- check_one\n',
            "本体の最初のコマンドが explains（説明）でない",
        ),
        (
            'bats_test_function --description "題" -- check_one\n',
            "bats_test_function の関数の定義が無い",
        ),
        (
            "check_one() { # @test\n    true\n}\n",
            "本体の最初のコマンドが explains（説明）でない",
        ),
    ],
    ids=["no-explains", "no-definition", "test-comment"],
)
def test_reports_dynamic_test_without_explains(tmp_path: Path, body: str, message: str) -> None:
    """`bats_test_function` と `# @test` の印で、関数から作るテストを hook に渡すテストです。関数の本体が `explains` で始まらない場合と、定義が無い場合に、関数名と理由を添えて終了コード 1 で止めることを確認します。"""
    with given_step("bats のテストのファイルがある"):
        target = _write(tmp_path, body)
    with when_step("check-bats-explains.py をそのファイルに実行する"):
        result = _check(target)
    with then_step("終了コード 1 で終わり、関数名と理由の行を出力する"):
        assert result.returncode == 1
        assert result.stderr.splitlines()[0].endswith(f": check_one: {message}")
