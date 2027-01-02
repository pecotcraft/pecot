"""lib/pr-run.sh のユニットテスト。関数を bash で source して呼び、return と stdout を見る。gh のテストダブルは URL ごとのフィクスチャを返す。"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

import allure
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import run_attached  # noqa: E402
from scenario import given_step, then_step, when_step  # noqa: E402

pytestmark = [allure.feature("CI-WORKFLOW-CI"), pytest.mark.component_integration]

REPO = "o/r"

_FAKE_GH = """#!/usr/bin/env bash
url=""
for a in "$@"; do
    case "$a" in -*|api) ;; *) url="$a" ;; esac
done
f="$FAKE_GH_DIR/${url//[^A-Za-z0-9]/_}"
[ -f "$f" ] || exit 1
cat "$f"
"""


@pytest.fixture
def call(tmp_path: Path, ci_dir: Path):
    fake = tmp_path / "fake"
    fake.mkdir()
    gh = tmp_path / "bin" / "gh"
    gh.parent.mkdir()
    gh.write_text(_FAKE_GH)
    gh.chmod(0o755)

    def run(body: str, stdin: str = "", api: dict[str, object] | None = None):
        for url, payload in (api or {}).items():
            (fake / re.sub(r"[^A-Za-z0-9]", "_", url)).write_text(json.dumps(payload))
        script = f'source "{ci_dir}/src/pr-run.sh"\n{body}'
        env = {
            **os.environ,
            "PATH": f"{gh.parent}:{os.environ['PATH']}",
            "FAKE_GH_DIR": str(fake),
        }
        return run_attached(
            ["bash", "-c", script], env=env, input=stdin, capture_output=True, text=True
        )

    return run


@allure.title("head_ref が {head_ref} のとき、PR 番号 7 を取り出す")
@pytest.mark.parametrize(
    "head_ref",
    [
        "refs/heads/gh-readonly-queue/main/pr-7-" + "a" * 40,
        "gh-readonly-queue/main/pr-7-" + "a" * 40,
        "gh-readonly-queue/feat/x/pr-7-" + "a" * 40,
    ],
)
def test_pr_number_from_head_ref(call, head_ref: str) -> None:
    """merge queue の head ref から PR 番号を取り出す `pr_number_from_head_ref` のテストです。`refs/heads/` の有無やブランチ名の違いにかかわらず、終了コード 0 で `7` を出力することを確認します。"""
    with given_step(f"merge queue の head ref として {head_ref} を使う"):
        script = f'pr_number_from_head_ref "{head_ref}"'
    with when_step("PR 番号を取り出すシェルの関数を呼び出す"):
        r = call(script)
    with then_step("終了コード 0 で PR 番号 7 を出力する"):
        assert (r.returncode, r.stdout) == (0, "7\n")


@allure.title("head_ref が {head_ref} のとき、PR 番号を読み取れず終了コード 1 で終了する")
@pytest.mark.parametrize("head_ref", ["", "refs/heads/other", "gh-readonly-queue/main/pr-x-abc"])
def test_pr_number_from_head_ref_unreadable(call, head_ref: str) -> None:
    """merge queue の形式ではない head ref を渡した場合の `pr_number_from_head_ref` のテストです。空文字や番号が数字でない値のとき、終了コードが 1 になり、何も出力しないことを確認します。"""
    with given_step(f"merge queue の形式ではない head ref として {head_ref} を使う"):
        script = f'pr_number_from_head_ref "{head_ref}"'
    with when_step("PR 番号を取り出すシェルの関数を呼び出す"):
        r = call(script)
    with then_step("終了コード 1 で、何も出力しない"):
        assert (r.returncode, r.stdout) == (1, "")


def _pull(sha: str, head_repo: str | None) -> dict:
    return {"head": {"sha": sha, "repo": {"full_name": head_repo} if head_repo else None}}


@allure.title("PR の head が同じリポジトリのとき、head の sha とリポジトリ名を読み込む")
def test_pr_load_head_same_repo(call) -> None:
    """同じリポジトリから出された PR を `pr_load_head` で読み込んだ場合のテストです。終了コードが 0 になり、`PR_HEAD_SHA` と `PR_HEAD_REPO` に API の応答の値が設定されることを確認します。"""
    with given_step("PR 7 の head が、同じリポジトリの sha abc を指している"):
        api = {f"repos/{REPO}/pulls/7": _pull("abc", REPO)}
    with when_step("gh のテストダブルで PR の head を読み込むシェルの関数を呼び出す"):
        r = call(f'pr_load_head {REPO} 7; echo "$? $PR_HEAD_SHA $PR_HEAD_REPO"', api=api)
    with then_step("終了コード 0 で、head の sha とリポジトリ名を出力する"):
        assert r.stdout == f"0 abc {REPO}\n"


@allure.title("PR の head のリポジトリが {head_repo} のとき、終了コード 2 で終了する")
@pytest.mark.parametrize("head_repo", ["evil/r", None])
def test_pr_load_head_fork_or_deleted_repo(call, head_repo: str | None) -> None:
    """フォークまたは削除されたリポジトリから出された PR を `pr_load_head` で読み込んだ場合のテストです。信頼できない head として、終了コードが 2 になることを確認します。"""
    with given_step(f"PR 7 の head のリポジトリとして {head_repo} を使う"):
        api = {f"repos/{REPO}/pulls/7": _pull("abc", head_repo)}
    with when_step("gh のテストダブルで PR の head を読み込むシェルの関数を呼び出す"):
        r = call('pr_load_head o/r 7; echo "$?"', api=api)
    with then_step("終了コード 2 を出力する"):
        assert r.stdout == "2\n"


@allure.title("PR の API の呼び出しに失敗すると、終了コード 1 で終了する")
def test_pr_load_head_api_failure(call) -> None:
    """`gh api` が失敗する状態で `pr_load_head` を呼んだ場合のテストです。終了コードが 1 になることを確認します。"""
    with given_step("PR の API の呼び出しが失敗する gh のテストダブルがある"):
        script = 'pr_load_head o/r 7; echo "$?"'
    with when_step("PR の head を読み込むシェルの関数を呼び出す"):
        r = call(script)
    with then_step("終了コード 1 を出力する"):
        assert r.stdout == "1\n"


@allure.title(
    "workflow run の内容が {run} のとき、PR 7 のものかの判定は終了コード {expected} になる"
)
@pytest.mark.parametrize(
    ("run", "expected"),
    [
        ({"event": "pull_request", "pull_requests": [{"number": 7}]}, 0),
        ({"event": "pull_request", "pull_requests": [{"number": 8}, {"number": 7}]}, 0),
        ({"event": "pull_request", "pull_requests": [{"number": 8}]}, 1),
        ({"event": "pull_request", "pull_requests": []}, 1),
        ({"event": "pull_request"}, 1),
        ({"event": "push", "pull_requests": [{"number": 7}]}, 1),
    ],
)
def test_pr_run_is_for_pr(call, run: dict, expected: int) -> None:
    """標準入力で受け取った workflow run が PR 7 のものかを判定する `pr_run_is_for_pr` のテストです。`pull_request` イベントで PR 7 を含む場合は 0、含まない場合や `push` イベントの場合は 1 を返すことを確認します。"""
    with given_step("PR 7 の判定の対象になる workflow run の JSON がある"):
        stdin = json.dumps(run)
    with when_step("workflow run が PR 7 のものかを判定するシェルの関数を呼び出す"):
        r = call("pr_run_is_for_pr 7; echo $?", stdin=stdin)
    with then_step(f"終了コード {expected} を出力する"):
        assert r.stdout == f"{expected}\n"
