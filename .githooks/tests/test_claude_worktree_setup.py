"""`claude-worktree-setup.sh` が、Claude Code の作る worktree で `bash setup.sh` を 1 回だけ流すことを確かめる (#991)。"""

from __future__ import annotations

import json
import subprocess
from collections.abc import Callable
from pathlib import Path

import allure
import pytest

_REPO_ROOT = Path(__file__).resolve().parents[2]
_SCRIPT = _REPO_ROOT / ".githooks" / "scripts" / "claude-worktree-setup.sh"

RunScript = Callable[..., subprocess.CompletedProcess]

_SETUP = 'pwd >> "$SETUP_RUNS"\nsleep "${SETUP_SLEEP:-0}"\nexit "${SETUP_EXIT:-0}"\n'


@pytest.fixture
def main_repo(git_repo: Callable[..., Path], git) -> Path:
    """`setup.sh` を commit した main の作業ツリーを作る。"""
    repo = git_repo("repo", initial_branch="main")
    (repo / "setup.sh").write_text(_SETUP, encoding="utf-8")
    git(repo, "add", "setup.sh")
    git(repo, "commit", "-q", "-m", "chore: init")
    return repo


def _add_worktree(git, repo: Path, path: Path) -> Path:
    git(repo, "worktree", "add", "-q", "-b", path.name, str(path))
    return path


def _run(
    run_script: RunScript,
    tmp_path: Path,
    project_dir: Path,
    *,
    source: str = "startup",
    cwd: Path | None = None,
    **env: str,
) -> subprocess.CompletedProcess:
    hook_input = {"hook_event_name": "SessionStart", "source": source}
    if cwd is not None:
        hook_input["cwd"] = str(cwd)
    return run_script(
        _SCRIPT,
        stdin=json.dumps(hook_input),
        env={"CLAUDE_PROJECT_DIR": str(project_dir), "SETUP_RUNS": str(tmp_path / "runs"), **env},
    )


def _runs(tmp_path: Path) -> list[str]:
    runs = tmp_path / "runs"
    return runs.read_text(encoding="utf-8").splitlines() if runs.exists() else []


def _git_dir(git, worktree: Path) -> Path:
    out = git(worktree, "rev-parse", "--path-format=absolute", "--git-dir").stdout.strip()
    return Path(out)


@allure.title(
    ".claude/worktrees/<name> の最初のセッション開始で、worktree のルートで setup.sh を流し、印を置く"
)
def test_runs_setup_once_in_claude_worktree(
    tmp_path: Path, main_repo: Path, git, run_script: RunScript
) -> None:
    """Claude Code が作る worktree で、最初にセッションを開始した場合のテストです。worktree のルートで `bash setup.sh` が 1 回実行され、git の管理ディレクトリに印が置かれることを確認します。"""
    worktree = _add_worktree(git, main_repo, main_repo / ".claude" / "worktrees" / "w1")

    result = _run(run_script, tmp_path, worktree)

    with allure.step("実行の記録・印・出力を確かめる"):
        assert result.returncode == 0, result.stderr
        assert _runs(tmp_path) == [str(worktree)]
        assert (_git_dir(git, worktree) / "pecot-worktree-setup").exists()
        assert result.stdout == "note: ran the worktree setup command: bash setup.sh\n"


@allure.title(
    "CLAUDE_PROJECT_DIR が main の作業ツリーでも、入力の cwd が worktree の中なら、worktree のルートで setup.sh を流す"
)
def test_runs_setup_when_only_cwd_points_at_worktree(
    tmp_path: Path, main_repo: Path, git, run_script: RunScript
) -> None:
    """セッションの途中で worktree に入った場合のテストです。`CLAUDE_PROJECT_DIR` が main の作業ツリーでも、入力の `cwd` が worktree の中なら、worktree のルートで setup が 1 回実行されることを確認します。"""
    worktree = _add_worktree(git, main_repo, main_repo / ".claude" / "worktrees" / "w1")
    sub = worktree / "sub"
    sub.mkdir()

    result = _run(run_script, tmp_path, main_repo, cwd=sub)

    with allure.step("実行の記録・印・出力を確かめる"):
        assert result.returncode == 0, result.stderr
        assert _runs(tmp_path) == [str(worktree)]
        assert (_git_dir(git, worktree) / "pecot-worktree-setup").exists()
        assert result.stdout == "note: ran the worktree setup command: bash setup.sh\n"


@allure.title(
    "入力の cwd が git の外でも、CLAUDE_PROJECT_DIR が worktree なら、worktree のルートで setup.sh を流す"
)
def test_falls_back_to_project_dir_when_cwd_is_outside_git(
    tmp_path: Path, main_repo: Path, git, run_script: RunScript
) -> None:
    """入力の `cwd` から worktree を求められない場合のテストです。`cwd` が git のリポジトリの外を指すときに、`CLAUDE_PROJECT_DIR` の worktree のルートで `bash setup.sh` が実行されることを確認します。"""
    worktree = _add_worktree(git, main_repo, main_repo / ".claude" / "worktrees" / "w1")
    outside = tmp_path / "outside"
    outside.mkdir()

    result = _run(run_script, tmp_path, worktree, cwd=outside)

    with allure.step("実行の記録と出力を確かめる"):
        assert result.returncode == 0, result.stderr
        assert _runs(tmp_path) == [str(worktree)]
        assert result.stdout == "note: ran the worktree setup command: bash setup.sh\n"


