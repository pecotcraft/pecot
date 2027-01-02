"""run-affected-lint.sh のユニットテスト（test_run_affected_lint.bats 移植）。

hook は pre-commit framework が pass_filenames で渡す staged 変更ファイル一覧を使う。
target 名（`lint` と `lint-*` の target 名）は `nx graph --file` の JSON から集める（lib/nx-lanes.sh、#1232）。
push range の解決はしない。
一覧は末尾のコマンドに変換され、repo root で実行される。

test_run_affected_tests と同じ記録型 nx スタブ方式を使う。GIT_* 隔離は conftest の
_isolate_git_env autouse に委譲する。

変換後のコマンド:
  nx affected -t <lint target 名の列挙> --files=<csv> --parallel=4 --output-style=stream
"""

from __future__ import annotations

import sys
from collections.abc import Callable
from pathlib import Path

import allure
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import read_output  # noqa: E402
from scenario import given_step, then_step, when_step  # noqa: E402

pytestmark = [allure.feature("CI-WORKFLOW-CI"), pytest.mark.component_integration]

# 記録型 nx スタブ（全引数を 1 行で $STUB_NX_LOG へ追記し STUB_NX_EXIT で終了）。
#
# `graph --file=<path>` の分岐は conftest の nx_stub_graph_branch が組む（テストスイート名の収集用）。
# 名前が合っても起点（nx:noop）と package.json の scripts 由来（nx:run-script）は集めない。
_NX_STUB_BODY = """#!/bin/bash
@@GRAPH_BRANCH@@printf '%s\\n' "$*" >> "$STUB_NX_LOG"
exit "${STUB_NX_EXIT:-0}"
"""

_NOOP = {"executor": "nx:noop"}
_RUN_SCRIPT = {"executor": "nx:run-script"}
_GRAPH = {
    "graph": {
        "nodes": {
            "lane-one": {
                "data": {
                    "targets": {
                        "lint": {"executor": "nx:run-commands"},
                        "lint-src": {},
                        "lint-entry": _NOOP,
                        "test": _NOOP,
                        "test-hooks": {},
                    }
                }
            },
            "lane-two": {
                "data": {
                    "targets": {
                        "lint": _NOOP,
                        "lint-docs": {},
                        "lint-postinstall": _RUN_SCRIPT,
                        "linter": {},
                        "build": {},
                    }
                }
            },
        }
    }
}
_GRAPH_NO_LANES = {
    "graph": {
        "nodes": {
            "lane-one": {
                "data": {
                    "targets": {"build": {}, "lint": _NOOP, "lint-x": _RUN_SCRIPT, "test-hooks": {}}
                }
            }
        }
    }
}


@pytest.fixture
def lint_repo(git_repo: Callable[..., Path], git, tmp_path: Path) -> tuple[Path, Path]:
    """init/初期コミット済みの temp repo と nx ログパスを返す（.bats setup 相当）。"""
    repo = git_repo("repo", initial_branch="main")
    (repo / "plugins" / "pecot-workflow" / "cli").mkdir(parents=True)
    (repo / "node_modules" / ".bin").mkdir(parents=True)
    (repo / "README.md").write_text("main\n")
    git(repo, "add", "README.md")
    git(repo, "commit", "-q", "-m", "chore: init")
    nx_log = tmp_path / "nx.log"
    nx_log.write_text("")
    return repo, nx_log


@pytest.fixture
def install_nx_stub(nx_stub_graph_branch: Callable[[dict, dict], str]) -> Callable[[Path], None]:
    """記録型 nx スタブを repo の node_modules/.bin に設置する callable（resolve_nx の第 1 候補）。"""

    def _install(repo: Path) -> None:
        stub = repo / "node_modules" / ".bin" / "nx"
        stub.write_text(
            _NX_STUB_BODY.replace("@@GRAPH_BRANCH@@", nx_stub_graph_branch(_GRAPH, _GRAPH_NO_LANES))
        )
        stub.chmod(0o755)

    return _install


