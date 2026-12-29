"""ci.yml が開発版のテストレポートの材料（`allure-results-<slug>`・`lane-sources`）を上げる形の確かめ。

マージキューの run は main に入るまで動かないため、形と run: のシェルをここで固定する。
"""

from __future__ import annotations

import fnmatch
import json
import os
import re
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
from lane_targets import outside_lane_targets  # noqa: E402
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
    """`tests` の job の `DEVCONTAINER_ENV` のテストです。job 固有の 6 つの変数に続けて `PECOT_REPORT_SITE_URL` だけが並び、テスト環境と AWS の変数が存在しないことを確認します。"""
    with given_step("ci.yml の tests の job がある"):
        pass
    with when_step("tests の job の env を読む"):
        env = _job("tests")["env"]
    with then_step("DEVCONTAINER_ENV に PECOT_REPORT_SITE_URL までの 7 つが並ぶ"):
        assert "PECOT_REPORT_SITE_URL" not in env
        assert env["DEVCONTAINER_ENV"].split() == [
            "CHECKS_LANE",
            "CHECKS_NAME",
            "CHECKS_SLUG",
            "PECOT_TEST_SHARD",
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
            "PECOT_TEST_FEATURES_CACHE_ONLY",
            "PECOT_TEST_FEATURES_SCENARIOS",
            "PECOT_REPORT_SITE_URL",
            "GH_TOKEN",
            "PECOT_CUJ_ISSUE",
            "PECOT_SANDBOX_REPOSITORY",
            "PECOT_SANDBOX_PROJECT_NUMBER",
            "PECOT_SANDBOX_SECOND_REPOSITORY",
            "PECOT_SANDBOX_SECOND_PROJECT_NUMBER",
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


@allure.title(
    "id-token の書き込みは system-tests の job だけが持ち、system-tests は concurrency で順番を待たない"
)
def test_only_system_tests_have_id_token_and_no_sandbox_queue() -> None:
    """`ci.yml` の job の権限と concurrency のテストです。`id-token: write` を持つ job が `system-tests` だけであることと、`system-tests` が `concurrency` を持たないことを確認します。"""
    with given_step("ci.yml がある"):
        pass
    with when_step("各 job の権限と concurrency を読む"):
        jobs = _load()["jobs"]
        with_id_token = sorted(
            name
            for name, job in jobs.items()
            if (job.get("permissions") or {}).get("id-token") == "write"
        )
    with then_step(
        "id-token を持つのは system-tests だけで、どちらの job も concurrency を持たない"
    ):
        assert with_id_token == ["system-tests"]
        assert "concurrency" not in jobs["system-tests"]
        assert "concurrency" not in jobs["tests"]
        assert jobs["tests"]["name"] == jobs["system-tests"]["name"] == "tests (${{ matrix.name }})"


@allure.title("system-tests の job は、テストを実行するリポを作成し、テストの後に削除する")
def test_system_tests_create_and_delete_sandbox_repository() -> None:
    """`system-tests` の job がリポを作成する step のテストです。トークンの対象をリポで絞らないことと、残ったリポを削除する step が作成の前に、作成したリポを削除する step が片付けの後にあることを確認します。"""
    with given_step("ci.yml の system-tests の job がある"):
        pass
    with when_step("リポを作成する step と削除する step を読む"):
        names = _names("system-tests")
        token = _step("system-tests", "Create sandbox token")
        leftover = _step("system-tests", "Delete leftover sandbox repositories")
        create = _step("system-tests", "Create sandbox repository")
        delete = _step("system-tests", "Delete sandbox repositories")
    with then_step("組織のトークンで作成し、片付けの後に run の名前のリポを削除する"):
        assert "repositories" not in token["with"]
        assert names.index("Create sandbox token") + 1 == names.index(
            "Delete leftover sandbox repositories"
        )
        assert names.index("Delete leftover sandbox repositories") + 1 == names.index(
            "Create sandbox repository"
        )
        assert names.index("Clean up sandbox") + 1 == names.index("Delete sandbox repositories")
        assert leftover["run"] == "libs/ci/bin/sandbox-repo.sh sweep"
        assert leftover["env"]["PECOT_RUN_TOKEN"] == "${{ github.token }}"
        assert leftover["continue-on-error"] is True
        assert 'libs/ci/bin/sandbox-repo.sh create "$((SANDBOX_INDEX_BASE + 1))"' in create["run"]
        assert "PECOT_SANDBOX_REPOSITORY=" in create["run"]
        assert delete["if"] == "always() && steps.cleanup-token.outputs.token != ''"
        assert delete["continue-on-error"] is True
        for index in ("1", "2"):
            assert (
                f'sandbox-repo.sh delete "pecotcraft/pecot-ci-tmp-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-$((SANDBOX_INDEX_BASE + {index}))"'
                in delete["run"]
            )


@allure.title("system-tests の job は、2 つ目のリポを作成し、作成できなくてもテストを実行する")
def test_system_tests_create_second_sandbox_repository() -> None:
    """`system-tests` の job が 2 つ目のリポを作成する step のテストです。作成できなくても job が止まらないことと、作成したリポを 2 つ目のテスト環境の環境変数で渡すことを確認します。"""
    with given_step("ci.yml の system-tests の job がある"):
        pass
    with when_step("2 つ目のリポを作成する step を読む"):
        names = _names("system-tests")
        create = _step("system-tests", "Create second sandbox repository")
    with then_step("1 つ目の後に作成し、失敗しても続ける"):
        assert create["if"] == "steps.sandbox-repo.outputs.repository != ''"
        assert create["continue-on-error"] is True
        assert 'libs/ci/bin/sandbox-repo.sh create "$((SANDBOX_INDEX_BASE + 2))"' in create["run"]
        assert "PECOT_SANDBOX_SECOND_REPOSITORY=" in create["run"]
        assert "PECOT_SANDBOX_SECOND_PROJECT_NUMBER=" in create["run"]
        assert names.index("Create sandbox repository") + 1 == names.index(
            "Create second sandbox repository"
        )
        assert names.index("Create second sandbox repository") < names.index("Run checks")


@allure.title(
    "system-tests の job は、前回の結果を使用できるとき、テスト環境を確保せず、テストを実行し直さない"
)
def test_system_tests_skip_sandbox_when_previous_result_is_used() -> None:
    """`system-tests` の job の `Use previous result` の step のテストです。前回の結果を取り込めたときだけ、テスト環境を選ぶ前に実行することと、成功するとトークンの作成と `Run checks` を実行しないことを確認します。"""
    with given_step("ci.yml の system-tests の job がある"):
        pass
    with when_step("前回の結果を使用する step と、その後の step の条件を読む"):
        names = _names("system-tests")
        previous = _step("system-tests", "Use previous result")
        token = _step("system-tests", "Create sandbox token")
        create = _step("system-tests", "Create sandbox repository")
        checks = _step("system-tests", "Run checks")
    with then_step("テスト環境を選ぶ前に実行し、成功するとテスト環境を確保しない"):
        assert names.index("Start dev container") < names.index("Use previous result")
        assert names.index("Use previous result") < names.index("Create sandbox token")
        assert "steps.nxdl.outcome == 'success'" in previous["if"]
        assert previous["env"]["PECOT_TEST_FEATURES_CACHE_ONLY"] == "1"
        assert (
            "PECOT_TEST_FEATURES_CACHE_ONLY"
            in _job("system-tests")["env"]["DEVCONTAINER_ENV"].split()
        )
        assert _step("tests", "Run checks")["run"].splitlines()[-1] in previous["run"]
        assert "steps.previous.outputs.used != 'true'" in token["if"]
        assert create["if"] == "steps.sandbox-token.outputs.token != ''"
        assert checks["if"] == "steps.previous.outputs.used != 'true'"


@allure.title(
    "system-tests の 3 つの job は、一時的なリポの連番を分け、ボードは pecot-actions の job だけが閉じる"
)
def test_system_tests_jobs_do_not_share_sandbox() -> None:
    """同じ run で `pecot-workflow`・`pecot-actions`・`ci` の `test-features-github` が同時に動くときのテストです。連番の起点が 0・2・4 に分かれることと、ほかの job が片付けに `--keep-boards` を渡すことを確認します。"""
    with given_step("ci.yml の system-tests の job がある"):
        pass
    with when_step("job の env と片付けの step を読む"):
        base = _job("system-tests")["env"]["SANDBOX_INDEX_BASE"]
        sweep = _step("system-tests", "Clean up sandbox")["run"]
    with then_step("連番の起点は lane で決まり、pecot-actions のほかは --keep-boards を渡す"):
        assert base == (
            "${{ matrix.lane == 'pecot-actions:test-features-github' && 2"
            " || matrix.lane == 'ci:test-features-github' && 4 || 0 }}"
        )
        assert 'if [ "$CHECKS_LANE" != pecot-actions:test-features-github ]; then' in sweep
        assert "args+=(--keep-boards)" in sweep
        assert 'sandbox-sweep.sh "${args[@]}"' in sweep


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


@allure.title("テスト環境のリポにつなぐテストには、Scenario ごとにトークンを作る App の鍵を渡す")
def test_run_checks_passes_scenario_app_keys() -> None:
    """`system-tests` の job の `Run checks` の step のテストです。App の 2 つの鍵を、target が `test-features-github` のテストスイートのときだけ渡すことを確認します。"""
    with given_step("ci.yml の system-tests の job がある"):
        pass
    with when_step("Run checks の step の env を読む"):
        env = _step("system-tests", "Run checks")["env"]
    with then_step("App の鍵は test-features-github のテストスイートのときだけ渡る"):
        assert env["PECOT_CI_SANDBOX_WRITER_APP_CLIENT_ID"] == (
            "${{ endsWith(matrix.lane, ':test-features-github')"
            " && (secrets.PECOT_CI_SANDBOX_WRITER_APP_CLIENT_ID || vars.PECOT_CI_SANDBOX_WRITER_APP_CLIENT_ID) || '' }}"
        )
        assert env["PECOT_CI_SANDBOX_WRITER_APP_PRIVATE_KEY"] == (
            "${{ endsWith(matrix.lane, ':test-features-github')"
            " && secrets.PECOT_CI_SANDBOX_WRITER_APP_PRIVATE_KEY || '' }}"
        )
        assert _step("tests", "Run checks")["run"] == _step("system-tests", "Run checks")["run"]


def _split(tmp_path: Path, lanes: list[dict[str, str]]) -> dict[str, str]:
    out = tmp_path / "github-output"
    out.write_text("", encoding="utf-8")
    repo = tmp_path / "repo"
    repo.mkdir()
    env = {"LANES": json.dumps(lanes), "GITHUB_OUTPUT": str(out)}
    result = _run_step(_step("lanes", "Split test lanes"), repo, env)
    assert result.returncode == 0, result.stderr
    return dict(line.split("=", 1) for line in read_output(out).splitlines())


@allure.title("テスト環境と AWS の鍵を読むテストスイートだけを、system-tests の一覧に分ける")
def test_split_test_lanes_moves_outside_lanes_to_system(tmp_path: Path) -> None:
    """`lanes` の job の `Split test lanes` の step のテストです。`system_lanes` には、target が `test-features-github` と `test-features-aws` のテストスイートだけが入ります。残りは `test_lanes` に元の順で残ることを確認します。"""
    with given_step("外の鍵を読むテストスイートとほかのテストスイートを含む一覧がある"):
        lanes = [
            {"lane": name, "slug": name.replace(":", "-")}
            for name in (
                "ci:test-lib",
                "ci:test-features-github",
                "pecot-actions:test-features",
                "pecot-actions:test-features-github",
                "pecot-tools:test-features-aws",
                "pecot-visual:test-features",
                "pecot-workflow:test-features-github",
            )
        ]
    with when_step("一覧を分ける step を実行する"):
        out = _split(tmp_path, lanes)
    with then_step("外の鍵を読む 4 つだけが system の一覧に入る"):
        assert json.loads(out["system_lanes"]) == [lanes[1], lanes[3], lanes[4], lanes[6]]
        assert out["system_count"] == "4"
        assert json.loads(out["test_lanes"]) == [lanes[0], lanes[2], lanes[5]]
        assert out["test_count"] == "3"


@allure.title(
    "一覧を分ける step と fork の PR で外す target は、テスト環境につなぐ target の一覧と一致する"
)
def test_outside_targets_match_nx_lanes() -> None:
    """`ci.yml` が名前で書く、テスト環境につなぐ target のテストです。`Split test lanes` の一覧と fork の PR で外す `--skip-target` が、どちらも `NX_LANE_OUTSIDE_TARGETS` と一致することを確認します。"""
    with given_step("nx-lanes.sh が、テスト環境につなぐ target の一覧を持つ"):
        outside = outside_lane_targets()
    with when_step("一覧を分ける step と、テストスイートを列挙する step の run を読む"):
        split = re.search(r"\[([^\]]*)\] as \$outside", _step("lanes", "Split test lanes")["run"])
        skip = re.search(r"--skip-target=([\w,-]+)", _step("lanes", "List test lanes")["run"])
    with then_step("どちらの target の名前も、nx-lanes.sh の一覧と一致する"):
        assert split is not None and skip is not None
        assert {name.split(":")[1] for name in json.loads(f"[{split.group(1)}]")} == outside
        assert set(skip.group(1).split(",")) == outside


@allure.title("テストスイートが 0 件のとき、どちらの一覧も空で数は 0 になる")
def test_split_test_lanes_with_no_lanes(tmp_path: Path) -> None:
    """`Split test lanes` の step に空の一覧を渡した場合のテストです。`test_lanes` と `system_lanes` が空の配列で、どちらの数も `0` になることを確認します。"""
    with given_step("空のテストスイートの一覧がある"):
        lanes: list[dict[str, str]] = []
    with when_step("一覧を分ける step を実行する"):
        out = _split(tmp_path, lanes)
    with then_step("どちらの一覧も空で、数は 0 になる"):
        assert out == {
            "test_lanes": "[]",
            "test_count": "0",
            "system_lanes": "[]",
            "system_count": "0",
        }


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
    """`Upload results` の step のテストです。artifact の名前・パス・上書きの許可・`include-hidden-files`・ファイルが存在しないときに無視する設定を確認します。保存期間は 30 日で、分割した job の結果だけ 1 日であることも確認します。"""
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
            # 分割した job の結果は、shard-results の job が 1 つにまとめた後は使わない。
            "retention-days": "${{ matrix.shard != '' && 1 || 30 }}",
            "overwrite": True,
            # 無いと .githooks/ の下のテストスイートの結果が外れる。
            "include-hidden-files": True,
            "if-no-files-found": "ignore",
        }