@allure.title("印があると、次のセッション開始では setup.sh を流さない")
def test_marker_skips_second_run(
    tmp_path: Path, main_repo: Path, git, run_script: RunScript
) -> None:
    """setup が成功した worktree で、もう一度セッションを開始した場合のテストです。2 回目には `setup.sh` が実行されず、何も出力しないことを確認します。"""
    worktree = _add_worktree(git, main_repo, main_repo / ".claude" / "worktrees" / "w1")
    _run(run_script, tmp_path, worktree)

    result = _run(run_script, tmp_path, worktree, source="resume")

    with allure.step("実行が 1 回だけであることを確かめる"):
        assert result.returncode == 0, result.stderr
        assert len(_runs(tmp_path)) == 1
        assert result.stdout == ""


@allure.title(
    "setup.sh が失敗すると、印を置かずに warning とログのパスを出し、次のセッション開始でもう一度流す"
)
def test_failure_leaves_no_marker_and_retries(
    tmp_path: Path, main_repo: Path, git, run_script: RunScript
) -> None:
    """`setup.sh` が終了コード 3 で失敗した場合のテストです。印が置かれず、終了コードとログのパスを含む warning を出力し、次のセッション開始で再び実行されることを確認します。"""
    worktree = _add_worktree(git, main_repo, main_repo / ".claude" / "worktrees" / "w1")
    log = _git_dir(git, worktree) / "pecot-worktree-setup.log"

    result = _run(run_script, tmp_path, worktree, SETUP_EXIT="3")

    with allure.step("warning とログのパスを出し、印を置かないことを確かめる"):
        assert result.returncode == 0, result.stderr
        assert result.stdout.startswith(
            "warning: the worktree setup command failed (exit 3): bash setup.sh\n"
        )
        assert f"log: {log}" in result.stdout
        assert not (_git_dir(git, worktree) / "pecot-worktree-setup").exists()

    _run(run_script, tmp_path, worktree)

    with allure.step("次のセッション開始で再び流れたことを確かめる"):
        assert len(_runs(tmp_path)) == 2


@allure.title("setup.sh が打ち切りの秒数を超えると、打ち切って印を置かずに warning を出す")
def test_timeout_stops_setup(tmp_path: Path, main_repo: Path, git, run_script: RunScript) -> None:
    """打ち切りの秒数を 1 秒にして、5 秒かかる `setup.sh` を実行した場合のテストです。時間切れの warning を出力し、印が置かれないことを確認します。"""
    worktree = _add_worktree(git, main_repo, main_repo / ".claude" / "worktrees" / "w1")

    result = _run(run_script, tmp_path, worktree, SETUP_SLEEP="5", PECOT_WORKTREE_SETUP_LIMIT="1")

    with allure.step("時間切れの warning と、印が無いことを確かめる"):
        assert result.returncode == 0, result.stderr
        assert result.stdout.startswith(
            "warning: the worktree setup command timed out after 1 seconds: bash setup.sh\n"
        )
        assert not (_git_dir(git, worktree) / "pecot-worktree-setup").exists()


@allure.title("{case} では setup.sh を流さない")
@pytest.mark.parametrize(
    ("case", "source"),
    [
        (".claude/worktrees の外の worktree", "startup"),
        ("main の作業ツリー", "startup"),
        ("compact の後のセッション開始", "compact"),
    ],
)
def test_skips_outside_claude_worktree(
    tmp_path: Path,
    git_repo: Callable[..., Path],
    git,
    run_script: RunScript,
    case: str,
    source: str,
) -> None:
    """setup の対象にならない 3 つの場面のテストです。`.claude/worktrees` の外の worktree、そこに置いた main、compact の後の開始です。どれも `setup.sh` を実行せず、何も出力しないことを確認します。"""
    repo = git_repo(".claude/worktrees/base", initial_branch="main")
    (repo / "setup.sh").write_text(_SETUP, encoding="utf-8")
    git(repo, "add", "setup.sh")
    git(repo, "commit", "-q", "-m", "chore: init")
    if case == "main の作業ツリー":
        project_dir = repo
    elif case == "compact の後のセッション開始":
        project_dir = _add_worktree(git, repo, repo / ".claude" / "worktrees" / "w1")
    else:
        project_dir = _add_worktree(git, repo, tmp_path / "wt" / "w1")

    result = _run(run_script, tmp_path, project_dir, source=source)

    with allure.step("何も流さず、何も出力しないことを確かめる"):
        assert result.returncode == 0, result.stderr
        assert _runs(tmp_path) == []
        assert result.stdout == ""


@allure.title(
    "settings.json は、compact を除くセッション開始で、600 秒の timeout でスクリプトを呼ぶ"
)
def test_settings_registers_session_start_hook() -> None:
    """`.claude/settings.json` の SessionStart のフックのテストです。matcher が compact を含まず、`claude-worktree-setup.sh` を timeout 600 秒で呼ぶことを確認します。"""
    with allure.step("settings.json の SessionStart を読む"):
        settings = json.loads((_REPO_ROOT / ".claude" / "settings.json").read_text("utf-8"))
        entries = settings["hooks"]["SessionStart"]
    with allure.step("matcher・command・timeout を確かめる"):
        assert entries == [
            {
                "matcher": "startup|resume|clear|fork",
                "hooks": [
                    {
                        "type": "command",
                        "command": '"$CLAUDE_PROJECT_DIR"/.githooks/scripts/claude-worktree-setup.sh',
                        "timeout": 600,
                    }
                ],
            }
        ]
