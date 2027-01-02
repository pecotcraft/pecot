"""check-pytest-scenarios.py のテスト。

配る hook を、一時のディレクトリのテストのファイルに動かす。
"""

from __future__ import annotations

import json
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path

import allure
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import run_attached  # noqa: E402
from pre_commit_repo import commit, head, install_hook  # noqa: E402
from scenario import given_step, then_step, when_step  # noqa: E402

pytestmark = [allure.feature("GITHOOKS-HOOK-TEST_CODE"), pytest.mark.component_integration]

_HOOK = Path(__file__).resolve().parents[1] / "pre-commit" / "check-pytest-scenarios.py"
_SEE = '(see "Given・When・Then" in .claude/rules/test-steps.md)'

_IMPORTS = (
    "import allure",
    "import pytest",
    "from scenario import given_step, then_step, when_step",
)


def _source(*lines: str) -> str:
    return "\n".join((*_IMPORTS, "", "", *lines, ""))


def _test_file(tmp_path: Path, source: str) -> Path:
    root = tmp_path / "repo"
    root.mkdir()
    (root / "project.json").write_text(json.dumps({"name": "sample"}), encoding="utf-8")
    target = root / "tests" / "test_sample.py"
    target.parent.mkdir(parents=True)
    target.write_text(source, encoding="utf-8")
    return target


def _run(target: Path) -> subprocess.CompletedProcess[str]:
    return run_attached(
        [sys.executable, str(_HOOK), str(target)], capture_output=True, text=True, check=False
    )


_COMPLETE = (
    "def test_a() -> None:",
    '    with given_step("g"):',
    "        value = 1",
    '    with when_step("w"):',
    "        value += 1",
    '    with then_step("t"):',
    "        assert value == 2",
)


@allure.title("{param_id} は止めない")
@pytest.mark.parametrize(
    "lines",
    [
        _COMPLETE,
        (
            "def test_a() -> None:",
            '    with given_step("g1"):',
            "        pass",
            '    with given_step("g2"):',
            "        pass",
            '    with when_step("w"):',
            "        pass",
            '    with then_step("t1"):',
            "        pass",
            '    with then_step("t2"):',
            "        pass",
        ),
        (
            "def test_a() -> None:",
            '    with given_step("g"):',
            "        pass",
            '    with when_step("w"):',
            '        with allure.step("inner"):',
            "            pass",
            '        with when_step("nested is not counted"):',
            "            pass",
            '    with then_step("t"):',
            "        pass",
        ),
        (
            "def _run_case(value: int) -> None:",
            '    with given_step("g"):',
            "        pass",
            "    _act(value)",
            '    with then_step("t"):',
            "        assert value",
            "",
            "",
            "def _act(value: int) -> None:",
            '    with when_step("w"):',
            "        print(value)",
            "",
            "",
            '@pytest.mark.parametrize("value", [1, 2])',
            "def test_a(value: int) -> None:",
            "    _run_case(value)",
        ),
        (
            "class TestGroup:",
            "    def test_a(self) -> None:",
            '        with given_step("g"):',
            "            pass",
            '        with when_step("w"):',
            "            pass",
            '        with then_step("t"):',
            "            pass",
        ),
        (
            "def test_a() -> None:",
            "    def check(value: int) -> None:",
            '        with then_step("t"):',
            "            assert value == 2",
            "",
            '    with given_step("g"):',
            "        value = 1",
            '    with when_step("w"):',
            "        value += 1",
            "    check(value)",
        ),
    ],
    ids=[
        "3 種類がそろったテスト",
        "同じ種類が続くテスト",
        "入れ子の allure.step を含むテスト",
        "同じファイルの補助の関数を呼ぶ parametrize のテスト",
        "Test クラスの中のテスト",
        "本体の中で定義した関数を呼ぶテスト",
    ],
)
def test_passes_scenarios_in_order(tmp_path: Path, lines: tuple[str, ...]) -> None:
    """Given・When・Then の step がこの順にそろったテストのファイルを、hook に渡すテストです。同じ種類が続く形、入れ子の step、同じファイルや本体の中で定義した関数の中の補助、クラスの中のテストのどれでも、終了コード 0 で終わることを確認します。標準エラーには何も出力しません。"""
    with given_step("Given・When・Then の step がそろったテストのファイルがある"):
        target = _test_file(tmp_path, _source(*lines))
    with when_step("check-pytest-scenarios.py を実行する"):
        result = _run(target)
    with then_step("終了コード 0 で終わり、標準エラーに何も出力しない"):
        assert (result.returncode, result.stderr) == (0, "")