@allure.title(
    "変更ファイルを渡すと、lint の target を列挙した `nx affected` をそのファイルで実行する"
)
def test_changed_files_run_affected_lint(
    ci_dir: Path, lint_repo: tuple[Path, Path], run_script, install_nx_stub
) -> None:
    """変更ファイルを引数に `run-affected-lint.sh` を実行した場合のテストです。`lint` と `lint-` で始まる target の名前が `-t` に並び、変更ファイルが `--files` に渡されることを確認します。`--parallel=4` と `--output-style=stream` も付きます。"""
    with given_step(
        "lint の target を持つ project がある repo に、記録型の nx スタブを用意している"
    ):
        repo, nx_log = lint_repo
        install_nx_stub(repo)

    with when_step("変更した 2 ファイルを渡して run-affected-lint.sh を実行する"):
        result = run_script(
            ci_dir / "bin" / "run-affected-lint.sh",
            "plugins/pecot-workflow/cli/a.py",
            "plugins/pecot-visual/cli/src/b.ts",
            cwd=repo,
            env={"STUB_NX_LOG": str(nx_log)},
        )

    with then_step(
        "lint の target を列挙した nx affected が、変更ファイルと並列・出力の指定つきで呼び出される"
    ):
        assert result.returncode == 0

        log = read_output(nx_log)
        # 起点の `lint`（nx:noop）だけでなく、実体の `lint` と `lint-*` の target を名前で列挙する（#1232）。
        # `linter` のように `lint-` で始まらない名前は含めない。
        assert "affected -t lint,lint-docs,lint-src --files=" in log
        assert "--files=plugins/pecot-workflow/cli/a.py,plugins/pecot-visual/cli/src/b.ts" in log
        assert "--parallel=4" in log
        assert "--output-style=stream" in log


@allure.title("変更ファイルが存在しないと、nx を起動せずに終了コード 0 で終了する")
def test_no_changed_files_skips_nx(
    ci_dir: Path, lint_repo: tuple[Path, Path], run_script, install_nx_stub
) -> None:
    """引数なしで `run-affected-lint.sh` を実行した場合のテストです。終了コードが 0 になり、記録型の nx スタブが 1 度も呼ばれないことを確認します。"""
    with given_step(
        "lint の target を持つ project がある repo に、記録型の nx スタブを用意している"
    ):
        repo, nx_log = lint_repo
        install_nx_stub(repo)

    with when_step("変更ファイルを渡さずに run-affected-lint.sh を実行する"):
        result = run_script(
            ci_dir / "bin" / "run-affected-lint.sh",
            cwd=repo,
            env={"STUB_NX_LOG": str(nx_log)},
        )

    with then_step("終了コード 0 で終了し、nx は呼び出されない"):
        assert result.returncode == 0
        assert read_output(nx_log) == ""


@allure.title("nx が失敗すると、終了コード 1 で終了してコミットを止める")
def test_lint_failure_propagates(
    ci_dir: Path, lint_repo: tuple[Path, Path], run_script, install_nx_stub
) -> None:
    """nx が終了コード 1 で終了する状態で `run-affected-lint.sh` を実行した場合のテストです。スクリプトの終了コードも 1 になり、`affected -t lint` が実行されたことを確認します。"""
    with given_step(
        "lint の target を持つ project がある repo に、記録型の nx スタブを用意している"
    ):
        repo, nx_log = lint_repo
        install_nx_stub(repo)

    with when_step("nx が失敗する状態で run-affected-lint.sh を実行する"):
        result = run_script(
            ci_dir / "bin" / "run-affected-lint.sh",
            "plugins/pecot-workflow/cli/a.py",
            cwd=repo,
            env={"STUB_NX_LOG": str(nx_log), "STUB_NX_EXIT": "1"},
        )

    with then_step("終了コード 1 で終了し、lint の nx affected が呼び出される"):
        assert result.returncode == 1
        assert "affected -t lint" in read_output(nx_log)


@allure.title("nx を解決できないと、復旧手順を添えたエラーを表示して終了コード 1 で終了する")
def test_nx_unresolved_fail_closed(ci_dir: Path, lint_repo: tuple[Path, Path], run_script) -> None:
    """`node_modules` と PATH のどちらにも nx が存在しない状態で `run-affected-lint.sh` を実行した場合のテストです。終了コードが 1 になり、出力に `ERROR` と `nx` が含まれることを確認します。"""
    with given_step("nx がどこにも無い repo を用意している"):
        repo, nx_log = lint_repo
        # install_nx_stub を呼ばない: node_modules と PATH のどちらにも nx は無い。

    with when_step("変更ファイルを渡して run-affected-lint.sh を実行する"):
        result = run_script(
            ci_dir / "bin" / "run-affected-lint.sh",
            "plugins/pecot-workflow/cli/a.py",
            cwd=repo,
            env={"STUB_NX_LOG": str(nx_log)},
        )

    with then_step("終了コード 1 で終了し、nx に関するエラーが出力される"):
        assert result.returncode == 1
        out = result.stdout + result.stderr
        assert "ERROR" in out
        assert "nx" in out


