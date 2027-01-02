"""check-test-feature.mjs のテスト (#1890)。

一時の git のリポに `.feature` とテストのファイルを追跡し、hook を実行する。
"""

from __future__ import annotations

import subprocess
from pathlib import Path

import allure
import pytest
from attach import run_attached
from scenario import given_step, then_step, when_step

pytestmark = [allure.feature("GITHOOKS-HOOK-TEST_CODE"), pytest.mark.component_integration]

_FEATURES = ("tools/ci/features/ci-workflow-release.feature", "tools/ci/features/ci-workflow-ci.feature")  # fmt: skip
_VITEST = "tools/ci/tests/sample.test.mjs"
_PYTEST = "tools/ci/tests/test_sample.py"
_BATS = "tools/ci/tests/sample.bats"


def _track(repo: Path, git, files: dict[str, str]) -> None:
    for rel, content in {**dict.fromkeys(_FEATURES, ""), **files}.items():
        path = repo / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
    git(repo, "add", "-A")


def _run(script_dir: Path, repo: Path) -> subprocess.CompletedProcess[str]:
    return run_attached(
        [str(script_dir / "check-test-feature.mjs")],
        cwd=repo,
        capture_output=True,
        text=True,
        check=False,
    )


@allure.title("{param_id}に、ある機能を 1 つ指定していると、終了コード 0 で終わる")
@pytest.mark.parametrize(
    ("path", "source"),
    [
        pytest.param(_VITEST, 'testFeature("CI-WORKFLOW-RELEASE");\n', id="vitest のファイル"),
        pytest.param(_PYTEST, 'pytestmark = allure.feature("CI-WORKFLOW-RELEASE")\n', id="pytest のファイル"),
        pytest.param(
            _PYTEST,
            'pytestmark = [\n    allure.feature("CI-WORKFLOW-RELEASE"),\n    pytest.mark.slow,\n]\n',
            id="複数の行に分けた pytestmark",
        ),
        pytest.param(_BATS, "# bats file_tags=component,feature:CI-WORKFLOW-RELEASE\n", id="bats のファイル"),
    ],
)  # fmt: skip
def test_one_existing_feature_passes(
    script_dir: Path, git_repo, git, path: str, source: str
) -> None:
    """テストのフレームワークごとの指定の形のテストです。`.feature` のある機能の識別子を 1 つ指定したファイルでは、終了コード 0 で終わり、何も出力しないことを確認します。"""
    with given_step("機能を 1 つ指定したテストのファイルがある"):
        repo = git_repo()
        _track(repo, git, {path: source})
    with when_step("check-test-feature.mjs を実行する"):
        result = _run(script_dir, repo)
    with then_step("終了コード 0 で終わり、何も出力しない"):
        assert (result.returncode, result.stderr) == (0, "")


@allure.title("{param_id}は、機能の指定に数えず、失敗で終わる")
@pytest.mark.parametrize(
    ("path", "source"),
    [
        pytest.param(_VITEST, "// testFeature('CI-WORKFLOW-RELEASE')\n", id="コメントの中の testFeature"),
        pytest.param(_VITEST, "testFeature(RELEASE)\n", id="変数を渡した testFeature"),
        pytest.param(
            _PYTEST,
            'pytestmark = pytest.mark.slow\n\n\n@allure.feature("CI-WORKFLOW-RELEASE")\ndef test_a(): ...\n',
            id="1 件のテストだけに付けた allure.feature",
        ),
        pytest.param(_BATS, "# bats test_tags=feature:CI-WORKFLOW-RELEASE\n", id="1 件のテストだけに付けた bats のタグ"),
    ],
)  # fmt: skip
def test_other_forms_are_not_counted(
    script_dir: Path, git_repo, git, path: str, source: str
) -> None:
    """ファイルの全体に適用されない指定と、識別子を文字列で書いていない指定のテストです。指定の無いファイルとして、終了コード 1 で終わることを確認します。"""
    with given_step("規約と異なる形で機能を指定したテストのファイルがある"):
        repo = git_repo()
        _track(repo, git, {path: source})
    with when_step("check-test-feature.mjs を実行する"):
        result = _run(script_dir, repo)
    with then_step("終了コード 1 で終わり、指定が無いことと、規約の場所を出力する"):
        assert result.returncode == 1, result.stderr
        assert f"  - {path}: 機能の指定がありません\n" in result.stderr
        assert ".claude/rules/test-report-labels.md" in result.stderr


@allure.title("{param_id}に 2 つの機能を指定していると、2 つの識別子を出力して失敗で終わる")
@pytest.mark.parametrize(
    ("path", "source"),
    [
        pytest.param(_VITEST, "testFeature('CI-WORKFLOW-RELEASE')\ntestFeature('CI-WORKFLOW-CI')\n", id="vitest のファイル"),
        pytest.param(
            _PYTEST,
            'pytestmark = [allure.feature("CI-WORKFLOW-RELEASE"), allure.feature("CI-WORKFLOW-CI")]\n',
            id="pytest のファイル",
        ),
        pytest.param(_BATS, "# bats file_tags=feature:CI-WORKFLOW-RELEASE, feature:CI-WORKFLOW-CI\n", id="bats のファイル"),
    ],
)  # fmt: skip
def test_two_features_block(script_dir: Path, git_repo, git, path: str, source: str) -> None:
    """テストのフレームワークごとに、2 つの機能を指定した場合のテストです。終了コード 1 で終わり、ファイルのパスと 2 つの識別子を出力することを確認します。"""
    with given_step("2 つの機能を指定したテストのファイルがある"):
        repo = git_repo()
        _track(repo, git, {path: source})
    with when_step("check-test-feature.mjs を実行する"):
        result = _run(script_dir, repo)
    with then_step("終了コード 1 で終わり、パスと 2 つの識別子を出力する"):
        assert result.returncode == 1, result.stderr
        line = f"  - {path}: 機能の指定が 2 つ以上あります: CI-WORKFLOW-RELEASE, CI-WORKFLOW-CI\n"
        assert line in result.stderr


@allure.title("node:test で実行するテストのファイルには、機能の指定を求めない")
def test_node_test_files_are_skipped(script_dir: Path, git_repo, git) -> None:
    """Allure の結果を作成しないテストのファイルのテストです。Node.js の標準のテストランナーで実行するファイルに機能の指定が無くても、終了コード 0 で終わることを確認します。"""
    with given_step("node:test で実行する、機能の指定が無いテストのファイルがある"):
        repo = git_repo()
        _track(repo, git, {_VITEST: 'import { test } from "node:test";\n'})
    with when_step("check-test-feature.mjs を実行する"):
        result = _run(script_dir, repo)
    with then_step("終了コード 0 で終わり、何も出力しない"):
        assert (result.returncode, result.stderr) == (0, "")
