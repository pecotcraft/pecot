"""check-test-levels.py のテスト。一時の git のリポに project とテストレベルの表を置き、hook に渡して結果を見る。"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

pytestmark = allure.feature("GITHOOKS-HOOK-TEST_CODE")

_HOOK = Path(__file__).resolve().parents[1] / "pre-commit" / "check-test-levels.py"

_FILES = {
    "plugins/p/project.json": "{}",
    "plugins/p/cli/src/a.test.ts": "",
    "plugins/p/cli/tests/b.test.ts": "",
    "plugins/p/cli/tests/c.test.mjs": "",
    "plugins/p/cli/tests/fixtures/d.test.ts": "",
    "plugins/p/cli/tests/e2e/h.test.ts": "",
    "plugins/p/hooks/tests/e.bats": "",
    ".githooks/project.json": "{}",
    ".githooks/tests/test_f.py": "",
    "tools/ci/src/test_report/pytest/pecot_fixtures.py": "",
    "tools/ci/tests/board-sync/handler.test.mjs": "",
}

_TABLES = {
    "plugins/p/test-levels.txt": (
        "# 表\ncomponent cli/\ncomponent-integration cli/tests/\nsystem cli/tests/e2e/\ncomponent-integration hooks/\n"
    ),
    ".githooks/test-levels.txt": "component-integration tests/\n",
}


def _prepare(tmp_path: Path, tables: dict[str, str]) -> None:
    for path, text in {**_FILES, **tables}.items():
        (tmp_path / path).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / path).write_text(text, encoding="utf-8")
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    subprocess.run(["git", "-C", str(tmp_path), "add", "."], check=True)


def _check(tmp_path: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(_HOOK), "--root", str(tmp_path)],
        capture_output=True,
        text=True,
        check=False,
    )


@allure.title(
    "すべてのテストのファイルのテストレベルが表で決まると、hook は何も出さずに 0 で終わる"
)
def test_passes_when_every_test_file_has_a_level(tmp_path: Path) -> None:
    """テストレベルの表がすべてのテストのファイルに当たる場合の、`check-test-levels.py` のテストです。fixture の中のテストのファイルも外側の表でテストレベルが決まり、テストでない補助と project に属さないファイルを見ずに、終了コード 0 で終わることを確認します。"""
    with given_step("すべてのテストのファイルに当たるテストレベルの表を置いた git のリポがある"):
        _prepare(tmp_path, _TABLES)
    with when_step("check-test-levels.py をそのリポに実行する"):
        result = _check(tmp_path)
    with then_step("終了コード 0 で終わり、標準エラーに何も出力しない"):
        assert (result.returncode, result.stderr) == (0, "")


@allure.title("{case}と、hook は {expected} を出して 1 で終わる")
@pytest.mark.parametrize(
    ("case", "tables", "expected"),
    [
        (
            "表の無い project がある",
            {"plugins/p/test-levels.txt": _TABLES["plugins/p/test-levels.txt"]},
            "error: .githooks/tests/test_f.py: test level is not decided",
        ),
        (
            "どの規則にも当たらないテストのファイルがある",
            {**_TABLES, "plugins/p/test-levels.txt": "component cli/\n"},
            "error: plugins/p/hooks/tests/e.bats: test level is not decided",
        ),
        (
            "テストレベルの名前が誤っている",
            {**_TABLES, ".githooks/test-levels.txt": "Component-integration tests/\n"},
            "error: .githooks/test-levels.txt:1: test level 'Component-integration' is not one of component, component-integration, system-integration, system",
        ),
        (
            "2 つに分かれない行がある",
            {**_TABLES, ".githooks/test-levels.txt": "component-integration tests/\ncomponent\n"},
            "error: .githooks/test-levels.txt:2: line is not '<test level> <path>'",
        ),
        (
            "どのファイルにも勝たない規則がある",
            {
                **_TABLES,
                ".githooks/test-levels.txt": "component-integration tests/\ncomponent scripts/\n",
            },
            "error: .githooks/test-levels.txt:2: no test file matches 'scripts/'",
        ),
        (
            "テストのファイルにいちばん近い project.json の横に表が無い",
            {
                **_TABLES,
                "plugins/p/cli/tests/fixtures/sub/project.json": "{}",
                "plugins/p/cli/tests/fixtures/sub/g.test.ts": "",
            },
            "error: plugins/p/cli/tests/fixtures/sub/g.test.ts: test level is not decided",
        ),
        (
            "どの規則にも当たらない bats のファイルがある",
            {**_TABLES, "plugins/p/scripts/tests/h.bats": ""},
            "error: plugins/p/scripts/tests/h.bats: test level is not decided",
        ),
    ],
    ids=["no-table", "no-match", "bad-level", "bad-line", "unused-rule", "nearest-project", "bats"],
)
def test_reports_problem_with_place(
    tmp_path: Path, case: str, tables: dict[str, str], expected: str
) -> None:
    """テストレベルの表に抜けや誤りがある場合の、`check-test-levels.py` のテストです。問題の場所と理由を 1 行で標準エラーに出力し、終了コード 1 で終わることを確認します。"""
    with given_step("テストレベルの表に抜けか誤りがある git のリポがある"):
        _prepare(tmp_path, tables)
    with when_step("check-test-levels.py をそのリポに実行する"):
        result = _check(tmp_path)
    with then_step("終了コード 1 で終わり、問題の場所と理由の行を標準エラーに出力する"):
        assert result.returncode == 1
        assert expected in result.stderr.splitlines()
