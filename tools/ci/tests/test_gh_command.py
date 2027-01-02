"""ワークフローの step が使用する gh（tools/ci/src/gh/gh）と、同じ処理を記載したワークフローの step のテスト。"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

import allure
import pytest
import yaml
from scenario import given_step, then_step, when_step

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import run_attached  # noqa: E402

pytestmark = [allure.feature("CI-WORKFLOW-COMMON"), pytest.mark.component_integration]

_ROOT = Path(__file__).resolve().parents[3]
_GH = _ROOT / "tools/ci/src/gh"
_PRIMARY = "gh: API rate limit exceeded for installation ID 1. (HTTP 403)"
_SECONDARY = "gh: You have exceeded a secondary rate limit. (HTTP 403)"
_BAD_GATEWAY = "gh: Server Error (HTTP 502)"
_READ = ["api", "repos/o/r"]
_MUTATION = "query=mutation($id:ID!){deleteRef(input:{refId:$id}){clientMutationId}}"

_FAKE_GH = """#!/usr/bin/env bash
echo "$*" >> "$FAKE/calls"
count=$(wc -l < "$FAKE/calls")
error="$(sed -n "${count}p" "$FAKE/errors")"
[ -n "$error" ] || { echo "response"; exit 0; }
echo "$error" >&2
exit 1
"""


class Env:
    def __init__(self, root: Path) -> None:
        self.fake = root / "fake"
        self.temp = root / "temp"
        self.github_env = root / "env"
        self.output = root / "output"
        self.bin = root / "bin"
        for directory in (self.fake, self.temp, self.bin):
            directory.mkdir()
        for file in (self.github_env, self.output, self.fake / "calls", self.fake / "sleeps"):
            file.write_text("")
        for name, source in {
            "gh": _FAKE_GH,
            "sleep": '#!/bin/sh\necho "$1" >> "$FAKE/sleeps"\n',
        }.items():
            (self.bin / name).write_text(source)
            (self.bin / name).chmod(0o755)

    def fail(self, *errors: str) -> None:
        (self.fake / "errors").write_text("".join(f"{error}\n" for error in errors))

    def run(self, command: list[str], **extra: str) -> subprocess.CompletedProcess[str]:
        env = {
            **{key: value for key, value in os.environ.items() if not key.startswith("PECOT_")},
            "PATH": f"{self.bin}{os.pathsep}{os.environ['PATH']}",
            "FAKE": str(self.fake),
            "RUNNER_TEMP": str(self.temp),
            "GITHUB_ENV": str(self.github_env),
            "GITHUB_OUTPUT": str(self.output),
            **extra,
        }
        return run_attached(command, env=env, capture_output=True, text=True)

    def gh(self, *args: str, **extra: str) -> subprocess.CompletedProcess[str]:
        path = os.pathsep.join([str(_GH), str(self.bin), os.environ["PATH"]])
        return self.run([str(_GH / "gh"), *args], PATH=path, **extra)

    def calls(self) -> list[str]:
        return (self.fake / "calls").read_text().splitlines()

    def sleeps(self) -> list[str]:
        return (self.fake / "sleeps").read_text().split()


@pytest.fixture
def env(tmp_path: Path) -> Env:
    return Env(tmp_path)


@allure.title("レート制限エラーが返ると、後の step に伝え、次の要求を送信しない: {error}")
@pytest.mark.parametrize("error", [_PRIMARY, _SECONDARY, "gh: too many requests (HTTP 429)"])
def test_stops_after_rate_limit(env: Env, error: str) -> None:
    """ワークフローの step が使用する gh のテストです。レート制限エラーの後に、同じ job の gh が要求を送信しないことを確認します。"""
    with given_step("GitHub が、1 回目の要求にレート制限エラーを返す"):
        env.fail(error)
    with when_step("gh で 2 回読み取る"):
        first, second = env.gh(*_READ), env.gh(*_READ)
    with then_step("2 回目は要求を送信せずに、終了コード 75 で終了する"):
        assert (first.returncode, second.returncode) == (1, 75)
        assert error in first.stderr
        assert len(env.calls()) == 1
        assert env.sleeps() == []
        assert env.github_env.read_text() == "PECOT_RATE_LIMITED=true\n"


@allure.title("前の step がレート制限エラーを受けていると、要求を送信しない")
def test_sends_nothing_when_job_is_rate_limited(env: Env) -> None:
    """ワークフローの step が使用する gh のテストです。環境変数 `PECOT_RATE_LIMITED` に従うことを確認します。"""
    with given_step("前の step が、環境変数 PECOT_RATE_LIMITED を出力している"):
        env.fail()
    with when_step("gh で読み取る"):
        result = env.gh(*_READ, PECOT_RATE_LIMITED="true")
    with then_step("要求を送信しない"):
        assert result.returncode == 75
        assert env.calls() == []


@allure.title("読み取りに一時的なエラーが返ると、1・4・9 秒の後に再送する: {args}")
@pytest.mark.parametrize(
    "args",
    [
        _READ,
        ["api", "-X", "GET", "repos/o/r", "-f", "state=open"],
        ["api", "graphql", "-f", "query=query{viewer{login}}"],
        ["run", "download", "1"],
        ["release", "view", "v1"],
    ],
)
def test_resends_reads(env: Env, args: list[str]) -> None:
    """ワークフローの step が使用する gh のテストです。読み取りの要求だけを、決められた間隔で再送することを確認します。"""
    with given_step("GitHub が、3 回の要求に 502 のエラーを返す"):
        env.fail(_BAD_GATEWAY, _BAD_GATEWAY, _BAD_GATEWAY)
    with when_step("gh で読み取る"):
        result = env.gh(*args)
    with then_step("3 回再送し、応答だけを出力する"):
        assert (result.returncode, result.stdout, result.stderr) == (0, "response\n", "")
        assert env.calls() == [" ".join(args)] * 4
        assert env.sleeps() == ["1", "4", "9"]


@allure.title("一時的なエラーが 4 回返ると、最後のエラーを出力して失敗する")
def test_gives_up_after_three_resends(env: Env) -> None:
    """ワークフローの step が使用する gh のテストです。再送の上限を超えた場合に、GitHub のエラーを返すことを確認します。"""
    with given_step("GitHub が、いつも 502 のエラーを返す"):
        env.fail(*[_BAD_GATEWAY] * 9)
    with when_step("gh で読み取る"):
        result = env.gh(*_READ)
    with then_step("4 回送信し、エラーを 1 回だけ出力する"):
        assert (result.returncode, result.stderr) == (1, f"{_BAD_GATEWAY}\n")
        assert len(env.calls()) == 4


@allure.title("書き込みに一時的なエラーが返ると、再送せずに失敗する: {args}")
@pytest.mark.parametrize(
    "args",
    [
        ["api", "-X", "DELETE", "repos/o/r"],
        ["api", "--method=PATCH", "repos/o/r"],
        ["api", "repos/o/r/issues", "-f", "title=x"],
        ["api", "graphql", "-f", _MUTATION],
        ["api", "graphql", "-F", "query=@file.graphql"],
        ["api", "graphql", "--input", "-"],
        ["workflow", "run", "ci.yml"],
        ["pr", "merge", "1"],
    ],
)
def test_sends_writes_once(env: Env, args: list[str]) -> None:
    """ワークフローの step が使用する gh のテストです。書き込みは、完了しているかを判定できないので、再送しないことを確認します。"""
    with given_step("GitHub が、1 回目の要求に 502 のエラーを返す"):
        env.fail(_BAD_GATEWAY)
    with when_step("gh で書き込む"):
        result = env.gh(*args)
    with then_step("1 回だけ送信する"):
        assert result.returncode == 1
        assert len(env.calls()) == 1


@allure.title("一時的でないエラーが返ると、再送しない")
def test_does_not_resend_permanent_errors(env: Env) -> None:
    """ワークフローの step が使用する gh のテストです。404 のエラーの後に、再送と停止のどちらもしないことを確認します。"""
    with given_step("GitHub が、1 回目の要求に 404 のエラーを返す"):
        env.fail("gh: Not Found (HTTP 404)")
    with when_step("gh で 2 回読み取る"):
        results = [env.gh(*_READ).returncode for _ in range(2)]
    with then_step("どちらの要求も 1 回ずつ送信する"):
        assert results == [1, 0]
        assert len(env.calls()) == 2


@allure.title("呼び出し元が再送するときは、読み取りを再送しない")
def test_leaves_resends_to_the_caller(env: Env) -> None:
    """ワークフローの step が使用する gh のテストです。`PECOT_GH_RETRY=false` のとき、再送の回数が重ならないことを確認します。"""
    with given_step("GitHub が、1 回目の要求に 502 のエラーを返す"):
        env.fail(_BAD_GATEWAY)
    with when_step("PECOT_GH_RETRY=false を指定し、gh で読み取る"):
        result = env.gh(*_READ, PECOT_GH_RETRY="false")
    with then_step("1 回だけ送信する"):
        assert result.returncode == 1
        assert len(env.calls()) == 1


@allure.title("PATH に別の gh が無いと、要求を送信せずに失敗する")
def test_fails_without_real_gh(env: Env, tmp_path: Path) -> None:
    """ワークフローの step が使用する gh のテストです。自身を繰り返し実行せずに失敗することを確認します。"""
    with given_step("PATH に、このリポの gh だけがある"):
        tools = tmp_path / "tools"
        tools.mkdir()
        for name in ("bash", "dirname"):
            (tools / name).symlink_to(f"/usr/bin/{name}")
    with when_step("gh で読み取る"):
        result = env.run([str(_GH / "gh"), *_READ], PATH=f"{_GH}{os.pathsep}{tools}")
    with then_step("終了コード 127 で終了する"):
        assert result.returncode == 127


def _step(workflow: str, name: str) -> str:
    source = yaml.safe_load((_ROOT / ".github/workflows" / workflow).read_text(encoding="utf-8"))
    steps = [step for job in source["jobs"].values() for step in job.get("steps", [])]
    return next(step["run"] for step in steps if step.get("name") == name)


@allure.title(
    "dependabot-auto-merge.yml は、自動マージの要求にレート制限エラーが返ると、後の step に伝えて失敗する"
)
def test_auto_merge_reports_rate_limit(env: Env) -> None:
    """`dependabot-auto-merge.yml` の、自動マージを有効にする step のテストです。トークンの失効の要求を送信しないための変数を出力することを確認します。"""
    with given_step("GitHub が、自動マージの要求にレート制限エラーを返す"):
        env.fail(_SECONDARY)
    with when_step("step のコマンドを実行する"):
        script = _step("dependabot-auto-merge.yml", "Enable auto-merge")
        result = env.run(["bash", "-e", "-c", script], PR_URL="https://github.com/o/r/pull/1")
    with then_step("変数を出力し、失敗する"):
        assert result.returncode == 1
        assert env.github_env.read_text() == "PECOT_RATE_LIMITED=true\n"


@allure.title(
    "リポを checkout しない {workflow} の読み取りに一時的なエラーが返ると、1 秒後に再送する"
)
@pytest.mark.parametrize(
    ("workflow", "name"),
    [
        ("dependabot-auto-merge.yml", "Check merge queue"),
        ("publish-npm.yml", "Download tgz from release"),
    ],
)
def test_inline_reads_are_resent(env: Env, workflow: str, name: str) -> None:
    """リポを checkout しないワークフローの、GitHub を読み取る step のテストです。一時的なエラーの後に、同じ要求を再送することを確認します。"""
    with given_step("GitHub が、1 回目の要求に 502 のエラーを返す"):
        env.fail(_BAD_GATEWAY)
    with when_step("step のコマンドを実行する"):
        command = ["bash", "-e", "-c", _step(workflow, name)]
        env.run(command, PR_URL="u", QUERY="query{viewer{login}}", TAG="v1", REPO="o/r")
    with then_step("2 回送信する"):
        assert len(env.calls()) == 2
        assert env.sleeps() == ["1"]


@allure.title(
    "リポを checkout しない {workflow} の読み取りにレート制限エラーが返ると、再送せずに失敗する"
)
@pytest.mark.parametrize(
    ("workflow", "name"),
    [
        ("dependabot-auto-merge.yml", "Check merge queue"),
        ("publish-npm.yml", "Download tgz from release"),
    ],
)
def test_inline_reads_stop_at_rate_limit(env: Env, workflow: str, name: str) -> None:
    """リポを checkout しないワークフローの、GitHub を読み取る step のテストです。レート制限エラーの後に、残りの要求を送信しないことを確認します。"""
    with given_step("GitHub が、1 回目の要求にレート制限エラーを返す"):
        env.fail(_PRIMARY)
    with when_step("step のコマンドを実行する"):
        command = ["bash", "-e", "-c", _step(workflow, name)]
        result = env.run(command, PR_URL="u", QUERY="query{viewer{login}}", TAG="v1", REPO="o/r")
    with then_step("1 回だけ送信し、失敗する"):
        assert result.returncode == 1
        assert len(env.calls()) == 1
