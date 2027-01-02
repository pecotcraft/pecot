"""check-project-layout.sh のテスト (#1430)。

追跡しているファイルから、project.json の場所と、scripts・lib という名前のディレクトリを確かめる。
"""

from __future__ import annotations

import re
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

pytestmark = [allure.feature("GITHOOKS-HOOK-REPOSITORY_LAYOUT"), pytest.mark.component_integration]

_RULE = ".claude/rules/repo-root-layout.md"
_HOOK = "check-project-layout.sh"


def _exempt(script: Path) -> list[str]:
    body = re.search(r"EXEMPT=\(\n(.*?)\n\)", script.read_text(encoding="utf-8"), re.S)
    assert body, "EXEMPT が読めない"
    return body.group(1).split()


def _track(repo: Path, git, *files: str) -> None:
    for rel in files:
        path = repo / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("x")
    git(repo, "add", "-A")


@allure.title("src・tests・bin と、決まった場所の project.json だけなら、成功で終わる")
def test_allowed_layout_passes(script_dir: Path, git_repo, git, run_script) -> None:
    """`check-project-layout.sh` の、決まりどおりの構造を追跡している場合のテストです。`project.json` が決まった場所にあり、ディレクトリが `src`・`tests`・`bin` だけのときに、終了コード 0 で終わることを確認します。"""
    with given_step("決まりどおりの構造を追跡したリポがある"):
        repo = git_repo()
        _track(
            repo,
            git,
            "plugins/p/project.json",
            "plugins/p/cli/src/a.ts",
            "plugins/p/cli/bin/run.sh",
            "libs/l/project.json",
            "packages/l/project.json",
            "libs/l/tests/a.test.ts",
            ".githooks/project.json",
            ".claude/skills/project.json",
            "tools/tool/project.json",
            "libs/l/src/library/a.ts",
        )
    with when_step("check-project-layout.sh を実行する"):
        result = run_script(script_dir / _HOOK, cwd=repo)
    with then_step("終了コード 0 で終わる"):
        assert result.returncode == 0, result.stderr


@allure.title(
    "{directory} を追跡していると、ディレクトリの名前と置き場所の案内を出力して失敗で終わる"
)
@pytest.mark.parametrize(
    ("tracked", "directory"),
    [
        ("plugins/p/scripts/ci/run.sh", "plugins/p/scripts/"),
        ("libs/l/lib/a.ts", "libs/l/lib/"),
        ("scripts/a.sh", "scripts/"),
        (".devcontainer/scripts/a.sh", ".devcontainer/scripts/"),
    ],
)
def test_scripts_or_lib_directory_blocks(
    script_dir: Path, git_repo, git, run_script, tracked: str, directory: str
) -> None:
    """`scripts` か `lib` という名前のディレクトリを追跡している場合のテストです。終了コード 1 で終わり、ディレクトリのパスと、`src`・`tests`・`bin` へ置く案内を出力することを確認します。"""
    with given_step("scripts か lib という名前のディレクトリを追跡したリポがある"):
        repo = git_repo()
        _track(repo, git, tracked, "README.md")
    with when_step("check-project-layout.sh を実行する"):
        result = run_script(script_dir / _HOOK, cwd=repo)
    with then_step("終了コード 1 で終わり、ディレクトリのパスと案内を出力する"):
        assert result.returncode == 1
        assert f"  - {directory}\n" in result.stderr
        assert "bin/" in result.stderr
        assert "ユーザーの明示の同意" in result.stderr
        assert _RULE in result.stderr


@allure.title("プラグインの直下の bin/ を追跡していると、パスを出力して失敗で終わる")
def test_plugin_root_bin_blocks(script_dir: Path, git_repo, git, run_script) -> None:
    """プラグインの直下の `bin/` にファイルを追跡している場合のテストです。終了コード 1 で終わり、ディレクトリのパスと、`cli/bin/` へ置く案内を出力することを確認します。"""
    with given_step("プラグインの直下の bin/ と cli/bin/ にファイルを追跡したリポがある"):
        repo = git_repo()
        _track(repo, git, "plugins/p/bin/run.sh", "plugins/p/cli/bin/run.sh")
    with when_step("check-project-layout.sh を実行する"):
        result = run_script(script_dir / _HOOK, cwd=repo)
    with then_step("終了コード 1 で終わり、直下の bin/ のパスだけを出力する"):
        assert result.returncode == 1
        assert "  - plugins/p/bin/\n" in result.stderr
        assert "plugins/p/cli/bin/" not in result.stderr
        assert "cli/bin/ に置きます" in result.stderr


