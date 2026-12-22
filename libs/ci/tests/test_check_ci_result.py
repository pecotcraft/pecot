"""check-ci-result.sh のユニットテスト。ジョブ一覧は CI_RESULT_JOBS_FILE のファイルで差し替える。"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import run_attached  # noqa: E402

_LANES = [
    {"name": "p:test-cli", "slug": "p-test-cli"},
    {"name": "q:test-hooks", "slug": "q-test-hooks"},
]
_CHECKS = [
    "checks (hooks)",
    "checks (lint-pecot-workflow)",
    "checks (lint-pecot-visual)",
    "checks (lint-others)",
]


def _jobs(**overrides: str | None) -> list[dict]:
    """既定は全部 success。overrides の値が None なら job を省く。"""
    names = [*_CHECKS, "tests (p:test-cli)", "tests (q:test-hooks)"]
    out = []
    for n in names:
        c = overrides.pop(n, "success")
        if c is not None:
            out.append({"name": n, "conclusion": c})
    for n, c in overrides.items():
        out.append({"name": n, "conclusion": c})
    return out


@pytest.fixture
def run(ci_dir: Path, tmp_path: Path):
    script = ci_dir / "bin" / "check-ci-result.sh"

    def _run(jobs: list[dict], lanes=_LANES, **env: str) -> subprocess.CompletedProcess:
        f = tmp_path / "jobs.json"
        f.write_text(json.dumps({"jobs": jobs}))
        full = {
            **os.environ,
            "CHECKS_RESULT": "success",
            "LANES_RESULT": "success",
            "TESTS_RESULT": "success",
            "SYSTEM_TESTS_RESULT": "success",
            "COVERAGE_RESULT": "skipped" if env.get("TESTS_RESULT") == "skipped" else "success",
            "JOBS_COUNT": str(len(lanes)),
            "JOBS_JSON": json.dumps(lanes),
            "CI_RESULT_JOBS_FILE": str(f),
            **env,
        }
        return run_attached([str(script)], env=full, capture_output=True, text=True)

    return _run


@allure.title("すべてのジョブが成功すると、終了コード 0 で終わる")
def test_all_success(run) -> None:
    """checks のジョブとテストスイートのジョブが、すべて `success` の場合の `check-ci-result.sh` のテストです。終了コード 0 で終わり、各テストスイートの結果を `success` として出力することを確認します。"""
    with given_step("checks とすべてのテストスイートのジョブが成功したジョブの一覧がある"):
        jobs = _jobs()
    with when_step("check-ci-result.sh を実行する"):
        r = run(jobs)
    with then_step("終了コード 0 で終わり、各テストスイートの結果を success として出力する"):
        assert r.returncode == 0, r.stdout + r.stderr
        assert "tests (p:test-cli): success" in r.stdout
        assert "tests (q:test-hooks): success" in r.stdout


@allure.title(
    "1 つのテストスイートのジョブが失敗すると、失敗したテストスイートを出力して失敗で終わる"
)
def test_one_lane_failure(run) -> None:
    """`tests (q:test-hooks)` のジョブが `failure` の場合のテストです。終了コードが 0 以外で、失敗したテストスイートを `failure`、成功したテストスイートを `success` として出力することを確認します。"""
    with given_step("1 つのテストスイートのジョブが失敗したジョブの一覧がある"):
        jobs = _jobs(**{"tests (q:test-hooks)": "failure"})
    with when_step("check-ci-result.sh を実行する"):
        r = run(jobs)
    with then_step(
        "終了コードが 0 以外で、失敗したテストスイートと成功したテストスイートの結果を出力する"
    ):
        assert r.returncode != 0
        assert "tests (q:test-hooks): failure" in r.stdout
        assert "tests (p:test-cli): success" in r.stdout


@allure.title(
    "tests が {tests} で coverage が {coverage} だと、カバレッジの判定が済んでいないので失敗で終わる"
)
@pytest.mark.parametrize(
    ("tests", "coverage"),
    [
        ("success", "failure"),
        ("success", "skipped"),
        ("success", "cancelled"),
        ("skipped", "success"),
    ],
)
def test_coverage_result_must_follow_tests(run, tests: str, coverage: str) -> None:
    """`coverage` の job の結果が、`tests` の結果に見合わない場合のテストです。`tests` が成功した run で `coverage` が成功以外の場合と、`tests` を飛ばした run で `coverage` が飛ばされていない場合に、終了コードが 0 以外になることを確認します。"""
    with given_step("checks とすべてのテストスイートのジョブが成功したジョブの一覧がある"):
        jobs = _jobs()
    with when_step(f"coverage の結果を {coverage} にして check-ci-result.sh を実行する"):
        r = run(jobs, TESTS_RESULT=tests, COVERAGE_RESULT=coverage)
    with then_step("終了コードが 0 以外で、coverage の結果を出力する"):
        assert r.returncode != 0
        assert f"coverage: {coverage}" in r.stdout


@allure.title("テストスイートのジョブが存在しないと、missing と出力して失敗で終わる")
def test_lane_job_missing(run) -> None:
    """テストスイートの一覧にあるジョブが、ジョブの一覧に存在しない場合のテストです。終了コードが 0 以外で、そのテストスイートを `missing` として出力することを確認します。"""
    with given_step("テストスイートのジョブが存在しないジョブの一覧がある"):
        jobs = _jobs(**{"tests (p:test-cli)": None})
    with when_step("check-ci-result.sh を実行する"):
        r = run(jobs)
    with then_step("終了コードが 0 以外で、そのテストスイートを missing として出力する"):
        assert r.returncode != 0
        assert "tests (p:test-cli): missing" in r.stdout


@allure.title("テストスイートが 0 件で tests と system-tests が skipped なら、成功で終わる")
def test_zero_lanes_with_tests_skipped(run) -> None:
    """テストスイートが 0 件で、`tests` と `system-tests` の結果が `skipped` の場合のテストです。終了コード 0 で終わり、`tests: 0 job` を出力することを確認します。"""
    with given_step(
        "テストスイートが 0 件で、tests と system-tests の結果が skipped のジョブの一覧がある"
    ):
        jobs = _jobs(**{"tests (p:test-cli)": None, "tests (q:test-hooks)": None})
    with when_step("check-ci-result.sh を実行する"):
        r = run(jobs, lanes=[], TESTS_RESULT="skipped", SYSTEM_TESTS_RESULT="skipped")
    with then_step("終了コード 0 で終わり、0 jobの旨を出力する"):
        assert r.returncode == 0, r.stdout + r.stderr
        assert "tests: 0 job" in r.stdout


@allure.title("テストスイートが 0 件でも tests が skipped でなければ、失敗で終わる")
def test_zero_lanes_with_tests_not_skipped(run) -> None:
    """テストスイートが 0 件で、`tests` の結果が `success` の場合のテストです。`skipped` であるべき結果が異なるため、終了コードが 0 以外になることを確認します。"""
    with given_step("テストスイートが 0 件で、tests の結果が success のジョブの一覧がある"):
        jobs = _jobs(**{"tests (p:test-cli)": None, "tests (q:test-hooks)": None})
    with when_step("check-ci-result.sh を実行する"):
        r = run(jobs, lanes=[], TESTS_RESULT="success", SYSTEM_TESTS_RESULT="skipped")
    with then_step("終了コードが 0 以外になる"):
        assert r.returncode != 0


@allure.title("テストスイートが 0 件でも system-tests が skipped でなければ、失敗で終わる")
def test_zero_lanes_with_system_tests_not_skipped(run) -> None:
    """テストスイートが 0 件で、`tests` は `skipped`、`system-tests` は `success` の場合のテストです。`system-tests` も `skipped` であるべきなので、終了コードが 0 以外になることを確認します。"""
    with given_step(
        "テストスイートが 0 件で、system-tests の結果だけが success のジョブの一覧がある"
    ):
        jobs = _jobs(**{"tests (p:test-cli)": None, "tests (q:test-hooks)": None})
    with when_step("check-ci-result.sh を実行する"):
        r = run(jobs, lanes=[], TESTS_RESULT="skipped", SYSTEM_TESTS_RESULT="success")
    with then_step("終了コードが 0 以外になり、system-tests の結果を出力する"):
        assert r.returncode != 0
        assert "system-tests: 0 job (success)" in r.stdout


@allure.title("lanes の結果が failure だと、ジョブがすべて成功でも失敗で終わる")
def test_lanes_failure(run) -> None:
    """ジョブの一覧がすべて成功でも、`LANES_RESULT` が `failure` の場合のテストです。終了コードが 0 以外になることを確認します。"""
    with given_step("すべてのジョブが成功し、lanes の結果が failure のジョブの一覧がある"):
        jobs = _jobs()
    with when_step("check-ci-result.sh を実行する"):
        r = run(jobs, LANES_RESULT="failure")
    with then_step("終了コードが 0 以外になる"):
        assert r.returncode != 0


@allure.title("checks の結果が failure だと、ジョブがすべて成功でも失敗で終わる")
def test_checks_result_failure(run) -> None:
    """ジョブの一覧がすべて成功でも、`CHECKS_RESULT` が `failure` の場合のテストです。終了コードが 0 以外になることを確認します。"""
    with given_step("すべてのジョブが成功し、checks の結果が failure のジョブの一覧がある"):
        jobs = _jobs()
    with when_step("check-ci-result.sh を実行する"):
        r = run(jobs, CHECKS_RESULT="failure")
    with then_step("終了コードが 0 以外になる"):
        assert r.returncode != 0


@allure.title("テストスイートの一覧に存在しない tests のジョブが失敗すると、失敗で終わる")
def test_unlisted_tests_job_failure(run) -> None:
    """テストスイートの一覧に存在しない `tests (z:test-extra)` のジョブが `failure` の場合のテストです。終了コードが 0 以外で、そのジョブの結果を出力することを確認します。"""
    with given_step("テストスイートの一覧に存在しない tests のジョブが失敗したジョブの一覧がある"):
        jobs = _jobs(**{"tests (z:test-extra)": "failure"})
    with when_step("check-ci-result.sh を実行する"):
        r = run(jobs)
    with then_step("終了コードが 0 以外で、そのジョブの失敗を出力する"):
        assert r.returncode != 0
        assert "tests (z:test-extra): failure" in r.stdout


@allure.title("テストスイートの一覧に存在しない tests のジョブが成功した場合は、結果に影響しない")
def test_unlisted_tests_job_success_is_ignored(run) -> None:
    """テストスイートの一覧に存在しない `tests (z:test-extra)` のジョブが `success` の場合のテストです。終了コード 0 で終わることを確認します。"""
    with given_step("テストスイートの一覧に存在しない tests のジョブが成功したジョブの一覧がある"):
        jobs = _jobs(**{"tests (z:test-extra)": "success"})
    with when_step("check-ci-result.sh を実行する"):
        r = run(jobs)
    with then_step("終了コード 0 で終わる"):
        assert r.returncode == 0


@allure.title("checks (hooks) のジョブが失敗すると、失敗で終わる")
def test_checks_lint_failure(run) -> None:
    """`checks (hooks)` のジョブが `failure` の場合のテストです。終了コードが 0 以外で、そのジョブの結果を出力することを確認します。"""
    with given_step("checks (hooks) のジョブが失敗したジョブの一覧がある"):
        jobs = _jobs(**{"checks (hooks)": "failure"})
    with when_step("check-ci-result.sh を実行する"):
        r = run(jobs)
    with then_step("終了コードが 0 以外で、そのジョブの失敗を出力する"):
        assert r.returncode != 0
        assert "checks (hooks): failure" in r.stdout


@allure.title("checks や lanes の結果が success でないと、その値を理由として出力する")
def test_non_success_result_prints_reason(run) -> None:
    """`CHECKS_RESULT` が `failure`、`LANES_RESULT` が `cancelled` の場合のテストです。どちらも終了コードが 0 以外で、success ではない旨のメッセージに、結果の値を添えて出力することを確認します。"""
    with given_step("すべてのジョブが成功したジョブの一覧がある"):
        jobs = _jobs()
    with when_step(
        "checks が failure の場合と lanes が cancelled の場合で、check-ci-result.sh を実行する"
    ):
        r_checks = run(jobs, CHECKS_RESULT="failure")
        r_lanes = run(jobs, LANES_RESULT="cancelled")
    with then_step("どちらも終了コードが 0 以外で、success ではない旨と結果の値を出力する"):
        assert r_checks.returncode != 0
        assert "checks が success ではありません: failure" in r_checks.stdout
        assert r_lanes.returncode != 0
        assert "lanes が success ではありません: cancelled" in r_lanes.stdout


@allure.title("JOBS_COUNT か JOBS_JSON が {env} のように不正だと、理由を出力して失敗で終わる")
@pytest.mark.parametrize(
    "env",
    [
        {"JOBS_COUNT": ""},
        {"JOBS_COUNT": "abc"},
        {"JOBS_COUNT": "1"},
        {"JOBS_COUNT": "3"},
        {"JOBS_JSON": ""},
        {"JOBS_JSON": "not json"},
        {"JOBS_JSON": '{"lane": "p:test-cli"}'},
    ],
)
def test_malformed_lanes_output_fails_with_reason(run, env: dict[str, str]) -> None:
    """`JOBS_COUNT` が空・数字でない・テストスイートの数と異なる場合や、`JOBS_JSON` が空・JSON でない・配列でない場合のテストです。終了コードが 0 以外で、`JOBS_COUNT` か `JOBS_JSON` を理由として出力することを確認します。"""
    with given_step("すべてのジョブが成功したジョブの一覧と、不正な lanes の出力がある"):
        jobs = _jobs()
    with when_step("check-ci-result.sh を実行する"):
        r = run(jobs, **env)
    with then_step("終了コードが 0 以外で、JOBS_COUNT か JOBS_JSON を出力する"):
        assert r.returncode != 0
        assert "JOBS_COUNT" in r.stdout or "JOBS_JSON" in r.stdout


@allure.title("同じテストスイートのジョブが重複すると、missing として扱い、失敗で終わる")
def test_duplicate_lane_job_is_missing(run) -> None:
    """同じ名前のテストスイートのジョブが 2 件ある場合のテストです。終了コードが 0 以外で、そのテストスイートを `missing` として出力することを確認します。"""
    with given_step("同じテストスイートのジョブが 2 件あるジョブの一覧がある"):
        jobs = _jobs() + [{"name": "tests (p:test-cli)", "conclusion": "success"}]
    with when_step("check-ci-result.sh を実行する"):
        r = run(jobs)
    with then_step("終了コードが 0 以外で、そのテストスイートを missing として出力する"):
        assert r.returncode != 0
        assert "tests (p:test-cli): missing" in r.stdout


@allure.title("テストスイートのジョブの結論が {conclusion} だと、その値を出力して失敗で終わる")
@pytest.mark.parametrize("conclusion", ["cancelled", None])
def test_lane_conclusion_not_success(run, conclusion: str | None) -> None:
    """テストスイートのジョブの結論が `cancelled` か `null` の場合のテストです。終了コードが 0 以外で、結論の値を出力することを確認します。"""
    with given_step(f"テストスイートのジョブの結論が {conclusion} のジョブの一覧がある"):
        jobs = [j for j in _jobs() if j["name"] != "tests (q:test-hooks)"]
        jobs.append({"name": "tests (q:test-hooks)", "conclusion": conclusion})
    with when_step("check-ci-result.sh を実行する"):
        r = run(jobs)
    with then_step("終了コードが 0 以外で、結論の値を出力する"):
        assert r.returncode != 0
        assert f"tests (q:test-hooks): {conclusion or 'null'}" in r.stdout


def _skip_jobs() -> list[dict]:
    return _jobs(**dict.fromkeys(_CHECKS))


@allure.title("lint を飛ばす設定で、テストスイートが 0 件なら、成功で終わる")
def test_lint_skip_zero_lanes(run) -> None:
    """`LINT_MODE` が `skip` で、テストスイートが 0 件の場合のテストです。`checks` と `tests` がどちらも `skipped` のときに、終了コード 0 で終わることを確認します。"""
    with given_step("lint を飛ばす設定で、テストスイートが 0 件のジョブの一覧がある"):
        jobs = _jobs(**dict.fromkeys([*_CHECKS, "tests (p:test-cli)", "tests (q:test-hooks)"]))
    with when_step("check-ci-result.sh を実行する"):
        r = run(
            jobs,
            lanes=[],
            TESTS_RESULT="skipped",
            SYSTEM_TESTS_RESULT="skipped",
            LINT_MODE="skip",
            CHECKS_RESULT="skipped",
        )
    with then_step("終了コード 0 で終わる"):
        assert r.returncode == 0, r.stdout + r.stderr


@allure.title("lint を飛ばす設定でも、テストスイートのジョブが成功していれば、成功で終わる")
def test_lint_skip_with_lanes(run) -> None:
    """`LINT_MODE` が `skip` で、`checks` が `skipped` の場合のテストです。終了コード 0 で終わり、テストスイートの結果を `success` として出力することを確認します。"""
    with given_step("lint を飛ばす設定で、テストスイートのジョブが成功したジョブの一覧がある"):
        jobs = _skip_jobs()
    with when_step("check-ci-result.sh を実行する"):
        r = run(jobs, LINT_MODE="skip", CHECKS_RESULT="skipped")
    with then_step("終了コード 0 で終わり、テストスイートの結果を success として出力する"):
        assert r.returncode == 0, r.stdout + r.stderr
        assert "tests (p:test-cli): success" in r.stdout


_EXPANDED = "checks (${{ matrix.part }})"


@allure.title(
    "lint を飛ばす設定で、{name} のジョブが skipped でも、テストスイートがあれば成功で終わる"
)
@pytest.mark.parametrize("name", [_EXPANDED, "checks (hooks)", "checks (lint-py)"])
def test_lint_skip_with_skipped_matrix_job_with_lanes(run, name: str) -> None:
    """`LINT_MODE` が `skip` で、`if` で飛ばした matrix のジョブが `skipped` として一覧に出る場合のテストです。終了コード 0 で終わり、テストスイートの結果を `success` として出力することを確認します。"""
    with given_step(f"lint を飛ばす設定で、{name} のジョブが skipped のジョブの一覧がある"):
        jobs = _skip_jobs() + [{"name": name, "conclusion": "skipped"}]
    with when_step("check-ci-result.sh を実行する"):
        r = run(jobs, LINT_MODE="skip", CHECKS_RESULT="skipped")
    with then_step("終了コード 0 で終わり、テストスイートの結果を success として出力する"):
        assert r.returncode == 0, r.stdout + r.stderr
        assert "tests (p:test-cli): success" in r.stdout


@allure.title(
    "lint を飛ばす設定で、{name} のジョブが skipped でも、テストスイートが 0 件なら成功で終わる"
)
@pytest.mark.parametrize("name", [_EXPANDED, "checks (hooks)", "checks (lint-py)"])
def test_lint_skip_with_skipped_matrix_job_zero_lanes(run, name: str) -> None:
    """`LINT_MODE` が `skip` で、テストスイートが 0 件のときに、飛ばした matrix のジョブが `skipped` として一覧に出る場合のテストです。終了コード 0 で終わることを確認します。"""
    with given_step(f"テストスイートが 0 件で、{name} のジョブが skipped のジョブの一覧がある"):
        jobs = [{"name": name, "conclusion": "skipped"}]
    with when_step("lint を飛ばす設定で、check-ci-result.sh を実行する"):
        r = run(
            jobs,
            lanes=[],
            TESTS_RESULT="skipped",
            SYSTEM_TESTS_RESULT="skipped",
            LINT_MODE="skip",
            CHECKS_RESULT="skipped",
        )
    with then_step("終了コード 0 で終わる"):
        assert r.returncode == 0, r.stdout + r.stderr


@allure.title("lint を飛ばす設定で、checks の結果が {result} だと、失敗で終わる")
@pytest.mark.parametrize("result", ["success", "failure"])
def test_lint_skip_requires_checks_skipped(run, result: str) -> None:
    """`LINT_MODE` が `skip` で、`CHECKS_RESULT` が `success` か `failure` の場合のテストです。`skipped` であるべき結果が異なるため、終了コードが 0 以外で、`skipped` を含む理由を出力することを確認します。"""
    with given_step(f"lint を飛ばす設定で、checks の結果が {result} のジョブの一覧がある"):
        jobs = _skip_jobs()
    with when_step("check-ci-result.sh を実行する"):
        r = run(jobs, LINT_MODE="skip", CHECKS_RESULT=result)
    with then_step("終了コードが 0 以外で、skipped を含む理由を出力する"):
        assert r.returncode != 0
        assert "skipped" in r.stdout


@allure.title("lint を飛ばす設定でも、checks (hooks) のジョブが失敗していれば、失敗で終わる")
def test_lint_skip_with_failed_checks_job(run) -> None:
    """`LINT_MODE` が `skip` で、`checks (hooks)` のジョブが `failure` の場合のテストです。終了コードが 0 以外で、そのジョブの結果を出力することを確認します。"""
    with given_step("lint を飛ばす設定で、checks (hooks) のジョブが失敗したジョブの一覧がある"):
        jobs = _skip_jobs() + [{"name": "checks (hooks)", "conclusion": "failure"}]
    with when_step("check-ci-result.sh を実行する"):
        r = run(jobs, LINT_MODE="skip", CHECKS_RESULT="skipped")
    with then_step("終了コードが 0 以外で、そのジョブの失敗を出力する"):
        assert r.returncode != 0
        assert "checks (hooks): failure" in r.stdout


@allure.title("lint を飛ばす設定でも、lanes の結果が failure なら、失敗で終わる")
def test_lint_skip_still_checks_lanes(run) -> None:
    """`LINT_MODE` が `skip` で、`LANES_RESULT` が `failure` の場合のテストです。lint を飛ばしても、テストスイートの結果で成否を判定し、終了コードが 0 以外になることを確認します。"""
    with given_step("lint を飛ばす設定で、lanes の結果が failure のジョブの一覧がある"):
        jobs = _skip_jobs()
    with when_step("check-ci-result.sh を実行する"):
        r = run(jobs, LINT_MODE="skip", CHECKS_RESULT="skipped", LANES_RESULT="failure")
    with then_step("終了コードが 0 以外になる"):
        assert r.returncode != 0


@allure.title("lint を実行する設定では、checks (hooks) のジョブが成功していないと失敗で終わる")
def test_lint_run_requires_checks_lint(run) -> None:
    """`LINT_MODE` が `run` の場合のテストです。`checks (hooks)` が成功していれば終了コード 0 で終わり、ジョブが存在しない場合や `CHECKS_RESULT` が `skipped` の場合は 0 以外で終わることを確認します。"""
    with given_step("checks (hooks) が成功したジョブの一覧と、無いジョブの一覧がある"):
        jobs = _jobs()
        jobs_without_lint = _skip_jobs()
    with when_step("lint を実行する設定で、check-ci-result.sh を 3 通りの入力で実行する"):
        r = run(jobs, LINT_MODE="run")
        r_missing = run(jobs_without_lint, LINT_MODE="run")
        r_skipped = run(jobs, LINT_MODE="run", CHECKS_RESULT="skipped")
    with then_step(
        "成功していれば終了コード 0 で終わり、ジョブが無い場合と skipped の場合は 0 以外で終わる"
    ):
        assert r.returncode == 0, r.stdout + r.stderr
        assert r_missing.returncode != 0
        assert r_skipped.returncode != 0


@allure.title("LINT_MODE に未知の値を指定すると、LINT_MODE を理由として出力して失敗で終わる")
def test_lint_mode_unknown_value_fails(run) -> None:
    """`LINT_MODE` に `maybe` のような未知の値を指定した場合のテストです。終了コードが 0 以外で、`LINT_MODE` を含むメッセージを出力することを確認します。"""
    with given_step("すべてのジョブが成功したジョブの一覧がある"):
        jobs = _jobs()
    with when_step("LINT_MODE に未知の値を指定して、check-ci-result.sh を実行する"):
        r = run(jobs, LINT_MODE="maybe")
    with then_step("終了コードが 0 以外で、LINT_MODE を含むメッセージを出力する"):
        assert r.returncode != 0
        assert "LINT_MODE" in r.stdout


_UNEXPANDED_TESTS = "tests (${{ matrix.name }})"


@allure.title("system-tests を飛ばした run で、展開前の名前のジョブが skipped でも、成功で終わる")
def test_system_tests_skipped_with_unexpanded_job(run) -> None:
    """システムテストのテストスイートが無いマージキューの run のように、`system-tests` のジョブだけを飛ばした場合のテストです。展開前の名前のジョブが `skipped` で一覧に出ても、終了コード 0 で終わることを確認します。"""
    with given_step("system-tests を飛ばし、展開前の名前のジョブが skipped のジョブの一覧がある"):
        jobs = _jobs(**{_UNEXPANDED_TESTS: "skipped"})
    with when_step("system-tests の結果を skipped として check-ci-result.sh を実行する"):
        r = run(jobs, SYSTEM_TESTS_RESULT="skipped")
    with then_step("終了コード 0 で終わる"):
        assert r.returncode == 0, r.stdout + r.stderr


@allure.title(
    "tests と system-tests を飛ばしていない run で、展開前の名前のジョブが skipped だと、失敗で終わる"
)
def test_unexpanded_job_skipped_without_skipped_needs(run) -> None:
    """`tests` と `system-tests` のどちらも飛ばしていないのに、展開前の名前のジョブが `skipped` で一覧に出る場合のテストです。一覧に無いジョブとして扱い、失敗で終わることを確認します。"""
    with given_step("展開前の名前のジョブが skipped のジョブの一覧がある"):
        jobs = _jobs(**{_UNEXPANDED_TESTS: "skipped"})
    with when_step("tests と system-tests の結果を success として check-ci-result.sh を実行する"):
        r = run(jobs)
    with then_step("終了コード 1 で終わり、一覧に無いジョブとして出力する"):
        assert r.returncode == 1, r.stdout + r.stderr
        assert "一覧に無い tests の job" in r.stdout
