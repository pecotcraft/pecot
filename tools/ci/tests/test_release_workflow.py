"""release.yml の静的な確認と、git をテストダブルに替えた release-land.sh・runCmd の確認。

git の実物を使用する確認は、tools/ci/features/ の ci-workflow-release.feature にある。
"""

from __future__ import annotations

import os
import re
import shutil
import stat
import subprocess
import sys
from pathlib import Path

import allure
import pytest
import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import read_output, run_attached  # noqa: E402
from scenario import given_step, then_step, when_step

pytestmark = [allure.feature("CI-WORKFLOW-RELEASE"), pytest.mark.component_integration]

_REPO_ROOT = Path(__file__).resolve().parents[3]
_WORKFLOW = _REPO_ROOT / ".github/workflows/release.yml"
_LAND = _REPO_ROOT / "tools/ci/bin/release-land.sh"


def _workflow() -> dict:
    return yaml.safe_load(_WORKFLOW.read_text(encoding="utf-8"))


def _steps() -> list[dict]:
    return _workflow()["jobs"]["release"]["steps"]


def _step(name: str) -> dict:
    step = next((s for s in _steps() if s.get("name") == name), None)
    assert step is not None, f"step が無い: {name}"
    return step


def _run_cmd() -> str:
    return _step("Run release")["with"]["runCmd"]


@allure.title("リリースの workflow は、release-plan の environment で 1 つの job を実行する")
def test_single_job_runs_in_release_plan_environment() -> None:
    """`release.yml` の job のテストです。job が `release` の 1 つだけで、environment が `release-plan` であることを確認します。"""
    with given_step("release.yml のワークフローのファイルがある"):
        pass
    with when_step("release.yml の workflow を読む"):
        wf = _workflow()
    with then_step("job が 1 つで、release-plan の environment で動くことを確かめる"):
        assert list(wf["jobs"]) == ["release"]
        assert wf["jobs"]["release"]["environment"] == "release-plan"


@allure.title("手動の起動で dry-run の指定を省略すると、dry-run で実行する")
def test_inputs_default_to_dry_run() -> None:
    """`release.yml` の `workflow_dispatch` の入力のテストです。`dry-run` が真偽値で既定値が `true`、`sha` が文字列であることを確認します。"""
    with given_step("release.yml のワークフローのファイルがある"):
        pass
    with when_step("workflow_dispatch の inputs を読む"):
        inputs = _workflow()[True]["workflow_dispatch"]["inputs"]
    with then_step("dry-run の既定が true で、sha が文字列であることを確かめる"):
        assert inputs["dry-run"]["type"] == "boolean"
        assert inputs["dry-run"]["default"] is True
        assert inputs["sha"]["type"] == "string"


@allure.title("sha の形式を確認した後に、入力の sha を checkout する")
def test_checkout_uses_input_sha_after_the_sha_form_is_checked() -> None:
    """`release.yml` の step の順序のテストです。`Check sha input` が `Checkout` より前に実行され、checkout の `ref` が入力の `sha` か `github.sha` になることを確認します。"""
    with given_step("release.yml のワークフローのファイルがある"):
        pass
    with when_step("step の並びを読む"):
        names = [s.get("name") for s in _steps()]
    with then_step("sha の形を確かめた後に、入力の sha で checkout することを確かめる"):
        assert names.index("Check sha input") < names.index("Checkout")
        assert _step("Checkout")["with"]["ref"] == "${{ inputs.sha || github.sha }}"


@allure.title("入力は、文字列として扱う `github.event.inputs` を使わない")
def test_does_not_use_stringly_typed_inputs() -> None:
    """`release.yml` の全文のテストです。`github.event.inputs` が含まれないことを確認します。"""
    with given_step("release.yml のワークフローのファイルがある"):
        pass
    with when_step("workflow の本文を読む"):
        text = _WORKFLOW.read_text(encoding="utf-8")
    with then_step("workflow の本文に github.event.inputs が無いことを確かめる"):
        assert "github.event.inputs" not in text


@allure.title("App のトークンの権限は、dry-run の指定に応じて変わる")
def test_token_permissions_follow_dry_run() -> None:
    """`Generate GitHub App token` の step のテストです。dry-run のときは `contents` を `read` にして `actions` を付与せず、本番のときは `write` にします。脆弱性に関する 3 つの権限は、常に `read` であることを確認します。"""
    with given_step("release.yml のワークフローのファイルがある"):
        pass
    with when_step("App token の step の権限を読む"):
        with_ = _step("Generate GitHub App token")["with"]
    with then_step("権限が dry-run に従い、読み取りの権限が read であることを確かめる"):
        assert with_["permission-contents"] == "${{ inputs.dry-run && 'read' || 'write' }}"
        assert with_["permission-actions"] == "${{ !inputs.dry-run && 'write' || '' }}"
        for key in (
            "permission-vulnerability-alerts",
            "permission-security-events",
            "permission-secret-scanning-alerts",
        ):
            assert with_[key] == "read"