@allure.title("{tracked} の project.json を追跡していると、パスを出力して失敗で終わる")
@pytest.mark.parametrize(
    "tracked",
    [
        "project.json",
        "plugins/p/cli/project.json",
        ".github/tool/project.json",
        ".claude/project.json",
        "libs/l/tool/project.json",
        "tools/tool/sub/project.json",
        ".claude/skills/agent-cli-check/project.json",
        "tools/project.json",
        "specs/project.json",
    ],
)
def test_misplaced_project_json_blocks(
    script_dir: Path, git_repo, git, run_script, tracked: str
) -> None:
    """決まった場所の外に `project.json` を追跡している場合のテストです。終了コード 1 で終わり、`project.json` のパスと、置ける場所を出力することを確認します。"""
    with given_step("決まった場所の外に project.json を追跡したリポがある"):
        repo = git_repo()
        _track(repo, git, tracked)
    with when_step("check-project-layout.sh を実行する"):
        result = run_script(script_dir / _HOOK, cwd=repo)
    with then_step("終了コード 1 で終わり、project.json のパスと置ける場所を出力する"):
        assert result.returncode == 1
        assert f"  - {tracked}\n" in result.stderr
        assert (
            "plugins/<名前>/・packages/<名前>/・libs/<名前>/・tools/<名前>/・.githooks/・.claude/skills/"
            in result.stderr
        )


@allure.title("名前を変更しない場所の scripts と lib は、対象にしない")
def test_exempt_prefixes_pass(script_dir: Path, git_repo, git, run_script) -> None:
    """hook の `EXEMPT` の場所の下に `scripts` と `lib` を追跡している場合のテストです。対象外のため、終了コード 0 で終わることを確認します。"""
    with given_step("EXEMPT の場所の下に scripts と lib を追跡したリポがある"):
        repo = git_repo()
        _track(
            repo,
            git,
            ".specify/scripts/bash/a.sh",
            "plugins/pecot-visual/assets/slidev/scripts/eslint/x/lib/a.ts",
        )
    with when_step("check-project-layout.sh を実行する"):
        result = run_script(script_dir / _HOOK, cwd=repo)
    with then_step("終了コード 0 で終わる"):
        assert result.returncode == 0, result.stderr


@allure.title("Git が追跡していない scripts ディレクトリは、対象にしない")
def test_untracked_directory_is_ignored(script_dir: Path, git_repo, run_script) -> None:
    """Git が追跡していない `scripts` ディレクトリがある場合のテストです。対象外のため、終了コード 0 で終わることを確認します。"""
    with given_step("リポに、追跡していない scripts ディレクトリがある"):
        repo = git_repo()
        (repo / "scripts").mkdir()
        (repo / "scripts" / "a.sh").write_text("x")
    with when_step("check-project-layout.sh を実行する"):
        result = run_script(script_dir / _HOOK, cwd=repo)
    with then_step("終了コード 0 で終わる"):
        assert result.returncode == 0, result.stderr


@allure.title("このリポジトリの作業ツリーで project の構造を確かめると、成功で終わる")
def test_working_tree_repo_passes(script_dir: Path, run_script) -> None:
    """実際のリポジトリの作業ツリーで `check-project-layout.sh` を実行するテストです。`project.json` の場所とディレクトリの名前を確かめて、終了コード 0 で終わることを確認します。"""
    with given_step("このリポジトリの作業ツリーがある"):
        repo = script_dir.parents[1]
    with when_step("check-project-layout.sh を実行する"):
        result = run_script(script_dir / _HOOK, cwd=repo)
    with then_step("終了コード 0 で終わる"):
        assert result.returncode == 0, result.stderr


@allure.title("ルールファイルの例外の表は、hook の EXEMPT の一覧と一致する")
def test_rule_table_matches_hook_exempt_list(script_dir: Path) -> None:
    """`.claude/rules/repo-root-layout.md` の「名前を変更しない場所」の表と、hook の `EXEMPT` のテストです。2 つの一覧が並び順を除いて一致し、`EXEMPT` に重複が存在しないことを確認します。"""
    with given_step("ルールファイルと hook のファイルがある"):
        root = script_dir.parents[1]
    with when_step("ルールファイルの例外の表と、hook の EXEMPT の一覧を読む"):
        rule = (root / _RULE).read_text(encoding="utf-8")
        section = rule.split("### 名前を変更しない場所", 1)[1].split("\n## ", 1)[0]
        in_table = re.findall(r"^\| `([^`]+)` \|", section, re.M)
        exempt = _exempt(script_dir / _HOOK)
    with then_step("2 つの一覧が並び順を除いて一致し、EXEMPT に重複が存在しない"):
        assert sorted(in_table) == sorted(exempt)
        assert len(set(exempt)) == len(exempt)