@allure.title(
    "分割した job の結果は、テストスイートの slug の名前の 1 つの artifact にまとめて 30 日間保存する"
)
def test_shard_results_merge_into_one_artifact() -> None:
    """`shard-results` の job のテストです。`tests` の job が成功し、分割した job の結果がそろっている場合に、その artifact だけを `allure-results-<slug>` にまとめることを確認します。"""
    with given_step("ci.yml の shard-results の job がある"):
        pass
    with when_step("shard-results の job と、結果を数える step・まとめる step を読む"):
        job = _job("shard-results")
        check = _step("shard-results", "Check shard results")
        merge = _step("shard-results", "Merge results")
        pattern = merge["with"]["pattern"].replace("${{ matrix.slug }}", "p-test")
    with then_step(
        "tests の成功の後で、artifact がそろっているときだけ、分割した job の artifact を 1 つにまとめる"
    ):
        assert check["id"] == "check"
        assert check["env"]["SLUG"] == "${{ matrix.slug }}"
        assert check["env"]["SHARDS"] == "${{ matrix.shards }}"
        assert check["run"] == (
            'libs/ci/bin/check-shard-results.sh "$SLUG" "$SHARDS" >> "$GITHUB_OUTPUT"'
        )
        assert merge["if"] == "steps.check.outputs.complete == 'true'"
        assert job["needs"] == ["lanes", "tests"]
        assert "needs.lanes.outputs.shard_count != '0'" in job["if"]
        assert "needs.tests.result == 'success'" in job["if"]
        assert _SAME_REPO_OR_QUEUE in job["if"]
        assert job["strategy"]["matrix"]["include"] == (
            "${{ fromJSON(needs.lanes.outputs.shard_lanes) }}"
        )
        upload_version = _step("tests", "Upload results")["uses"].split("@")[1]
        assert merge["uses"] == f"actions/upload-artifact/merge@{upload_version}"
        assert merge["with"] == {
            "name": "allure-results-${{ matrix.slug }}",
            "pattern": "allure-results-${{ matrix.slug }}-[0-9]*of[0-9]*",
            "retention-days": 30,
            # 無いと .githooks/ の下のテストスイートの結果が外れる。
            "include-hidden-files": True,
        }
        assert fnmatch.fnmatchcase("allure-results-p-test-1of2", pattern)
        assert not fnmatch.fnmatchcase("allure-results-p-test", pattern)
        assert not fnmatch.fnmatchcase("allure-results-p-test-hooks", pattern)
        assert "shard-results" in _job("ci-result")["needs"]


_LANES_PY = """import json
print(json.dumps([
    {"lane": "githooks:test-hooks", "slug": "githooks-test-hooks", "results": ".githooks/test-results/test-hooks/allure-results"},
    {"lane": "p:test", "slug": "p-test", "results": "plugins/p/test-results/test/allure-results"},
]))
"""


@pytest.fixture
def stage_repo(tmp_path: Path) -> tuple[Path, Path]:
    repo = tmp_path / "repo"
    lanes = repo / "libs/ci/src/test_report/lanes.py"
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
        (repo / "libs/ci/src/test_report/report-lanes.json").write_text(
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
    (repo / "libs/ci/src").mkdir(parents=True)
    shutil.copy(_PR_RUN_LIB, repo / "libs/ci/src/pr-run.sh")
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
