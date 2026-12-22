"""PECOT_TEST_LEVEL でテストのファイルを選ぶ run-pytest.sh と level-selected.sh のテスト。tmp_path をリポのルートに見立てて実行する。"""

from __future__ import annotations

import shutil
import sys
from pathlib import Path

import allure
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import read_output  # noqa: E402
from scenario import given_step, then_step, when_step  # noqa: E402

_REPO = Path(__file__).resolve().parents[3]
_FILES = (
    "libs/ci/bin/run-pytest.sh",
    "libs/ci/bin/level-selected.sh",
    "libs/ci/src/test_report/allure-result.sh",
)
_TABLE = "component-integration tests/\ncomponent tests/test_unit.py\nsystem tests/e2e/\n"
# uvx のテストダブル。引数と、子に渡った PECOT_TEST_LEVEL を 1 行ずつ記録する。
_UVX = """#!/bin/bash
printf '%s\\n' "$*" >> "$STUB_UVX_LOG"
printf 'LEVEL=%s\\n' "${PECOT_TEST_LEVEL-unset}" >> "$STUB_UVX_LOG"
"""


@pytest.fixture
def root(tmp_path: Path, mock_bin) -> Path:
    """tmp_path の下にリポのルートを作り、2 つのスクリプトとテストレベルの表を持つ project を置く。"""
    root = tmp_path / "root"
    for name in _FILES:
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(_REPO / name, root / name)
    project = root / "plugins/p"
    (project / "tests/e2e").mkdir(parents=True)
    (project / "project.json").write_text("{}", encoding="utf-8")
    (project / "test-levels.txt").write_text(_TABLE, encoding="utf-8")
    for name in ("tests/test_unit.py", "tests/test_joined.py", "tests/e2e/test_all.py"):
        (project / name).write_text("", encoding="utf-8")
    mock_bin.install("uvx", _UVX)
    return root


def _pytest_files(log: Path) -> list[str]:
    [args] = [ln for ln in read_output(log).splitlines() if not ln.startswith("LEVEL=")]
    return [word for word in args.split() if word.endswith(".py")]


@allure.title(
    "テストレベルに {level} を指定すると、表でそのテストレベルになるファイルだけを pytest に渡す"
)
@pytest.mark.parametrize(
    ("level", "files"),
    [
        ("component", ["plugins/p/tests/test_unit.py"]),
        ("component-integration", ["plugins/p/tests/test_joined.py"]),
        (
            "component,system",
            ["plugins/p/tests/test_unit.py", "plugins/p/tests/e2e/test_all.py"],
        ),
    ],
)
def test_run_pytest_selects_files_of_the_level(
    root: Path, run_script, tmp_path: Path, level: str, files: list[str]
) -> None:
    """`PECOT_TEST_LEVEL` を指定して `run-pytest.sh` に 3 つのファイルを渡した場合のテストです。`test-levels.txt` で指定したテストレベルになるファイルだけが pytest に渡り、pytest の環境変数には `PECOT_TEST_LEVEL` が残らないことを確認します。"""
    with given_step(
        "テストレベルの違う 3 つのテストのファイルと、uvx のテストダブルを用意している"
    ):
        log = tmp_path / "uvx.log"
        log.write_text("")

    with when_step(f"テストレベルに {level} を指定して run-pytest.sh を実行する"):
        result = run_script(
            root / "libs/ci/bin/run-pytest.sh",
            "plugins/p/tests/test_unit.py",
            "plugins/p/tests/test_joined.py",
            "plugins/p/tests/e2e/test_all.py",
            cwd=root,
            env={"STUB_UVX_LOG": str(log), "PECOT_TEST_LEVEL": level},
        )

    with then_step(
        "指定したテストレベルのファイルだけが pytest に渡り、子にはテストレベルが渡らない"
    ):
        assert result.returncode == 0, result.stderr
        assert _pytest_files(log) == files
        assert "LEVEL=unset" in read_output(log)


