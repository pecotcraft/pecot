"""check-test-levels.py のテスト。一時の git のリポにテストのファイルと target の設定を追跡し、hook を実行する。"""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

import allure
import pytest
from attach import run_attached
from scenario import given_step, then_step, when_step

pytestmark = [allure.feature("GITHOOKS-HOOK-TEST_CODE"), pytest.mark.component_integration]

_NAMES = "component, component-integration, system, system-integration"
_VITEST = "plugins/p/cli/tests/a.test.ts"
_BATS = "plugins/p/hooks/tests/b.bats"
_PYTEST = "tools/p/tests/test_c.py"
_PROJECT = "plugins/p/project.json"


def _vitest(level: str) -> str:
    return f"/**\n@module-tag {level}\n*/\n"


def _project(*declared: str) -> str:
    metadata = {"systemIntegrationTests": list(declared)}
    return json.dumps({"name": "p", "targets": {"lint": {}, "test-mcp": {"metadata": metadata}}})


_BATS_TAG = "# bats file_tags=feature:PV-HOOK-SESSION_START,component\n"
_PYTEST_MARK = (
    'pytestmark = [allure.feature("CI-WORKFLOW-RELEASE"), pytest.mark.component_integration]\n'
)


def _check(
    script_dir: Path, git_repo, git, files: dict[str, str]
) -> subprocess.CompletedProcess[str]:
    repo = git_repo()
    for rel, content in files.items():
        (repo / rel).parent.mkdir(parents=True, exist_ok=True)
        (repo / rel).write_text(content, encoding="utf-8")
    git(repo, "add", "-A")
    return run_attached(
        [str(script_dir / "check-test-levels.py")],
        cwd=repo,
        capture_output=True,
        text=True,
        check=False,
    )


@allure.title("{param_id}があると、何も出力せずに終了コード 0 で終わる")
@pytest.mark.parametrize(
    "files",
    [
        pytest.param({_VITEST: _vitest("component")}, id="タグが 1 つの vitest のファイル"),
        pytest.param({"tools/p/tests/a.test.mjs": _vitest("system")}, id="タグが 1 つの mjs のファイル"),
        pytest.param({_BATS: _BATS_TAG}, id="機能とテストレベルのタグが同じ行にある bats のファイル"),
        pytest.param(
            {_BATS: _BATS_TAG + 'bats_test_function --tags component --description "a" -- f\n'},
            id="bats_test_function にも同じタグがある bats のファイル",
        ),
        pytest.param({_PYTEST: _PYTEST_MARK}, id="機能とテストレベルが pytestmark に並ぶ pytest のファイル"),
        pytest.param({_PYTEST: "pytestmark = pytest.mark.component\n"}, id="pytestmark がマーク 1 つの pytest のファイル"),
        pytest.param(
            {_VITEST: _vitest("system-integration"), _PROJECT: _project(_VITEST)},
            id="target の設定に記載したシステム統合テストのファイル",
        ),
        pytest.param({_VITEST: 'import { test } from "node:test";\n'}, id="node:test で実行するファイル"),
        pytest.param({"tools/p/src/fixtures.py": ""}, id="テストではないファイル"),
    ],
)  # fmt: skip
def test_passes_when_the_level_is_decided(
    script_dir: Path, git_repo, git, files: dict[str, str]
) -> None:
    """テストのファイルのテストレベルを確認する `check-test-levels.py` のテストです。テストレベルが 1 つに決まるファイルと、確認の対象外のファイルで、終了コード 0 で終わることを確認します。"""
    with given_step("テストレベルの指定に誤りが無い git のリポの内容がある"):
        tracked = files
    with when_step("check-test-levels.py をそのリポに実行する"):
        result = _check(script_dir, git_repo, git, tracked)
    with then_step("終了コード 0 で終わり、標準エラーに何も出力しない"):
        assert (result.returncode, result.stderr) == (0, "")


