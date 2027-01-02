"""`pecot-open.sh`・`pecot-open-mobile.sh` の `--rc` が、新しいペインにだけ `pecot-rc.sh` を送ることを確かめる (#675)。

ホストの docker をテストダブルに替え、コンテナの中の tmux への呼び出しを記録する。
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import read_output, run_attached  # noqa: E402

pytestmark = [allure.feature("CI-COMMAND-PECOT_RC"), pytest.mark.component_integration]

_REPO_ROOT = Path(__file__).resolve().parents[3]
_TMUX_DIR = _REPO_ROOT / ".devcontainer" / "tmux"
_RC = ".devcontainer/pecot-rc.sh"
_FAKE_DOCKER = """#!/bin/bash
case "$1" in
  ps) echo fakecid ;;
  exec)
    while [[ "$1" != fakecid ]]; do shift; done; shift
    [[ "$1" == tmux ]] || exit 0
    shift
    printf '%s\\n' "$*" >> "$FAKE_TMUX_LOG"
    for a in "$@"; do
      case "$a" in
        has-session) exit "$FAKE_HAS_SESSION" ;;
        list-panes) printf '%%0\\n'; exit 0 ;;
      esac
    done
    ;;
esac
"""


def _run(tmp_path: Path, script: str, args: list[str], *, existing: bool) -> tuple[list[str], str]:
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    docker = bin_dir / "docker"
    docker.write_text(_FAKE_DOCKER, encoding="utf-8")
    docker.chmod(0o755)
    log = tmp_path / "tmux.log"
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(
        PATH=f"{bin_dir}{os.pathsep}{env['PATH']}",
        FAKE_TMUX_LOG=str(log),
        FAKE_HAS_SESSION="0" if existing else "1",
    )
    result = run_attached(
        ["bash", str(_TMUX_DIR / script), *args],
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )
    calls = read_output(log).splitlines()
    return [c.split(" send-keys ", 1)[1] for c in calls if " send-keys " in c], result.stderr


@allure.title(
    "`pecot-open.sh --rc` を新しいセッションで実行すると、既定のレイアウトのペインに `pecot-rc.sh` を送る"
)
def test_pc_sends_rc_to_every_new_pane(tmp_path: Path) -> None:
    """`pecot-open.sh` に `--rc` を指定して、既定のレイアウトで新しいセッションを作成した場合のテストです。ホストの docker をテストダブルに置き換え、ペインに `pecot-rc.sh` を実行する `send-keys` が送信されることを確認します。"""
    with given_step("docker のテストダブルと、まだ存在しないセッションがある"):
        existing = False
    with when_step("pecot-open.sh を --rc 付きで実行する"):
        sent, _ = _run(tmp_path, "pecot-open.sh", ["--rc"], existing=existing)
    with then_step("新しいペインに pecot-rc.sh を実行するキー入力を送る"):
        assert sent == [f"-t %0 {_RC} Enter"]


@allure.title(
    "`pecot-open-mobile.sh --rc` を新しいセッションで実行すると、base の pecot のセッションに `pecot-rc.sh` を送る"
)
def test_mobile_sends_rc_to_every_new_session(tmp_path: Path) -> None:
    """`pecot-open-mobile.sh` に `--rc` を指定して、既定のレイアウトで新しいセッションを作成した場合のテストです。ホストの docker をテストダブルに置き換え、base の pecot のセッションに `pecot-rc.sh` を実行する `send-keys` が送信されることを確認します。"""
    with given_step("docker のテストダブルと、まだ存在しないセッションがある"):
        existing = False
    with when_step("pecot-open-mobile.sh を --rc 付きで実行する"):
        sent, _ = _run(tmp_path, "pecot-open-mobile.sh", ["--rc"], existing=existing)
    with then_step("base の pecot のセッションに pecot-rc.sh を実行するキー入力を送る"):
        assert sent == [f"-t =pecot-base-default_base-pecot: {_RC} Enter"]


@allure.title(
    "{script} に --rc を指定しても、既存のセッションには `pecot-rc.sh` を送らず、警告を表示する"
)
@pytest.mark.parametrize("script", ["pecot-open.sh", "pecot-open-mobile.sh"])
def test_existing_session_gets_no_rc(tmp_path: Path, script: str) -> None:
    """既存のセッションがある状態で `--rc` を指定したときの、`pecot-open.sh` と `pecot-open-mobile.sh` のテストです。`send-keys` が 1 件も送信されず、標準エラー出力に「Remote Control を起動しません」と表示されることを確認します。"""
    with given_step("docker のテストダブルと、すでに存在するセッションがある"):
        existing = True
    with when_step(f"{script} を --rc 付きで実行する"):
        sent, stderr = _run(tmp_path, script, ["--rc"], existing=existing)
    with then_step("キー入力を送らず、Remote Control を起動しない旨を標準エラー出力に出す"):
        assert sent == []
        assert "Remote Control を起動しません" in stderr


@allure.title("{script} に --rc を指定しないと、`pecot-rc.sh` を送らない")
@pytest.mark.parametrize("script", ["pecot-open.sh", "pecot-open-mobile.sh"])
def test_without_rc_sends_nothing(tmp_path: Path, script: str) -> None:
    """`--rc` を指定せずに新しいセッションを作成した場合の、`pecot-open.sh` と `pecot-open-mobile.sh` のテストです。`send-keys` が 1 件も送信されないことを確認します。"""
    with given_step("docker のテストダブルと、まだ存在しないセッションがある"):
        existing = False
    with when_step(f"{script} を --rc 無しで実行する"):
        sent, _ = _run(tmp_path, script, [], existing=existing)
    with then_step("キー入力を 1 件も送らない"):
        assert sent == []
