"""`.devcontainer/pecot-rc.sh` が作業ツリーのプラグインを渡して claude remote-control を起動することを確かめる (#675)。"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import run_attached  # noqa: E402

pytestmark = [allure.feature("CI-COMMAND-PECOT_RC"), pytest.mark.component_integration]

_REPO_ROOT = Path(__file__).resolve().parents[3]
_SCRIPT = _REPO_ROOT / ".devcontainer" / "pecot-rc.sh"


def _fake_claude(tmp_path: Path) -> dict[str, str]:
    """引数を 1 行ずつ、最後に CLAUDE_CODE_PLUGIN_DIRS を出す claude のテストダブルを PATH の先頭に置く。"""
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    claude = bin_dir / "claude"
    claude.write_text(
        '#!/bin/sh\nprintf "%s\\n" "$@"\nprintf "DIRS=%s\\n" "$CLAUDE_CODE_PLUGIN_DIRS"\n',
        encoding="utf-8",
    )
    claude.chmod(0o755)
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env["PATH"] = f"{bin_dir}{os.pathsep}{env['PATH']}"
    return env


def _git_repo(path: Path) -> Path:
    path.mkdir()
    subprocess.run(["git", "init", "-q", str(path)], check=True)
    return path.resolve()


@allure.title("サブディレクトリから実行すると、作業ツリーのプラグインと引数を claude に渡す")
def test_passes_worktree_plugins_and_args_from_subdirectory(tmp_path: Path) -> None:
    """作業ツリーのサブディレクトリから `pecot-rc.sh` を実行した場合のテストです。`claude` のテストダブルが `remote-control`・`--permission-mode auto` と指定した引数を受け取ることを確認します。あわせて、`CLAUDE_CODE_PLUGIN_DIRS` に 3 つのプラグインのパスが設定されることも確認します。"""
    with given_step(
        "claude のテストダブルと、plugins サブディレクトリを持つ git の作業ツリーがある"
    ):
        env = _fake_claude(tmp_path)
        repo = _git_repo(tmp_path / "wt")
        sub = repo / "plugins"
        sub.mkdir()
    with when_step("サブディレクトリから引数を付けて pecot-rc.sh を実行する"):
        result = run_attached(
            ["bash", str(_SCRIPT), "--spawn", "worktree", "--name", "a b"],
            cwd=sub,
            env=env,
            capture_output=True,
            text=True,
            check=True,
        )
    with then_step("claude に引数と、作業ツリーのプラグインのパスが渡る"):
        lines = result.stdout.splitlines()
        assert lines[:7] == [
            "remote-control",
            "--permission-mode",
            "auto",
            "--spawn",
            "worktree",
            "--name",
            "a b",
        ]
        assert lines[7] == "DIRS=" + ":".join(
            str(repo / "plugins" / name)
            for name in ("pecot-workflow", "pecot-tools", "pecot-visual")
        )


@allure.title("呼び出し側が {mode_args} を指定すると、既定の `--permission-mode auto` を追加しない")
@pytest.mark.parametrize("mode_args", [["--permission-mode", "plan"], ["--permission-mode=plan"]])
def test_keeps_permission_mode_given_by_caller(tmp_path: Path, mode_args: list[str]) -> None:
    """呼び出し側が `--permission-mode` を指定して `pecot-rc.sh` を実行した場合のテストです。既定の `--permission-mode auto` が追加されず、指定した引数がそのまま `claude` に渡されることを確認します。"""
    with given_step("claude のテストダブルと、git の作業ツリーがある"):
        env = _fake_claude(tmp_path)
        repo = _git_repo(tmp_path / "wt")
    with when_step(f"{mode_args} を付けて pecot-rc.sh を実行する"):
        result = run_attached(
            ["bash", str(_SCRIPT), "--spawn", "worktree", *mode_args],
            cwd=repo,
            env=env,
            capture_output=True,
            text=True,
            check=True,
        )
    with then_step("呼び出し側が指定した permission-mode をそのまま claude に渡す"):
        assert result.stdout.splitlines()[:-1] == [
            "remote-control",
            "--spawn",
            "worktree",
            *mode_args,
        ]


@allure.title("git の作業ツリーの外で実行すると、終了コード 1 で終了し、案内を表示する")
def test_stops_outside_git_worktree(tmp_path: Path) -> None:
    """git の作業ツリーの外で `pecot-rc.sh` を実行した場合のテストです。終了コードが 1 になり、標準エラー出力に作業ツリーの中で実行するよう案内する文が表示され、標準出力が空であることを確認します。"""
    with given_step("claude のテストダブルと、git の作業ツリーの外のディレクトリがある"):
        env = _fake_claude(tmp_path)
        outside = tmp_path / "outside"
        outside.mkdir()
        env["GIT_CEILING_DIRECTORIES"] = str(tmp_path)
    with when_step("作業ツリーの外で pecot-rc.sh を実行する"):
        result = run_attached(
            ["bash", str(_SCRIPT)], cwd=outside, env=env, capture_output=True, text=True
        )
    with then_step("終了コード 1 で止まり、作業ツリーの中で実行する案内を標準エラー出力に出す"):
        assert result.returncode == 1
        assert "git の作業ツリーの中で打ってください" in result.stderr
        assert result.stdout == ""