@allure.title("指定したテストレベルのファイルが無いと、pytest を起動せずに成功で終わる")
def test_run_pytest_without_matching_files_skips_pytest(
    root: Path, run_script, tmp_path: Path
) -> None:
    """`PECOT_TEST_LEVEL` に、渡したどのファイルにも当たらないテストレベルを指定した場合のテストです。終了コードが 0 になり、uvx のテストダブルが 1 度も呼ばれないことを確認します。"""
    with given_step("component のテストのファイルと、uvx のテストダブルを用意している"):
        log = tmp_path / "uvx.log"
        log.write_text("")

    with when_step("テストレベルに system-integration を指定して run-pytest.sh を実行する"):
        result = run_script(
            root / "libs/ci/bin/run-pytest.sh",
            "plugins/p/tests/test_unit.py",
            cwd=root,
            env={"STUB_UVX_LOG": str(log), "PECOT_TEST_LEVEL": "system-integration"},
        )

    with then_step("終了コード 0 で終わり、ファイルが無いことを表示して、pytest は起動されない"):
        assert result.returncode == 0, result.stderr
        assert "system-integration のテストのファイルはありません" in result.stdout
        assert read_output(log) == ""


@allure.title("テストレベルを指定しないと、渡したすべてのファイルを pytest に渡す")
def test_run_pytest_without_level_runs_all_files(root: Path, run_script, tmp_path: Path) -> None:
    """`PECOT_TEST_LEVEL` を設定せず、2 つのファイルを `run-pytest.sh` に渡した場合のテストです。テストレベルにかかわらず、2 つのファイルがどちらも pytest に渡ることを確認します。"""
    with given_step(
        "テストレベルの違う 2 つのテストのファイルと、uvx のテストダブルを用意している"
    ):
        log = tmp_path / "uvx.log"
        log.write_text("")
        files = ["plugins/p/tests/test_unit.py", "plugins/p/tests/e2e/test_all.py"]

    with when_step("テストレベルを指定せずに run-pytest.sh を実行する"):
        result = run_script(
            root / "libs/ci/bin/run-pytest.sh", *files, cwd=root, env={"STUB_UVX_LOG": str(log)}
        )

    with then_step("2 つのファイルがどちらも pytest に渡る"):
        assert result.returncode == 0, result.stderr
        assert _pytest_files(log) == files


@allure.title("`{path}` のテストレベルが `{level}` に含まれるかを、終了コード {code} で返す")
@pytest.mark.parametrize(
    ("path", "level", "code"),
    [
        ("tests/test_unit.py", "component", 0),
        ("tests/test_unit.py", "system,component", 0),
        ("tests/test_unit.py", "component-integration", 1),
        ("tests/e2e/", "system", 0),
        ("tests/e2e/", "component-integration", 1),
        ("tests/test_joined.py", "", 0),
    ],
)
def test_level_selected_exit_code(root: Path, run_script, path: str, level: str, code: int) -> None:
    """`level-selected.sh` に、project の中からのパスと `PECOT_TEST_LEVEL` を渡した場合のテストです。パスのテストレベルが指定に含まれる場合と指定が空の場合は 0、含まれない場合は 1 で終わることを確認します。"""
    with given_step("テストレベルの表を持つ project を用意している"):
        project = root / "plugins/p"

    with when_step("project のディレクトリで level-selected.sh を実行する"):
        result = run_script(
            root / "libs/ci/bin/level-selected.sh",
            path,
            cwd=project,
            env={"PECOT_TEST_LEVEL": level},
        )

    with then_step("パスのテストレベルが指定に含まれるかに応じた終了コードで終わる"):
        assert result.returncode == code, result.stderr


@allure.title("引数の数が 1 つでないと、使い方を表示して終了コード 2 で終了する")
def test_level_selected_requires_one_path(root: Path, run_script) -> None:
    """`level-selected.sh` を引数なしで実行した場合のテストです。終了コードが 2 になり、標準エラー出力に使い方が表示されることを確認します。"""
    with given_step("テストレベルの表を持つ project を用意している"):
        project = root / "plugins/p"

    with when_step("引数を渡さずに level-selected.sh を実行する"):
        result = run_script(root / "libs/ci/bin/level-selected.sh", cwd=project, env={})

    with then_step("終了コード 2 で終わり、使い方を表示する"):
        assert result.returncode == 2
        assert "usage: level-selected.sh <パス>" in result.stderr