@allure.title("{param_id}を、場所と欠けた部分を添えて止める")
@pytest.mark.parametrize(
    ("lines", "line", "message"),
    [
        (
            _COMPLETE[:5],
            6,
            "missing Then step",
        ),
        (
            ("def test_a() -> None:", '    with when_step("w"):', "        pass"),
            6,
            "missing Given and Then steps",
        ),
        (
            ("def test_a() -> None:", "    assert True"),
            6,
            "missing Given, When and Then steps",
        ),
        (
            (
                "def test_a() -> None:",
                '    with when_step("w"):',
                "        pass",
                '    with given_step("g"):',
                "        pass",
                '    with then_step("t"):',
                "        pass",
            ),
            6,
            "steps out of order: When, Given, Then; expected Given, When, Then",
        ),
        (
            (
                *_COMPLETE,
                '    with when_step("w2"):',
                "        pass",
                '    with then_step("t2"):',
                "        pass",
            ),
            6,
            "steps out of order: Given, When, Then, When, Then; expected Given, When, Then",
        ),
        (
            (
                "from helpers import run_case",
                "",
                "",
                *_COMPLETE[:5],
                "    run_case(value)",
            ),
            9,
            "missing Then step; cannot read function 'run_case' in this file",
        ),
        (
            (
                "class TestGroup:",
                "    def test_a(self) -> None:",
                '        with given_step("g"):',
                "            pass",
            ),
            7,
            "missing When and Then steps",
        ),
    ],
    ids=[
        "Then の無いテスト",
        "Given と Then の無いテスト",
        "step の無いテスト",
        "順序の違うテスト",
        "Then の後に When を再び置いたテスト",
        "補助の関数を同じファイルで読めないテスト",
        "Test クラスの中の欠けたテスト",
    ],
)
def test_reports_missing_or_unordered_steps(
    tmp_path: Path, lines: tuple[str, ...], line: int, message: str
) -> None:
    """Given・When・Then の step が欠けたか、順序の違うテストのファイルを、hook に渡すテストです。終了コード 1 で終わり、標準エラーに `error: <ファイル>:<行>: <関数名>: <問題> (see ...)` の 1 行だけを出力することを確認します。"""
    with given_step("Given・When・Then の step が欠けたか、順序の違うテストのファイルがある"):
        target = _test_file(tmp_path, _source(*lines))
    with when_step("check-pytest-scenarios.py を実行する"):
        result = _run(target)
    with then_step("終了コード 1 で終わり、場所と欠けた部分を 1 行で表示する"):
        assert result.returncode == 1
        assert result.stderr.splitlines() == [f"error: {target}:{line}: test_a: {message} {_SEE}"]


@allure.title(
    "SCENARIO_PROJECTS に無かった project の pytest に Then の step が無いと、commit を止める"
)
def test_commit_stops_test_without_then_in_any_project(
    tmp_path: Path, git_repo: Callable[..., Path]
) -> None:
    """一覧に無かった project（`sample`）の、Then の step が無いテストのファイルを commit するテストです。配る `check-pytest-scenarios` が `missing Then step` を表示し、commit が作成されないことを確認します。"""
    with given_step(
        "SCENARIO_PROJECTS に無かった project の pytest のテストに、Then の step が無い"
    ):
        repo = git_repo()
        install_hook(repo, tmp_path / "hooks")
        (repo / "README.md").write_text("sample\n", encoding="utf-8")
        subprocess.run(["git", "add", "README.md"], cwd=repo, check=True)
        subprocess.run(["git", "commit", "-q", "--no-verify", "-m", "init"], cwd=repo, check=True)
        project = repo / "plugins" / "sample"
        (project / "tests").mkdir(parents=True)
        (project / "project.json").write_text(json.dumps({"name": "sample"}), encoding="utf-8")
        (project / "tests" / "test_sample.py").write_text(_source(*_COMPLETE[:5]), encoding="utf-8")
        subprocess.run(["git", "add", "plugins"], cwd=repo, check=True)
        before = head(repo)
    with when_step("開発者がそのファイルを commit する"):
        result = commit(repo, "check-pytest-scenarios")
    with then_step("check-pytest-scenarios が missing Then step を表示し、commit が作成されない"):
        assert result.returncode != 0
        assert "missing Then step" in result.stderr
        assert head(repo) == before
