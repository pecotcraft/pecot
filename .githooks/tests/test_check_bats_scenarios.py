"""check-bats-scenarios.py のテスト。

hook を一時ディレクトリへ写し、SCENARIO_PROJECTS を書き換えた写しを、一時の project の .bats に動かす。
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
_HOOK = Path(__file__).resolve().parents[1] / "pre-commit" / "check-bats-scenarios.py"
_LIST = re.compile(r"^SCENARIO_PROJECTS: frozenset\[str\] = frozenset\(.*\)$", re.MULTILINE)
_SEE = '(see "シナリオの書式" in .claude/rules/test-conventions.md)'
_SETUP = ("setup() {", "    bats_load_library pecot-bats", "}", "")


def _source(*lines: str) -> str:
    return "\n".join((*_SETUP, *lines, ""))


def _hook_listing(tmp_path: Path, projects: set[str]) -> Path:
    text = _HOOK.read_text(encoding="utf-8")
    assert len(_LIST.findall(text)) == 1
    hook = tmp_path / "hook" / _HOOK.name
    hook.parent.mkdir()
    hook.write_text(_LIST.sub(lambda _: f"SCENARIO_PROJECTS = frozenset({projects!r})", text))
    (tmp_path / "lib").mkdir()
    shutil.copy(_SHARED, tmp_path / "lib" / _SHARED.name)
    return hook


def _test_file(tmp_path: Path, source: str, project: str | None = "sample") -> Path:
    root = tmp_path / "repo"
    if project is not None:
        root.mkdir()
        (root / "project.json").write_text(json.dumps({"name": project}), encoding="utf-8")
    target = root / "tests" / "sample.bats"
    target.parent.mkdir(parents=True)
    target.write_text(source, encoding="utf-8")
    return target


def _run(hook: Path, target: Path) -> subprocess.CompletedProcess[str]:
    return run_attached(
        [sys.executable, str(hook), str(target)], capture_output=True, text=True, check=False
    )


_COMPLETE = (
    '@test "case" {',
    '    explains "説明です。"',
    '    given_step "前提"',
    "    run true",
    '    when_step "操作"',
    "    run true",
    '    then_step "結果"',
    "    assert_success",
    "}",
)


@allure.title("{param_id}は、一覧にある project のファイルでも止めない")
@pytest.mark.parametrize(
    "lines",
    [
        _COMPLETE,
        (
            '@test "case" {',
            '    given_step "前提 1"',
            '    given_step "前提 2"',
            '    when_step "操作"',
            '    then_step "結果 1"',
            '    then_step "結果 2"',
            "}",
        ),
        (
            "run_case() {",
            '    given_step "前提"',
            '    act "$1"',
            '    then_step "結果"',
            "}",
            "",
            "function act {",
            '    when_step "操作"',
            "}",
            "",
            '@test "case" {',
            '    explains "説明です。"',
            "    run_case 1",
            "}",
        ),
        (
            "check_one() {",
            '    given_step "前提"',
            '    when_step "操作"',
            '    then_step "結果"',
            "}",
            'bats_test_function --description "動的な題" -- check_one a',
        ),
        (
            '@test "case" {',
            '    given_step "前提"',
            "    cat > \"$BATS_TEST_TMPDIR/a.sh\" <<'EOF'",
            "f() {",
            "    then_step x",
            "}",
            "EOF",
            '    when_step "操作"',
            "    cat <<-END",
            "\tthen_step y",
            "}",
            "\tEND",
            '    then_step "結果"',
            "}",
        ),
        ('@test "題" { given_step "a"; when_step "b"; then_step "c"; }',),
        (
            '@test "case" {',
            '    given_step "前提"',
            "    local js='function f() {",
            "}",
            "'",
            '    when_step "操作"',
            '    run echo "$js"',
            '    then_step "結果"',
            "}",
        ),
        (
            '@test "case" {',
            '    given_step "前提"',
            '    local text="a \\"quoted\\" {',
            "}",
            '"',
            '    when_step "操作"',
            '    run echo "$text"',
            '    then_step "結果"',
            "}",
        ),
        (
            '@test "case" {',
            '    given_step "前提"',
            '    when_step "操作"',
            '    assert_equal "$(node -e "',
            "function f() {",
            "}",
            "process.stdout.write('x')",
            '")" "x"',
            '    then_step "結果"',
            "}",
        ),
        (
            '@test "case" {',
            "    # don't stop here",
            '    given_step "前提"',
            '    when_step "操作"',
            '    then_step "結果"',
            "}",
        ),
        (
            '@test "case" {',
            '    given_step "前提"',
            "    local text=$'it\\'s {",
            "}",
            "'",
            '    when_step "操作"',
            '    then_step "結果"',
            "}",
        ),
        (
            '@test "case" {',
            '    given_step "前提"',
            '    local n="${text//"\'"/}"',
            '    when_step "操作"',
            '    then_step "結果"',
            "}",
        ),
    ],
    ids=[
        "3 種類がそろったテスト",
        "同じ種類が続くテスト",
        "同じファイルの補助の関数を呼ぶテスト",
        "bats_test_function で作るテスト",
        "heredoc の中に同じ字下げの } があるテスト",
        "1 行で閉じた補助だけのテスト",
        "単一引用符の複数行の文字列の中に } だけの行があるテスト",
        "二重引用符の複数行の文字列の中に } だけの行があるテスト",
        "コマンド置換の中の複数行の文字列に } だけの行があるテスト",
        "コメントに単一引用符があるテスト",
        "ANSI-C の引用符の複数行の文字列に、エスケープした引用符と } だけの行があるテスト",
        "二重引用符の中の ${…} に引用符を入れ子にしたテスト",
    ],
)
def test_passes_scenarios_in_order(tmp_path: Path, lines: tuple[str, ...]) -> None:
    """Given・When・Then の step がこの順にそろった `.bats` を、一覧に project を入れた hook の写しに渡すテストです。同じ種類が続く形・同じファイルの関数の中の補助・`bats_test_function` の関数・heredoc を含む本体を渡します。複数行の文字列やコメントの引用符を含む本体も渡し、どれでも終了コード 0 で終わり、何も出力しないことを確認します。"""
    with allure.step("一覧に sample を入れた hook の写しと、sample の project のテストを用意する"):
        hook = _hook_listing(tmp_path, {"sample"})
        target = _test_file(tmp_path, _source(*lines))
    with allure.step("hook の写しを動かす"):
        result = _run(hook, target)
    with allure.step("終了コードと標準エラーを比べる"):
        assert (result.returncode, result.stderr) == (0, "")


@allure.title("{param_id}を、場所と欠けた部分を添えて止める")
@pytest.mark.parametrize(
    ("lines", "line", "title", "message"),
    [
        (
            (*_COMPLETE[:6], "}"),
            5,
            "case",
            "missing Then step",
        ),
        (
            ('@test "case" {', '    when_step "操作"', "}"),
            5,
            "case",
            "missing Given and Then steps",
        ),
        (
            ('@test "case" {', "    run true", "}"),
            5,
            "case",
            "missing Given, When and Then steps",
        ),
        (
            (
                '@test "case" {',
                '    when_step "操作"',
                '    given_step "前提"',
                '    then_step "結果"',
                "}",
            ),
            5,
            "case",
            "steps out of order: When, Given, Then; expected Given, When, Then",
        ),
        (
            (
                *_COMPLETE[:-1],
                '    when_step "操作 2"',
                '    then_step "結果 2"',
                "}",
            ),
            5,
            "case",
            "steps out of order: Given, When, Then, When, Then; expected Given, When, Then",
        ),
        (
            (
                "load helpers",
                "",
                '@test "case" {',
                '    given_step "前提"',
                '    when_step "操作"',
                "    run_case 1",
                "    assert_success",
                "}",
            ),
            7,
            "case",
            "missing Then step; cannot read function 'run_case' in this file",
        ),
        (
            ('bats_test_function --description "動的な題" -- check_two a',),
            5,
            "check_two",
            "missing Given, When and Then steps; cannot read function 'check_two' in this file",
        ),
        (
            (
                '@test "case" {',
                '    given_step "前提"',
                "    cat <<EOF",
                "}",
                "EOF",
                '    when_step "操作"',
                "}",
                '@test "later" {',
                '    given_step "前提"',
                '    when_step "操作"',
                '    then_step "結果"',
                "}",
            ),
            5,
            "case",
            "missing Then step",
        ),
        (
            (
                '@test "case" {',
                '    given_step "前提"',
                '    when_step "操作"',
                "    local text='",
                '    then_step "結果"',
                "'",
                "}",
            ),
            5,
            "case",
            "missing Then step",
        ),
        (
            (
                "AWK='",
                '    if (c == "<<" && x != "<<<") {',
                "    }",
                "'",
                '@test "case" {',
                '    when_step "操作"',
                "}",
            ),
            9,
            "case",
            "missing Given and Then steps",
        ),
    ],
    ids=[
        "Then の無いテスト",
        "Given と Then の無いテスト",
        "step の無いテスト",
        "順序の違うテスト",
        "Then の後に When を再び置いたテスト",
        "補助の関数を同じファイルで読めないテスト",
        "関数の定義の無い bats_test_function のテスト",
        "heredoc の中の } で本体を閉じないテスト",
        "Then が複数行の文字列の中にだけあるテスト",
        "文字列の中の << の後ろにあるテスト",
    ],
)
def test_reports_missing_or_unordered_steps(
    tmp_path: Path, lines: tuple[str, ...], line: int, title: str, message: str
) -> None:
    """Given・When・Then の step が欠けたか、順序の違う `.bats` を、一覧に project を入れた hook の写しに渡すテストです。複数行の文字列の中の step と `<<` は数えません。終了コード 1 で終わり、標準エラーに `error: <ファイル>:<行>: <題>: <問題> (see ...)` の 1 行だけを出力することを確認します。"""
    with allure.step("一覧に sample を入れた hook の写しと、sample の project のテストを用意する"):
        hook = _hook_listing(tmp_path, {"sample"})
        target = _test_file(tmp_path, _source(*lines))
    with allure.step("hook の写しを動かす"):
        result = _run(hook, target)
    with allure.step("終了コードと標準エラーの行を比べる"):
        assert result.returncode == 1
        assert result.stderr.splitlines() == [f"error: {target}:{line}: {title}: {message} {_SEE}"]


@allure.title("{param_id}を、閉じていない行の場所を添えて止める")
@pytest.mark.parametrize(
    "lines",
    [
        (*_COMPLETE, "TEXT='", '@test "later" {', "    run true", "}"),
        (*_COMPLETE, "    cat <<EOF", '@test "later" {', "    run true", "}"),
    ],
    ids=["ファイルの終わりまで単一引用符が閉じないテスト", "heredoc の終わりの行が無いテスト"],
)
def test_reports_quote_left_open_at_end_of_file(tmp_path: Path, lines: tuple[str, ...]) -> None:
    """引用符か heredoc がファイルの終わりまで閉じない `.bats` を、一覧に project を入れた hook の写しに渡すテストです。終了コード 1 で終わり、閉じていない状態が始まった行を標準エラーの 1 行で報告することを確認します。"""
    with allure.step("一覧に sample を入れた hook の写しと、sample の project のテストを用意する"):
        hook = _hook_listing(tmp_path, {"sample"})
        target = _test_file(tmp_path, _source(*lines))
    with allure.step("hook の写しを動かす"):
        result = _run(hook, target)
    with allure.step("終了コードと標準エラーの行を比べる"):
        assert result.returncode == 1
        assert result.stderr.splitlines() == [
            f"error: {target}:14: a quote, $(...), ${{...}} or heredoc is not closed"
            " by the end of the file; tests after this line are not checked"
        ]


@allure.title("{param_id}のテストのファイルは、step が無くても読まずに通す")
@pytest.mark.parametrize(
    "project",
    ["other", None],
    ids=["一覧に無い project", "project.json の無いディレクトリ"],
)
def test_skips_files_outside_listed_projects(tmp_path: Path, project: str | None) -> None:
    """step の無い `.bats` を、一覧に sample だけを入れた hook の写しに渡すテストです。ファイルの project が一覧の外のときと、上の階層に `project.json` が無いときのどちらも、終了コード 0 で終わり、標準エラーに何も出力しないことを確認します。"""
    with allure.step(
        "一覧に sample を入れた hook の写しと、一覧の外の step の無いテストを用意する"
    ):
        hook = _hook_listing(tmp_path, {"sample"})
        target = _test_file(tmp_path, _source('@test "case" {', "    run true", "}"), project)
    with allure.step("hook の写しを動かす"):
        result = _run(hook, target)
    with allure.step("終了コードと標準エラーを比べる"):
        assert (result.returncode, result.stderr) == (0, "")


@allure.title("配る hook の一覧は空で、どの project のファイルも読まない")
def test_shipped_list_is_empty(tmp_path: Path) -> None:
    """step の無い `.bats` を、書き換えていない hook に渡すテストです。このフェーズでは一覧が空なので、`project.json` のある project のファイルでも、終了コード 0 で終わることを確認します。"""
    with allure.step("step の無い sample の project のテストを用意する"):
        target = _test_file(tmp_path, _source('@test "case" {', "    run true", "}"))
    with allure.step("書き換えていない hook を動かす"):
        result = _run(_HOOK, target)
    with allure.step("終了コードと標準エラーを比べる"):
        assert (result.returncode, result.stderr) == (0, "")


@allure.title(
    "SCENARIO_PROJECTS に無かった project の bats に Then の step が無いと、commit を止める"
)
def test_commit_stops_test_without_then_in_any_project(
    tmp_path: Path, git_repo: Callable[..., Path]
) -> None:
    """一覧に無かった project（`sample`）の、Then の step が無い `.bats` を commit するテストです。配る `check-bats-scenarios` が `missing Then step` を表示し、commit が作成されないことを確認します。"""
    with given_step("SCENARIO_PROJECTS に無かった project の bats のテストに、Then の step が無い"):
        repo = git_repo()
        install_hook(repo, tmp_path / "hooks")
        (repo / "README.md").write_text("sample\n", encoding="utf-8")
        subprocess.run(["git", "add", "README.md"], cwd=repo, check=True)
        subprocess.run(["git", "commit", "-q", "--no-verify", "-m", "init"], cwd=repo, check=True)
        project = repo / "plugins" / "sample"
        (project / "tests").mkdir(parents=True)
        (project / "project.json").write_text(json.dumps({"name": "sample"}), encoding="utf-8")
        (project / "tests" / "sample.bats").write_text(
            _source(*_COMPLETE[:6], "}"), encoding="utf-8"
        )
        subprocess.run(["git", "add", "plugins"], cwd=repo, check=True)
        before = head(repo)
    with when_step("開発者がそのファイルを commit する"):
        result = commit(repo, "check-bats-scenarios")
    with then_step("check-bats-scenarios が missing Then step を表示し、commit が作成されない"):
        assert result.returncode != 0
        assert "missing Then step" in result.stderr
        assert head(repo) == before
