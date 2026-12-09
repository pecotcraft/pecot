"""一時の git のリポで、配る pre-commit の hook を 1 つだけ通して commit する補助。

対象のファイルは、リポの `.pre-commit-config.yaml` の hook の `files`・`exclude` で選ぶ。テストは `sys.path.insert` で読む。
"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

from attach import run_attached

REPO = Path(__file__).resolve().parents[2]

_DRIVER = """\
import os
import re
import subprocess
import sys

import yaml

with open(os.environ["PECOT_HOOK_CONFIG"], encoding="utf-8") as config_file:
    config = yaml.safe_load(config_file)
hook = next(
    hook
    for repo in config["repos"]
    for hook in repo["hooks"]
    if hook["id"] == os.environ["PECOT_HOOK_ID"]
)
staged = subprocess.run(
    ["git", "diff", "--cached", "--name-only", "--diff-filter=ACM"],
    capture_output=True,
    text=True,
    check=True,
).stdout.split()
files = [
    path
    for path in staged
    if re.search(hook["files"], path) and not re.search(hook.get("exclude", "^$"), path)
]
if files:
    entry = os.path.join(os.environ["PECOT_HOOK_REPO"], hook["entry"])
    sys.exit(subprocess.run([sys.executable, entry, *files], check=False).returncode)
"""


def install_hook(repo: Path, hooks: Path) -> None:
    """`hooks` に pre-commit の hook を作成し、`repo` の `core.hooksPath` に設定する。"""
    hooks.mkdir()
    script = hooks / "pre-commit"
    script.write_text(f"#!{sys.executable}\n{_DRIVER}", encoding="utf-8")
    script.chmod(0o755)
    subprocess.run(["git", "config", "core.hooksPath", str(hooks)], cwd=repo, check=True)


def commit(repo: Path, hook_id: str) -> subprocess.CompletedProcess[str]:
    """index の変更を、`hook_id` の hook だけを通して commit する。"""
    env = {
        **os.environ,
        "PECOT_HOOK_CONFIG": str(REPO / ".pre-commit-config.yaml"),
        "PECOT_HOOK_ID": hook_id,
        "PECOT_HOOK_REPO": str(REPO),
    }
    return run_attached(
        ["git", "commit", "-q", "-m", "test"],
        cwd=repo,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )


def head(repo: Path) -> str:
    """`repo` の HEAD のコミットを返す。"""
    return subprocess.run(
        ["git", "rev-parse", "HEAD"], cwd=repo, capture_output=True, text=True, check=True
    ).stdout.strip()
