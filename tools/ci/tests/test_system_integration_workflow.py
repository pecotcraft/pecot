"""system-integration.yml（main へのマージの後に、システム統合テストを実行するワークフロー）の形の確かめ。

main への push でしか動かないため、形と run: のシェルをここで固定する。
"""

from __future__ import annotations

import json
import os
import re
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

pytestmark = [allure.feature("CI-WORKFLOW-CI"), pytest.mark.component_integration]

_WORKFLOWS = Path(__file__).resolve().parents[3] / ".github/workflows"
_MAIN = "system-integration.yml"
_CI = "ci.yml"

# system-tests の job だけが、コンテナの中の gh に、レート制限エラーの後の要求を停止させる
_GH_IN_CONTAINER = 'export PATH="$PWD/tools/ci/src/gh:$PATH" PECOT_RATE_LIMIT_FILE="$PWD/.pecot/tmp/pecot-rate-limited" PECOT_GH_RETRY=false && '


def _load(workflow: str = _MAIN) -> dict[Any, Any]:
    return yaml.safe_load((_WORKFLOWS / workflow).read_text(encoding="utf-8"))


def _job(name: str, workflow: str = _MAIN) -> dict[str, Any]:
    return _load(workflow)["jobs"][name]


def _names(job: str) -> list[str]:
    return [s.get("name", "") for s in _job(job)["steps"]]


def _step(job: str, name: str, workflow: str = _MAIN) -> dict[str, Any]:
    step = next((s for s in _job(job, workflow)["steps"] if s.get("name") == name), None)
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


@allure.title("system-tests の job は、テスト環境の App の鍵と AWS の変数を開発用のコンテナに渡す")
def test_system_tests_pass_outside_keys_into_container() -> None:
    """`system-tests` の job の `DEVCONTAINER_ENV` のテストです。シナリオの選び方の変数に続けて、テスト環境のトークンと書き先、App の鍵、AWS に入るための変数が並ぶことを確認します。"""
    with given_step("system-integration.yml の system-tests の job がある"):
        pass
    with when_step("system-tests の job の env を読む"):
        env = _job("system-tests")["env"]
    with then_step("DEVCONTAINER_ENV に App の鍵と AWS の変数が並ぶ"):
        assert env["DEVCONTAINER_ENV"].split() == [
            "CHECKS_LANE",
            "CHECKS_NAME",
            "CHECKS_SLUG",
            "PECOT_TEST_LEVELS",
            "PECOT_TEST_FEATURES_SCENARIOS",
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
    """`system-integration.yml` の job の権限と concurrency のテストです。`id-token: write` を持つ job が `system-tests` だけであることと、`system-tests` が `concurrency` を持たないことを確認します。"""
    with given_step("system-integration.yml がある"):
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
    with given_step("system-integration.yml の system-tests の job がある"):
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
        assert leftover["run"] == "tools/ci/bin/sandbox-repo.sh sweep"
        assert leftover["env"]["PECOT_RUN_TOKEN"] == "${{ github.token }}"
        assert leftover["continue-on-error"] is True
        assert 'tools/ci/bin/sandbox-repo.sh create "$((SANDBOX_INDEX_BASE + 1))"' in create["run"]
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
    with given_step("system-integration.yml の system-tests の job がある"):
        pass
    with when_step("2 つ目のリポを作成する step を読む"):
        names = _names("system-tests")
        create = _step("system-tests", "Create second sandbox repository")
    with then_step("1 つ目の後に作成し、失敗しても続ける"):
        assert create["if"] == "steps.sandbox-repo.outputs.repository != ''"
        assert create["continue-on-error"] is True
        assert 'tools/ci/bin/sandbox-repo.sh create "$((SANDBOX_INDEX_BASE + 2))"' in create["run"]
        assert "PECOT_SANDBOX_SECOND_REPOSITORY=" in create["run"]
        assert "PECOT_SANDBOX_SECOND_PROJECT_NUMBER=" in create["run"]
        assert names.index("Create sandbox repository") + 1 == names.index(
            "Create second sandbox repository"
        )
        assert names.index("Create second sandbox repository") < names.index("Run checks")


@allure.title(
    "system-tests の 3 つの job は、一時的なリポの連番を分け、ボードは pecot-actions の job だけが閉じる"
)
def test_system_tests_jobs_do_not_share_sandbox() -> None:
    """同じ run で `pecot-workflow`・`pecot-actions`・`ci` の `test-features-github` が同時に動くときのテストです。連番の起点が 0・2・4 に分かれることと、ほかの job が片付けに `--keep-boards` を渡すことを確認します。"""
    with given_step("system-integration.yml の system-tests の job がある"):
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
    with given_step("system-integration.yml の system-tests の job がある"):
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
    with given_step("system-integration.yml の system-tests の job がある"):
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
        run = _step("system-tests", "Run checks")["run"]
        assert run.replace(_GH_IN_CONTAINER, "") == _step("tests", "Run checks")["run"]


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
                "ci:test-features-aws",
                "pecot-actions:test-features",
                "pecot-actions:test-features-github",
                "pecot-tools:test-features-aws",
                "pecot-visual:test-features",
                "pecot-workflow:test-features-github",
            )
        ]
    with when_step("一覧を分ける step を実行する"):
        out = _split(tmp_path, lanes)
    with then_step("外の鍵を読む 5 つだけが system の一覧に入る"):
        assert json.loads(out["system_lanes"]) == [lanes[1], lanes[2], lanes[4], lanes[5], lanes[7]]
        assert out["system_count"] == "5"
        assert json.loads(out["test_lanes"]) == [lanes[0], lanes[3], lanes[6]]
        assert out["test_count"] == "3"


