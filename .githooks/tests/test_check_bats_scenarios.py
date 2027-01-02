"""check-bats-scenarios.py のテスト。

配る hook を、一時のディレクトリの .bats に動かす。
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

_HOOK = Path(__file__).resolve().parents[1] / "pre-commit" / "check-bats-scenarios.py"
_SEE = '(see "Given・When・Then" in .claude/rules/test-steps.md)'
_SETUP = ("setup() {", "    bats_load_library pecot-bats", "}", "")


def _source(*lines: str) -> str:
    return "\n".join((*_SETUP, *lines, ""))


def _test_file(tmp_path: Path, source: str) -> Path:
    root = tmp_path / "repo"
    root.mkdir()
    (root / "project.json").write_text(json.dumps({"name": "sample"}), encoding="utf-8")
    target = root / "tests" / "sample.bats"
    target.parent.mkdir(parents=True)
    target.write_text(source, encoding="utf-8")
    return target


def _run(target: Path) -> subprocess.CompletedProcess[str]:
    return run_attached(
        [sys.executable, str(_HOOK), str(target)], capture_output=True, text=True, check=False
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


@allure.title("{param_id}は止めない")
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
    """Given・When・Then の step がこの順にそろった `.bats` を、hook に渡すテストです。同じ種類が続く形・同じファイルの関数の中の補助・`bats_test_function` の関数・heredoc を含む本体を渡します。複数行の文字列やコメントの引用符を含む本体も渡し、どれでも終了コード 0 で終わり、何も出力しないことを確認します。"""
    with given_step("Given・When・Then の step がそろった .bats がある"):
        target = _test_file(tmp_path, _source(*lines))
    with when_step("check-bats-scenarios.py を実行する"):
        result = _run(target)
    with then_step("終了コード 0 で終わり、標準エラーに何も出力しない"):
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
    """Given・When・Then の step が欠けたか、順序の違う `.bats` を、hook に渡すテストです。複数行の文字列の中の step と `<<` は数えません。終了コード 1 で終わり、標準エラーに `error: <ファイル>:<行>: <題>: <問題> (see ...)` の 1 行だけを出力することを確認します。"""
    with given_step("Given・When・Then の step が欠けたか、順序の違う .bats がある"):
        target = _test_file(tmp_path, _source(*lines))
    with when_step("check-bats-scenarios.py を実行する"):
        result = _run(target)
    with then_step("終了コード 1 で終わり、場所と欠けた部分を 1 行で表示する"):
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
    """引用符か heredoc がファイルの終わりまで閉じない `.bats` を、hook に渡すテストです。終了コード 1 で終わり、閉じていない状態が始まった行を標準エラーの 1 行で報告することを確認します。"""
    with given_step("引用符か heredoc がファイルの終わりまで閉じない .bats がある"):
        target = _test_file(tmp_path, _source(*lines))
    with when_step("check-bats-scenarios.py を実行する"):
        result = _run(target)
    with then_step("終了コード 1 で終わり、閉じていない状態が始まった行を 1 行で表示する"):
        assert result.returncode == 1
        assert result.stderr.splitlines() == [
            f"error: {target}:14: a quote, $(...), ${{...}} or heredoc is not closed"
            " by the end of the file; tests after this line are not checked"
        ]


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
