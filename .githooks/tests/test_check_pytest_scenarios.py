"""check-pytest-scenarios.py のテスト。

hook を一時ディレクトリへ写し、SCENARIO_PROJECTS を書き換えた写しを、一時の project のテストのファイルに動かす。
"""

from __future__ import annotations

import json
import re
import shutil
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

_SHARED = Path(__file__).resolve().parents[1] / "lib" / "scenario_steps.py"
_HOOK = Path(__file__).resolve().parents[1] / "pre-commit" / "check-pytest-scenarios.py"
_LIST = re.compile(r"^SCENARIO_PROJECTS: frozenset\[str\] = .*$", re.MULTILINE)
_SEE = '(see "シナリオの書式" in .claude/rules/test-conventions.md)'

_IMPORTS = (
    "import allure",
    "import pytest",
    "from scenario import given_step, then_step, when_step",
)


def _source(*lines: str) -> str:
    return "\n".join((*_IMPORTS, "", "", *lines, ""))


def _hook_listing(tmp_path: Path, projects: set[str]) -> Path:
    text = _HOOK.read_text(encoding="utf-8")
    listing, count = _LIST.subn(f"SCENARIO_PROJECTS = frozenset({projects!r})", text)
    assert count == 1
    hook = tmp_path / "hook" / _HOOK.name
    hook.parent.mkdir()
    hook.write_text(listing)
    (tmp_path / "lib").mkdir()
    shutil.copy(_SHARED, tmp_path / "lib" / _SHARED.name)
    return hook


def _test_file(tmp_path: Path, source: str, project: str | None = "sample") -> Path:
    root = tmp_path / "repo"
    if project is not None:
        root.mkdir()
        (root / "project.json").write_text(json.dumps({"name": project}), encoding="utf-8")
    target = root / "tests" / "test_sample.py"
    target.parent.mkdir(parents=True)
    target.write_text(source, encoding="utf-8")
    return target


def _run(hook: Path, target: Path) -> subprocess.CompletedProcess[str]:
    return run_attached(
        [sys.executable, str(hook), str(target)], capture_output=True, text=True, check=False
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


@allure.title("{param_id} は、一覧にある project のファイルでも止めない")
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
    """Given・When・Then の step がこの順にそろったテストのファイルを、一覧に project を入れた hook の写しに渡すテストです。同じ種類が続く形、入れ子の step、同じファイルや本体の中で定義した関数の中の補助、クラスの中のテストのどれでも、終了コード 0 で終わることを確認します。標準エラーには何も出力しません。"""
    with allure.step("一覧に sample を入れた hook の写しと、sample の project のテストを用意する"):
        hook = _hook_listing(tmp_path, {"sample"})
        target = _test_file(tmp_path, _source(*lines))
    with allure.step("hook の写しを動かす"):
        result = _run(hook, target)
    with allure.step("終了コードと標準エラーを比べる"):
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
    """Given・When・Then の step が欠けたか、順序の違うテストのファイルを、一覧に project を入れた hook の写しに渡すテストです。終了コード 1 で終わり、標準エラーに `error: <ファイル>:<行>: <関数名>: <問題> (see ...)` の 1 行だけを出力することを確認します。"""
    with allure.step("一覧に sample を入れた hook の写しと、sample の project のテストを用意する"):
        hook = _hook_listing(tmp_path, {"sample"})
        target = _test_file(tmp_path, _source(*lines))
    with allure.step("hook の写しを動かす"):
        result = _run(hook, target)
    with allure.step("終了コードと標準エラーの行を比べる"):
        assert result.returncode == 1
        assert result.stderr.splitlines() == [f"error: {target}:{line}: test_a: {message} {_SEE}"]


@allure.title("{param_id}のテストのファイルは、step が無くても読まずに通す")
@pytest.mark.parametrize(
    "project",
    ["other", None],
    ids=["一覧に無い project", "project.json の無いディレクトリ"],
)
def test_skips_files_outside_listed_projects(tmp_path: Path, project: str | None) -> None:
    """step の無いテストのファイルを、一覧に sample だけを入れた hook の写しに渡すテストです。ファイルの project が一覧の外のときと、上の階層に `project.json` が無いときのどちらも、終了コード 0 で終わり、標準エラーに何も出力しないことを確認します。"""
    with allure.step(
        "一覧に sample を入れた hook の写しと、一覧の外の step の無いテストを用意する"
    ):
        hook = _hook_listing(tmp_path, {"sample"})
        target = _test_file(tmp_path, _source("def test_a() -> None:", "    pass"), project)
    with allure.step("hook の写しを動かす"):
        result = _run(hook, target)
    with allure.step("終了コードと標準エラーを比べる"):
        assert (result.returncode, result.stderr) == (0, "")


@allure.title("配る hook は、一覧に無い project のファイルを読まない")
def test_shipped_hook_skips_unlisted_projects(tmp_path: Path) -> None:
    """step の無いテストのファイルを、書き換えていない hook に渡すテストです。配る一覧に無い project（`sample`）のファイルを渡した場合は、終了コード 0 で終わることを確認します。"""
    with allure.step("step の無い sample の project のテストを用意する"):
        target = _test_file(tmp_path, _source("def test_a() -> None:", "    pass"))
    with allure.step("書き換えていない hook を動かす"):
        result = _run(_HOOK, target)
    with allure.step("終了コードと標準エラーを比べる"):
        assert (result.returncode, result.stderr) == (0, "")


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