@allure.title("一覧を分ける step の target は、テスト環境につなぐ target の一覧と一致する")
def test_outside_targets_match_nx_lanes() -> None:
    """`Split test lanes` の step が名前で書く、テスト環境につなぐ target のテストです。target の名前が `NX_LANE_OUTSIDE_TARGETS` と一致することを確認します。"""
    with given_step("nx-lanes.sh が、テスト環境につなぐ target の一覧を持つ"):
        outside = outside_lane_targets()
    with when_step("一覧を分ける step の run を読む"):
        split = re.search(r"\[([^\]]*)\] as \$outside", _step("lanes", "Split test lanes")["run"])
    with then_step("target の名前が、nx-lanes.sh の一覧と一致する"):
        assert split is not None
        assert {name.split(":")[1] for name in json.loads(f"[{split.group(1)}]")} == outside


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


# ---------------------------------------------------------------- 起動と範囲


@allure.title("main への push だけで起動し、実行中の run を取り消さずに 1 つずつ実行する")
def test_runs_only_on_push_to_main_one_at_a_time() -> None:
    """`system-integration.yml` の契機と `concurrency` のテストです。契機が main への `push` だけで、`cancel-in-progress` が `false` であることを確認します。"""
    with given_step("system-integration.yml がある"):
        pass
    with when_step("on と concurrency を読む"):
        workflow = _load()
    with then_step("契機は main への push だけで、実行中の run は取り消されない"):
        assert workflow[True] == {"push": {"branches": ["main"]}}
        assert workflow["concurrency"] == {
            "group": "system-integration",
            "cancel-in-progress": False,
        }


@allure.title(
    "main ではシステム統合テストだけを、PR とマージキューでは job の一覧が指定する範囲を実行する"
)
def test_ci_and_main_run_opposite_levels() -> None:
    """2 つのワークフローが、テストスイートの一覧を作る job とテストの job に渡す `PECOT_TEST_LEVELS` のテストです。main の値がシステム統合テストだけの範囲で、CI の `tests` の job が一覧の要素ごとの範囲を使用することを確認します。"""
    with given_step("system-integration.yml と ci.yml がある"):
        pass
    with when_step("一覧を作る job とテストの job の PECOT_TEST_LEVELS を読む"):
        main = {j: _job(j)["env"]["PECOT_TEST_LEVELS"] for j in ("lanes", "tests", "system-tests")}
        ci = {j: _job(j, _CI)["env"]["PECOT_TEST_LEVELS"] for j in ("lanes", "tests")}
    with then_step("main は only、CI は一覧が exclude、テストの job が要素ごとの値になる"):
        assert set(main.values()) == {"only-system-integration"}
        assert ci == {"lanes": "exclude-system-integration", "tests": "${{ matrix.levels }}"}


@allure.title("変更の範囲は、このワークフローが最後に成功したコミットから求める")
def test_base_is_the_last_successful_main_run() -> None:
    """`lanes` の job の base と head のテストです。`nrwl/nx-set-shas` の出力を、テストスイートの一覧とテストの job に渡すことを確認します。"""
    with given_step("system-integration.yml の lanes の job がある"):
        pass
    with when_step("base を求める step と、テストの job の env を読む"):
        shas = _step("lanes", "Derive base and head SHAs")
        listed = _step("lanes", "List test lanes")["env"]
        env = _job("tests")["env"]
    with then_step("main の最後の成功から求めた base を、一覧とテストが使う"):
        assert shas["uses"].startswith("nrwl/nx-set-shas@")
        assert shas["with"] == {"main-branch-name": "main"}
        assert listed["NX_BASE"] == "${{ steps.shas.outputs.base }}"
        assert env["NX_BASE"] == "${{ needs.lanes.outputs.base }}"


@allure.title("実行するテストスイートの名前とコミットを、lane-sources に書く")
def test_write_lane_sources_lists_every_lane(tmp_path: Path) -> None:
    """`Write lane sources` の step のテストです。テストレポートが結果の抜けを見つけるための一覧に、この run のコミットとすべてのテストスイートの名前が入ることを確認します。"""
    with given_step("2 つのテストスイートの一覧がある"):
        repo = tmp_path / "repo"
        repo.mkdir()
        lanes = [{"lane": name, "slug": name.replace(":", "-")} for name in ("p:test", "q:test")]
        env = {"LANES": json.dumps(lanes), "GITHUB_SHA": "a" * 40}
    with when_step("lane-sources を書く step を実行する"):
        result = _run_step(_step("lanes", "Write lane sources"), repo, env)
    with then_step("コミットと 2 つの名前が書かれる"):
        assert result.returncode == 0, result.stderr
        text = read_output(repo / ".pecot/tmp/ci/lane-sources/lane-sources.json")
        assert json.loads(text) == {"commit": "a" * 40, "lanes": ["p:test", "q:test"]}


@allure.title("テストが失敗しても結果を上げ、取り消されたときだけ上げない")
def test_results_are_uploaded_even_when_tests_fail() -> None:
    """`tests` と `system-tests` の job の、結果を上げる step の条件のテストです。失敗したテストもレポートに載せるので、条件が `!cancelled()` だけであることを確認します。"""
    with given_step("system-integration.yml の 2 つのテストの job がある"):
        pass
    with when_step("結果を集める step と上げる step の条件を読む"):
        conditions = {
            _step(job, name)["if"]
            for job in ("tests", "system-tests")
            for name in ("Stage results", "Upload results")
        }
    with then_step("条件は、取り消されていないことだけになる"):
        assert conditions == {"${{ !cancelled() }}"}
