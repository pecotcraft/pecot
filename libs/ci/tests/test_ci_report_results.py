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

_REPO_ROOT = Path(__file__).resolve().parents[3]
_CI = _REPO_ROOT / ".github/workflows/ci.yml"
_PR_RUN_LIB = _REPO_ROOT / "libs/ci/src/pr-run.sh"

_DEV_URL = "https://pecotcraft.github.io/pecot/dev/"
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


@allure.title("workflow の環境変数で、tms のリンクを開発版のサイトに向ける")
def test_workflow_env_points_tms_links_to_dev_site() -> None:
    """`ci.yml` の workflow の環境変数のテストです。`PECOT_REPORT_SITE_URL` に開発版のサイトの URL が設定されていることを確認します。"""
    with given_step("ci.yml がある"):
        pass
    with when_step("ci.yml の env を読む"):
        env = _load()["env"]
    with then_step("PECOT_REPORT_SITE_URL が開発版のサイトの URL になっている"):
        assert env["PECOT_REPORT_SITE_URL"] == _DEV_URL


@allure.title("tests の job は、サイトの URL を開発用のコンテナに渡し、外の鍵は渡さない")
def test_tests_pass_site_url_into_container() -> None:
    """`tests` の job の `DEVCONTAINER_ENV` のテストです。job 固有の 5 つの変数に続けて `PECOT_REPORT_SITE_URL` だけが並び、テスト環境と AWS の変数が存在しないことを確認します。"""
    with given_step("ci.yml の tests の job がある"):
        pass
    with when_step("tests の job の env を読む"):
        env = _job("tests")["env"]
    with then_step("DEVCONTAINER_ENV に PECOT_REPORT_SITE_URL までの 6 つが並ぶ"):
        assert "PECOT_REPORT_SITE_URL" not in env
        assert env["DEVCONTAINER_ENV"].split() == [
            "CHECKS_LANE",
            "CHECKS_NAME",
            "CHECKS_SLUG",
            "PECOT_CI_NX_CACHE",
            "PECOT_CI_BROWSER",
            "PECOT_REPORT_SITE_URL",
        ]


@allure.title("system-tests の job は、テスト環境の App の鍵と AWS の変数を開発用のコンテナに渡す")
def test_system_tests_pass_outside_keys_into_container() -> None:
    """`system-tests` の job の `DEVCONTAINER_ENV` のテストです。サイトの URL に続けて、テスト環境のトークンと書き先、App の鍵、AWS に入るための変数が並ぶことを確認します。"""
    with given_step("ci.yml の system-tests の job がある"):
        pass
    with when_step("system-tests の job の env を読む"):
        env = _job("system-tests")["env"]
    with then_step("DEVCONTAINER_ENV に App の鍵と AWS の変数が並ぶ"):
        assert env["DEVCONTAINER_ENV"].split() == [
            "CHECKS_LANE",
            "CHECKS_NAME",
            "CHECKS_SLUG",
            "PECOT_CI_NX_CACHE",
            "PECOT_REPORT_SITE_URL",
            "GH_TOKEN",
            "PECOT_CUJ_ISSUE",
            "PECOT_SANDBOX_REPOSITORY",
            "PECOT_SANDBOX_PROJECT_NUMBER",
            "PECOT_CI_SANDBOX_WRITER_APP_CLIENT_ID",
            "PECOT_CI_SANDBOX_WRITER_APP_PRIVATE_KEY",
            "AWS_ACCESS_KEY_ID",
            "AWS_SECRET_ACCESS_KEY",
            "AWS_SESSION_TOKEN",
            "AWS_REGION",
            "PECOT_CI_AWS_READER_EXPIRED_CREDENTIALS",
            "PECOT_CI_AWS_READER_SSO_START_URL",
            "PECOT_CI_AWS_READER_SSO_REGION",
            "PECOT_CI_AWS_READER_ACCOUNT_ID",
            "PECOT_CI_AWS_READER_SSO_ROLE_NAME",
        ]


# ---------------------------------------------------------------- system-tests


