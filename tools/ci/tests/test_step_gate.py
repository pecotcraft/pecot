"""step-gate.sh と step-gate.mjs のテスト。本物の allure quality-gate に、Allure の結果の JSON を渡す。"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

import allure
import pytest
from scenario import given_step, then_step, when_step

_REPO = Path(__file__).resolve().parents[3]
_GATE = _REPO / "tools/ci/src/test_report/step-gate.sh"

pytestmark = [
    allure.feature("CI-WORKFLOW-TEST_REPORT"),
    pytest.mark.skipif(shutil.which("pnpm") is None, reason="pnpm が要る"),
    pytest.mark.component_integration,
]


def _step(name: str, *steps: dict[str, Any]) -> dict[str, Any]:
    return {"name": name, "status": "passed", "stage": "finished", "steps": list(steps)}


def _result(
    uuid: str,
    name: str,
    *,
    status: str = "passed",
    steps: list[dict[str, Any]] | None = None,
    **extra: Any,
) -> dict[str, Any]:
    return {
        "uuid": uuid,
        "historyId": f"h-{uuid}",
        "name": name,
        "fullName": f"alpha/sample.test.ts#{name}",
        "status": status,
        "stage": "finished",
        "start": 1_700_000_000_000,
        "stop": 1_700_000_000_010,
        "steps": steps or [],
        **extra,
    }


def _scenario_steps(action: str) -> list[dict[str, Any]]:
    """規則 scenario も通る、Given・When・Then のそろった step。"""
    return [_step("Given: 入力がある"), _step(f"When: {action}"), _step("Then: 結果が出る")]


def _write(results: Path, *entries: dict[str, Any]) -> None:
    results.mkdir(parents=True, exist_ok=True)
    for entry in entries:
        (results / f"{entry['uuid']}-result.json").write_text(json.dumps(entry), "utf-8")


def _gate(
    results: Path, cwd: Path, env: dict[str, str] | None = None
) -> subprocess.CompletedProcess[str]:
    with allure.step("step-gate.sh を動かす"):
        return subprocess.run(
            ["bash", str(_GATE), str(results)],
            cwd=cwd,
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )


def _missing(done: subprocess.CompletedProcess[str]) -> set[str]:
    """gate が並べた、step の無いテストの名前。最後の行には色と規則の名前が付く。

    規則 scenario が並べる `<名前>: missing …` の行は数えない。
    """
    lines = re.sub(r"\x1b\[[0-9;]*m", "", done.stderr).splitlines()
    return {
        line.strip().split("    ")[0]
        for line in lines
        if line.startswith("   alpha/") and ": missing " not in line
    }


@allure.title("成功したすべてのテストに名前の付いた step がある場合は、gate が成功で終わる")
def test_passes_when_every_passed_test_has_a_named_step(tmp_path: Path) -> None:
    """`step-gate.sh` が Allure の結果を判定するときのテストです。成功したテストのすべてに名前の付いた step が存在する場合に、終了コード 0 で終わることを確認します。"""
    with given_step("名前の付いた step を持つ passed のテストの結果がある"):
        _write(tmp_path / "results", _result("1", "a", steps=_scenario_steps("CLI を動かす")))
    with when_step("step-gate.sh を実行する"):
        done = _gate(tmp_path / "results", tmp_path)
    with then_step("終了コード 0 で終わる"):
        assert done.returncode == 0, done.stdout + done.stderr


@allure.title(
    "名前の付いた step が存在しないテストがあると、gate は失敗で終わり、そのテストの名前だけを出力する"
)
def test_fails_and_names_only_the_tests_without_named_steps(tmp_path: Path) -> None:
    """名前の付いた step が存在しないテストが含まれている場合のテストです。step がないテスト、`expect` の自動の step だけのテスト、添付だけのテストの名前が出力され、step のあるテストは出力されないことを確認します。"""
    with given_step("名前の付いた step を持つ結果と、持たない結果がある"):
        _write(
            tmp_path / "results",
            _result("1", "有る", steps=_scenario_steps("CLI を動かす")),
            _result("2", "無い"),
            _result("3", "expect だけ", steps=[_step("expect(1).toBe(1)")]),
            _result(
                "4",
                "添付だけ",
                attachments=[
                    {"name": "stdout", "source": "4-attachment.txt", "type": "text/plain"}
                ],
            ),
        )
        (tmp_path / "results/4-attachment.txt").write_text("out", "utf-8")
    with when_step("step-gate.sh を実行する"):
        done = _gate(tmp_path / "results", tmp_path)
    with then_step("失敗で終わり、名前の付いた step を持たないテストの名前だけを出力する"):
        assert done.returncode != 0
        assert _missing(done) == {
            "alpha/sample.test.ts#expect だけ",
            "alpha/sample.test.ts#無い",
            "alpha/sample.test.ts#添付だけ",
        }


@allure.title(
    "step の存在しないテストが parametrize の行である場合は、行ごとの値を添えた名前を出力する"
)
def test_names_parametrized_rows_with_their_values(tmp_path: Path) -> None:
    """名前が同じで `parameters` だけが異なる、step のない 2 つの結果を渡した場合のテストです。gate が失敗で終わり、出力される名前に `[lane=test]` のように行ごとの値が付くことを確認します。"""
    with given_step("同じ名前で parameters だけが違う、step の無い 2 つの結果がある"):
        _write(
            tmp_path / "results",
            _result("1", "a", parameters=[{"name": "lane", "value": "test"}]),
            _result("2", "a", parameters=[{"name": "lane", "value": "test-repo"}]),
        )
    with when_step("step-gate.sh を実行する"):
        done = _gate(tmp_path / "results", tmp_path)
    with then_step("失敗で終わり、行ごとに値を添えた名前を出力する"):
        assert done.returncode != 0
        assert _missing(done) == {
            "alpha/sample.test.ts#a [lane=test-repo]",
            "alpha/sample.test.ts#a [lane=test]",
        }


@allure.title("自動の step の下に名前の付いた step がある場合は、名前の付いた step として扱う")
def test_counts_a_named_step_nested_under_a_matcher_step(tmp_path: Path) -> None:
    """`expect(x).toBe(1)` のような自動の step の下に、名前の付いた step が入れ子になっている場合のテストです。gate が Given・When・Then の欠けだけで失敗し、名前の付いた step の欠けを出力しないことを確認します。"""
    with given_step("自動の step の下に、名前の付いた step を持つ結果がある"):
        _write(
            tmp_path / "results",
            _result("1", "a", steps=[_step("expect(x).toBe(1)", _step("値を読む"))]),
        )
    with when_step("step-gate.sh を実行する"):
        done = _gate(tmp_path / "results", tmp_path)
    with then_step("Given・When・Then の欠けだけで失敗し、名前の付いた step の欠けを出力しない"):
        assert done.returncode != 0
        assert "alpha/sample.test.ts#a: missing Given, When, Then" in done.stderr, done.stderr
        assert "名前の付いた step を持たない" not in done.stderr, done.stdout + done.stderr


@allure.title("step が存在しなくても、状態が {status} のテストは判定の対象にしない")
@pytest.mark.parametrize("status", ["failed", "broken", "skipped"])
def test_ignores_tests_that_did_not_pass(tmp_path: Path, status: str) -> None:
    """成功しなかったテストの結果を渡した場合のテストです。状態が `failed`・`broken`・`skipped` のテストは step が存在しなくても対象外となり、gate が終了コード 0 で終わることを確認します。"""
    with given_step(f"step の無い {status} のテストの結果がある"):
        _write(tmp_path / "results", _result("1", "a", status=status))
    with when_step("step-gate.sh を実行する"):
        done = _gate(tmp_path / "results", tmp_path)
    with then_step("終了コード 0 で終わる"):
        assert done.returncode == 0, done.stdout + done.stderr


@allure.title("gate はレポートを一時ディレクトリに作成して、終了時に削除する")
def test_writes_the_report_to_a_temporary_directory_and_removes_it(tmp_path: Path) -> None:
    """`step-gate.sh` がレポートを作成する場所のテストです。リポのルートの `allure-report` ディレクトリは変更されず、`TMPDIR` に作成された一時ディレクトリが終了後に残らないことを確認します。"""
    with given_step("step の無い結果と、一時ディレクトリの置き場がある"):
        _write(tmp_path / "results", _result("1", "a"))
        temp = tmp_path / "tmp"
        temp.mkdir()
        before = (_REPO / "allure-report").exists()
    with when_step("TMPDIR を指定して step-gate.sh を実行する"):
        done = _gate(tmp_path / "results", tmp_path, env={**os.environ, "TMPDIR": str(temp)})
    with then_step("リポのルートが変化せず、一時ディレクトリが残らない"):
        assert done.returncode != 0
        assert (_REPO / "allure-report").exists() == before
        # node は TMPDIR に node-compile-cache を残す。mktemp -d が作る tmp.* だけを見る
        assert list(temp.glob("tmp.*")) == []


def _scenario_gate(tmp_path: Path, results: Path) -> subprocess.CompletedProcess[str]:
    """配る step-gate.mjs の設定で、allure quality-gate を動かす。"""
    (tmp_path / "out").mkdir()
    with allure.step("step-gate.mjs の設定で allure quality-gate を動かす"):
        return subprocess.run(
            [
                str(_REPO / "node_modules/.bin/allure"),
                "quality-gate",
                "--config",
                str(_REPO / "tools/ci/src/test_report/step-gate.mjs"),
                str(results),
            ],
            cwd=tmp_path,
            env={**os.environ, "PECOT_STEP_GATE_OUTPUT": str(tmp_path / "out")},
            capture_output=True,
            text=True,
            check=False,
        )


def _scenario_result(
    uuid: str, name: str, project: str, *names: str, **extra: Any
) -> dict[str, Any]:
    return _result(
        uuid,
        name,
        steps=[_step(step) for step in names],
        labels=[{"name": "project", "value": project}],
        **extra,
    )


@allure.title("passed のテストに Given・When・Then の step が欠けると、欠けた種類を添えて出力する")
def test_scenario_rule_names_tests_missing_kinds(tmp_path: Path) -> None:
    """Given・When・Then の step の一部が欠けた結果を、gate に渡すテストです。欠けたテストの名前と欠けた種類が出力され、3 種類がそろったテストと入れ子にだけ目印を持つテストの扱いが正しいことを確認します。"""
    with given_step("3 種類がそろった結果・Then の欠けた結果・入れ子にだけ目印のある結果がある"):
        nested = _result(
            "3",
            "入れ子だけ",
            steps=[_step("準備する", _step("Given: a"), _step("When: b"), _step("Then: c"))],
            labels=[{"name": "project", "value": "alpha"}],
        )
        _write(
            tmp_path / "results",
            _scenario_result("1", "そろう", "alpha", "Given: a", "When: b", "Then: c"),
            _scenario_result("2", "Then が無い", "alpha", "Given: a", "When: b"),
            nested,
        )
    with when_step("step-gate.mjs の設定で allure quality-gate を実行する"):
        done = _scenario_gate(tmp_path, tmp_path / "results")
    with then_step("失敗で終わり、欠けたテストの名前と欠けた種類を出力する"):
        assert done.returncode != 0
        lines = re.sub(r"\x1b\[[0-9;]*m", "", done.stderr).splitlines()
        named = {line.strip().split("    ")[0] for line in lines if line.startswith("   alpha/")}
        assert named == {
            "alpha/sample.test.ts#Then が無い: missing Then",
            "alpha/sample.test.ts#入れ子だけ: missing Given, When, Then",
        }


@allure.title("passed でないテストは、Given・When・Then の規則の対象にしない")
def test_scenario_rule_ignores_unpassed_tests(tmp_path: Path) -> None:
    """Given・When・Then の step がそろわない、失敗したテストの結果を、gate に渡すテストです。規則の対象にならず、gate が終了コード 0 で終わることを確認します。"""
    with given_step("Then の step の無い、失敗したテストの結果がある"):
        _write(
            tmp_path / "results",
            _scenario_result("2", "失敗", "alpha", "Given: a", status="failed"),
        )
    with when_step("step-gate.mjs の設定で allure quality-gate を実行する"):
        done = _scenario_gate(tmp_path, tmp_path / "results")
    with then_step("終了コード 0 で終わる"):
        assert done.returncode == 0, done.stdout + done.stderr


@allure.title(
    "一覧に無かった project の passed のテストに Then の step が無いと、gate が missing Then を表示して失敗する"
)
def test_scenario_rule_checks_every_project(tmp_path: Path) -> None:
    """一覧に無かった project（`beta`）の、Then の step が無い passed のテストの結果を、配る gate に渡すテストです。gate が失敗の終了コードで終わり、`missing Then` を表示することを確認します。"""
    with given_step(
        "一覧に無かった project の Allure の結果に、Then の step の無い passed のテストがある"
    ):
        _write(
            tmp_path / "results",
            _scenario_result("1", "a", "beta", "Given: a", "When: b"),
        )
    with when_step("テストスイートの最後に step gate を実行する"):
        done = _gate(tmp_path / "results", tmp_path)
    with then_step("step gate が missing Then を表示して失敗する"):
        assert done.returncode != 0
        assert "missing Then" in re.sub(r"\x1b\[[0-9;]*m", "", done.stderr)
