"""check-forbidden-dirs.sh が、ルート直下の `work/` と `tmp/` のファイルを含む commit を止めることを確認する。"""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

pytestmark = [allure.feature("GITHOOKS-HOOK-REPOSITORY_LAYOUT"), pytest.mark.component_integration]


@allure.title("git add -f で {path} を追加すると、パスを表示して失敗で終わる")
@pytest.mark.parametrize("path", ["tmp/memo.txt", "work/memo.txt"])
def test_forbidden_dir_blocks(
    script_dir: Path, git_repo: Callable[..., Path], git, run_script, path: str
) -> None:
    """`check-forbidden-dirs.sh` の、禁止したディレクトリのファイルを追加した場合のテストです。`.gitignore` の対象のファイルを `git add -f` で追加したときに、終了コード 1 で終わり、ファイルのパスを表示することを確認します。"""
    with given_step("git が無視するファイルを、git add -f で追加したリポがある"):
        repo = git_repo()
        (repo / ".gitignore").write_text("/tmp/\n/work/\n")
        file = repo / path
        file.parent.mkdir()
        file.write_text("memo\n")
        git(repo, "add", "-f", path)
    with when_step("check-forbidden-dirs.sh を実行する"):
        result = run_script(script_dir / "check-forbidden-dirs.sh", cwd=repo)
    with then_step("終了コード 1 で終わり、追加したファイルのパスを表示する"):
        assert result.returncode == 1
        assert f"  - {path}\n" in result.stdout


@allure.title("ルート直下でない tmp のファイルを追加しても、成功で終わる")
def test_nested_tmp_passes(
    script_dir: Path, git_repo: Callable[..., Path], git, run_script
) -> None:
    """`check-forbidden-dirs.sh` の対象の範囲のテストです。`docs/tmp/` のように、ルート直下でない `tmp` のファイルを追加した場合に、終了コード 0 で終わることを確認します。"""
    with given_step("docs/tmp/ のファイルを追加したリポがある"):
        repo = git_repo()
        (repo / "docs/tmp").mkdir(parents=True)
        (repo / "docs/tmp/memo.txt").write_text("memo\n")
        git(repo, "add", "docs/tmp/memo.txt")
    with when_step("check-forbidden-dirs.sh を実行する"):
        result = run_script(script_dir / "check-forbidden-dirs.sh", cwd=repo)
    with then_step("終了コード 0 で終わる"):
        assert result.returncode == 0, result.stdout