@allure.title("テストスイートの名前を固定せず、実行のたびに `nx graph` から 1 回取得する")
def test_lane_names_come_from_the_graph_each_run(
    ci_dir: Path, lint_repo: tuple[Path, Path], run_script, install_nx_stub
) -> None:
    """`run-affected-lint.sh` を 1 回実行した場合のテストです。`graph --file` が 1 回だけ呼ばれ、`nx affected` の `-t` には graph から集めた `lint,lint-docs,lint-src` が渡されることを確認します。"""
    with given_step(
        "lint の target を持つ project がある repo に、記録型の nx スタブを用意している"
    ):
        repo, nx_log = lint_repo
        install_nx_stub(repo)

    with when_step("変更ファイルを渡して run-affected-lint.sh を実行する"):
        result = run_script(
            ci_dir / "bin" / "run-affected-lint.sh",
            "plugins/pecot-workflow/cli/a.py",
            cwd=repo,
            env={"STUB_NX_LOG": str(nx_log)},
        )

    with then_step(
        "nx graph が 1 回だけ呼び出され、graph から集めた lint の target 名が nx affected に渡される"
    ):
        assert result.returncode == 0

        graph_calls = read_output(Path(f"{nx_log}.graph")).splitlines()
        assert len(graph_calls) == 1
        assert graph_calls[0].startswith("graph --file=")
        affected = [ln for ln in read_output(nx_log).splitlines() if ln.startswith("affected ")]
        assert len(affected) == 1
        assert affected[0].split()[2] == "lint,lint-docs,lint-src"


@allure.title("変更ファイルが存在しないと、`nx graph` も実行しない")
def test_no_changed_files_does_not_compute_the_graph(
    ci_dir: Path, lint_repo: tuple[Path, Path], run_script, install_nx_stub
) -> None:
    """引数なしで `run-affected-lint.sh` を実行した場合のテストです。終了コードが 0 になり、graph の呼び出しの記録が作成されないことを確認します。"""
    with given_step(
        "lint の target を持つ project がある repo に、記録型の nx スタブを用意している"
    ):
        repo, nx_log = lint_repo
        install_nx_stub(repo)

    with when_step("変更ファイルを渡さずに run-affected-lint.sh を実行する"):
        result = run_script(
            ci_dir / "bin" / "run-affected-lint.sh", cwd=repo, env={"STUB_NX_LOG": str(nx_log)}
        )

    with then_step("終了コード 0 で終了し、nx graph も呼び出されない"):
        assert result.returncode == 0
        assert not Path(f"{nx_log}.graph").exists()


@allure.title("{stub_env} が指定されると、nx affected を起動せずエラーで止める")
@pytest.mark.parametrize("stub_env", ["STUB_NX_GRAPH_FAIL", "STUB_NX_GRAPH_NO_LANES"])
def test_graph_unavailable_fail_closed(
    ci_dir: Path, lint_repo: tuple[Path, Path], run_script, install_nx_stub, stub_env: str
) -> None:
    """`nx graph` が失敗する場合と、lint の target が 1 つも存在しない場合のテストです。終了コードが 1 になり、出力に `ERROR` が含まれ、`nx affected` が実行されないことを確認します。"""
    with given_step(
        "lint の target を持つ project がある repo に、記録型の nx スタブを用意している"
    ):
        repo, nx_log = lint_repo
        install_nx_stub(repo)

    with when_step(f"{stub_env} を指定して run-affected-lint.sh を実行する"):
        result = run_script(
            ci_dir / "bin" / "run-affected-lint.sh",
            "plugins/pecot-workflow/cli/a.py",
            cwd=repo,
            env={"STUB_NX_LOG": str(nx_log), stub_env: "1"},
        )

    with then_step("終了コード 1 で終了し、エラーを出力して nx affected を呼び出さない"):
        assert result.returncode == 1
        assert "ERROR" in (result.stdout + result.stderr)
        assert "affected" not in read_output(nx_log)