@allure.title("シェルのスクリプトに、日本語を書かない")
def test_no_japanese_in_shell() -> None:
    """`release.yml` の `run` と `runCmd` のテストです。ASCII 以外の文字が含まれないことを確認します。"""
    with given_step("release.yml のワークフローのファイルがある"):
        pass
    with when_step("job の step を読む"):
        steps = _steps()
    with then_step("すべての step の run に日本語が無いことを確かめる"):
        for step in steps:
            for text in (step.get("run", ""), step.get("with", {}).get("runCmd", "")):
                assert not re.search(r"[^\x00-\x7f]", text), step["name"]


@allure.title("release の job は、actions の書き込み権限を持たない")
def test_release_job_has_no_actions_write() -> None:
    """`release.yml` の権限のテストです。workflow の権限が `contents`・`packages`・`actions` の読み取りだけで、job ごとの権限の指定が存在しないことを確認します。"""
    with given_step("release.yml のワークフローのファイルがある"):
        pass
    with when_step("workflow の権限を読む"):
        wf = _workflow()
    with then_step("job に権限が無く、actions の write が無いことを確かめる"):
        assert wf["permissions"] == {"contents": "read", "packages": "read", "actions": "read"}
        assert "permissions" not in wf["jobs"]["release"]


@allure.title("リリース版のサイトのビルドは、本番のリリースが main に反映された後にだけ起動する")
def test_pages_release_build_is_triggered_after_land_in_production_only() -> None:
    """`Trigger pages release build` の step のテストです。`Run release` の後に動き、dry-run でないときだけ実行され、`land.log` を確認してから `pages-build.yml` を `side=release` で起動することを確認します。"""
    with given_step("release.yml のワークフローのファイルがある"):
        pass
    with when_step("step の並びと Pages のビルドを起こす step を読む"):
        names = [s.get("name") for s in _steps()]
        step = _step("Trigger pages release build")
    with then_step("land の後で、本番のときだけ起こすことを確かめる"):
        assert names.index("Run release") < names.index("Trigger pages release build")
        assert names.index("Trigger pages release build") < names.index("Write job summary")
        # nx が落ちても land が済んでいれば起こすので、step の成否ではなく land.log を見る。
        assert (
            step["if"]
            == "${{ !cancelled() && !inputs.dry-run && env.PECOT_RATE_LIMITED != 'true' }}"
        )
        assert step["env"]["GH_TOKEN"] == "${{ steps.app-token.outputs.token }}"
        assert "grep -q '^landed:' .pecot/tmp/release/land.log" in step["run"]
        assert (
            'gh workflow run pages-build.yml --repo "$REPO" --ref main -f side=release'
            in step["run"]
        )


@allure.title("land.log が {param_id} のとき、リリース版のサイトのビルドを起動するかを決める")
@pytest.mark.parametrize(
    ("land_log", "called"),
    [
        ("landed: abc1234 (fast-forward)\n", True),
        ("skipped: no release commit\n", False),
        ("error: merge conflict (branch: release/run-1-1)\n", False),
        (None, False),
    ],
    ids=["landed", "skipped", "error", "no-log"],
)
def test_pages_release_build_trigger_reads_land_log(
    tmp_path: Path, land_log: str | None, called: bool
) -> None:
    """`gh` のテストダブルを使って `Trigger pages release build` の step を実行した場合のテストです。`land.log` が `landed:` で始まる場合だけ `gh workflow run` が呼ばれ、それ以外の場合は呼ばれないことを確認します。"""
    with given_step(f"land.log が {land_log} で、gh のテストダブルがある"):
        if land_log is not None:
            (tmp_path / ".pecot/tmp/release").mkdir(parents=True)
            (tmp_path / ".pecot/tmp/release/land.log").write_text(land_log, encoding="utf-8")
        bin_dir = tmp_path / "bin"
        bin_dir.mkdir()
        calls = tmp_path / "gh-calls"
        gh = bin_dir / "gh"
        gh.write_text(f'#!/bin/sh\necho "$*" >> {calls}\n', encoding="utf-8")
        gh.chmod(0o755)
        env = {**os.environ, "PATH": f"{bin_dir}:{os.environ['PATH']}", "REPO": "o/r"}
    with when_step("Pages のビルドを起こす step の run を動かす"):
        result = run_attached(
            ["bash", "-e", "-c", _step("Trigger pages release build")["run"]],
            cwd=tmp_path,
            env=env,
            text=True,
            capture_output=True,
        )
    with then_step("land.log の内容に応じて gh を呼ぶか確かめる"):
        assert result.returncode == 0, result.stderr
        if called:
            assert read_output(calls) == (
                "workflow run pages-build.yml --repo o/r --ref main -f side=release\n"
            )
        else:
            assert not calls.exists()


