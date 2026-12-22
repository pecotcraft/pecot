"""jobs.py（CI の tests の job の一覧）のテスト。一時の report-lanes.json と、変更が届いたテストスイートの一覧を渡して実行する。"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import allure

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import run_attached  # noqa: E402
from scenario import given_step, then_step, when_step  # noqa: E402

_SCRIPT = Path(__file__).resolve().parents[1] / "src/test_report/jobs.py"


def _lane(project: str, target: str, levels: list[str], secrets: str | None = None) -> dict:
    entry: dict[str, object] = {
        "project": project,
        "target": target,
        "results": f"plugins/{project}/test-results/{target}/allure-results",
        "levels": levels,
    }
    if secrets is not None:
        entry["secrets"] = secrets
    return entry


_LANES = [
    _lane("pecot-workflow", "test-cli", ["component", "component-integration", "system"]),
    _lane("pecot-workflow", "test-features-system", ["system-integration"], "sandbox"),
    _lane("pecot-tools", "test-cli", ["component", "system"]),
    _lane("pecot-tools", "test-release", ["component-integration", "system"]),
    _lane("pecot-tools", "test-features-system", ["system-integration"], "aws"),
    _lane("ja-writing", "test-unit", ["component", "component-integration"]),
    _lane("pecot-coordinator", "test-features-system", []),
    {"project": "pecot-workflow", "target": "test-features-eval", "excluded": "対象外"},
]


def _run(tmp_path: Path, affected: list[str]):
    table = tmp_path / "report-lanes.json"
    table.write_text(json.dumps(_LANES), encoding="utf-8")
    return run_attached(
        [sys.executable, str(_SCRIPT), str(table)],
        input=json.dumps([{"lane": lane} for lane in affected]),
        capture_output=True,
        text=True,
        check=False,
    )


def _outputs(stdout: str) -> dict[str, Any]:
    pairs = (line.partition("=") for line in stdout.splitlines())
    return {key: json.loads(value) for key, _, value in pairs}


@allure.title(
    "テストレベルと project の組ごとに job を 1 つ作成し、コンポーネントテストはすべての project で 1 つの job にする"
)
def test_jobs_are_grouped_by_level_and_project_group(tmp_path: Path) -> None:
    """鍵を読まないテストスイートを渡した場合の job の一覧のテストです。コンポーネントテストの job が 1 つになり、ほかのテストレベルは `pecot-workflow` と、名前で分けない project をまとめた `others` に分かれることを確認します。"""
    with given_step("3 つの project の、鍵を読まないテストスイートを 4 つ用意している"):
        affected = [
            "pecot-workflow:test-cli",
            "pecot-tools:test-cli",
            "pecot-tools:test-release",
            "ja-writing:test-unit",
        ]

    with when_step("テストスイートの一覧を標準入力に渡して jobs.py を実行する"):
        result = _run(tmp_path, affected)

    with then_step("テストレベルの下の段から順に、テストレベルと project の組ごとの job が並ぶ"):
        assert result.returncode == 0, result.stderr
        out = _outputs(result.stdout)
        jobs = out["test_jobs"]
        assert [job["name"] for job in jobs] == [
            "component",
            "component-integration / others",
            "component-integration / pecot-workflow",
            "system / others",
            "system / pecot-workflow",
        ]
        assert [job["slug"] for job in jobs] == [
            "component",
            "component-integration-others",
            "component-integration-pecot-workflow",
            "system-others",
            "system-pecot-workflow",
        ]
        assert (
            jobs[0]["lanes"] == "ja-writing:test-unit,pecot-tools:test-cli,pecot-workflow:test-cli"
        )
        assert jobs[3]["lanes"] == "pecot-tools:test-cli,pecot-tools:test-release"
        assert out["test_count"] == 5
        assert out["system_jobs"] == []
        assert out["jobs_count"] == 5


@allure.title(
    "表のいちばん下の段の job は、表に無いテストレベルも実行する指定をテストスイートに渡す"
)
def test_home_job_also_runs_levels_missing_from_the_table(tmp_path: Path) -> None:
    """job がテストスイートに渡すテストレベルの指定のテストです。表のいちばん下の段の job は表に無いテストレベルも `+` でつないで渡し、ほかの job は自分のテストレベルだけを渡すことを確認します。"""
    with given_step("表に component と system だけを持つテストスイートを用意している"):
        affected = ["pecot-tools:test-cli"]

    with when_step("テストスイートの一覧を標準入力に渡して jobs.py を実行する"):
        result = _run(tmp_path, affected)

    with then_step(
        "component の job は表に無い 2 つのテストレベルも渡し、system の job は system だけを渡す"
    ):
        assert result.returncode == 0, result.stderr
        jobs = _outputs(result.stdout)["test_jobs"]
        assert [(job["level"], job["lane"]) for job in jobs] == [
            (
                "component",
                "pecot-tools:test-cli@component+component-integration+system-integration",
            ),
            ("system", "pecot-tools:test-cli@system"),
        ]


@allure.title("鍵を読むテストスイートは、鍵ごとに自分だけの job にする")
def test_lanes_reading_secrets_get_their_own_jobs(tmp_path: Path) -> None:
    """テスト環境と AWS の鍵を読むテストスイートを渡した場合のテストです。鍵を読むテストスイートが、同じテストレベルと組のほかのテストスイートと別の job になり、鍵を読む job の一覧に出力されることを確認します。"""
    with given_step("鍵を読むテストスイート 2 つと、鍵を読まないテストスイート 1 つを用意している"):
        affected = [
            "pecot-workflow:test-features-system",
            "pecot-tools:test-features-system",
            "pecot-tools:test-release",
        ]

    with when_step("テストスイートの一覧を標準入力に渡して jobs.py を実行する"):
        result = _run(tmp_path, affected)

    with then_step("鍵を読む job は鍵ごとに 1 つずつで、読む鍵の種類だけが true になる"):
        assert result.returncode == 0, result.stderr
        out = _outputs(result.stdout)
        assert [
            (job["name"], job["lanes"], job["sandbox"], job["aws"]) for job in out["system_jobs"]
        ] == [
            (
                "system-integration / others / aws",
                "pecot-tools:test-features-system",
                False,
                True,
            ),
            (
                "system-integration / pecot-workflow / sandbox",
                "pecot-workflow:test-features-system",
                True,
                False,
            ),
        ]
        assert out["system_count"] == 2
        assert [job["name"] for job in out["test_jobs"]] == [
            "component-integration / others",
            "system / others",
        ]
        assert all(not job["sandbox"] and not job["aws"] for job in out["test_jobs"])


@allure.title("表のテストレベルが空のテストスイートは、コンポーネントテストの job で実行する")
def test_lane_without_levels_runs_in_the_component_job(tmp_path: Path) -> None:
    """テストが 1 件も無く、表のテストレベルが空のテストスイートを渡した場合のテストです。コンポーネントテストの job だけに入り、すべてのテストレベルを実行する指定が渡されることを確認します。"""
    with given_step("表のテストレベルが空のテストスイートを用意している"):
        affected = ["pecot-coordinator:test-features-system"]

    with when_step("テストスイートの一覧を標準入力に渡して jobs.py を実行する"):
        result = _run(tmp_path, affected)

    with then_step("component の job が 1 つだけ作成され、4 つのテストレベルが渡される"):
        assert result.returncode == 0, result.stderr
        jobs = _outputs(result.stdout)["jobs"]
        assert [(job["name"], job["lane"]) for job in jobs] == [
            (
                "component",
                "pecot-coordinator:test-features-system"
                "@component+component-integration+system+system-integration",
            )
        ]


@allure.title("変更の届いたテストスイートが無いと、0 件の job の一覧を出力する")
def test_no_affected_lanes_give_no_jobs(tmp_path: Path) -> None:
    """空のテストスイートの一覧を渡した場合のテストです。終了コードが 0 になり、job の一覧が空の配列で、件数が 0 と出力されることを確認します。"""
    with given_step("変更の届いたテストスイートが 1 つも無い"):
        affected: list[str] = []

    with when_step("空の一覧を標準入力に渡して jobs.py を実行する"):
        result = _run(tmp_path, affected)

    with then_step("job の一覧はどれも空で、件数はどれも 0 になる"):
        assert result.returncode == 0, result.stderr
        assert _outputs(result.stdout) == {
            "jobs": [],
            "jobs_count": 0,
            "test_jobs": [],
            "test_count": 0,
            "system_jobs": [],
            "system_count": 0,
        }


@allure.title("表に無いテストスイートを渡すと、名前を表示して終了コード 1 で終了する")
def test_unknown_lane_fails(tmp_path: Path) -> None:
    """表に結果の置き場所が無いテストスイートを渡した場合のテストです。終了コードが 1 になり、標準エラー出力にそのテストスイートの名前が表示されることを確認します。"""
    with given_step("表で対象外にしているテストスイートを用意している"):
        affected = ["pecot-workflow:test-features-eval"]

    with when_step("テストスイートの一覧を標準入力に渡して jobs.py を実行する"):
        result = _run(tmp_path, affected)

    with then_step("終了コード 1 で終了し、表に無いテストスイートの名前を表示する"):
        assert result.returncode == 1
        assert (
            "report-lanes.json に無いテストスイートです: pecot-workflow:test-features-eval"
            in result.stderr
        )
        assert result.stdout == ""
