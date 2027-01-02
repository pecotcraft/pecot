"""ci:test-lib のランナー run-test-lib.sh が、pytest と vitest をどの条件で実行するかを確かめる。"""

from __future__ import annotations

import shutil
import subprocess
from collections.abc import Callable
from pathlib import Path

import allure
import pytest
from attach import read_output
from scenario import given_step, then_step, when_step

pytestmark = [allure.feature("CI-ALL-TEST"), pytest.mark.component_integration]

_REPO = Path(__file__).resolve().parents[3]
_LANE = {"NX_TASK_TARGET_PROJECT": "ci", "NX_TASK_TARGET_TARGET": "test-lib"}

_Run = Callable[..., subprocess.CompletedProcess[str]]


@pytest.fixture
def runner(tmp_path: Path) -> Path:
    """run-test-lib.sh を tmp に写す。起動するスクリプトの代わりに、名前と引数を calls へ書くスタブを置く。"""
    bin_dir = tmp_path / "tools/ci/bin"
    gate = tmp_path / "tools/ci/src/test_report/step-gate.sh"
    level_args = tmp_path / "tools/living-docs/bin"
    for directory in (bin_dir, gate.parent, level_args):
        directory.mkdir(parents=True)
    shutil.copy(_REPO / "tools/ci/bin/run-test-lib.sh", bin_dir)
    shutil.copy(_REPO / "tools/living-docs/bin/vitest-level-args.sh", level_args)
    for script in (bin_dir / "run-pytest.sh", bin_dir / "run-pnpm.sh", gate):
        script.write_text(
            "#!/usr/bin/env bash\n"
            f'echo "{script.name} $*" >> "{tmp_path}/calls"\n'
            f'[ "{script.name}" != "${{FAILING_SCRIPT:-}}" ]\n',
            encoding="utf-8",
        )
    return bin_dir / "run-test-lib.sh"


def _expected_calls(tmp_path: Path, level_args: str = "") -> dict[str, str]:
    project = tmp_path / "tools/ci"
    return {
        "pytest": "run-pytest.sh tools/ci/tests/test_a.py",
        "vitest": f"run-pnpm.sh --dir {project} exec vitest run{level_args}",
        "gate": f"step-gate.sh {project}/test-results/test-lib/allure-results",
    }


@allure.title("{levels} を指定すると、{expected} を順に実行する")
@pytest.mark.parametrize(
    ("levels", "level_args", "expected"),
    [
        (
            "exclude-system-integration",
            " --tags-filter=!system-integration",
            ["pytest", "vitest", "gate"],
        ),
        (
            "only-system-integration",
            " --tags-filter=system-integration --experimental.preParse",
            ["vitest", "gate"],
        ),
    ],
)
def test_levels_select_the_runners(
    tmp_path: Path,
    runner: Path,
    run_script: _Run,
    levels: str,
    level_args: str,
    expected: list[str],
) -> None:
    """`PECOT_TEST_LEVELS` の値ごとに、実行するテストのテストです。pytest のテストはシステム統合テストを持たないため、`only-system-integration` では vitest だけを実行することを確認します。vitest には、範囲に合わせた引数を渡します。"""
    with given_step("起動するスクリプトをスタブに替えた run-test-lib.sh がある"):
        calls = _expected_calls(tmp_path, level_args)
    with when_step(f"PECOT_TEST_LEVELS に {levels} を指定して、nx のテストスイートから実行する"):
        done = run_script(
            runner, "tools/ci/tests/test_a.py", env={**_LANE, "PECOT_TEST_LEVELS": levels}
        )
    with then_step("範囲に含まれるテストだけを実行し、成功する"):
        assert done.returncode == 0, done.stdout + done.stderr
        assert read_output(tmp_path / "calls").splitlines() == [calls[name] for name in expected]


@allure.title("システム統合テストだけを実行するときは、前回の結果を削除する")
def test_stale_results_are_removed_without_pytest(
    tmp_path: Path, runner: Path, run_script: _Run
) -> None:
    """`run-pytest.sh` を実行しない場合のテストです。前回の結果を削除する処理は `run-pytest.sh` にあるので、`run-test-lib.sh` が代わりに削除することを確認します。"""
    with given_step("前回の結果が残っている"):
        results = tmp_path / "tools/ci/test-results/test-lib/allure-results"
        results.mkdir(parents=True)
    with when_step("PECOT_TEST_LEVELS に only-system-integration を指定して実行する"):
        done = run_script(
            runner,
            "tools/ci/tests/test_a.py",
            env={**_LANE, "PECOT_TEST_LEVELS": "only-system-integration"},
        )
    with then_step("前回の結果が無くなる"):
        assert done.returncode == 0, done.stdout + done.stderr
        assert not results.exists()


@allure.title("{failing} が失敗すると、残りも実行してから失敗する")
@pytest.mark.parametrize("failing", ["run-pytest.sh", "run-pnpm.sh", "step-gate.sh"])
def test_failure_does_not_skip_the_rest(
    tmp_path: Path, runner: Path, run_script: _Run, failing: str
) -> None:
    """起動するスクリプトの 1 つが失敗する場合のテストです。ほかのテストの結果もテストレポートに残すため、残りのスクリプトも実行し、終了コード 1 で終了することを確認します。"""
    with given_step(f"{failing} が失敗する"):
        calls = _expected_calls(tmp_path)
    with when_step("nx のテストスイートから実行する"):
        done = run_script(
            runner, "tools/ci/tests/test_a.py", env={**_LANE, "FAILING_SCRIPT": failing}
        )
    with then_step("3 つのスクリプトをすべて実行し、終了コード 1 で終了する"):
        assert done.returncode == 1
        assert read_output(tmp_path / "calls").splitlines() == list(calls.values())
