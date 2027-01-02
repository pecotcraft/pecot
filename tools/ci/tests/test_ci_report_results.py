"""ci.yml が開発版のテストレポートの材料（`allure-results-<slug>`・`lane-sources`）を上げる形の確かめ。

マージキューの run は main に入るまで動かないため、形と run: のシェルをここで固定する。
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

import allure
import pytest
import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import read_output, run_attached  # noqa: E402
from scenario import given_step, then_step, when_step  # noqa: E402

pytestmark = [allure.feature("CI-WORKFLOW-TEST_REPORT"), pytest.mark.component_integration]

_REPO_ROOT = Path(__file__).resolve().parents[3]
_CI = _REPO_ROOT / ".github/workflows/ci.yml"
_PR_RUN_LIB = _REPO_ROOT / "tools/ci/src/pr-run.sh"

_SAME_REPO_OR_QUEUE = (
    "(github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name"
    " == github.repository) || github.event_name == 'merge_group'"
)
_MERGE_GROUP = "github.event_name == 'merge_group'"
_SHA = "a" * 40
_PR_HEAD = "b" * 40


def _load() -> dict[Any, Any]:
    return yaml.safe_load(_CI.read_text(encoding="utf-8"))


def _job(name: str) -> dict[str, Any]:
    return _load()["jobs"][name]


def _names(job: str) -> list[str]:
    return [s.get("name", "") for s in _job(job)["steps"]]


def _step(job: str, name: str) -> dict[str, Any]:
    step = next((s for s in _job(job)["steps"] if s.get("name") == name), None)
    assert step is not None, f"{job} に step が無い: {name}"
    return step


def _run_step(step: dict[str, Any], cwd: Path, env: dict[str, str]) -> subprocess.CompletedProcess:
    script = cwd.parent / "step.sh"
    script.write_text(step["run"], encoding="utf-8")
    return run_attached(
        ["bash", "-e", str(script)],
        cwd=cwd,
        env={**os.environ, **env},
        text=True,
        capture_output=True,
        check=False,
    )


# ---------------------------------------------------------------- env


@allure.title("workflow の環境変数で、サイトの URL を渡さない")
def test_workflow_env_has_no_site_url() -> None:
    """`ci.yml` の workflow の環境変数のテストです。テストの結果にサイトへのリンクを記録しないので、`PECOT_REPORT_SITE_URL` が存在しないことを確認します。"""
    with given_step("ci.yml がある"):
        pass
    with when_step("ci.yml の env を読む"):
        env = _load()["env"]
    with then_step("PECOT_REPORT_SITE_URL が無い"):
        assert "PECOT_REPORT_SITE_URL" not in env


@allure.title("tests の job は、job 固有の変数だけを開発用のコンテナに渡し、外の鍵は渡さない")
def test_tests_pass_only_job_variables_into_container() -> None:
    """`tests` の job の `DEVCONTAINER_ENV` のテストです。job 固有の 8 つの変数だけが並び、テスト環境と AWS の変数が存在しないことを確認します。"""
    with given_step("ci.yml の tests の job がある"):
        pass
    with when_step("tests の job の env を読む"):
        env = _job("tests")["env"]
    with then_step("DEVCONTAINER_ENV に job 固有の 8 つが並ぶ"):
        assert env["DEVCONTAINER_ENV"].split() == [
            "CHECKS_LANE",
            "CHECKS_NAME",
            "CHECKS_SLUG",
            "PECOT_CI_NX_CACHE",
            "PECOT_CI_BROWSER",
            "PECOT_TEST_LEVELS",
            "PECOT_ADDED_TESTS",
            "PECOT_TEST_FEATURES_SCENARIOS",
        ]


# ---------------------------------------------------------------- tests の結果


@allure.title(
    "テストスイートの結果は、同じリポの PR とマージキューで、job が成功したときだけ上げる"
)
def test_results_are_uploaded_only_on_success_of_same_repo_pr_or_queue() -> None:
    """`tests` の job の `Stage results` と `Upload results` の条件のテストです。どちらも同じリポの PR かマージキューに限り、`always()` を含まず、`Write job summary` の後に並ぶことを確認します。"""
    with given_step("ci.yml の tests の job がある"):
        pass
    with when_step("tests の job の step を読む"):
        names = _names("tests")
        stage, upload = _step("tests", "Stage results"), _step("tests", "Upload results")
    with then_step(
        "結果を集める step と上げる step は、同じリポの PR かマージキューに限り、always() を含まず、決まった順に並ぶ"
    ):
        assert stage["if"] == _SAME_REPO_OR_QUEUE
        assert upload["if"] == _SAME_REPO_OR_QUEUE
        assert "always()" not in stage["if"] and "always()" not in upload["if"]
        assert names.index("Write job summary") < names.index("Stage results")
        assert names.index("Stage results") + 1 == names.index("Upload results")
        assert stage["continue-on-error"] is True


@allure.title(
    "テストスイートの結果は、テストスイートの slug の名前で、隠しファイルも含めて 30 日間保存する"
)
def test_upload_results_keeps_hidden_files_for_thirty_days() -> None:
    """`Upload results` の step のテストです。artifact の名前・パス・上書きの許可・`include-hidden-files`・ファイルが存在しないときに無視する設定を確認します。保存期間が 30 日であることも確認します。"""
    with given_step("ci.yml の Upload results の step がある"):
        pass
    with when_step("結果の upload の step を読む"):
        upload = _step("tests", "Upload results")
    with then_step(
        "artifact の名前・パス・保存期間・上書き・隠しファイルの扱いが期待どおりになっている"
    ):
        assert upload["uses"].startswith("actions/upload-artifact@")
        assert upload["continue-on-error"] is True
        assert upload["with"] == {
            "name": "allure-results-${{ matrix.slug }}",
            "path": "${{ runner.temp }}/ci-results/",
            "retention-days": 30,
            "overwrite": True,
            # 無いと .githooks/ の下のテストスイートの結果が外れる。
            "include-hidden-files": True,
            "if-no-files-found": "ignore",
        }


_LANES_PY = """import json
print(json.dumps([
    {"lane": "githooks:test-hooks", "slug": "githooks-test-hooks", "results": ".githooks/test-results/test-hooks/allure-results"},
    {"lane": "p:test", "slug": "p-test", "results": "plugins/p/test-results/test/allure-results"},
]))
"""


@pytest.fixture
def stage_repo(tmp_path: Path) -> tuple[Path, Path]:
    repo = tmp_path / "repo"
    lanes = repo / "tools/ci/src/test_report/lanes.py"
    lanes.parent.mkdir(parents=True)
    lanes.write_text(_LANES_PY, encoding="utf-8")
    temp = tmp_path / "runner-temp"
    temp.mkdir()
    return repo, temp


@allure.title(
    "テストスイートが {lane} のとき、結果のディレクトリをリポのルートからのパスのまま集める"
)
@pytest.mark.parametrize(
    "lane",
    ["githooks:test-hooks", "p:test"],
)
def test_stage_results_keeps_the_repo_relative_path(
    stage_repo: tuple[Path, Path], lane: str
) -> None:
    """`Stage results` の step を、`lanes.py` のテストダブルを置いたディレクトリで実行した場合のテストです。そのテストスイートの結果だけが、リポのルートからのパスのまま集められ、`source.json` を作らないことを確認します。"""
    with given_step(
        "2 つのテストスイートの結果と、lanes.py のテストダブルを置いたリポジトリがある"
    ):
        repo, temp = stage_repo
        paths = {
            "githooks:test-hooks": ".githooks/test-results/test-hooks/allure-results",
            "p:test": "plugins/p/test-results/test/allure-results",
        }
        for path in paths.values():
            (repo / path).mkdir(parents=True)
            (repo / path / "1-result.json").write_text("{}", encoding="utf-8")
        env = {"RUNNER_TEMP": str(temp), "CHECKS_LANE": lane}
    with when_step("そのテストスイートを指定して、結果を集める step を実行する"):
        result = _run_step(_step("tests", "Stage results"), repo, env)
    with then_step("そのテストスイートの結果だけが、リポのルートからのパスのまま集まる"):
        assert result.returncode == 0, result.stderr
        stage = temp / "ci-results"
        files = sorted(str(p.relative_to(stage)) for p in stage.rglob("*") if p.is_file())
        assert files == [f"{paths[lane]}/1-result.json"]


@allure.title("{case}のとき、結果を集めず、何も上げない")
@pytest.mark.parametrize(
    "case", ["レポートのテストスイートでない", "結果のディレクトリが存在しない"]
)
def test_stage_results_stages_nothing(stage_repo: tuple[Path, Path], case: str) -> None:
    """`Stage results` の step で、集める結果が無い場合のテストです。step は成功で終わり、集める場所にファイルを作らないことを確認します。"""
    with given_step(
        "集める結果が無いテストスイートの指定と、lanes.py のテストダブルを置いたリポジトリがある"
    ):
        repo, temp = stage_repo
        lane = "q:test-other" if case == "レポートのテストスイートでない" else "p:test"
    with when_step("結果を集める step を実行する"):
        result = _run_step(
            _step("tests", "Stage results"), repo, {"RUNNER_TEMP": str(temp), "CHECKS_LANE": lane}
        )
    with then_step("成功で終わり、集める場所にファイルは作られない"):
        assert result.returncode == 0, result.stderr
        stage = temp / "ci-results"
        assert not stage.exists() or not any(p.is_file() for p in stage.rglob("*"))


@allure.title("{case}のとき、結果を確認する step は終了コード {code} で終わる")
@pytest.mark.parametrize(
    ("case", "lane", "files", "code"),
    [
        ("結果が 1 件ある", "p:test", ["1-result.json"], 0),
        ("結果のディレクトリが存在しない", "p:test", None, 1),
        ("結果のファイルが 1 つも無い", "p:test", ["environment.properties"], 1),
        ("レポートのテストスイートでない", "q:test-other", None, 0),
    ],
)
def test_check_results_fails_without_results(
    stage_repo: tuple[Path, Path], case: str, lane: str, files: list[str] | None, code: int
) -> None:
    """`tests` の job の `Check results` の step のテストです。レポートのテストスイートが結果を 1 件も出力していない場合だけ失敗することを確認します。"""
    with given_step("report-lanes.json と、テストスイートの結果を置いたリポジトリがある"):
        repo, _ = stage_repo
        lanes = [
            {
                "project": "p",
                "target": "test",
                "results": "plugins/p/test-results/test/allure-results",
            },
            {"project": "q", "target": "test-other", "excluded": "対象外"},
        ]
        (repo / "tools/ci/src/test_report/report-lanes.json").write_text(
            json.dumps(lanes), encoding="utf-8"
        )
        if files is not None:
            path = repo / "plugins/p/test-results/test/allure-results"
            path.mkdir(parents=True)
            for name in files:
                (path / name).write_text("{}", encoding="utf-8")
    with when_step("結果を確認する step を実行する"):
        step = _step("tests", "Check results")
        result = _run_step(step, repo, {**step["env"], "CHECKS_LANE": lane})
    with then_step("結果が 1 件も無いレポートのテストスイートだけが失敗する"):
        assert result.returncode == code, result.stderr
        assert (f"::error::{lane}" in result.stdout) == (code == 1)


@allure.title("結果を確認する step は、失敗すると tests の job を失敗にする")
def test_check_results_fails_the_job() -> None:
    """`tests` の job の `Check results` の step の形のテストです。`if` と `continue-on-error` を持たず、`Run checks` の後に並ぶことを確認します。"""
    with given_step("ci.yml の tests の job がある"):
        pass
    with when_step("tests の job の step を読む"):
        names = _names("tests")
        check = _step("tests", "Check results")
    with then_step("条件と continue-on-error が無く、Run checks の後に並ぶ"):
        assert "if" not in check
        assert "continue-on-error" not in check
        assert names.index("Run checks") < names.index("Check results")


@allure.title("結果を写す途中で失敗すると、step は失敗し、上げる場所に欠けた結果を置かない")
@pytest.mark.skipif(os.geteuid() == 0, reason="root は読み取り権限を無視する")
def test_stage_results_leaves_nothing_when_copy_fails(stage_repo: tuple[Path, Path]) -> None:
    """`Stage results` の step で、結果のファイルを写せない場合のテストです。step が失敗で終わり、前の run の残りも含めて、上げる場所に何も存在しないことを確認します。"""
    with given_step("読めないファイルを含む結果と、前の run の残りがある"):
        repo, temp = stage_repo
        path = repo / "plugins/p/test-results/test/allure-results"
        path.mkdir(parents=True)
        (path / "1-result.json").write_text("{}", encoding="utf-8")
        unreadable = path / "2-result.json"
        unreadable.write_text("{}", encoding="utf-8")
        unreadable.chmod(0)
        (temp / "ci-results").mkdir()
        (temp / "ci-results" / "old.json").write_text("{}", encoding="utf-8")
    with when_step("結果を集める step を実行する"):
        try:
            result = _run_step(
                _step("tests", "Stage results"),
                repo,
                {"RUNNER_TEMP": str(temp), "CHECKS_LANE": "p:test"},
            )
        finally:
            unreadable.chmod(0o644)
    with then_step("step が失敗で終わり、上げる場所は存在しない"):
        assert result.returncode != 0
        assert not (temp / "ci-results").exists()


# ---------------------------------------------------------------- lane-sources


@allure.title("lane-sources は、マージキューの run だけで、テストスイートの一覧の後に書いて上げる")
def test_lane_sources_run_only_in_merge_group() -> None:
    """`lanes` の job の `Write lane sources` と `Upload lane sources` のテストです。どちらも `merge_group` のときだけ動き、`List test lanes` の後に並ぶことを確認します。"""
    with given_step("ci.yml の lanes の job がある"):
        pass
    with when_step("lanes の job の step を読む"):
        names = _names("lanes")
        write, upload = _step("lanes", "Write lane sources"), _step("lanes", "Upload lane sources")
    with then_step(
        "lane-sources を書く step と上げる step は merge_group のときだけ動き、テストスイートの一覧の後に並ぶ"
    ):
        assert write["if"] == _MERGE_GROUP
        assert upload["if"] == _MERGE_GROUP
        assert names.index("List test lanes") < names.index("Write lane sources")
        assert names.index("Write lane sources") + 1 == names.index("Upload lane sources")


@allure.title("lane-sources は、PR の CI の run とテストスイートの一覧の出力から書く")
def test_write_lane_sources_reads_pr_base_and_lane_outputs() -> None:
    """`Write lane sources` の step の環境変数のテストです。マージキューのコミットと ref、`Find PR CI base` の `pr_run`・`pr_head`、`List test lanes` の `lanes`・`skipped` を渡すことを確認します。"""
    with given_step("ci.yml の Write lane sources の step がある"):
        pass
    with when_step("lane-sources を書く step の env を読む"):
        env = _step("lanes", "Write lane sources")["env"]
    with then_step(
        "env は、マージキューのコミットと ref、PR の CI の run、テストスイートの一覧の出力から渡される"
    ):
        assert env == {
            "COMMIT": "${{ github.event.merge_group.head_sha }}",
            "HEAD_REF": "${{ github.event.merge_group.head_ref }}",
            "PR_RUN": "${{ steps.prbase.outputs.pr_run }}",
            "PR_HEAD": "${{ steps.prbase.outputs.pr_head }}",
            "LANES": "${{ steps.list.outputs.lanes }}",
            "SKIPPED": "${{ steps.list.outputs.skipped }}",
        }
        assert _step("lanes", "Find PR CI base")["id"] == "prbase"
        assert _step("lanes", "List test lanes")["id"] == "list"


@allure.title("lane-sources は、30 日間保存し、ファイルが存在しないと失敗する")
def test_upload_lane_sources_keeps_for_thirty_days() -> None:
    """`Upload lane sources` の step のテストです。artifact の名前・パス・保存期間 30 日・上書きの許可・ファイルが存在しないときのエラーが、期待どおりであることを確認します。"""
    with given_step("ci.yml の Upload lane sources の step がある"):
        pass
    with when_step("lane-sources の upload の step を読む"):
        upload = _step("lanes", "Upload lane sources")
    with then_step(
        "artifact の名前・パス・保存期間・上書き・ファイルが無いときのエラーが期待どおりになっている"
    ):
        assert upload["uses"].startswith("actions/upload-artifact@")
        assert upload["with"] == {
            "name": "lane-sources",
            "path": ".pecot/tmp/ci/lane-sources/lane-sources.json",
            "retention-days": 30,
            "overwrite": True,
            "if-no-files-found": "error",
        }


def _write_lane_sources(tmp_path: Path, pr_run: str, pr_head: str, head_ref: str) -> dict:
    repo = tmp_path / "repo"
    (repo / "tools/ci/src").mkdir(parents=True)
    shutil.copy(_PR_RUN_LIB, repo / "tools/ci/src/pr-run.sh")
    env = {
        "COMMIT": _SHA,
        "HEAD_REF": head_ref,
        "PR_RUN": pr_run,
        "PR_HEAD": pr_head,
        "LANES": json.dumps(
            [
                {"lane": "githooks:test-hooks", "slug": "githooks-test-hooks"},
                {"lane": "p:test", "slug": "p-test"},
            ]
        ),
        "SKIPPED": json.dumps(["p:test-skills", "q:test-hooks"]),
    }
    result = _run_step(_step("lanes", "Write lane sources"), repo, env)
    assert result.returncode == 0, result.stderr
    return json.loads(read_output(repo / ".pecot/tmp/ci/lane-sources/lane-sources.json"))


@allure.title("PR の CI の run が見つかると、PR の番号・head・run と、省いたテストスイートを書く")
def test_write_lane_sources_with_pr_run(tmp_path: Path) -> None:
    """`Write lane sources` の step を、`pr_run` と `pr_head` がある状態で実行した場合のテストです。PR の番号を ref から読み、`merge_group` にこの run のテストスイート、`pull_request` に省いたテストスイートを書くことを確認します。"""
    with given_step("マージキューの ref と、PR の CI の run がある"):
        ref = f"refs/heads/gh-readonly-queue/main/pr-123-{_SHA}"
    with when_step("lane-sources を書く step を実行する"):
        sources = _write_lane_sources(tmp_path, "456", _PR_HEAD, ref)
    with then_step(
        "PR の番号・head・run と、この run のテストスイートと省いたテストスイートが lane-sources に書かれる"
    ):
        assert sources == {
            "commit": _SHA,
            "pr": 123,
            "pr_head": _PR_HEAD,
            "pr_run": 456,
            "merge_group": ["githooks:test-hooks", "p:test"],
            "pull_request": ["p:test-skills", "q:test-hooks"],
        }


@allure.title("{case}のとき、PR の欄を null にし、pull_request を空にする")
@pytest.mark.parametrize(
    ("case", "pr_run", "pr_head", "head_ref"),
    [
        ("PR の CI の run が見つからない", "", "", "gh-readonly-queue/main/pr-123-" + _SHA),
        ("ref から PR の番号を読めない", "456", _PR_HEAD, "refs/heads/other"),
        ("pr_run が数でない", "abc", _PR_HEAD, "gh-readonly-queue/main/pr-123-" + _SHA),
        ("pr_head が 40 桁の SHA でない", "456", "main", "gh-readonly-queue/main/pr-123-" + _SHA),
    ],
)
def test_write_lane_sources_without_pr_run(
    tmp_path: Path, case: str, pr_run: str, pr_head: str, head_ref: str
) -> None:
    """`Write lane sources` の step を、PR の CI の run を使えない状態で実行した場合のテストです。`pr`・`pr_head`・`pr_run` が `null`、`pull_request` が空の配列になり、`merge_group` にはこの run のテストスイートを書くことを確認します。"""
    with given_step("PR の CI の run を使えない入力がある"):
        pass
    with when_step("lane-sources を書く step を実行する"):
        sources = _write_lane_sources(tmp_path, pr_run, pr_head, head_ref)
    with then_step(
        "PR の欄が null になり、pull_request は空で、この run のテストスイートが書かれる"
    ):
        assert sources == {
            "commit": _SHA,
            "pr": None,
            "pr_head": None,
            "pr_run": None,
            "merge_group": ["githooks:test-hooks", "p:test"],
            "pull_request": [],
        }
