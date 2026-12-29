"""list-test-lanes.sh のユニットテスト。

nx のテストダブルを repo の node_modules/.bin に置く。nx のテストダブルの動きは次のとおり。
  - `graph --file=<path>`: テストスイート名の収集用に固定の project graph を書く。
  - `affected` / `run-many` の `--graph=<path>`: 固定の task graph を書く。
    `--base=<sha>` に env STUB_TASKS_BASE_<sha> があれば、そのファイルを書く（積モードで base ごとに変える）。
  - 全引数を 1 呼び出し 1 行で $STUB_NX_LOG へ追記する。
  - STUB_GRAPH_FAIL / STUB_TASKS_FAIL / STUB_TASKS_BROKEN で失敗や不正な JSON を起こす。
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path

import allure
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import read_output, run_attached  # noqa: E402
from lane_targets import excluded_lane_targets  # noqa: E402
from scenario import given_step, then_step, when_step  # noqa: E402

_NX_STUB = """#!/bin/bash
printf '%s\\n' "$*" >> "$STUB_NX_LOG"
printf 'ENV NO_COLOR=%s LEGACY=%s\\n' "${NO_COLOR-unset}" "${NX_LEGACY_AFFECTED-unset}" >> "$STUB_NX_LOG"
case "$1" in
    graph)
        [ -n "${STUB_GRAPH_FAIL:-}" ] && { echo "graph boom"; exit 1; }
        cp "$STUB_PROJECT_GRAPH" "${2#--file=}"
        ;;
    affected | run-many)
        [ -n "${STUB_TASKS_FAIL:-}" ] && { echo "tasks boom"; exit 1; }
        out=
        for a in "$@"; do case "$a" in --graph=*) out="${a#--graph=}" ;; esac; done
        src="$STUB_TASKS_GRAPH"
        for a in "$@"; do case "$a" in --base=*) v="STUB_TASKS_BASE_${a#--base=}"; [ -n "${!v:-}" ] && src="${!v}" ;; esac; done
        if [ -n "${STUB_TASKS_BROKEN:-}" ]; then echo '{"tasks":' > "$out"; else cp "$src" "$out"; fi
        ;;