@allure.title("{param_id}があると、ファイルのパスと理由を出力して終了コード 1 で終わる")
@pytest.mark.parametrize(
    ("files", "expected"),
    [
        pytest.param({_VITEST: ""}, f"{_VITEST}: test level is not specified; use one of {_NAMES}", id="タグの無い vitest のファイル"),
        pytest.param(
            {_BATS: "# bats file_tags=feature:PV-HOOK-SESSION_START\n"},
            f"{_BATS}: test level is not specified; use one of {_NAMES}",
            id="機能のタグだけの bats のファイル",
        ),
        pytest.param(
            {_PYTEST: 'pytestmark = allure.feature("CI-WORKFLOW-RELEASE")\n'},
            f"{_PYTEST}: test level is not specified; use one of {_NAMES}",
            id="機能だけを指定した pytest のファイル",
        ),
        pytest.param({_VITEST: _vitest("Component")}, f"{_VITEST}: test level 'Component' is not one of {_NAMES}", id="大文字のタグの vitest のファイル"),
        pytest.param({_BATS: "# bats file_tags=e2e\n"}, f"{_BATS}: test level 'e2e' is not one of {_NAMES}", id="タグが e2e の bats のファイル"),
        pytest.param(
            {_VITEST: _vitest("component") + _vitest("system")},
            f"{_VITEST}: 2 test levels are specified: component, system",
            id="2 つのタグがある vitest のファイル",
        ),
        pytest.param(
            {_BATS: "# bats file_tags=component, system\n"},
            f"{_BATS}: 2 test levels are specified: component, system",
            id="2 つのタグがある bats のファイル",
        ),
        pytest.param(
            {_PYTEST: "pytestmark = [pytest.mark.component, pytest.mark.system]\n"},
            f"{_PYTEST}: 2 test levels are specified: component, system",
            id="2 つのマークがある pytest のファイル",
        ),
        pytest.param(
            {_BATS: "# bats file_tags=component\n# bats file_tags=feature:PV-HOOK-SESSION_START\n"},
            f"{_BATS}:2: write all tags in one 'file_tags' line; bats uses only the last one",
            id="file_tags の行が 2 つある bats のファイル",
        ),
        pytest.param(
            {_VITEST: _vitest("component") + "it('a', { tags: ['system'] }, () => {})\n"},
            f"{_VITEST}:4: test level is specified for a single test; specify it for the whole file",
            id="1 件のテストにタグを指定した vitest のファイル",
        ),
        pytest.param(
            {_BATS: _BATS_TAG + "# bats test_tags=system\n"},
            f"{_BATS}:2: test level is specified for a single test; specify it for the whole file",
            id="1 件のテストにタグを指定した bats のファイル",
        ),
        pytest.param(
            {_PYTEST: "pytestmark = pytest.mark.component\n\n\n@pytest.mark.system\ndef test_a(): ...\n"},
            f"{_PYTEST}:4: test level is specified for a single test; specify it for the whole file",
            id="1 件のテストにマークを指定した pytest のファイル",
        ),
        pytest.param(
            {_PYTEST: "pytestmark = pytest.mark.component\n\n\nclass TestA:\n    pytestmark = pytest.mark.system\n"},
            f"{_PYTEST}:5: test level is specified for a single test; specify it for the whole file",
            id="クラスにマークを指定した pytest のファイル",
        ),
        pytest.param(
            {_BATS: _BATS_TAG + 'bats_test_function --description "a" -- f\n'},
            f"{_BATS}:2: bats_test_function needs '--tags component'; bats does not apply file_tags to it",
            id="bats_test_function にタグの無い bats のファイル",
        ),
        pytest.param(
            {_BATS: _BATS_TAG + 'bats_test_function --tags system --description "a" -- f\n'},
            f"{_BATS}:2: bats_test_function needs '--tags component'; bats does not apply file_tags to it",
            id="bats_test_function のタグが異なる bats のファイル",
        ),
        pytest.param(
            {_VITEST: _vitest("system-integration"), _PROJECT: _project()},
            f"{_VITEST}: system integration test is not listed in metadata.systemIntegrationTests of any target",
            id="target の設定に記載の無いシステム統合テストのファイル",
        ),
        pytest.param(
            {_VITEST: _vitest("component"), _PROJECT: _project(_VITEST)},
            f"{_PROJECT}: '{_VITEST}' in metadata.systemIntegrationTests is not a system integration test",
            id="target の設定に記載したコンポーネントテストのファイル",
        ),
    ],
)  # fmt: skip
def test_reports_the_file_and_the_reason(
    script_dir: Path, git_repo, git, files: dict[str, str], expected: str
) -> None:
    """テストのファイルのテストレベルを確認する `check-test-levels.py` のテストです。指定の不足や誤りがある場合に、ファイルのパスと理由の 1 行と規約の場所を出力し、終了コード 1 で終わることを確認します。"""
    with given_step("テストレベルの指定に不足か誤りがある git のリポの内容がある"):
        tracked = files
    with when_step("check-test-levels.py をそのリポに実行する"):
        result = _check(script_dir, git_repo, git, tracked)
    with then_step("終了コード 1 で終わり、理由の行と規約の場所を標準エラーに出力する"):
        assert result.returncode == 1, result.stderr
        errors = [line for line in result.stderr.splitlines() if line.startswith("error: ")]
        assert errors == [f"error: {expected}"]
        assert ".claude/rules/test-levels.md" in result.stderr