@allure.title("`release-land.sh` には、実行権限が付いている")
def test_land_script_is_executable() -> None:
    """`tools/ci/bin/release-land.sh` が存在し、所有者の実行権限が付いていることを確認するテストです。"""
    with given_step("release-land.sh のファイルがある"):
        pass
    with when_step("release-land.sh のファイルの権限を読む"):
        exists = _LAND.is_file()
        mode = _LAND.stat().st_mode
    with then_step("land.sh が実在し、実行できることを確かめる"):
        assert exists
        assert mode & stat.S_IXUSR


# ---- git のテストダブル ----

_SHA = "1" * 40

_RELEASE_SHA = "2" * 40
_OTHER_SHA = "3" * 40

# main の先頭は $GIT_DOUBLE_LOG.main に保存する。ADVANCES を設定すると、main への push のたびに先頭を進めて拒否する。
_GIT_DOUBLE = """#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$GIT_DOUBLE_LOG"
main_file="$GIT_DOUBLE_LOG.main"
[ -f "$main_file" ] || echo "${GIT_DOUBLE_MAIN:-$GIT_DOUBLE_SHA}" > "$main_file"
case "${1:-}" in
  rev-parse)
    case "$2" in
      refs/heads/release/*) echo "${GIT_DOUBLE_RELEASE:-$GIT_DOUBLE_SHA}" ;;
      refs/remotes/origin/main) cat "$main_file" ;;
      *) echo "$GIT_DOUBLE_SHA" ;;
    esac ;;
  log) echo "chore(release): publish" ;;
  merge-base) [ "$3" = "$GIT_DOUBLE_SHA" ] || exit 1 ;;
  merge) [ -z "${GIT_DOUBLE_CONFLICT:-}" ] || exit 1 ;;
  push)
    [ -z "${GIT_DOUBLE_PUSH_ERROR:-}" ] || { echo "$GIT_DOUBLE_PUSH_ERROR" >&2; exit 1; }
    case "$*" in *:refs/heads/main*)
      if [ -n "${GIT_DOUBLE_ADVANCES:-}" ]; then
        printf '%040d\\n' "$(grep -c '^push' "$GIT_DOUBLE_LOG")" > "$main_file"
        echo "! [rejected] (fetch first)"
        exit 1
      fi ;;
    esac ;;
  ls-remote)
    rc="${GIT_DOUBLE_LS_REMOTE:-128}"
    [ "$rc" -ne 128 ] || echo "fatal: authentication failed" >&2
    exit "$rc" ;;
esac
exit 0
"""


def _env(extra: dict[str, str] | None = None) -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(extra or {})
    return env


def _script(path: Path, text: str) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    path.chmod(0o755)
    return path


def _double_env(tmp_path: Path, **extra: str) -> dict[str, str]:
    """git・pnpm・gh のテストダブルを PATH の先頭に配置した環境変数を返す。"""
    doubles = tmp_path / "doubles"
    _script(doubles / "git", _GIT_DOUBLE)
    _script(
        doubles / "pnpm",
        '#!/usr/bin/env bash\nprintf \'%s\\n\' "$*" >> "$PNPM_DOUBLE_LOG"\nexit "${PNPM_DOUBLE_CODE:-0}"\n',
    )
    _script(doubles / "gh", "#!/usr/bin/env bash\nexit 0\n")
    return _env(
        {
            "PATH": f"{doubles}{os.pathsep}{os.environ['PATH']}",
            "GIT_DOUBLE_LOG": str(tmp_path / "git.log"),
            "PNPM_DOUBLE_LOG": str(tmp_path / "pnpm.log"),
            "GIT_DOUBLE_SHA": _SHA,
            **extra,
        }
    )


def _git_calls(tmp_path: Path) -> list[str]:
    log = tmp_path / "git.log"
    return read_output(log).splitlines() if log.exists() else []


def _pushes(tmp_path: Path) -> list[str]:
    return [call for call in _git_calls(tmp_path) if call.startswith("push")]


def _land(tmp_path: Path, env: dict[str, str]) -> subprocess.CompletedProcess[str]:
    return run_attached(
        ["bash", str(_LAND), _SHA, "release/run-1-1"],
        cwd=tmp_path,
        env=env,
        text=True,
        capture_output=True,
    )


