"""check-added-results.sh のテスト。一時ディレクトリをリポのルートに見立て、Allure の結果のファイルを置く。"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import run_attached  # noqa: E402

pytestmark = [allure.feature("CI-ALL-TEST"), pytest.mark.component_integration]

_RESULTS = "p/test-results/test-lib/allure-results"


def _run(root: Path, script: Path, results: list[dict], lane: str = "p:test-lib", count: int = 2):
    table = root / "tools/ci/src/test_report/report-lanes.json"
    table.parent.mkdir(parents=True)
    table.write_text(json.dumps([{"project": "p", "target": "test-lib", "results": _RESULTS}]))
    (root / _RESULTS).mkdir(parents=True)
    for index, result in enumerate(results):
        (root / _RESULTS / f"{index}-result.json").write_text(json.dumps(result))
    return run_attached([str(script), lane, str(count)], cwd=root, capture_output=True, text=True)


@allure.title("{case}とき、終了コード {code} で終了する")
@pytest.mark.parametrize(
    ("case", "results", "code"),
    [
        (
            "追加した件数のテストがパスした",
            [{"status": "passed", "testCaseId": "a"}, {"status": "passed", "fullName": "b"}],
            0,
        ),
        (
            "1 件がスキップされた",
            [{"status": "passed", "testCaseId": "a"}, {"status": "skipped", "testCaseId": "b"}],
            1,
        ),
        (
            "2 つの結果が同じシナリオの",
            [{"status": "passed", "testCaseId": "a"}, {"status": "passed", "testCaseId": "a"}],
            1,
        ),
        ("結果が 1 件も無い", [], 1),
    ],
)
def test_requires_passed_results(
    tmp_path: Path, ci_dir: Path, case: str, results: list[dict], code: int
) -> None:
    """追加したシステム統合テスト 2 件のうち、パスした件数を確認するスクリプトのテストです。{case}場合に、終了コードが {code} になることを確認します。"""
    with given_step(f"{case}結果のファイルがある"):
        pass
    with when_step("追加した件数に 2 を渡して、スクリプトを実行する"):
        done = _run(tmp_path, ci_dir / "bin/check-added-results.sh", results)
    with then_step(f"終了コード {code} で終了する"):
        assert done.returncode == code, done.stdout + done.stderr


@allure.title("結果のディレクトリが登録されていないテストスイートを渡すと、失敗する")
def test_unknown_lane_fails(tmp_path: Path, ci_dir: Path) -> None:
    """テストレポートの一覧に無いテストスイートのテストです。パスした件数を確認できないため、テストスイートの名前を示して終了コード 1 で終了することを確認します。"""
    with given_step("p:test-lib だけを登録した一覧がある"):
        pass
    with when_step("登録の無い q:test-lib を渡して、スクリプトを実行する"):
        done = _run(tmp_path, ci_dir / "bin/check-added-results.sh", [], lane="q:test-lib")
    with then_step("テストスイートの名前を示して失敗する"):
        assert done.returncode == 1
        assert "q:test-lib: report-lanes.json に結果のディレクトリがありません。" in done.stdout
