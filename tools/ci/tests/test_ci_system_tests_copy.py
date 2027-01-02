"""ci.yml の追加したシステム統合テストの job が、system-integration.yml の job の写しであることを確かめる。"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import allure
import pytest
import yaml
from scenario import given_step, then_step, when_step

pytestmark = [allure.feature("CI-ALL-TEST"), pytest.mark.component]

_WORKFLOWS = Path(__file__).resolve().parents[3] / ".github/workflows"
_COPIES = ("system-tests", "system-tests-aws")
# 意図して違える所。1: ci.yml だけにある step。追加したテストの件数を確認する。
_CI_ONLY_STEPS = {"Check added test results"}
# 2: ci.yml の tests の job と共有する step。PR と fork の条件が違う。
_SAME_AS_TESTS_JOB = {
    "Checkout",
    "Start dev container",
    "Upload logs",
    "Stage results",
    "Upload results",
    "Upload Cucumber Messages",
}


def _job(workflow: str, job: str) -> dict[str, Any]:
    text = (_WORKFLOWS / workflow).read_text(encoding="utf-8")
    return yaml.safe_load(text)["jobs"][job]


@allure.title("ci.yml の {job} の job は、system-integration.yml と同じ step を同じ順に持つ")
@pytest.mark.parametrize("job", _COPIES)
def test_ci_system_tests_match_main(job: str) -> None:
    """PR で追加したシステム統合テストを実行する job のテストです。`system-integration.yml` の step と、名前の並びと内容が一致することを確認します。`tests` の job と共有する step の内容は比べません。"""
    with given_step("ci.yml と system-integration.yml がある"):
        pass
    with when_step("両方の job の step を読む"):
        source = _job("system-integration.yml", "system-tests")["steps"]
        copied = [s for s in _job("ci.yml", job)["steps"] if s["name"] not in _CI_ONLY_STEPS]
    with then_step("step の名前の並びと、共有しない step の内容が一致する"):
        assert [s["name"] for s in copied] == [s["name"] for s in source]
        assert [s for s in copied if s["name"] not in _SAME_AS_TESTS_JOB] == [
            s for s in source if s["name"] not in _SAME_AS_TESTS_JOB
        ]


@allure.title("ci.yml の {job} の job は、system-integration.yml と同じ環境変数を設定する")
@pytest.mark.parametrize("job", _COPIES)
def test_ci_system_tests_env_matches_main(job: str) -> None:
    """PR で追加したシステム統合テストを実行する job の環境変数のテストです。テストレベルの範囲とコンテナに渡す変数が、`system-integration.yml` と一致することを確認します。"""
    with given_step("ci.yml と system-integration.yml がある"):
        pass
    with when_step("両方の job の env を読む"):
        source = _job("system-integration.yml", "system-tests")["env"]
        copied = _job("ci.yml", job)["env"]
    with then_step("env が一致する"):
        assert copied == source


@allure.title("AWS に接続する job だけが、マージキューで Environment と id-token を使用する")
def test_only_queue_job_can_use_aws() -> None:
    """`ci.yml` の job の権限のテストです。Environment と `id-token: write` を持つ job が `system-tests-aws` だけで、マージキューでだけ実行されることを確認します。"""
    with given_step("ci.yml がある"):
        text = (_WORKFLOWS / "ci.yml").read_text(encoding="utf-8")
    with when_step("job ごとの Environment と権限を読む"):
        jobs = yaml.safe_load(text)["jobs"]
        environments = {name for name, job in jobs.items() if "environment" in job}
        tokens = {name for name, job in jobs.items() if "id-token" in job.get("permissions", {})}
    with then_step("system-tests-aws だけが、マージキューで使用する"):
        assert environments == tokens == {"system-tests-aws"}
        assert jobs["system-tests-aws"]["environment"]["name"] == "ci-aws-reader"
        assert jobs["system-tests-aws"]["if"].startswith("github.event_name == 'merge_group' && ")


@allure.title("ci-result の job は、テストの 3 つの job の完了を待って判定する")
def test_ci_result_waits_for_all_test_jobs() -> None:
    """必須チェックの `ci-result` の job のテストです。追加したシステム統合テストの job の失敗も判定に含めるため、`needs` にテストの 3 つの job があることを確認します。"""
    with given_step("ci.yml がある"):
        pass
    with when_step("ci-result の job の needs を読む"):
        needs = _job("ci.yml", "ci-result")["needs"]
    with then_step("テストの 3 つの job を待つ"):
        assert {"tests", *_COPIES} <= set(needs)