def _error_lines(result: subprocess.CompletedProcess[str]) -> list[str]:
    return [line for line in result.stderr.splitlines() if line.startswith("error:")]


# ---- release-land.sh ----


@allure.title("一時ブランチの削除に失敗すると、エラーの行を 1 つ表示し、git の出力も表示する")
def test_land_shows_branch_delete_failure_output(tmp_path: Path) -> None:
    """リリースのコミットが無く、一時ブランチを削除する push が失敗する場合の `release-land.sh` のテストです。終了コードが 1 になり、標準エラー出力に、`error:` の行 1 つと git の出力 `no delete` を表示することを確認します。"""
    with given_step("push が `no delete` を出力して失敗する git のテストダブルがある"):
        env = _double_env(tmp_path, GIT_DOUBLE_PUSH_ERROR="no delete")
    with when_step("起点の SHA と一時ブランチを渡して release-land.sh を実行する"):
        result = run_attached(
            ["bash", str(_LAND), _SHA, "release/run-1-1"],
            cwd=tmp_path,
            env=env,
            text=True,
            capture_output=True,
        )
    with then_step("終了コード 1 で、エラーの行 1 つと git の出力を表示する"):
        errors = [line for line in result.stderr.splitlines() if line.startswith("error:")]
        assert (result.returncode, errors, "no delete" in result.stderr) == (
            1,
            ["error: failed to delete the temporary branch (branch: release/run-1-1)"],
            True,
        )
    with then_step("push を、一時ブランチの削除の 1 回だけ実行する"):
        pushes = [call for call in _git_calls(tmp_path) if call.startswith("push")]
        assert pushes == ["push origin :refs/heads/release/run-1-1"]


@allure.title("リリースのコミットが無いと、main を変更せずに一時ブランチを削除する")
def test_land_without_release_commit_deletes_the_branch(tmp_path: Path) -> None:
    """一時ブランチの先頭が起点の SHA と同じ場合の `release-land.sh` のテストです。終了コード 0 で `skipped: no release commit` を表示し、push を一時ブランチの削除の 1 回だけ実行することを確認します。"""
    with given_step("一時ブランチの先頭が、起点と同じコミットになっている"):
        env = _double_env(tmp_path)
    with when_step("起点の SHA と一時ブランチを渡して release-land.sh を実行する"):
        result = _land(tmp_path, env)
    with then_step("終了コード 0 で、一時ブランチだけを削除する"):
        assert (result.returncode, result.stdout) == (0, "skipped: no release commit\n")
        assert _pushes(tmp_path) == ["push origin :refs/heads/release/run-1-1"]


@allure.title("main の変更とリリースのコミットがコンフリクトすると、一時ブランチを残して失敗する")
def test_land_conflict_keeps_the_branch(tmp_path: Path) -> None:
    """main が起点より進み、`git merge` が失敗する場合の `release-land.sh` のテストです。マージを取り消し、終了コード 1 でエラーの行を表示し、push を 1 回も実行しないことを確認します。"""
    with given_step("main が進んでいて、マージに失敗する git のテストダブルがある"):
        env = _double_env(
            tmp_path,
            GIT_DOUBLE_RELEASE=_RELEASE_SHA,
            GIT_DOUBLE_MAIN=_OTHER_SHA,
            GIT_DOUBLE_CONFLICT="1",
        )
    with when_step("起点の SHA と一時ブランチを渡して release-land.sh を実行する"):
        result = _land(tmp_path, env)
    with then_step("終了コード 1 で、マージを取り消し、push を実行しない"):
        assert (result.returncode, _error_lines(result)) == (
            1,
            ["error: failed to merge main into the release commit (branch: release/run-1-1)"],
        )
        assert "merge --abort" in _git_calls(tmp_path)
        assert _pushes(tmp_path) == []


@allure.title("push のたびに main が進むと、push を 5 回実行して中止する")
def test_land_gives_up_after_five_pushes(tmp_path: Path) -> None:
    """push のたびに main の先頭が変わり、push が拒否される場合の `release-land.sh` のテストです。push を 5 回実行し、終了コード 1 で中止のエラーの行を表示することを確認します。"""
    with given_step("push のたびに main の先頭を進めて拒否する git のテストダブルがある"):
        env = _double_env(tmp_path, GIT_DOUBLE_RELEASE=_RELEASE_SHA, GIT_DOUBLE_ADVANCES="1")
    with when_step("起点の SHA と一時ブランチを渡して release-land.sh を実行する"):
        result = _land(tmp_path, env)
    with then_step("終了コード 1 で、push を 5 回で中止する"):
        assert (result.returncode, _error_lines(result)) == (
            1,
            ["error: main kept advancing; gave up after 5 attempts (branch: release/run-1-1)"],
        )
        assert len(_pushes(tmp_path)) == 5