@allure.title("id-token の書き込みとテスト環境の順番待ちは、system-tests の job だけが持つ")
def test_only_system_tests_have_id_token_and_sandbox_queue() -> None:
    """`ci.yml` の job の権限と concurrency のテストです。`id-token: write` を持つ job は `system-tests` だけです。その job が group `pecot-ci-sandbox-writer` を `queue: max` で待つことを確認します。"""
    with given_step("ci.yml がある"):
        pass
    with when_step("各 job の権限と system-tests の concurrency を読む"):
        jobs = _load()["jobs"]
        with_id_token = sorted(
            name
            for name, job in jobs.items()
            if (job.get("permissions") or {}).get("id-token") == "write"
        )
        concurrency = jobs["system-tests"]["concurrency"]
    with then_step("id-token を持つのは system-tests だけで、テスト環境の順番を待つ"):
        assert with_id_token == ["system-tests"]
        assert "pecot-ci-sandbox-writer" in concurrency["group"]
        assert concurrency["queue"] == "max"
        assert concurrency["cancel-in-progress"] is False
        assert "concurrency" not in jobs["tests"]
        assert jobs["tests"]["name"] == jobs["system-tests"]["name"] == "tests (${{ matrix.name }})"


@allure.title("テスト環境の片付けは、片付けの直前に作り直したトークンで動かす")
def test_clean_up_sandbox_uses_recreated_token() -> None:
    """`system-tests` の job の `Clean up sandbox` の step のテストです。直前の step が同じ App でトークンを作り直し、片付けがそのトークンを使うことを確認します。"""
    with given_step("ci.yml の system-tests の job がある"):
        pass
    with when_step("トークンを作る step と片付けの step を読む"):
        names = _names("system-tests")
        first = _step("system-tests", "Create sandbox token")
        again = _step("system-tests", "Create cleanup token")
        sweep = _step("system-tests", "Clean up sandbox")
    with then_step("片付けの直前にトークンを作り直し、片付けはそのトークンで動く"):
        assert names.index("Run checks") < names.index("Create cleanup token")
        assert names.index("Create cleanup token") + 1 == names.index("Clean up sandbox")
        assert again["uses"] == first["uses"]
        assert again["with"] == first["with"]
        assert again["continue-on-error"] is True
        assert sweep["env"]["GH_TOKEN"] == "${{ steps.cleanup-token.outputs.token }}"
        assert "steps.cleanup-token.outputs.token != ''" in sweep["if"]


@allure.title("pecot-workflow のシステムテストには、Scenario ごとにトークンを作る App の鍵を渡す")
def test_run_checks_passes_scenario_app_keys() -> None:
    """`system-tests` の job の `Run checks` の step のテストです。App の 2 つの鍵を、テスト環境の鍵を読む job（`matrix.sandbox`）のときだけ渡すことを確認します。"""
    with given_step("ci.yml の system-tests の job がある"):
        pass
    with when_step("Run checks の step の env を読む"):
        env = _step("system-tests", "Run checks")["env"]
    with then_step("App の鍵は、テスト環境の鍵を読む job のときだけ渡る"):
        assert env["PECOT_CI_SANDBOX_WRITER_APP_CLIENT_ID"] == (
            "${{ matrix.sandbox"
            " && (secrets.PECOT_CI_SANDBOX_WRITER_APP_CLIENT_ID || vars.PECOT_CI_SANDBOX_WRITER_APP_CLIENT_ID) || '' }}"
        )
        assert env["PECOT_CI_SANDBOX_WRITER_APP_PRIVATE_KEY"] == (
            "${{ matrix.sandbox && secrets.PECOT_CI_SANDBOX_WRITER_APP_PRIVATE_KEY || '' }}"
        )
        assert _step("tests", "Run checks")["run"] == _step("system-tests", "Run checks")["run"]


def _list_jobs(tmp_path: Path, lanes: list[str]) -> dict[str, str]:
    out = tmp_path / "github-output"
    out.write_text("", encoding="utf-8")
    repo = tmp_path / "repo"
    repo.mkdir()
    (repo / "libs").symlink_to(_REPO_ROOT / "libs")
    env = {"LANES": json.dumps([{"lane": lane} for lane in lanes]), "GITHUB_OUTPUT": str(out)}
    result = _run_step(_step("lanes", "List test jobs"), repo, env)
    assert result.returncode == 0, result.stderr
    return dict(line.split("=", 1) for line in read_output(out).splitlines())


