"""`tools/ci/bin/run-pnpm.sh` の npx の分岐が、root の packageManager の版で pnpm を呼ぶことを確かめる (#126)。

devcontainer では pnpm が PATH にあるため、npx の分岐は手で打っても通らない。
npx のテストダブルと最小限のコマンドだけの PATH で動かす。
"""

from __future__ import annotations

import json
import os
import re
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import allure
import pytest
from attach import run_attached  # noqa: E402
from scenario import given_step, then_step, when_step  # noqa: E402

pytestmark = [allure.feature("CI-ALL-RUNTIME_ENVIRONMENT"), pytest.mark.component_integration]

_REPO_ROOT = Path(__file__).resolve().parents[3]
_SCRIPT = _REPO_ROOT / "tools" / "ci" / "bin" / "run-pnpm.sh"


def _minimal_path(tmp_path: Path) -> Path:
    """npx のテストダブルと、スクリプトが使うコマンドの symlink だけの bin。pnpm・corepack は入れない。"""
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    for name in ("bash", "dirname", "sed", "head"):
        found = shutil.which(name)
        assert found, name
        (bin_dir / name).symlink_to(found)
    npx = bin_dir / "npx"
    npx.write_text('#!/bin/sh\nprintf "%s\\n" "$@"\npwd\n', encoding="utf-8")
    npx.chmod(0o755)
    return bin_dir


@allure.title("pnpm が PATH に存在しないと、npx に固定した版・作業ディレクトリ・引数を渡す")
def test_npx_branch_passes_pinned_version_dir_and_args(tmp_path: Path) -> None:
    """pnpm と corepack が PATH に存在しない環境で `run-pnpm.sh install` を実行した場合のテストです。npx のテストダブルが、`package.json` の `packageManager` の版の pnpm、`--dir` に続く作業ディレクトリ、`install` の順に引数を受け取ることを確認します。"""
    with given_step("pnpm と corepack が無く、npx のテストダブルだけがある PATH を用意している"):
        bin_dir = _minimal_path(tmp_path)
        cwd = tmp_path / "work"
        cwd.mkdir()
        manifest = json.loads((_REPO_ROOT / "package.json").read_text(encoding="utf-8"))
        version = re.match(r"pnpm@([^+]+)", manifest["packageManager"])
        assert version

    with when_step("run-pnpm.sh に install を渡して実行する"):
        result = run_attached(
            [str(bin_dir / "bash"), str(_SCRIPT), "install"],
            cwd=cwd,
            env={"PATH": str(bin_dir)},
            capture_output=True,
            text=True,
            check=False,
        )

    with then_step("終了コードが 0 で、固定した版・ディレクトリ・引数が npx に渡る"):
        assert result.returncode == 0, result.stderr
        assert result.stdout.splitlines() == [
            "--yes",
            f"pnpm@{version.group(1)}",
            "--dir",
            str(cwd.resolve()),
            "install",
            "/",
        ]


@allure.title("run-pnpm.sh には実行権限が付いている")
def test_script_is_executable() -> None:
    """`tools/ci/bin/run-pnpm.sh` に実行権限が付いていることを確認するテストです。"""
    with given_step("run-pnpm.sh のファイルがある"):
        script = _SCRIPT

    with when_step("run-pnpm.sh を実行できるかを調べる"):
        executable = os.access(script, os.X_OK)

    with then_step("実行権限が付いている"):
        assert executable
