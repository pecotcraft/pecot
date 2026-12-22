"""check-coverage.sh（テストレベルごとの実行が残した blob を合わせて、カバレッジを判定する）のテスト。tmp_path をリポのルートに見立て、node をテストダブルに替える。"""

from __future__ import annotations

import shutil
import sys
from pathlib import Path

import allure
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import read_output  # noqa: E402
from scenario import given_step, then_step, when_step  # noqa: E402

_REPO = Path(__file__).resolve().parents[3]
_SCRIPT = "libs/ci/bin/check-coverage.sh"
_BLOB = "plugins/p/test-results/test-cli/blob/cli__vitest.config.ts"
# node のテストダブル。cwd・引数・PECOT_TEST_LEVEL を記録し、STUB_NODE_FAIL が引数に含まれると 1 で終わる。
_NODE = """#!/bin/bash
printf 'cwd=%s|args=%s|LEVEL=%s\\n' "$PWD" "$*" "${PECOT_TEST_LEVEL-unset}" >> "$STUB_NODE_LOG"
if [ -n "${STUB_NODE_FAIL:-}" ] && [[ "$*" == *"$STUB_NODE_FAIL"* ]]; then
    exit 1
fi
"""


@pytest.fixture
def root(tmp_path: Path, mock_bin) -> Path:
    """tmp_path の下にリポのルートを作り、check-coverage.sh を写して、node のテストダブルを置く。"""
    root = tmp_path / "root"
    (root / _SCRIPT).parent.mkdir(parents=True)
    shutil.copy(_REPO / _SCRIPT, root / _SCRIPT)
    mock_bin.install("node", _NODE)
    return root


def _blob(root: Path, blob: str, config: str | None) -> None:
    with allure.step("blob のディレクトリと vitest の設定を置く"):
        (root / blob).mkdir(parents=True)
        (root / blob / "blob-1.json").write_text("{}", encoding="utf-8")
        if config is not None:
            (root / config).parent.mkdir(parents=True, exist_ok=True)
            (root / config).write_text("", encoding="utf-8")


def _run(root: Path, run_script, log: Path, **env: str):
    log.write_text("")
    return run_script(
        root / _SCRIPT,
        cwd=root,
        env={"STUB_NODE_LOG": str(log), "PECOT_TEST_LEVEL": "component", **env},
    )


@allure.title(
    "blob があると、blob の名前から求めた設定のディレクトリで vitest に合算させ、カバレッジを判定する"
)
def test_blobs_are_merged_with_the_config_they_came_from(
    root: Path, run_script, tmp_path: Path
) -> None:
    """blob が 1 つある状態で `check-coverage.sh` を実行した場合のテストです。blob の名前から求めた設定のディレクトリで、vitest が `--merge-reports` と `--coverage` を付けて起動され、テストレベルの指定が渡らないことを確認します。"""
    with given_step("project に、設定 cli/vitest.config.ts の blob が 1 つある"):
        _blob(root, _BLOB, "plugins/p/cli/vitest.config.ts")

    with when_step("テストレベルを指定した環境で check-coverage.sh を実行する"):
        result = _run(root, run_script, tmp_path / "node.log")

    with then_step(
        "設定のディレクトリで vitest が 1 回起動され、成功の件数を表示して終了コード 0 で終わる"
    ):
        assert result.returncode == 0, result.stderr
        [call] = read_output(tmp_path / "node.log").splitlines()
        fields = dict(item.split("=", 1) for item in call.split("|"))
        assert fields["cwd"] == str(root / "plugins/p/cli")
        assert fields["args"] == (
            f"{root}/node_modules/vitest/vitest.mjs run --config vitest.config.ts "
            f"--merge-reports={root}/{_BLOB} --coverage --reporter=dot"
        )
        assert fields["LEVEL"] == "unset"
        assert "カバレッジの判定: 1 件が成功しました。" in result.stdout


@allure.title("blob が 1 つも無いと、vitest を起動せずに成功で終わる")
def test_no_blobs_pass_without_running_vitest(root: Path, run_script, tmp_path: Path) -> None:
    """blob のディレクトリが 1 つも無い状態で `check-coverage.sh` を実行した場合のテストです。終了コードが 0 になり、node のテストダブルが 1 度も呼ばれないことを確認します。"""
    with given_step("blob を持つ project が 1 つも無い"):
        (root / "plugins/p/test-results/test-cli").mkdir(parents=True)

    with when_step("check-coverage.sh を実行する"):
        result = _run(root, run_script, tmp_path / "node.log")

    with then_step("blob が無いことを表示して終了コード 0 で終わり、vitest は起動されない"):
        assert result.returncode == 0, result.stderr
        assert "カバレッジを判定する blob はありません。" in result.stdout
        assert read_output(tmp_path / "node.log") == ""


@allure.title(
    "合算したカバレッジの判定が 1 つ失敗しても、残りの blob を判定してから終了コード 1 で終了する"
)
def test_failure_is_reported_after_all_blobs_are_checked(
    root: Path, run_script, tmp_path: Path
) -> None:
    """2 つの project に blob があり、片方の vitest が失敗する場合のテストです。もう片方の blob も判定され、終了コードが 1 になり、失敗したテストスイートと設定の名前が標準エラー出力に表示されることを確認します。"""
    with given_step("plugins と libs の project に blob が 1 つずつあり、plugins の判定が失敗する"):
        _blob(root, _BLOB, "plugins/p/cli/vitest.config.ts")
        _blob(
            root, "libs/q/test-results/test-unit/blob/vitest.config.ts", "libs/q/vitest.config.ts"
        )

    with when_step("check-coverage.sh を実行する"):
        result = _run(root, run_script, tmp_path / "node.log", STUB_NODE_FAIL="plugins/p/")

    with then_step("vitest が 2 回起動され、失敗した判定の名前を表示して終了コード 1 で終わる"):
        assert result.returncode == 1
        assert len(read_output(tmp_path / "node.log").splitlines()) == 2
        assert "FAILED: カバレッジの判定が失敗しました:" in result.stderr
        assert "  p:test-cli（plugins/p/cli/vitest.config.ts）" in result.stderr
        assert "q:test-unit" not in result.stderr


@allure.title("blob の名前から求めた設定が無いと、vitest を起動せずに終了コード 1 で終了する")
def test_blob_without_its_config_fails(root: Path, run_script, tmp_path: Path) -> None:
    """blob のディレクトリの名前に当たる vitest の設定が無い場合のテストです。終了コードが 1 になり、求めた設定のパスが標準エラー出力に表示され、node のテストダブルが呼ばれないことを確認します。"""
    with given_step("設定のファイルが無い blob が 1 つある"):
        _blob(root, _BLOB, None)

    with when_step("check-coverage.sh を実行する"):
        result = _run(root, run_script, tmp_path / "node.log")

    with then_step("設定が無いことを表示して終了コード 1 で終わり、vitest は起動されない"):
        assert result.returncode == 1
        assert (
            "ERROR: blob の名前から求めた設定がありません: plugins/p/cli/vitest.config.ts"
            in result.stderr
        )
        assert read_output(tmp_path / "node.log") == ""