@allure.title("テスト環境と AWS の鍵を読むテストスイートだけを、system-tests の job の一覧に分ける")
def test_list_test_jobs_moves_secret_lanes_to_system(tmp_path: Path) -> None:
    """`lanes` の job の `List test jobs` の step のテストです。`system_jobs` には、鍵を読む 2 つのテストスイートだけを実行する job が入ります。`test_jobs` の job は、そのテストスイートを含まないことを確認します。"""
    with given_step("鍵を読むテストスイートとほかのテストスイートを含む一覧がある"):
        lanes = [
            "githooks:test-checks",
            "pecot-tools:test-features-system",
            "pecot-visual:test-features-system",
            "pecot-workflow:test-features-system",
        ]
    with when_step("job の一覧を作成する step を実行する"):
        out = _list_jobs(tmp_path, lanes)
    with then_step("鍵を読む 2 つだけが system の一覧に入り、数が合う"):
        system = json.loads(out["system_jobs"])
        tests = json.loads(out["test_jobs"])
        assert sorted(job["lanes"] for job in system) == [lanes[1], lanes[3]]
        assert out["system_count"] == "2"
        assert not {lanes[1], lanes[3]} & {
            lane for job in tests for lane in job["lanes"].split(",")
        }
        assert out["test_count"] == str(len(tests))
        assert out["jobs_count"] == str(len(tests) + 2)


@allure.title("テストスイートが 0 件のとき、どの job の一覧も空で数は 0 になる")
def test_list_test_jobs_with_no_lanes(tmp_path: Path) -> None:
    """`List test jobs` の step に空の一覧を渡した場合のテストです。`jobs`・`test_jobs`・`system_jobs` が空の配列で、どの数も `0` になることを確認します。"""
    with given_step("空のテストスイートの一覧がある"):
        lanes: list[str] = []
    with when_step("job の一覧を作成する step を実行する"):
        out = _list_jobs(tmp_path, lanes)
    with then_step("どの一覧も空で、数は 0 になる"):
        assert out == {
            "jobs": "[]",
            "jobs_count": "0",
            "test_jobs": "[]",
            "test_count": "0",
            "system_jobs": "[]",
            "system_count": "0",
        }


# ---------------------------------------------------------------- tests の結果


@allure.title("{job} の job は、結果を確かめてから、blob と結果を上げる")
@pytest.mark.parametrize("job", ["tests", "system-tests"])
def test_results_are_checked_then_uploaded(job: str) -> None:
    """`tests` と `system-tests` の job の、結果を扱う step の並びのテストです。`Run checks` の後に、結果の確認・写し・blob の upload・結果の upload がこの順に並び、確認と写しと blob の upload が条件を持たないことを確認します。"""
    with given_step("ci.yml の job がある"):
        pass
    with when_step("job の step を読む"):
        names = _names(job)
        order = ["Check results", "Stage results", "Upload coverage blobs", "Upload results"]
        steps = [_step(job, name) for name in order]
    with then_step("4 つの step が Run checks の後に続けて並び、最後の step だけが条件を持つ"):
        first = names.index("Check results")
        assert names.index("Run checks") < first
        assert names[first : first + 4] == order
        for step in steps[:3]:
            assert "if" not in step
            assert "continue-on-error" not in step
        assert steps[3]["if"] == _SAME_REPO_OR_QUEUE
        assert steps[3]["continue-on-error"] is True


@allure.title("job の結果は、job の slug の名前で、隠しファイルも含めて 7 日間保存する")
def test_upload_results_keeps_hidden_files_for_seven_days() -> None:
    """`tests` の job の `Upload results` の step のテストです。artifact の名前・パス・保存期間 7 日・上書きの許可・`include-hidden-files` が期待どおりで、ファイルが存在しないと失敗することを確認します。"""
    with given_step("ci.yml の Upload results の step がある"):
        pass
    with when_step("結果の upload の step を読む"):
        upload = _step("tests", "Upload results")
    with then_step(
        "artifact の名前・パス・保存期間・上書き・隠しファイルの扱いが期待どおりになっている"
    ):
        assert upload["uses"].startswith("actions/upload-artifact@")
        assert upload["with"] == {
            "name": "level-results-${{ matrix.slug }}",
            "path": "${{ runner.temp }}/level-results/results/",
            "retention-days": 7,
            "overwrite": True,
            # 無いと .githooks/ の下のテストスイートの結果が外れる。
            "include-hidden-files": True,
            "if-no-files-found": "error",
        }


@allure.title("カバレッジの blob は、job の slug の名前で上げ、blob が無い job では何も上げない")
def test_upload_coverage_blobs_ignores_jobs_without_blobs() -> None:
    """`tests` の job の `Upload coverage blobs` の step のテストです。artifact の名前とパスが job ごとに決まり、隠しファイルを含め、ファイルが存在しない場合は無視することを確認します。"""
    with given_step("ci.yml の Upload coverage blobs の step がある"):
        pass
    with when_step("blob の upload の step を読む"):
        upload = _step("tests", "Upload coverage blobs")
    with then_step("artifact の名前・パス・隠しファイルの扱いが期待どおりになっている"):
        assert upload["uses"].startswith("actions/upload-artifact@")
        assert upload["with"] == {
            "name": "coverage-blobs-${{ matrix.slug }}",
            "path": "${{ runner.temp }}/level-results/blobs/",
            "retention-days": 1,
            "overwrite": True,
            "include-hidden-files": True,
            "if-no-files-found": "ignore",
        }


