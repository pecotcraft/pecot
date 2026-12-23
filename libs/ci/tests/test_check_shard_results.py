"""check-shard-results.sh のテスト。artifact の名前の一覧は SHARD_RESULTS_NAMES_FILE のファイルで差し替える。"""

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


@pytest.fixture
def run(ci_dir: Path, tmp_path: Path):
    script = ci_dir / "bin" / "check-shard-results.sh"

    def _run(names: list[str], *args: str) -> subprocess.CompletedProcess:
        f = tmp_path / "names.txt"
        f.write_text("".join(f"{name}\n" for name in names))
        env = {**os.environ, "SHARD_RESULTS_NAMES_FILE": str(f)}
        return run_attached([str(script), *args], env=env, capture_output=True, text=True)

    return _run


@allure.title("分けた数だけ結果の artifact があると、complete=true を出力する")
def test_all_shard_results_exist(run) -> None:
    """3 つに分けたテストスイートの結果の artifact が、3 つともある場合の `check-shard-results.sh` のテストです。終了コード 0 で、標準出力が `complete=true` の 1 行になることを確認します。"""
    with given_step("p-test の 3 つの結果と、ほかのテストスイートの artifact がある"):
        names = [
            "allure-results-p-test-1of3",
            "allure-results-p-test-2of3",
            "allure-results-p-test-3of3",
            "allure-results-q-test-hooks",
            "ci-logs-tests-p-test-1of3",
        ]
    with when_step("p-test を 3 つに分けたものとして、check-shard-results.sh を実行する"):
        r = run(names, "p-test", "3")
    with then_step("終了コード 0 で、complete=true だけを標準出力に出す"):
        assert r.returncode == 0, r.stdout + r.stderr
        assert r.stdout == "complete=true\n"


@allure.title("結果の artifact が 1 つ足りないと、complete=false と、足りない名前の警告を出力する")
def test_one_shard_result_is_missing(run) -> None:
    """3 つに分けたテストスイートの結果の artifact が、2 つしか無い場合のテストです。終了コード 0 で標準出力が `complete=false` になり、足りない artifact の名前が標準エラーの警告に出力されることを確認します。"""
    with given_step("p-test の 2 つ目の結果が無く、名前の似た artifact がある"):
        names = [
            "allure-results-p-test-1of3",
            "allure-results-p-test-3of3",
            "allure-results-p-test-hooks-2of3",
            "allure-results-p-test-2of30",
        ]
    with when_step("p-test を 3 つに分けたものとして、check-shard-results.sh を実行する"):
        r = run(names, "p-test", "3")
    with then_step("終了コード 0 で complete=false を出し、足りない名前を警告に出す"):
        assert r.returncode == 0, r.stdout + r.stderr
        assert r.stdout == "complete=false\n"
        assert r.stderr.startswith("::warning::")
        assert r.stderr.rstrip().endswith(": allure-results-p-test-2of3")


@allure.title("分けた数が 1 以上の整数でないと、終了コード 2 で使い方を出力する")
@pytest.mark.parametrize("shards", ["", "0", "3of3", "-1"])
def test_invalid_shards_is_rejected(run, shards: str) -> None:
    """分けた数の引数が、1 以上の整数でない場合のテストです。終了コード 2 で終わり、標準出力に `complete` の行を出力しないことを確認します。"""
    with given_step("p-test の 3 つの結果がある"):
        names = [f"allure-results-p-test-{i}of3" for i in (1, 2, 3)]
    with when_step("分けた数に正しくない値を渡して、check-shard-results.sh を実行する"):
        r = run(names, "p-test", shards)
    with then_step("終了コード 2 で、標準出力に何も出さない"):
        assert r.returncode == 2
        assert r.stdout == ""
        assert "usage:" in r.stderr