@allure.title(
    "preflight は、App のトークンと checkout の後、コンテナを起こす前に、release-check の action で動く"
)
def test_preflight_runs_release_check_action_before_the_container() -> None:
    """`release.yml` の `Run release preflight` の step のテストです。`release-check` の action を使い、App のトークンの生成と `Checkout` の後、`Start dev container` の前に置かれることを確認します。App のトークンを渡し、`preflight.log` に出力を残すことも確認します。"""
    with given_step("release.yml のワークフローのファイルがある"):
        pass
    with when_step("step の並びと preflight の step を読む"):
        names = [s.get("name") for s in _steps()]
        step = _step("Run release preflight")
    with then_step("順序と、action・入力・ログの置き場を確かめる"):
        assert names.index("Generate GitHub App token") < names.index("Run release preflight")
        assert names.index("Checkout") < names.index("Run release preflight")
        assert names.index("Run release preflight") < names.index("Start dev container")
        assert step["uses"] == "./packages/pecot-actions/release-check"
        assert step["with"]["token"] == "${{ steps.app-token.outputs.token }}"
        assert step["with"]["log-file"] == ".pecot/tmp/release/preflight.log"
        assert "continue-on-error" not in step


@allure.title("release の runCmd は、preflight を実行しない")
def test_run_cmd_has_no_preflight() -> None:
    """`Run release` の `runCmd` のテストです。preflight は action の step が行うので、`runCmd` に `preflight` が含まれないことを確認します。"""
    with given_step("release.yml のワークフローのファイルがある"):
        pass
    with when_step("runCmd を読む"):
        cmd = _run_cmd()
    with then_step("preflight と pecot の起動ファイルを呼ばないことを確かめる"):
        assert "preflight" not in cmd
        assert "bin/pecot" not in cmd


# ---- Check sha input ----


@allure.title("sha が {sha} だと、形式のエラーを表示して失敗する")
@pytest.mark.parametrize("sha", ["1234567", "main", "A" * 40])
def test_check_sha_input_rejects_incomplete_sha(tmp_path: Path, sha: str) -> None:
    """本番の `Check sha input` の step のテストです。短縮形の SHA・ブランチの名前・大文字の SHA を渡した場合に、終了コード 1 で、形式のエラーを表示することを確認します。"""
    step = _step("Check sha input")
    with given_step("Check sha input の step のスクリプトがある"):
        script = _script(tmp_path / "check-sha.sh", step["run"])
        messages = {k: v for k, v in step["env"].items() if k.startswith("MSG_")}
    with when_step("本番の設定で、完全な SHA でない値を渡す"):
        result = run_attached(
            ["bash", "-e", str(script)],
            env=_env({**messages, "DRY_RUN": "false", "INPUT_SHA": sha}),
            text=True,
            capture_output=True,
        )
    with then_step("終了コード 1 で、形式のエラーを表示する"):
        assert (result.returncode, result.stdout) == (
            1,
            f"::error::{step['env']['MSG_SHA_FORMAT']}\n",
        )


# ---- runCmd（git・pnpm・gh をテストダブルに替えて実行する） ----


def _prepare_run_cmd(tmp_path: Path) -> tuple[Path, Path]:
    """runCmd のスクリプトと、ログを保存するディレクトリを返す。"""
    work = tmp_path / "work"
    logs = work / ".pecot/tmp/release"
    logs.mkdir(parents=True)
    (work / "tools/ci/bin").mkdir(parents=True)
    for name in ("release-land.sh", "release-scenarios.sh"):
        shutil.copy2(_LAND.with_name(name), work / "tools/ci/bin" / name)
    cmd = _run_cmd()
    assert "cd /workspaces/base/pecot &&" in cmd
    script = _script(
        tmp_path / "run-cmd.sh", cmd.replace("cd /workspaces/base/pecot", f"cd '{work}'")
    )
    return script, logs


def _run_release(
    tmp_path: Path, script: Path, *, dry_run: bool = False, **double: str
) -> subprocess.CompletedProcess[str]:
    env = _double_env(
        tmp_path,
        DRY_RUN=str(dry_run).lower(),
        BOT_NAME="bot",
        BOT_EMAIL="bot@example.com",
        RUN_ID="1",
        RUN_ATTEMPT="1",
        **double,
    )
    return run_attached(
        ["bash", str(script)], cwd=tmp_path, env=env, text=True, capture_output=True
    )