esac
"""

_NOOP = {"executor": "nx:noop"}
_PROJECT_GRAPH = {
    "graph": {
        "nodes": {
            "p": {
                "data": {
                    "targets": {
                        "test": {},
                        "test-skills": {},
                        "install": {},
                        "build-cli": {},
                    }
                }
            },
            "q": {"data": {"targets": {"test": _NOOP, "test-hooks": {}, "build": {}}}},
        }
    }
}


def _task(project: str, target: str) -> dict:
    return {"id": f"{project}:{target}", "target": {"project": project, "target": target}}


def _tasks_graph(*ids: str) -> dict:
    return {"tasks": {"tasks": {i: _task(*i.split(":")) for i in ids}}}


class _Env:
    def __init__(self, repo: Path, tmp: Path, script: Path, git, rev) -> None:
        self.repo, self.tmp, self.script = repo, tmp, script
        self.log = tmp / "nx.log"
        self.log.write_text("")
        self.project_graph = tmp / "project-graph.json"
        self.project_graph.write_text(json.dumps(_PROJECT_GRAPH))
        self.tasks_graph = tmp / "tasks-graph.json"
        self.head = rev(repo, "HEAD")
        self.base_graphs: dict[str, str] = {}
        self.git, self.rev = git, rev

    def new_commit(self, name: str) -> str:
        (self.repo / name).write_text(name)
        self.git(self.repo, "add", name)
        self.git(self.repo, "commit", "-q", "-m", f"chore: {name}")
        return self.rev(self.repo, "HEAD")

    def set_tasks(self, *ids: str) -> None:
        self.tasks_graph.write_text(json.dumps(_tasks_graph(*ids)))

    def set_tasks_for_base(self, base: str, *ids: str) -> None:
        f = self.tmp / f"tasks-{base}.json"
        f.write_text(json.dumps(_tasks_graph(*ids)))
        self.base_graphs[f"STUB_TASKS_BASE_{base}"] = str(f)

    def run(
        self,
        base: str | None = None,
        opts: list[str] | None = None,
        head: str | None = None,
        **env: str,
    ) -> subprocess.CompletedProcess:
        full = {
            **os.environ,
            **self.base_graphs,
            "STUB_NX_LOG": str(self.log),
            "STUB_PROJECT_GRAPH": str(self.project_graph),
            "STUB_TASKS_GRAPH": str(self.tasks_graph),
            **env,
        }
        return run_attached(
            [str(self.script), *(opts or []), base or self.head, head or self.head],
            cwd=self.repo,
            env=full,
            capture_output=True,
            text=True,
        )

    def calls(self) -> list[str]:
        return [x for x in read_output(self.log).splitlines() if not x.startswith("ENV ")]


@pytest.fixture
def env(git_repo: Callable[..., Path], git, git_rev_parse, tmp_path: Path, ci_dir: Path) -> _Env:
    repo = git_repo("repo", initial_branch="main")
    (repo / "node_modules" / ".bin").mkdir(parents=True)
    stub = repo / "node_modules" / ".bin" / "nx"
    stub.write_text(_NX_STUB)
    stub.chmod(0o755)
    (repo / "README.md").write_text("x\n")
    git(repo, "add", "README.md")
    git(repo, "commit", "-q", "-m", "chore: init")
    return _Env(repo, tmp_path, ci_dir / "bin" / "list-test-lanes.sh", git, git_rev_parse)


def _parse(stdout: str, lint: str = "run") -> tuple[list[dict], str]:
    lines = stdout.splitlines()
    assert len(lines) == 6
    assert lines[0].startswith("lanes=") and lines[1].startswith("count=")
    assert lines[2].startswith("skipped=")
    assert lines[3].startswith("shard_lanes=") and lines[4].startswith("shard_count=")
    assert lines[5] == f"lint={lint}"
    return json.loads(lines[0][len("lanes=") :]), lines[1][len("count=") :]


def _job(lane: str, scenarios: list[str] | None = None) -> dict[str, str]:
    """分けないテストスイートの job。name は lane と同じで、shard は空になる。scenarios は、全件なら空文字になる。"""
    picked = "" if scenarios is None else json.dumps(scenarios, ensure_ascii=False)
    return {
        "lane": lane,
        "slug": lane.replace(":", "-"),
        "name": lane,
        "shard": "",
        "scenarios": picked,
    }


def _shard_lanes(stdout: str) -> tuple[list[dict], str]:
    lines = stdout.splitlines()
    return json.loads(lines[3][len("shard_lanes=") :]), lines[4][len("shard_count=") :]


def _skipped(stdout: str) -> list[str]:
    (line,) = [x for x in stdout.splitlines() if x.startswith("skipped=")]
    return json.loads(line[len("skipped=") :])


@allure.title("affected のモードでは、タスクのうちテストスイートのものだけを残して出力する")
def test_affected_mode_keeps_only_lane_tasks(env: _Env) -> None:
    """`list-test-lanes.sh` を `nx` のテストダブルで動かし、タスクの一覧から `test-` のテストスイートだけを残すことのテストです。`install` や `build` のタスクを除外し、`p:test` と `q:test-hooks` の 2 件を `lanes` と `count` に出力することを確認します。"""
    with given_step("nx のタスクに、テストスイートとテストスイート以外が混ざっている"):
        env.set_tasks("q:test-hooks", "p:install", "p:test", "p:build-cli", "q:build")
    with when_step("テストスイートの一覧を作る"):
        r = env.run()
    with then_step("テストスイートのタスクだけを、lanes と count に出力する"):
        assert r.returncode == 0, r.stderr
        lanes, count = _parse(r.stdout)
        assert lanes == [_job("p:test"), _job("q:test-hooks")]
        assert count == "2"


@allure.title("affected のモードでは、base・head・テストスイート名を nx affected に渡す")
def test_affected_mode_passes_base_head_and_lane_names(env: _Env) -> None:
    """`nx` のテストダブルの呼び出しの記録のテストです。`affected` を 1 回だけ呼び、`-t` にテストスイート名（`test` や `install` などは除く）、`--base`・`--head` に sha を渡すことを確認します。`run-many` を呼ばないことも確認します。"""
    with given_step("nx のタスクに p:test-skills がある"):
        env.set_tasks("p:test-skills")
    with when_step("テストスイートの一覧を作る"):
        returncode = env.run().returncode
    with then_step("nx affected に、base・head・テストスイート名を 1 回だけ渡す"):
        assert returncode == 0
        affected = [c for c in env.calls() if c.startswith("affected ")]
        assert len(affected) == 1
        assert (
            f"-t test,test-hooks,test-skills --base={env.head} --head={env.head} --graph="
            in affected[0]
        )
        assert not any(c.startswith("run-many") for c in env.calls())
        # 依存の target は -t に入らない。
        assert "install" not in affected[0] and "build" not in affected[0]
        log = read_output(env.log)
        assert "NO_COLOR=1 LEGACY=unset" in log


@allure.title(
    "--skip-target に指定した target のテストスイートを lanes から外し、外した名前を標準エラーに出す"
)
def test_skip_target_drops_lanes_of_that_target(env: _Env) -> None:
    """`--skip-target` を指定して `list-test-lanes.sh` を動かすテストです。指定した target のテストスイートが `lanes` と `count` に含まれず、外したテストスイートの名前が標準エラーに出力されることを確認します。"""
    with given_step("nx のタスクに、p:test と q:test-hooks がある"):
        env.set_tasks("p:test", "q:test-hooks")
    with when_step("test-hooks を --skip-target に指定して、テストスイートの一覧を作る"):
        r = env.run(opts=["--skip-target=test-hooks"])
    with then_step("lanes に p:test だけが残り、q:test-hooks を外したことを標準エラーに出す"):
        assert r.returncode == 0, r.stderr
        lanes, count = _parse(r.stdout)
        assert lanes == [_job("p:test")]
        assert count == "1"
        assert "--skip-target で外したテストスイート: q:test-hooks" in r.stderr


@allure.title("{target} のターゲットは、テストスイートの名前と lanes に含めない")
@pytest.mark.parametrize("target", sorted(excluded_lane_targets()))
def test_excluded_targets_are_not_lanes(env: _Env, target: str) -> None:
    """`nx-lanes.sh` の `NX_LANE_EXCLUDED_TARGETS` にある名前の target を持つ project graph のテストです。`nx affected` の `-t` と、出力の `lanes` のどちらにも、その target が含まれないことを確認します。"""
    with given_step(f"project graph の p と q が {target} のターゲットを持つ"):
        graph = json.loads(json.dumps(_PROJECT_GRAPH))
        for node in graph["graph"]["nodes"].values():
            node["data"]["targets"][target] = {
                "executor": "nx:run-commands",
                "cache": False,
            }
        env.project_graph.write_text(json.dumps(graph))
        env.set_tasks("p:test", f"p:{target}", f"q:{target}")
    with when_step("テストスイートの一覧を作る"):
        r = env.run()
    with then_step(f"-t と lanes に {target} が無い"):
        assert r.returncode == 0, r.stderr
        (affected,) = [c for c in env.calls() if c.startswith("affected ")]
        assert "-t test,test-hooks,test-skills --base=" in affected
        lanes, count = _parse(r.stdout)
        assert lanes == [_job("p:test")]
        assert count == "1"


@allure.title("NO_PREV が true だと、affected ではなく run-many を使う")
def test_no_prev_uses_run_many(env: _Env) -> None:
    """`NO_PREV=true` を指定して実行するテストです。`affected` を呼ばず、`run-many -t` にテストスイート名を渡して、`count` が 2 になることを確認します。"""
    with given_step("nx のタスクに p:test-skills と q:test-hooks がある"):
        env.set_tasks("p:test-skills", "q:test-hooks")
    with when_step("NO_PREV を true にして、テストスイートの一覧を作る"):
        r = env.run(NO_PREV="true")
    with then_step("run-many を使い、affected を使わない"):
        assert r.returncode == 0, r.stderr
        assert any(
            c.startswith("run-many -t test,test-hooks,test-skills --graph=") for c in env.calls()
        )
        assert not any(c.startswith("affected") for c in env.calls())
        assert _parse(r.stdout)[1] == "2"


@allure.title("base のコミットが存在しないと、affected ではなく run-many を使う")
def test_missing_base_uses_run_many(env: _Env) -> None:
    """base に、リポジトリに存在しない sha（`0` を 40 個並べたもの）を渡す場合のテストです。`affected` を呼ばず、`run-many` を呼ぶことを確認します。"""
    with given_step("nx のタスクに p:test-skills があり、base の sha がリポジトリに存在しない"):
        env.set_tasks("p:test-skills")
    with when_step("存在しない base を渡して、テストスイートの一覧を作る"):
        r = env.run(base="0" * 40)
    with then_step("run-many を使い、affected を使わない"):
        assert r.returncode == 0, r.stderr
        assert any(c.startswith("run-many ") for c in env.calls())
        assert not any(c.startswith("affected") for c in env.calls())


@allure.title("異なるテストスイートの slug が衝突すると、ERROR を出力して失敗で終わる")
def test_slug_collision_fails_closed(env: _Env) -> None:
    """`a:test-b-test-c` と `a-test-b:test-c` のように、slug が同じになるテストスイートがある場合のテストです。終了コードが 0 以外で、`ERROR` と衝突した slug を標準エラーに出力し、標準出力には何も出力しないことを確認します。"""
    with given_step("slug が同じになる 2 つのテストスイートがある"):
        graph = {
            "graph": {
                "nodes": {
                    "a": {"data": {"targets": {"test-b-test-c": {}}}},
                    "a-test-b": {"data": {"targets": {"test-c": {}}}},
                }
            }
        }
        env.project_graph.write_text(json.dumps(graph))
        env.set_tasks("a:test-b-test-c", "a-test-b:test-c")
    with when_step("テストスイートの一覧を作る"):
        r = env.run()
    with then_step("終了コードが 0 以外で、標準エラーに ERROR と衝突した slug を出力する"):
        assert r.returncode != 0
        assert "ERROR" in r.stderr
        assert "a-test-b-test-c" in r.stderr
        assert r.stdout == ""


def _report_lanes(tmp: Path, *entries: dict) -> str:
    path = tmp / "report-lanes.json"
    path.write_text(json.dumps(list(entries)), encoding="utf-8")
    return str(path)


@allure.title(
    "shards が 3 のテストスイートは、3 つの job に分け、分けたテストスイートを shard_lanes に出力する"
)
def test_sharded_lane_becomes_one_job_per_shard(env: _Env) -> None:
    """`report-lanes.json` の `shards` が 3 のテストスイートを含む場合のテストです。`lanes` にそのテストスイートの job が 3 つ並び、`name`・`shard`・`slug` に何番目かが入ることを確認します。分けないテストスイートは 1 つの job のままで、`shard_lanes` には分けたテストスイートだけが出力されることも確認します。"""
    with given_step(
        "nx のタスクに p:test と q:test-hooks があり、p:test の shards が 3 になっている"
    ):
        env.set_tasks("p:test", "q:test-hooks")
        report_lanes = _report_lanes(
            env.tmp,
            {"project": "p", "target": "test", "results": "a", "shards": 3},
            {"project": "q", "target": "test-hooks", "results": "b"},
        )
    with when_step("テストスイートの一覧を作る"):
        r = env.run(PECOT_REPORT_LANES_FILE=report_lanes)
    with then_step(
        "p:test の job が 3 つと q:test-hooks の job が 1 つ並び、shard_lanes に p:test だけを出力する"
    ):
        assert r.returncode == 0, r.stderr
        lanes, count = _parse(r.stdout)
        assert lanes == [
            {
                "lane": "p:test",
                "slug": f"p-test-{i}of3",
                "name": f"p:test ({i}/3)",
                "shard": f"{i}/3",
                "scenarios": "",
            }
            for i in (1, 2, 3)
        ] + [_job("q:test-hooks")]
        assert count == "4"
        assert _shard_lanes(r.stdout) == ([{"lane": "p:test", "slug": "p-test", "shards": 3}], "1")


@allure.title(
    "shards を持つテストスイートに変更が届いていないと、job と shard_lanes のどちらにも出力しない"
)
def test_sharded_lane_without_tasks_is_not_listed(env: _Env) -> None:
    """`report-lanes.json` の `shards` を持つテストスイートが、nx のタスクに存在しない場合のテストです。`lanes` と `shard_lanes` のどちらにも、そのテストスイートが出力されないことを確認します。"""
    with given_step("nx のタスクは q:test-hooks だけで、shards を持つ p:test は無い"):
        env.set_tasks("q:test-hooks")
        report_lanes = _report_lanes(
            env.tmp, {"project": "p", "target": "test", "results": "a", "shards": 3}
        )
    with when_step("テストスイートの一覧を作る"):
        r = env.run(PECOT_REPORT_LANES_FILE=report_lanes)
    with then_step("lanes は q:test-hooks の 1 つで、shard_lanes は空になる"):
        assert r.returncode == 0, r.stderr
        assert _parse(r.stdout) == ([_job("q:test-hooks")], "1")
        assert _shard_lanes(r.stdout) == ([], "0")


@allure.title("テストスイートのタスクが存在しないと、空の lanes と count の 0 を出力する")
def test_zero_lanes(env: _Env) -> None:
    """タスクが、テストスイート以外（`install` と `build-cli`）だけの場合のテストです。標準出力の `lanes` と `shard_lanes` が空で、`count` と `shard_count` が 0 の 6 行になることを確認します。"""
    with given_step("nx のタスクは、テストスイート以外の install と build-cli だけになる"):
        env.set_tasks("p:install", "p:build-cli")
    with when_step("テストスイートの一覧を作る"):
        r = env.run()
    with then_step("lanes が空で count が 0 の 6 行を出力する"):
        assert r.returncode == 0, r.stderr
        assert r.stdout == (
            "lanes=[]\ncount=0\nskipped=[]\nshard_lanes=[]\nshard_count=0\nlint=run\n"
        )


@allure.title("{mode}のモードでは、省いたテストスイートが無いので skipped に空の配列を出力する")
@pytest.mark.parametrize(
    ("mode", "extra"),
    [("通常", {}), ("全テストスイート", {"NO_PREV": "true"})],
    ids=["affected", "all"],
)
def test_skipped_is_empty_outside_stack_mode(env: _Env, mode: str, extra: dict[str, str]) -> None:
    """積でないモード（`nx affected` と `nx run-many`）で、テストスイートが 2 件ある場合のテストです。`lanes` に 2 件を出力し、`skipped` には空の配列を出力することを確認します。"""
    with given_step(f"{mode}のモードで、nx のタスクにテストスイートが 2 件ある"):
        env.set_tasks("p:test", "q:test-hooks")
    with when_step(f"{mode}のモードで、テストスイートの一覧を作る"):
        r = env.run(**extra)
    with then_step("lanes に 2 件を出力し、skipped は空の配列になる"):
        assert r.returncode == 0, r.stderr
        assert _parse(r.stdout)[1] == "2"
        assert _skipped(r.stdout) == []


@allure.title("project graph の取得に失敗すると、ERROR を出力して失敗で終わる")
def test_graph_failure_fails_closed(env: _Env) -> None:
    """`nx graph` のテストダブルが失敗する場合のテストです。終了コードが 0 以外で、標準エラーに `ERROR` を出力し、標準出力には何も出力しないことを確認します。"""
    with given_step("nx graph が失敗する nx のテストダブルがある"):
        failing = {"STUB_GRAPH_FAIL": "1"}
    with when_step("テストスイートの一覧を作る"):
        r = env.run(**failing)
    with then_step("終了コードが 0 以外で、標準エラーに ERROR を出力し、標準出力は空になる"):
        assert r.returncode != 0
        assert "ERROR" in r.stderr
        assert r.stdout == ""


@allure.title("task graph の取得に失敗すると、ERROR を出力して失敗で終わる")
def test_task_graph_failure_fails_closed(env: _Env) -> None:
    """`nx affected` のテストダブルが失敗する場合のテストです。終了コードが 0 以外で、標準エラーに `ERROR` を出力し、標準出力には何も出力しないことを確認します。"""
    with given_step("nx affected が失敗する nx のテストダブルがある"):
        failing = {"STUB_TASKS_FAIL": "1"}
    with when_step("テストスイートの一覧を作る"):
        r = env.run(**failing)
    with then_step("終了コードが 0 以外で、標準エラーに ERROR を出力し、標準出力は空になる"):
        assert r.returncode != 0
        assert "ERROR" in r.stderr
        assert r.stdout == ""


@allure.title("task graph が不正な JSON だと、ERROR を出力して失敗で終わる")
def test_broken_task_graph_fails_closed(env: _Env) -> None:
    """`nx` のテストダブルが、JSON として不正な task graph を書き出す場合のテストです。終了コードが 0 以外で、標準エラーに `ERROR` を出力し、標準出力には何も出力しないことを確認します。"""
    with given_step("JSON として不正な task graph を書き出す nx のテストダブルがある"):
        broken = {"STUB_TASKS_BROKEN": "1"}
    with when_step("テストスイートの一覧を作る"):
        r = env.run(**broken)
    with then_step("終了コードが 0 以外で、標準エラーに ERROR を出力し、標準出力は空になる"):
        assert r.returncode != 0
        assert "ERROR" in r.stderr
        assert r.stdout == ""


@allure.title("一時ディレクトリは、実行後に削除する")
def test_temp_dir_is_removed(env: _Env) -> None:
    """`list-test-lanes.sh` を正常に実行したあとのテストです。`.pecot/tmp` に、`list-test-lanes.` で始まるディレクトリが残っていないことを確認します。"""
    with given_step("nx のタスクに p:test-skills がある"):
        env.set_tasks("p:test-skills")
    with when_step("テストスイートの一覧を作る"):
        returncode = env.run().returncode
    with then_step("正常に終了し、一時ディレクトリが残らない"):
        assert returncode == 0
        tmp = env.repo / ".pecot" / "tmp"
        assert not list(tmp.glob("list-test-lanes.*"))


def _stack_opts(pr_main: str, queue_base: str) -> list[str]:
    return [f"--pr-main={pr_main}", f"--queue-base={queue_base}"]


def _affected(env: _Env) -> list[str]:
    return [c for c in env.calls() if c.startswith("affected ")]


@allure.title(
    "積モードで PR の main と queue の base が同じだと、nx を 1 回だけ呼び、テストスイートは 0 件で lint を飛ばす"
)
def test_stack_same_main_calls_nx_once_and_skips_lint(env: _Env) -> None:
    """`--pr-main` と `--queue-base` が同じ sha の場合の、積モードのテストです。`affected` を 1 回だけ呼び、`lint=skip` と `count=0` を出力し、PR の変更のテストスイートと「積: なし」を標準エラーに出力することを確認します。"""
    with given_step("積の base が PR と同じ main で、PR の変更のテストスイートが 2 件ある"):
        m0 = env.head
        head = env.new_commit("a")
        env.set_tasks("p:test", "q:test-hooks")
    with when_step("積のモードで、テストスイートの一覧を作る"):
        r = env.run(base=m0, opts=_stack_opts(m0, m0), head=head)
    with then_step("lanes が空で、nx を 1 回だけ呼び、lint を飛ばす"):
        assert r.returncode == 0, r.stderr
        lanes, count = _parse(r.stdout, lint="skip")
        assert [x["lane"] for x in lanes] == []
        assert count == "0"
        calls = _affected(env)
        assert len(calls) == 1
        assert f"--base={m0} --head={head}" in calls[0]
        assert "PR の変更のテストスイート: p:test,q:test-hooks" in r.stderr
        assert "main の変更のテストスイート: なし" in r.stderr
        assert "積: なし" in r.stderr
        assert _skipped(r.stdout) == ["p:test", "q:test-hooks"]


def _stack_run(env: _Env, m0: str, qbase: str, head: str, **extra: str):
    return env.run(base=qbase, opts=_stack_opts(m0, qbase), head=head, **extra)


@allure.title(
    "積モードで PR の変更と main の変更に共通するテストスイートがあると、そのテストスイートだけを出力する"
)
def test_stack_overlap_remains(env: _Env) -> None:
    """PR の main と queue の base が異なり、PR の変更のテストスイートと main の変更のテストスイートに共通するものがある場合の、積モードのテストです。共通する `q:test-hooks` だけを `lanes` に出力し、`lint=run` になり、`affected` を 2 回呼ぶことを確認します。"""
    with given_step("PR の変更と main の変更に、共通するテストスイートが 1 件ある"):
        m0 = env.head
        qbase = env.new_commit("m")
        head = env.new_commit("a")
        env.set_tasks_for_base(qbase, "p:test", "q:test-hooks")
        env.set_tasks_for_base(m0, "q:test-hooks", "p:test-skills")
    with when_step("積のモードで、テストスイートの一覧を作る"):
        r = _stack_run(env, m0, qbase, head)
    with then_step("共通するテストスイートだけを出力し、nx を 2 回呼ぶ"):
        assert r.returncode == 0, r.stderr
        lanes, count = _parse(r.stdout, lint="run")
        assert lanes == [_job("q:test-hooks")]
        assert count == "1"
        calls = _affected(env)
        assert len(calls) == 2
        assert f"--base={qbase} --head={head}" in calls[0]
        assert f"--base={m0} --head={qbase}" in calls[1]
        assert "積: q:test-hooks" in r.stderr
        assert _skipped(r.stdout) == ["p:test"]


@allure.title(
    "積モードでは、PR の変更のテストスイートのうち積から外れたものを、名前の順で skipped に出力する"
)
def test_stack_skipped_lists_pr_lanes_outside_product_sorted(env: _Env) -> None:
    """積モードで、PR の変更のテストスイートが 3 件あり、main の変更と共通するものが 1 件だけの場合のテストです。積に入らなかった 2 件を、名前の順に並べて `skipped` に出力することを確認します。"""
    with given_step(
        "PR の変更のテストスイートが 3 件あり、main の変更と共通するのは 1 件だけになる"
    ):
        m0 = env.head
        qbase = env.new_commit("m")
        head = env.new_commit("a")
        env.set_tasks_for_base(qbase, "q:test-hooks", "p:test-skills", "p:test")
        env.set_tasks_for_base(m0, "p:test-skills")
    with when_step("積のモードで、テストスイートの一覧を作る"):
        r = _stack_run(env, m0, qbase, head)
    with then_step("積から外れた 2 件を、名前順で skipped へ出力する"):
        assert r.returncode == 0, r.stderr
        lanes, _ = _parse(r.stdout, lint="run")
        assert [x["lane"] for x in lanes] == ["p:test-skills"]
        assert _skipped(r.stdout) == ["p:test", "q:test-hooks"]


@allure.title("積モードで共通するテストスイートが存在しないと、lanes を空にして lint は実行する")
def test_stack_no_overlap(env: _Env) -> None:
    """PR の変更と main の変更に、共通するテストスイートが存在しない場合の、積モードのテストです。`lanes` が空で `count` が 0、`lint=run` になり、標準エラーに「積: なし」を出力することを確認します。"""
    with given_step("PR の変更と main の変更に、共通するテストスイートが無い"):
        m0 = env.head
        qbase = env.new_commit("m")
        head = env.new_commit("a")
        env.set_tasks_for_base(qbase, "p:test")
        env.set_tasks_for_base(m0, "q:test-hooks")
    with when_step("積のモードで、テストスイートの一覧を作る"):
        r = _stack_run(env, m0, qbase, head)
    with then_step("lanes が空で、標準エラーに「積: なし」を出力する"):
        assert r.returncode == 0, r.stderr
        assert _parse(r.stdout, lint="run") == ([], "0")
        assert "積: なし" in r.stderr
        assert _skipped(r.stdout) == ["p:test"]


@allure.title("積モードでは、NO_PREV が true でも run-many を使わない")
def test_stack_ignores_no_prev(env: _Env) -> None:
    """積モードで `NO_PREV=true` を指定して実行するテストです。`run-many` を呼ばず、共通する `q:test-hooks` を 1 件出力することを確認します。"""
    with given_step("PR の変更と main の変更に、共通するテストスイートが 1 件ある"):
        m0 = env.head
        qbase = env.new_commit("m")
        head = env.new_commit("a")
        env.set_tasks_for_base(qbase, "q:test-hooks")
        env.set_tasks_for_base(m0, "q:test-hooks")
    with when_step("NO_PREV を true にして、積のモードでテストスイートの一覧を作る"):
        r = _stack_run(env, m0, qbase, head, NO_PREV="true")
    with then_step("run-many を使わず、共通するテストスイートを 1 件出力する"):
        assert r.returncode == 0, r.stderr
        assert _parse(r.stdout, lint="run")[1] == "1"
        assert not any(c.startswith("run-many") for c in env.calls())


@allure.title("{opt} だけを渡すと、使い方を出力して終了コード 2 で終わる")
@pytest.mark.parametrize("opt", ["--pr-main", "--queue-base"])
def test_stack_single_option_is_usage_error(env: _Env, opt: str) -> None:
    """`--pr-main` と `--queue-base` のどちらか一方だけを渡す場合のテストです。終了コード 2 で終わり、標準エラーに使い方を出力し、`nx` を呼び出さないことを確認します。"""
    with given_step(f"積の指定のうち {opt} だけがある"):
        opts = [f"{opt}={env.head}"]
    with when_step("その指定を渡して、テストスイートの一覧を作る"):
        r = env.run(opts=opts)
    with then_step("終了コード 2 で、標準エラーに使い方を出力し、nx を呼び出さない"):
        assert r.returncode == 2
        assert "使い方" in r.stderr
        assert r.stdout == ""
        assert env.calls() == []


@allure.title("{bad} の sha を読めないと、警告を出力して通常のモードで実行する")
@pytest.mark.parametrize("bad", ["pr_main", "queue_base"])
def test_stack_unreadable_sha_falls_back_to_normal(env: _Env, bad: str) -> None:
    """`--pr-main` か `--queue-base` の sha が、リポジトリに存在しない場合のテストです。終了コード 0 で終わり、標準エラーに `WARN` を出力し、通常のモードとして `affected` を 1 回呼んで `count` が 1 になることを確認します。"""
    with given_step(f"積の指定のうち {bad} の sha が、リポジトリに存在しない"):
        env.set_tasks("p:test-skills")
        good = env.head
        pr_main = "0" * 40 if bad == "pr_main" else good
        queue_base = "0" * 40 if bad == "queue_base" else good
    with when_step("その指定を渡して、テストスイートの一覧を作る"):
        r = env.run(opts=_stack_opts(pr_main, queue_base))
    with then_step("標準エラーに WARN を出力し、通常のモードで nx affected を 1 回呼ぶ"):
        assert r.returncode == 0, r.stderr
        assert "WARN" in r.stderr
        assert _parse(r.stdout, lint="run")[1] == "1"
        assert _skipped(r.stdout) == []
        assert len(_affected(env)) == 1
        assert f"--base={good} --head={good}" in _affected(env)[0]


_FEATURES = "plugins/w/features"
_OUTSIDE_LANE = "w:test-features-github"


def _feature(rule: str, step: str, level: str = "@system-integration") -> str:
    return (
        "Feature: 試しの機能\n\n"
        f"  Rule: {rule}\n\n"
        f"    {level}\n"
        "    Scenario: 例\n"
        "      Given 前提がある\n"
        f"      Then {step}\n"
    )


def _commit_feature(env: _Env, name: str, text: str) -> str:
    path = env.repo / _FEATURES / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    env.git(env.repo, "add", str(path.relative_to(env.repo)))
    env.git(env.repo, "commit", "-q", "-m", f"chore: {name}")
    return env.rev(env.repo, "HEAD")


@pytest.fixture
def outside(env: _Env) -> _Env:
    """テスト環境につなぐ target を持つ project `w` と、`.feature` を 2 つ持つリポ。nx は、どのテストスイートも選ばない。"""
    graph = json.loads(json.dumps(_PROJECT_GRAPH))
    graph["graph"]["nodes"]["w"] = {"data": {"targets": {"test-features-github": {}}}}
    env.project_graph.write_text(json.dumps(graph))
    command = f"node libs/scenario-runs/bin/system-pickles.mjs hash {_FEATURES}"
    project = {
        "name": "w",
        "targets": {"test-features-github": {"inputs": [{"runtime": command}]}},
    }
    (env.repo / "plugins" / "w").mkdir(parents=True)
    (env.repo / "plugins" / "w" / "project.json").write_text(json.dumps(project))
    env.git(env.repo, "add", "plugins/w/project.json")
    _commit_feature(env, "a.feature", _feature("a の Rule", "a の結果が出る"))
    env.head = _commit_feature(env, "b.feature", _feature("b の Rule", "b の結果が出る"))
    env.set_tasks()
    return env


@allure.title(
    "テスト環境につなぐ target の Scenario の step を変更すると、nx が選ばなくても、その Scenario だけを実行するテストスイートを出力する"
)
def test_changed_scenario_adds_outside_lane(outside: _Env) -> None:
    """`.feature` を `nx` の入力にしないテストスイートのテストです。実行する Scenario の step を変更した場合に、`nx affected` が選ばなくても、変更した Scenario だけを `scenarios` に持つ job を出力することを確認します。"""
    with given_step("base の後に、実行する Scenario の step を変更している"):
        base = outside.head
        head = _commit_feature(outside, "a.feature", _feature("a の Rule", "a の別の結果が出る"))
    with when_step("テストスイートの一覧を作る"):
        r = outside.run(base=base, head=head)
    with then_step("変更した Scenario だけを実行するテストスイートを出力する"):
        assert r.returncode == 0, r.stderr
        assert _parse(r.stdout)[0] == [_job(_OUTSIDE_LANE, [f"{_FEATURES}/a.feature#例"])]


@allure.title("{case}だけを変更すると、テスト環境につなぐテストスイートを出力しない")
@pytest.mark.parametrize(
    ("case", "text"),
    [
        ("Rule: の文", _feature("a の新しい Rule", "a の結果が出る")),
        (
            "実行しない Scenario",
            _feature("a の Rule", "a の結果が出る") + "\n"
            "    @system @eval\n    Scenario: 採点する例\n      Given 前提がある\n",
        ),
    ],
)
def test_unexecuted_change_does_not_add_outside_lane(outside: _Env, case: str, text: str) -> None:
    """実行する Scenario が変わらない `.feature` の変更のテストです。`Rule:` の文や `@eval` の Scenario だけを変更した場合に、`lanes` が空になることを確認します。"""
    with given_step(f"base の後に、{case}だけを変更している"):
        base = outside.head
        head = _commit_feature(outside, "a.feature", text)
    with when_step("テストスイートの一覧を作る"):
        r = outside.run(base=base, head=head)
    with then_step("lanes が空になる"):
        assert r.returncode == 0, r.stderr
        assert _parse(r.stdout) == ([], "0")


@allure.title(
    "@github だけを実行する target は、{level} の Scenario の step を変更すると、テストスイートを {count} 件出力する"
)
@pytest.mark.parametrize(
    ("level", "count"), [("@system-integration @github", "1"), ("@system-integration", "0")]
)
def test_tagged_outside_lane_follows_only_its_scenarios(
    outside: _Env, level: str, count: str
) -> None:
    """runtime の入力に `@github` を指定した target のテストです。`@github` のある Scenario を変更した場合だけ、変更した Scenario を実行する job を出力することを確認します。"""
    with given_step(f"target が @github の Scenario だけを実行し、{level} の Scenario がある"):
        project = outside.repo / "plugins" / "w" / "project.json"
        project.write_text(project.read_text().replace(_FEATURES, f"{_FEATURES} @github"))
        outside.git(outside.repo, "add", "plugins/w/project.json")
        base = _commit_feature(outside, "a.feature", _feature("a の Rule", "結果が出る", level))
    with given_step("base の後に、その Scenario の step を変更している"):
        head = _commit_feature(outside, "a.feature", _feature("a の Rule", "別の結果が出る", level))
    with when_step("テストスイートの一覧を作る"):
        r = outside.run(base=base, head=head)
    with then_step(f"テスト環境につなぐテストスイートが {count} 件になる"):
        assert r.returncode == 0, r.stderr
        lanes = [_job(_OUTSIDE_LANE, [f"{_FEATURES}/a.feature#例"])] if count == "1" else []
        assert _parse(r.stdout) == (lanes, count)


@allure.title(
    "積モードで PR と main が {main_file} の Scenario を変更すると、テスト環境につなぐテストスイートは {count} 件になる"
)
@pytest.mark.parametrize(("main_file", "count"), [("a.feature", "1"), ("b.feature", "0")])
def test_stack_outside_lane_needs_a_feature_changed_on_both_sides(
    outside: _Env, main_file: str, count: str
) -> None:
    """PR が `a.feature` の Scenario を変更した場合の、積モードのテストです。main も同じ `.feature` の Scenario を変更したときだけ `lanes` に出力し、別の `.feature` のときは `skipped` に出力することを確認します。"""
    with given_step(
        f"main が {main_file} の Scenario を変更し、PR が a.feature の Scenario を変更している"
    ):
        m0 = outside.head
        letter = main_file[0]
        qbase = _commit_feature(
            outside, main_file, _feature(f"{letter} の Rule", "main の結果が出る")
        )
        head = _commit_feature(outside, "a.feature", _feature("a の Rule", "PR の結果が出る"))
    with when_step("積のモードで、テストスイートの一覧を作る"):
        r = _stack_run(outside, m0, qbase, head)
    with then_step(f"テスト環境につなぐテストスイートが {count} 件になる"):
        assert r.returncode == 0, r.stderr
        lanes, got = _parse(r.stdout)
        assert got == count
        both = [_job(_OUTSIDE_LANE, [f"{_FEATURES}/a.feature#例"])]
        assert lanes == (both if count == "1" else [])
        assert _skipped(r.stdout) == ([] if count == "1" else [_OUTSIDE_LANE])


@allure.title(
    "積モードで nx が main の変更でテストスイートを選ぶと、PR が .feature を 1 つ変更しただけでも出力する"
)
def test_stack_outside_lane_remains_when_nx_selects_main_side(outside: _Env) -> None:
    """main の変更が step 定義などに届き、PR が `.feature` の Scenario だけを変更した場合の、積モードのテストです。テスト環境につなぐテストスイートを `lanes` に出力することを確認します。"""
    with given_step(
        "nx が main の変更でテストスイートを選び、PR が a.feature の Scenario を変更している"
    ):
        m0 = outside.head
        qbase = outside.new_commit("m")
        head = _commit_feature(outside, "a.feature", _feature("a の Rule", "PR の結果が出る"))
        outside.set_tasks_for_base(m0, _OUTSIDE_LANE)
    with when_step("積のモードで、テストスイートの一覧を作る"):
        r = _stack_run(outside, m0, qbase, head)
    with then_step("PR が変更した Scenario だけを実行するテストスイートを出力する"):
        assert r.returncode == 0, r.stderr
        assert _parse(r.stdout)[0] == [_job(_OUTSIDE_LANE, [f"{_FEATURES}/a.feature#例"])]


@allure.title(
    "積モードで nx が PR の変更でテストスイートを選び、main が Scenario を変更すると、main が変更した Scenario だけを実行する"
)
def test_stack_outside_lane_runs_main_scenarios_when_nx_selects_pr_side(outside: _Env) -> None:
    """PR の変更が step 定義などに届き、main が `.feature` の Scenario だけを変更した場合の、積モードのテストです。main が変更した Scenario だけを `scenarios` に持つ job を出力することを確認します。"""
    with given_step(
        "main が b.feature の Scenario を変更し、nx が PR の変更でテストスイートを選んでいる"
    ):
        m0 = outside.head
        qbase = _commit_feature(outside, "b.feature", _feature("b の Rule", "main の結果が出る"))
        head = outside.new_commit("p")
        outside.set_tasks_for_base(qbase, _OUTSIDE_LANE)
    with when_step("積のモードで、テストスイートの一覧を作る"):
        r = _stack_run(outside, m0, qbase, head)
    with then_step("main が変更した Scenario だけを実行するテストスイートを出力する"):
        assert r.returncode == 0, r.stderr
        assert _parse(r.stdout)[0] == [_job(_OUTSIDE_LANE, [f"{_FEATURES}/b.feature#例"])]
