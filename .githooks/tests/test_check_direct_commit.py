"""check-direct-commit.sh のユニットテスト（test_check_direct_commit.bats 移植）。

hook は commit-msg stage で動き、protected branch (main) への直接コミットを block する。
ただし message が "chore(release)" で始まる commit は、**どの branch でも例外的に許可** する。
この commit は、Nx Release が発行する release commit を指す。
単一ブランチ (trunk-based) 運用では、release commit が main 上に直接載る。
そのため main でも、release 例外を機能させる必要がある（#648）。

current branch は `git rev-parse --abbrev-ref HEAD` で判定する。
そのため temp repo では、初期 commit を作って branch を born させてから checkout する。
GIT_* 隔離は conftest の _isolate_git_env autouse に委譲する。
"""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step


@pytest.fixture
def direct_commit_repo(git_repo: Callable[..., Path], git) -> Path:
    """main 上に初期コミット済みの temp repo を作る（各 .bats の setup 相当）。"""
    repo = git_repo("repo", initial_branch="main")
    (repo / "README.md").write_text("init\n")
    git(repo, "add", "README.md")
    git(repo, "commit", "-q", "-m", "chore: init")
    return repo


def _run_hook_on(
    script_dir: Path,
    repo: Path,
    run_script,
    git,
    branch: str,
    msg: str,
):
    """指定 branch を main 起点で checkout し、commit message file で hook を run。"""
    git(repo, "checkout", "-q", "-B", branch, "main")
    msg_file = repo / ".commit-msg"
    msg_file.write_text(f"{msg}\n")
    return run_script(
        script_dir.parent / "commit-msg" / "check-direct-commit.sh",
        str(msg_file),
        cwd=repo,
    )


@allure.title("main ブランチでも、chore(release) で始まるコミットメッセージは許可する")
def test_main_release_commit_allowed(
    script_dir: Path, direct_commit_repo: Path, run_script, git
) -> None:
    """`main` ブランチで `chore(release): publish` のコミットメッセージを渡した場合の、`check-direct-commit.sh` のテストです。単一ブランチの運用ではリリースのコミットが `main` に載るため、終了コード 0 で終わることを確認します。"""
    with given_step("main に初期コミット済みのリポがある"):
        repo = direct_commit_repo
    with when_step(
        "main ブランチで chore(release) のコミットメッセージを check-direct-commit.sh に渡す"
    ):
        result = _run_hook_on(script_dir, repo, run_script, git, "main", "chore(release): publish")

    with then_step("終了コード 0 で終わる"):
        assert result.returncode == 0


@allure.title("main ブランチへの通常のコミットは、理由を出力して拒否する")
def test_main_normal_commit_blocked(
    script_dir: Path, direct_commit_repo: Path, run_script, git
) -> None:
    """`main` ブランチで `fix: something` のコミットメッセージを渡した場合のテストです。終了コードが 0 以外で、`main` への変更はフィーチャーブランチからの PR のみ許可する旨のメッセージを出力することを確認します。"""
    with given_step("main に初期コミット済みのリポがある"):
        repo = direct_commit_repo
    with when_step("main ブランチで通常のコミットメッセージを check-direct-commit.sh に渡す"):
        result = _run_hook_on(script_dir, repo, run_script, git, "main", "fix: something")

    with then_step("終了コードが 0 以外で、feature branch からの PR のみ許可する案内を出力する"):
        assert result.returncode != 0
        assert "main への変更は feature branch からのPRのみ許可" in (result.stdout + result.stderr)


@allure.title("develop-aist ブランチへの通常のコミットは許可する")
def test_develop_pecot_normal_commit_allowed(
    script_dir: Path, direct_commit_repo: Path, run_script, git
) -> None:
    """保護の対象から外した `develop-aist` ブランチで、通常のコミットメッセージを渡した場合のテストです。終了コード 0 で終わることを確認します。"""
    with given_step("main に初期コミット済みのリポがある"):
        repo = direct_commit_repo
    with when_step(
        "develop-aist ブランチで通常のコミットメッセージを check-direct-commit.sh に渡す"
    ):
        result = _run_hook_on(script_dir, repo, run_script, git, "develop-aist", "fix: something")

    with then_step("終了コード 0 で終わる"):
        assert result.returncode == 0


@allure.title("フィーチャーブランチへの通常のコミットは許可する")
def test_feature_branch_normal_commit_allowed(
    script_dir: Path, direct_commit_repo: Path, run_script, git
) -> None:
    """`feat/some-feature` のブランチで、通常のコミットメッセージを渡した場合のテストです。終了コード 0 で終わることを確認します。"""
    with given_step("main に初期コミット済みのリポがある"):
        repo = direct_commit_repo
    with when_step("feature ブランチで通常のコミットメッセージを check-direct-commit.sh に渡す"):
        result = _run_hook_on(
            script_dir, repo, run_script, git, "feat/some-feature", "fix: something"
        )

    with then_step("終了コード 0 で終わる"):
        assert result.returncode == 0
