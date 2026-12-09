"""check-misplaced-pecot.sh のユニットテスト。

リポジトリルート以外に残存する .pecot/ ディレクトリ（untracked 含む）を find 走査で
検知し、exit 1 でブロックするチェックを検証する。git_repo fixture が生成する temp repo を
PROJECT_DIR（git rev-parse --show-toplevel の解決先）として使う。
"""

from __future__ import annotations

import stat
from pathlib import Path

import allure
from scenario import given_step, then_step, when_step


@allure.title(
    "リポジトリのルート以外に .pecot ディレクトリがあると、パスと対処を出力して失敗で終わる"
)
def test_nested_pecot_blocks(script_dir: Path, git_repo, run_script) -> None:
    """パッケージの配下に `.pecot/` ディレクトリが存在する場合の、`check-misplaced-pecot.sh` のテストです。終了コード 1 で終わり、見つけたパスと、`.pecot/work/<Issue番号>/` を使う案内を出力することを確認します。"""
    with given_step("パッケージの配下に .pecot ディレクトリがあるリポを用意する"):
        repo = git_repo()
        misplaced = repo / "pkg" / ".pecot" / "work" / "1"
        misplaced.mkdir(parents=True)
        (misplaced / "scratch.txt").write_text("x")

    with when_step("check-misplaced-pecot.sh を実行する"):
        result = run_script(script_dir / "check-misplaced-pecot.sh", cwd=repo)

    with then_step(
        "終了コード 1 で終わり、見つけたパスと .pecot/work/<Issue番号>/ の案内を出力する"
    ):
        assert result.returncode == 1
        out = result.stdout + result.stderr
        assert str(repo / "pkg" / ".pecot") in out
        assert ".pecot/work/<Issue番号>/" in out


@allure.title("ルート直下の .pecot だけなら、その配下に入れ子の .pecot があっても成功で終わる")
def test_root_pecot_only_passes(script_dir: Path, git_repo, run_script) -> None:
    """ルート直下の `.pecot/` の配下に、入れ子の `.pecot` が存在する場合のテストです。走査から除外されるため誤って検出せず、終了コード 0 で終わることを確認します。"""
    with given_step("ルート直下の .pecot の配下だけに入れ子の .pecot があるリポを用意する"):
        repo = git_repo()
        # ルート正規 .pecot/ 配下に work 残骸内の fixture 由来 .pecot を置いても prune される
        nested = repo / ".pecot" / "work" / "2" / "fixture" / ".pecot"
        nested.mkdir(parents=True)

    with when_step("check-misplaced-pecot.sh を実行する"):
        result = run_script(script_dir / "check-misplaced-pecot.sh", cwd=repo)

    with then_step("終了コード 0 で終わる"):
        assert result.returncode == 0


@allure.title("node_modules の配下の .pecot は、対象にしない")
def test_node_modules_pecot_passes(script_dir: Path, git_repo, run_script) -> None:
    """`node_modules` の配下に `.pecot` が存在する場合のテストです。走査から除外されるため、終了コード 0 で終わることを確認します。"""
    with given_step("node_modules の配下に .pecot ディレクトリがあるリポを用意する"):
        repo = git_repo()
        (repo / "node_modules" / "somepkg" / ".pecot").mkdir(parents=True)

    with when_step("check-misplaced-pecot.sh を実行する"):
        result = run_script(script_dir / "check-misplaced-pecot.sh", cwd=repo)

    with then_step("終了コード 0 で終わる"):
        assert result.returncode == 0


@allure.title("読み取りできないディレクトリがあっても、誤配置が存在しなければ成功で終わる")
def test_unreadable_dir_without_misplaced_passes(script_dir: Path, git_repo, run_script) -> None:
    """権限を `000` にして読み取れなくしたディレクトリがあり、`.pecot` の誤配置が存在しない場合のテストです。`find` のエラーで誤って止まらず、終了コード 0 で終わることを確認します。"""
    with given_step("読み取れないディレクトリがあり、.pecot の誤配置が無いリポを用意する"):
        repo = git_repo()
        locked = repo / "locked"
        locked.mkdir()
        locked.chmod(0o000)
    with when_step("check-misplaced-pecot.sh を実行する"):
        try:
            result = run_script(script_dir / "check-misplaced-pecot.sh", cwd=repo)
        finally:
            locked.chmod(stat.S_IRWXU)

    with then_step("終了コード 0 で終わる"):
        assert result.returncode == 0


@allure.title("2 箇所以上に .pecot が誤配置されていると、すべてのパスを出力して失敗で終わる")
def test_multiple_misplaced_all_listed(script_dir: Path, git_repo, run_script) -> None:
    """2 箇所に `.pecot` が同時に誤配置されている場合のテストです。終了コード 1 で終わり、2 件のパスをどちらも出力することを確認します。"""
    with given_step("2 か所に .pecot が誤配置されたリポがある"):
        repo = git_repo()
        first = repo / "pkgA" / ".pecot"
        second = repo / "pkgB" / "nested" / ".pecot"
        first.mkdir(parents=True)
        second.mkdir(parents=True)

    with when_step("check-misplaced-pecot.sh を実行する"):
        result = run_script(script_dir / "check-misplaced-pecot.sh", cwd=repo)

    with then_step("終了コード 1 で終わり、2 件のパスをどちらも出力する"):
        assert result.returncode == 1
        out = result.stdout + result.stderr
        assert str(first) in out
        assert str(second) in out


@allure.title("誤配置された .pecot の配下の入れ子の .pecot は、重ねて出力しない")
def test_nested_misplaced_reports_top_only(script_dir: Path, git_repo, run_script) -> None:
    """誤配置された `.pecot` の配下に、さらに `.pecot` が存在する場合のテストです。終了コード 1 で終わり、最上位の 1 件だけを出力して、入れ子の分は出力しないことを確認します。"""
    with given_step("誤配置された .pecot の配下に入れ子の .pecot があるリポを用意する"):
        repo = git_repo()
        top = repo / "pkg" / ".pecot"
        inner = top / "work" / "1" / ".pecot"
        inner.mkdir(parents=True)

    with when_step("check-misplaced-pecot.sh を実行する"):
        result = run_script(script_dir / "check-misplaced-pecot.sh", cwd=repo)

    with then_step("終了コード 1 で終わり、最上位の 1 件だけを出力する"):
        assert result.returncode == 1
        out = result.stdout + result.stderr
        assert str(top) in out
        assert str(inner) not in out