@allure.title(
    "coverage の job は、tests が成功したときだけ、すべての job の blob を合わせて判定する"
)
def test_coverage_job_merges_blobs_of_all_test_jobs() -> None:
    """`coverage` の job が、`tests` の成功を条件に、`coverage-blobs-` で始まる artifact を 1 つの木に取得することのテストです。blob がある場合だけ、dev container で `check-coverage.sh` を実行することを確認します。"""
    with given_step("ci.yml の coverage の job がある"):
        pass
    with when_step("coverage の job と step を読む"):
        job = _job("coverage")
        download = _step("coverage", "Download coverage blobs")
        check = _step("coverage", "Check coverage")
    with then_step("tests の成功を条件に、blob を 1 つの木に合わせて判定する"):
        assert job["needs"] == ["lanes", "tests"]
        assert job["if"] == "${{ !cancelled() && needs.tests.result == 'success' }}"
        assert download["with"] == {
            "pattern": "coverage-blobs-*",
            "merge-multiple": True,
            "path": ".",
        }
        assert check["if"] == "steps.blobs.outputs.count != '0'"
        assert "libs/ci/bin/check-coverage.sh" in check["run"]
        assert "coverage" in _job("ci-result")["needs"]


@allure.title(
    "ci-result の job は、判定の後に、job ごとの結果を 1 つの artifact にまとめて 30 日間保存する"
)
def test_ci_result_merges_level_results_into_one_artifact() -> None:
    """`ci-result` の job の、結果をまとめる step のテストです。判定の後に、同じリポの PR かマージキューに限って job ごとの結果を取得し、`allure-results` と `allure-results-index` をこの順に上げることを確認します。"""
    with given_step("ci.yml の ci-result の job がある"):
        pass
    with when_step("ci-result の job の step を読む"):
        names = _names("ci-result")
        download = _step("ci-result", "Download level results")
        merge = _step("ci-result", "Merge level results")
        upload = _step("ci-result", "Upload results")
        index = _step("ci-result", "Upload results index")
    with then_step(
        "判定の後に結果をまとめ、結果・index の順に上げ、どの step も job を失敗させない"
    ):
        order = [
            "Download level results",
            "Merge level results",
            "Upload results",
            "Upload results index",
        ]
        first = names.index("Download level results")
        assert names.index("Require checks to succeed") < first
        assert names[first : first + 4] == order
        assert download["if"] == f"needs.lanes.outputs.jobs_count != '0' && ({_SAME_REPO_OR_QUEUE})"
        assert download["with"] == {
            "pattern": "level-results-*",
            "path": "${{ runner.temp }}/level-results",
        }
        assert merge["if"] == "steps.results.outcome == 'success'"
        assert upload["if"] == "steps.merge.outcome == 'success'"
        assert index["if"] == "steps.upload.outcome == 'success'"
        assert all(step["continue-on-error"] is True for step in (download, merge, upload, index))
        assert upload["with"] == {
            "name": "allure-results",
            "path": "${{ runner.temp }}/merged-results/allure-results/",
            "retention-days": 30,
            "overwrite": True,
            # 無いと .githooks/ の下のテストスイートの結果が外れる。
            "include-hidden-files": True,
            "if-no-files-found": "ignore",
        }
        assert index["with"]["name"] == "allure-results-index"
        assert index["with"]["retention-days"] == 30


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
    (repo / "libs/ci/src").mkdir(parents=True)
    shutil.copy(_PR_RUN_LIB, repo / "libs/ci/src/pr-run.sh")
    env = {
        "COMMIT": _SHA,
        "HEAD_REF": head_ref,
        "PR_RUN": pr_run,
        "PR_HEAD": pr_head,
        "LANES": json.dumps(
            [
                {"lane": "githooks:test-ci", "slug": "githooks-test-ci"},
                {"lane": "p:test-cli", "slug": "p-test-cli"},
            ]
        ),
        "SKIPPED": json.dumps(["p:test-unit", "q:test-hooks"]),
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
            "merge_group": ["githooks:test-ci", "p:test-cli"],
            "pull_request": ["p:test-unit", "q:test-hooks"],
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
            "merge_group": ["githooks:test-ci", "p:test-cli"],
            "pull_request": [],
        }