@allure.title(
    "`git ls-remote` が終了コード 128 で失敗すると、land.log にエラーを記録し、同じ終了コードで終了する"
)
def test_run_cmd_ls_remote_failure_is_reported_in_land_log(tmp_path: Path) -> None:
    """`git ls-remote` が終了コード 128 で失敗する場合の `runCmd` のテストです。終了コードが 128 になり、`land.log` が `error: git ls-remote failed` の行で始まり、push を 1 回も実行しないことを確認します。"""
    with given_step("`ls-remote` が終了コード 128 で失敗する git のテストダブルがある"):
        script, logs = _prepare_run_cmd(tmp_path)
    with when_step("本番の設定で runCmd を実行する"):
        result = _run_release(tmp_path, script)
    with then_step("終了コード 128 で、land.log がエラーの行で始まる"):
        first = read_output(logs / "land.log").splitlines()[0]
        assert (result.returncode, first) == (
            128,
            "error: git ls-remote failed with exit code 128 (branch: release/run-1-1)",
        )
    with then_step("push を 1 回も実行しない"):
        assert _pushes(tmp_path) == []


@allure.title("nx release が push の後に失敗すると、main に反映してから、同じ終了コードで終了する")
def test_run_cmd_lands_when_nx_fails_after_push(tmp_path: Path) -> None:
    """`nx release` が終了コード 3 で失敗し、一時ブランチがリモートにある場合の `runCmd` のテストです。リリースのコミットを main に push し、`land.log` に `landed:` の行を記録してから、終了コード 3 で終了することを確認します。"""
    with given_step("一時ブランチを push した後に、終了コード 3 で失敗する nx release がある"):
        script, logs = _prepare_run_cmd(tmp_path)
    with when_step("本番の設定で runCmd を実行する"):
        result = _run_release(
            tmp_path,
            script,
            PNPM_DOUBLE_CODE="3",
            GIT_DOUBLE_LS_REMOTE="0",
            GIT_DOUBLE_RELEASE=_RELEASE_SHA,
        )
    with then_step("終了コード 3 で、main に反映している"):
        assert result.returncode == 3
        assert read_output(logs / "land.log") == f"landed: {_SHA} (fast-forward)\n"
        assert len(_pushes(tmp_path)) == 1


@allure.title("nx release が push の前に失敗すると、main を変更せずに、同じ終了コードで終了する")
def test_run_cmd_does_not_land_when_nx_fails_before_push(tmp_path: Path) -> None:
    """`nx release` が終了コード 3 で失敗し、一時ブランチがリモートに無い場合の `runCmd` のテストです。push を実行せず、`land.log` を作成せずに、終了コード 3 で終了することを確認します。"""
    with given_step("一時ブランチを push する前に、終了コード 3 で失敗する nx release がある"):
        script, logs = _prepare_run_cmd(tmp_path)
    with when_step("本番の設定で runCmd を実行する"):
        result = _run_release(tmp_path, script, PNPM_DOUBLE_CODE="3", GIT_DOUBLE_LS_REMOTE="2")
    with then_step("終了コード 3 で、main に反映していない"):
        assert result.returncode == 3
        assert not (logs / "land.log").exists()
        assert _pushes(tmp_path) == []


@allure.title("dry-run では、nx release を --dry-run で実行し、git を 1 回も実行しない")
def test_run_cmd_dry_run_does_not_touch_git(tmp_path: Path) -> None:
    """dry-run の `runCmd` のテストです。`nx release` に `--dry-run` を渡し、一時ブランチの作成と push を実行せずに、終了コード 0 で終了することを確認します。"""
    with given_step("成功する nx release がある"):
        script, _ = _prepare_run_cmd(tmp_path)
    with when_step("dry-run の設定で runCmd を実行する"):
        result = _run_release(tmp_path, script, dry_run=True)
    with then_step("終了コード 0 で、git を実行せず、nx release に --dry-run を渡している"):
        assert result.returncode == 0, result.stderr
        assert _git_calls(tmp_path) == []
        assert read_output(tmp_path / "pnpm.log") == "exec nx release --dry-run --verbose --yes\n"


# ---- Write job summary ----


def _summary(tmp_path: Path, logs: dict[str, str], **env: str) -> str:
    cwd = tmp_path / "summary-cwd"
    d = cwd / ".pecot/tmp/release"
    d.mkdir(parents=True, exist_ok=True)
    for name, text in logs.items():
        (d / f"{name}.log").write_text(text, encoding="utf-8")
    out = tmp_path / "step-summary.md"
    out.write_text("", encoding="utf-8")
    step = _step("Write job summary")
    base_env = {
        k: v for k, v in step["env"].items() if k.startswith("MSG_") and "${{" not in str(v)
    }
    base_env.update(
        DRY_RUN="false",
        SHA_INPUT_OUTCOME="success",
        SHA_VERIFY_OUTCOME="success",
        PREFLIGHT_OUTCOME="success",
        UP_OUTCOME="success",
        RUN_OUTCOME="success",
        GITHUB_STEP_SUMMARY=str(out),
    )
    base_env.update(env)
    result = run_attached(
        ["bash", "-e", "-c", step["run"]],
        cwd=cwd,
        env=_env(base_env),
        text=True,
        capture_output=True,
    )
    assert result.returncode == 0, result.stderr
    return read_output(out)