@allure.title("lint の組に `{group}` を指定すると、`nx affected` に `{exclude}` を渡す")
@pytest.mark.parametrize(
    ("group", "exclude"),
    [
        ("others", "--exclude=pecot-workflow,pecot-visual"),
        ("pecot-workflow", "--exclude=*,!pecot-workflow"),
        ("pecot-visual", "--exclude=*,!pecot-visual"),
    ],
)
def test_lint_group_narrows_projects(
    ci_dir: Path,
    lint_repo: tuple[Path, Path],
    run_script,
    install_nx_stub,
    group: str,
    exclude: str,
) -> None:
    """`PECOT_NX_LINT_GROUP` に lint の組を指定して `run-affected-lint.sh` を実行した場合のテストです。project の名前の組ではその project だけを残し、`others` では名前で分けた project を外す `--exclude` が渡されることを確認します。"""
    with given_step(
        "lint の target を持つ project がある repo に、記録型の nx スタブを用意している"
    ):
        repo, nx_log = lint_repo
        install_nx_stub(repo)

    with when_step(f"lint の組に {group} を指定して run-affected-lint.sh を実行する"):
        result = run_script(
            ci_dir / "bin" / "run-affected-lint.sh",
            "plugins/pecot-workflow/cli/a.py",
            cwd=repo,
            env={"STUB_NX_LOG": str(nx_log), "PECOT_NX_LINT_GROUP": group},
        )

    with then_step("組に応じた --exclude の付いた nx affected が 1 回呼び出される"):
        assert result.returncode == 0, result.stderr
        affected = [ln for ln in read_output(nx_log).splitlines() if ln.startswith("affected ")]
        assert len(affected) == 1
        assert exclude in affected[0].split()


@allure.title("lint の組を指定しないと、`--exclude` を付けずにすべての project を対象にする")
def test_no_lint_group_excludes_nothing(
    ci_dir: Path, lint_repo: tuple[Path, Path], run_script, install_nx_stub
) -> None:
    """`PECOT_NX_LINT_GROUP` を設定せずに `run-affected-lint.sh` を実行した場合のテストです。`nx affected` の引数に `--exclude` が含まれないことを確認します。"""
    with given_step(
        "lint の target を持つ project がある repo に、記録型の nx スタブを用意している"
    ):
        repo, nx_log = lint_repo
        install_nx_stub(repo)

    with when_step("lint の組を指定せずに run-affected-lint.sh を実行する"):
        result = run_script(
            ci_dir / "bin" / "run-affected-lint.sh",
            "plugins/pecot-workflow/cli/a.py",
            cwd=repo,
            env={"STUB_NX_LOG": str(nx_log)},
        )

    with then_step("nx affected の引数に --exclude が無い"):
        assert result.returncode == 0, result.stderr
        assert "--exclude" not in read_output(nx_log)


@allure.title("lint の組の名前が決まった組に無いと、nx を実行せずに終了コード 1 で終了する")
def test_unknown_lint_group_fails(
    ci_dir: Path, lint_repo: tuple[Path, Path], run_script, install_nx_stub
) -> None:
    """`PECOT_NX_LINT_GROUP` に存在しない組の名前を指定した場合のテストです。終了コードが 1 になり、標準エラー出力に使える組の名前が表示され、`nx affected` が呼ばれないことを確認します。"""
    with given_step(
        "lint の target を持つ project がある repo に、記録型の nx スタブを用意している"
    ):
        repo, nx_log = lint_repo
        install_nx_stub(repo)

    with when_step("存在しない組の名前を指定して run-affected-lint.sh を実行する"):
        result = run_script(
            ci_dir / "bin" / "run-affected-lint.sh",
            "plugins/pecot-workflow/cli/a.py",
            cwd=repo,
            env={"STUB_NX_LOG": str(nx_log), "PECOT_NX_LINT_GROUP": "pecot-tools"},
        )

    with then_step("終了コード 1 で終了し、使える組の名前を表示して、nx affected は呼び出されない"):
        assert result.returncode == 1
        assert "PECOT_NX_LINT_GROUP は others か、pecot-workflow・pecot-visual" in result.stderr
        assert "affected " not in read_output(nx_log)