def _msg(name: str) -> str:
    return _step("Write job summary")["env"][name]


@allure.title("dry-run のとき、ジョブのサマリーの見出しは Release plan になる")
def test_summary_dry_run_heading(tmp_path: Path) -> None:
    """`Write job summary` の step を dry-run で実行した場合のテストです。サマリーが `## Release plan` で始まり、`preflight` と `nx` のログが `details` として含まれることを確認します。"""
    with given_step("preflight と nx のログがある"):
        pass
    with when_step("dry-run のログから要約を作る"):
        text = _summary(tmp_path, {"preflight": "ok\n", "nx": "plan\n"}, DRY_RUN="true")
    with then_step("plan の見出しと、ログごとの details があることを確かめる"):
        assert text.startswith("## Release plan\n")
        assert "<details><summary>preflight</summary>" in text
        assert "<details><summary>nx</summary>" in text


@allure.title("本番のとき、ジョブのサマリーは landed の行を表示し、git のエラーは除外する")
def test_summary_production_shows_landed_line_without_git_errors(tmp_path: Path) -> None:
    """`land.log` に git のエラーの行が含まれる状態で、本番の `Write job summary` を実行した場合のテストです。`landed:` と `error: push to main was rejected` は表示され、`failed to push some refs` は表示されないことを確認します。"""
    with given_step("git のエラーを含む land のログがある"):
        land = (
            "landed: abc123 (merged def456)\n"
            "  error: failed to push some refs to 'origin'\n"
            "error: push to main was rejected (branch: release/run-1-1)\n"
        )
    with when_step("git のエラーを含む land のログから要約を作る"):
        text = _summary(tmp_path, {"land": land, "nx": "x\n"})
    with then_step("landed の行と error の行だけが出て、git のエラーは出ないことを確かめる"):
        assert text.startswith("## Release\n")
        section = text.split("### land", 1)[1].split("```", 2)[1]
        assert "landed: abc123 (merged def456)" in section
        assert "error: push to main was rejected (branch: release/run-1-1)" in section
        assert "failed to push some refs" not in section
        assert "<summary>land</summary>" not in text


@allure.title("sha の確認が失敗したとき、サマリーは基盤の失敗として報告しない")
def test_summary_sha_failure_is_not_reported_as_infrastructure(tmp_path: Path) -> None:
    """`Verify sha` の結果が失敗の場合の `Write job summary` のテストです。sha の失敗のメッセージが含まれ、コンテナの起動の失敗のメッセージが含まれないことを確認します。"""
    with given_step("sha の確認が失敗し、後の step が飛ばされた結果がある"):
        pass
    with when_step("sha の確認が失敗した状態の要約を作る"):
        text = _summary(
            tmp_path, {}, SHA_VERIFY_OUTCOME="failure", UP_OUTCOME="skipped", RUN_OUTCOME="skipped"
        )
    with then_step("sha の失敗の文が出て、基盤の失敗の文は出ないことを確かめる"):
        assert _msg("MSG_SHA_FAILED") in text
        assert _msg("MSG_UP_FAILED") not in text


@allure.title("コンテナの起動の失敗と skip で、サマリーのメッセージを分ける")
def test_summary_container_failure_and_skipped_are_told_apart(tmp_path: Path) -> None:
    """コンテナの起動が失敗した場合と、skip された場合の `Write job summary` のテストです。失敗のときは起動の失敗のメッセージを、skip のときは未実行のメッセージを表示することを確認します。"""
    with given_step("コンテナの起動の失敗と skip の結果がある"):
        pass
    with when_step("コンテナの起動が失敗した状態と、skip された状態の要約を作る"):
        failed = _summary(tmp_path, {}, UP_OUTCOME="failure", RUN_OUTCOME="skipped")
        skipped = _summary(tmp_path / "b", {}, UP_OUTCOME="skipped", RUN_OUTCOME="skipped")
    with then_step("失敗と未実行で、別の文が出ることを確かめる"):
        assert _msg("MSG_UP_FAILED") in failed
        assert _msg("MSG_NOT_RUN") in skipped
        assert _msg("MSG_UP_FAILED") not in skipped


@allure.title("リリースの step が失敗したとき、サマリーは本番と dry-run でメッセージを分ける")
def test_summary_release_failure_messages(tmp_path: Path) -> None:
    """`Run release` の結果が失敗の場合の `Write job summary` のテストです。本番ではリリースの失敗のメッセージを、dry-run では計画の失敗のメッセージを表示することを確認します。"""
    with given_step("Write job summary の step があり、Run release が失敗した結果がある"):
        pass
    with when_step("本番と dry-run の失敗の要約を作る"):
        release = _summary(tmp_path, {}, RUN_OUTCOME="failure")
        plan = _summary(tmp_path / "b", {}, RUN_OUTCOME="failure", DRY_RUN="true")
    with then_step("release の失敗と plan の失敗の要約が、それぞれの文を出すことを確かめる"):
        assert _msg("MSG_RELEASE_FAILED") in release
        assert _msg("MSG_PLAN_FAILED") in plan


@allure.title("preflight が失敗したとき、サマリーは失敗を告げ、preflight のログを details に載せる")
def test_summary_preflight_failure(tmp_path: Path) -> None:
    """`Run release preflight` の step が失敗し、後の step が飛ばされた場合の `Write job summary` のテストです。メッセージが「進みませんでした」でなく失敗の文になり、`preflight` のログの warning が `preflight warnings` に載ることを確認します。"""
    with given_step("preflight が失敗し、後の step が飛ばされた結果と、preflight のログがある"):
        pass
    with when_step("preflight の失敗で、後の step が飛ばされた状態の要約を作る"):
        text = _summary(
            tmp_path,
            {"preflight": "warning: w\n  detail\nerror: x\n"},
            DRY_RUN="true",
            PREFLIGHT_OUTCOME="failure",
            UP_OUTCOME="skipped",
            RUN_OUTCOME="skipped",
        )
    with then_step("失敗の文と、preflight のログが出ることを確かめる"):
        assert _msg("MSG_PLAN_FAILED") in text
        assert _msg("MSG_NOT_RUN") not in text
        assert "### preflight warnings" in text
        assert "<details><summary>preflight</summary>" in text


@allure.title("dry-run のサマリーは、再実行の残ったシナリオを {param_id} で表示する")
@pytest.mark.parametrize(
    ("name", "content", "expected"),
    [
        (
            "p.json",
            '[{"feature": "a.feature", "line": 4, "name": "成功する", "reason": "変更"}]',
            "- `a.feature:4` 成功する (変更)\n",
        ),
        ("p.json", "[]", "なし\n"),
        (
            "p.error",
            "scenario-runs: invalid JSON\n2 行目\n",
            "再実行の残ったシナリオを求められませんでした。\n\nscenario-runs: invalid JSON\n",
        ),
    ],
    ids=["一覧", "「なし」", "エラーの 1 行"],
)
def test_summary_shows_remaining_scenarios(
    tmp_path: Path, name: str, content: str, expected: str
) -> None:
    """dry-run の `Write job summary` の、「再実行の残ったシナリオ」の節のテストです。残りがある・無い・求められなかった、の 3 つの結果を、一覧・「なし」・エラーの 1 行で表示することを確認します。"""
    with given_step("リリースの単位 p の、シナリオを選択した結果がある"):
        scenarios = tmp_path / "summary-cwd/.pecot/tmp/release/scenarios"
        scenarios.mkdir(parents=True)
        (scenarios / "units").write_text("p\n", encoding="utf-8")
        (scenarios / name).write_text(content, encoding="utf-8")
    with when_step("dry-run の要約を作る"):
        text = _summary(tmp_path, {}, DRY_RUN="true")
    with then_step("単位の見出しの下に、結果を表示する"):
        assert text.endswith(f"### 再実行の残ったシナリオ\n\n#### p\n\n{expected}")


@allure.title("ログが非常に大きくても、サマリーは 1 MiB 未満に収める")
def test_summary_stays_under_one_mebibyte(tmp_path: Path) -> None:
    """3 つのログがそれぞれ約 2 MB になる状態で `Write job summary` を実行した場合のテストです。サマリーの大きさが 1 MiB 未満であることを確認します。"""
    with given_step("約 2 MB の preflight・nx・land のログがある"):
        pass
    with when_step("大きなログから要約を作る"):
        big = "x" * 100 + "\n"
        logs = dict.fromkeys(("preflight", "nx", "land"), big * 20000)
        logs["preflight"] = ("warning: w\n  detail\n" * 40000) + logs["preflight"]
        text = _summary(tmp_path, logs)
    with then_step("要約が 1 MiB を超えないことを確かめる"):
        assert len(text.encode("utf-8")) < 1024 * 1024
