"""dev_sources.py（開発版のテストレポートの材料）の確かめ。

GitHub の API・artifact の取り出し・list-test-lanes.sh は、関数を差し替えてテスト用の応答を返す。
"""

from __future__ import annotations

import json
import re
import sys
from collections.abc import Mapping
from pathlib import Path
from typing import Any

import allure
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src/test_report"))

import dev_sources  # noqa: E402
from attach import run_attached  # noqa: E402
from dev_sources import DevSourcesError, GitHub, Latest, Overlay  # noqa: E402
from scenario import given_step, then_step, when_step  # noqa: E402

_SCRIPT = Path(__file__).resolve().parents[1] / "src/test_report/dev_sources.py"
_REPO = "o/r"
C0, C1, C2, C3, C4 = ("0" * 39 + str(i) for i in range(5))
P = "f" * 40
_LANES = [
    {"project": "a", "target": "test-hooks", "results": "a/test-results/test-hooks/allure-results"},
    {"project": "b", "target": "test-hooks", "results": "b/test-results/test-hooks/allure-results"},
    {"project": ".gh", "target": "test", "results": ".gh/test-results/test/allure-results"},
    {"project": "x", "target": "test-bash", "excluded": "bash の *.test.sh"},
]
A, B, G = "a:test-hooks", "b:test-hooks", ".gh:test"
_ALL = sorted([A, B, G])


def _art(lane: str) -> str:
    return f"allure-results-{dev_sources.slug_of(lane)}"


def _dev_run(run_id: int, sha: str, **over: object) -> dict[str, object]:
    run: dict[str, object] = {
        "id": run_id,
        "path": ".github/workflows/test-report.yml",
        "event": "push",
        "conclusion": "success",
        "head_sha": sha,
        "head_repository": {"full_name": _REPO},
    }
    return {**run, **over}


def _ci_run(run_id: int, sha: str, event: str, **over: object) -> dict[str, object]:
    run: dict[str, object] = {
        "id": run_id,
        "path": ".github/workflows/ci.yml",
        "event": event,
        "head_sha": sha,
        "head_branch": "feat/x" if event == "pull_request" else "gh-readonly-queue/main/pr-7",
        "head_repository": {"full_name": _REPO},
    }
    return {**run, **over}


class FakeGitHub:
    """GitHub の REST と gh run download のテストダブル。呼ばれたパスを calls に残す。"""

    def __init__(self) -> None:
        self.dev_runs: dict[str, list[dict[str, object]]] = {}
        self.queue_runs: dict[str, list[dict[str, object]]] = {}
        self.main_runs: dict[str, list[dict[str, object]]] = {}
        self.runs: dict[int, dict[str, object]] = {}
        self.ci_result: dict[int, str] = {}
        self.artifacts: dict[int, dict[str, bool]] = {}
        self.files: dict[tuple[int, str], dict[str, str]] = {}
        self.pulls: dict[int, dict[str, object]] = {}
        self.calls: list[str] = []
        self.downloads: list[tuple[int, str]] = []

    def api(self, path: str, params: Mapping[str, str]) -> object:
        self.calls.append(path + "?" + "&".join(f"{k}={v}" for k, v in sorted(params.items())))
        prefix = f"repos/{_REPO}/"
        rest = path.removeprefix(prefix)
        if rest == "actions/workflows/test-report.yml/runs":
            assert params["status"] == "success"
            return {"workflow_runs": self.dev_runs.get(params["head_sha"], [])}
        if rest == "actions/runs":
            assert params["event"] in ("merge_group", "push") and "status" not in params
            if params["event"] == "push":
                return {"workflow_runs": self.main_runs.get(params["head_sha"], [])}
            return {"workflow_runs": self.queue_runs.get(params["head_sha"], [])}
        parts = rest.split("/")
        if parts[:2] == ["actions", "runs"] and len(parts) == 4 and parts[3] == "jobs":
            conclusion = self.ci_result.get(int(parts[2]), "success")
            return {
                "jobs": [
                    {"name": "lanes", "conclusion": "success"},
                    {"name": "ci-result", "conclusion": conclusion},
                ]
            }
        if parts[:2] == ["actions", "runs"] and len(parts) == 4 and parts[3] == "artifacts":
            names = self.artifacts.get(int(parts[2]), {})
            return {"artifacts": [{"name": n, "expired": e} for n, e in names.items()]}
        if parts[:2] == ["actions", "runs"] and len(parts) == 3:
            return self.runs[int(parts[2])]
        if parts[0] == "pulls":
            return self.pulls[int(parts[1])]
        raise AssertionError(f"想定していない API: {path}")

    def download(self, run_id: int, artifact: str, dest: Path) -> None:
        self.downloads.append((run_id, artifact))
        for name, text in self.files[(run_id, artifact)].items():
            (dest / name).parent.mkdir(parents=True, exist_ok=True)
            (dest / name).write_text(text, encoding="utf-8")

    def add_artifacts(self, run_id: int, *names: str, expired: bool = False) -> None:
        self.artifacts.setdefault(run_id, {}).update(dict.fromkeys(names, expired))

    def add_prev(
        self, run_id: int, sha: str, lanes: dict[str, tuple[str, int]], *, event: str = "push"
    ) -> None:
        """lane-latest と index を持つ、前の開発版の run を置く。"""
        self.dev_runs.setdefault(sha, []).append(_dev_run(run_id, sha, event=event))
        self.add_artifacts(run_id, "lane-latest", "lane-latest-index")
        index = {
            "commit": sha,
            "lanes": {k: {"commit": c, "run_id": r} for k, (c, r) in lanes.items()},
        }
        self.files[(run_id, "lane-latest-index")] = {"lane-latest-index.json": json.dumps(index)}

    def add_main(
        self,
        run_id: int,
        sha: str,
        lanes: list[str],
        *,
        results: list[str] | None = None,
        **over: object,
    ) -> None:
        """lanes を実行し、results のテストスイートの結果を残した、main のシステム統合テストの run を置く。"""
        run = _ci_run(run_id, sha, "push", path=".github/workflows/system-integration.yml")
        run |= {"status": "completed", "conclusion": "success", **over}
        self.main_runs.setdefault(sha, []).append(run)
        names = lanes if results is None else results
        self.add_artifacts(run_id, "lane-sources", *(_art(lane) for lane in names))
        text = json.dumps({"commit": sha, "lanes": lanes})
        self.files[(run_id, "lane-sources")] = {"lane-sources.json": text}

    def add_queue(
        self,
        run_id: int,
        sha: str,
        merge_group: list[str],
        pull_request: list[str] | None = None,
        *,
        results: list[str] | None = None,
        pr_run: int | None = None,
    ) -> None:
        """lane-sources と、results のテストスイートの結果を持つマージキューの run を置く。"""
        self.queue_runs.setdefault(sha, []).append(_ci_run(run_id, sha, "merge_group"))
        lanes = merge_group if results is None else results
        self.add_artifacts(run_id, "lane-sources", *(_art(lane) for lane in lanes))
        sources = {
            "commit": sha,
            "pr": 7 if pr_run else None,
            "pr_head": P if pr_run else None,
            "pr_run": pr_run,
            "merge_group": merge_group,
            "pull_request": pull_request or [],
        }
        self.files[(run_id, "lane-sources")] = {"lane-sources.json": json.dumps(sources)}

    def add_pr_run(self, run_id: int, lanes: list[str], **over: object) -> None:
        self.runs[run_id] = {**_ci_run(run_id, P, "pull_request"), **over}
        self.add_artifacts(run_id, *(_art(lane) for lane in lanes))
        self.pulls[7] = {
            "number": 7,
            "base": {"repo": {"full_name": _REPO}},
            "head": {"sha": P, "ref": "feat/x", "repo": {"full_name": _REPO}},
        }


def _resolve(
    fake: FakeGitHub,
    tmp_path: Path,
    commits: list[str],
    *,
    changed: Mapping[str, list[str]] | None = None,
    not_ancestor: set[str] | None = None,
    max_commits: int = 50,
    current_run: int | None = None,
    lanes: list[dict[str, str]] | None = None,
    suite_levels: Mapping[str, set[str]] | None = None,
) -> tuple[dict[str, Any], list[str], list[str]]:
    """resolve を動かし、出力の JSON・ログ・list-test-lanes.sh を呼んだコミットを返す。"""
    logs: list[str] = []
    listed: list[str] = []

    def list_lanes(commit: str) -> list[str]:
        listed.append(commit)
        return list((changed or {}).get(commit, []))

    gh = GitHub(_REPO, fake.api, fake.download, tmp_path)
    report = dev_sources.resolve(
        commits[0],
        commits,
        _LANES if lanes is None else lanes,
        gh,
        list_lanes=list_lanes,
        is_ancestor=lambda a, b: a not in (not_ancestor or set()),
        max_commits=max_commits,
        current_run=current_run,
        suite_levels=suite_levels,
        log=logs.append,
    )
    return report.to_json(), logs, listed


def _latest(lane: str, commit: str, run_id: int, from_run: int, artifact: str) -> dict[str, object]:
    return Latest(lane, commit, run_id, from_run, artifact).to_json()


def _carried(lane: str, prev: int, commit: str = C4, run_id: int = 1) -> dict[str, object]:
    return _latest(lane, commit, run_id, prev, "lane-latest")


def _matrix(lanes: list[str], head: str = C0) -> list[dict[str, str]]:
    jobs = {job["lane"]: job for job in dev_sources.report_matrix(_LANES)}
    return [{**jobs[lane], "commit": head} for lane in lanes]


# ---------------------------------------------------------------- resolve


@allure.title("テストレベルの範囲を読むときに、scenario-runs の system-pickles.mjs を実行する")
def test_read_suite_levels_runs_an_existing_command(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """テストスイートごとの、テストレベルの範囲を読む場合のテストです。実行するファイルが存在し、出力した範囲を返すことを確認します。"""
    with given_step("コマンドの実行を記録し、決まった出力を返すテストダブルがある"):
        calls: list[list[str]] = []

        def _fake_run(argv: list[str], cwd: Path) -> str:
            calls.append(argv)
            return json.dumps({A: ["exclude-system-integration"]})

        monkeypatch.setattr(dev_sources, "_run", _fake_run)
    with when_step("テストレベルの範囲を読む"):
        levels = dev_sources.read_suite_levels(tmp_path, _LANES)
    with then_step("存在する system-pickles.mjs を実行し、出力した範囲を返す"):
        script = Path(calls[0][1])
        assert script.name == "system-pickles.mjs"
        assert script.is_file()
        assert levels == {A: {"exclude-system-integration"}}


@allure.title(
    "マージキューの結果で変更の届いたテストスイートを替え、ほかのテストスイートは前の開発版の run から持ち越す"
)
def test_resolve_takes_queue_results_and_carries_the_rest(tmp_path: Path) -> None:
    """マージキューを通ったコミットの後に開発版の run が動く場合のテストです。キューの run が実行したテストスイートはその結果を使い、ほかのテストスイートは前の run の index の値のまま持ち越すことを確認します。"""
    with given_step("マージキューの run と前の開発版の run がある"):
        fake = FakeGitHub()
        fake.add_queue(100, C0, [A])
        fake.add_prev(90, C1, dict.fromkeys(_ALL, (C4, 1)))
    with when_step("材料を決める"):
        out, logs, listed = _resolve(fake, tmp_path, [C0, C1, C2])
    with then_step(
        "main で実行するテストスイートは無く、キューの結果と持ち越しの結果が最新の結果になる"
    ):
        assert out == {
            "sources": {
                "side": "dev",
                "runs": [],
                "missing": [],
                "latest": [
                    _carried(G, 90),
                    _latest(A, C0, 100, 100, _art(A)),
                    _carried(B, 90),
                ],
            },
            "matrix": [],
        }
        assert listed == []
        assert logs == [
            f"{C0[:7]}: マージキューの run 100 から: {A}",
            f"{C1[:7]}: 前の開発版の run 90 から持ち越す: 2 本",
        ]


@allure.title(
    "マージキューが省いたテストスイートは、lane-sources が指す PR の run の結果を、キューのコミットの結果として使う"
)
def test_resolve_takes_pull_request_lanes_from_the_pr_run(tmp_path: Path) -> None:
    """積のモードでマージキューが省いたテストスイートの場合のテストです。確かめに合う PR の run の artifact を取り出し元にし、テストスイートのコミットはキューのコミットになることを確認します。"""
    with given_step("マージキューが省いたテストスイートを指す lane-sources と、PR の run がある"):
        fake = FakeGitHub()
        fake.add_queue(100, C0, [A], [B], pr_run=200)
        fake.add_pr_run(200, [B])
        fake.add_prev(90, C1, dict.fromkeys(_ALL, (C4, 1)))
    with when_step("材料を決める"):
        out, logs, _ = _resolve(fake, tmp_path, [C0, C1])
    with then_step("PR の run の結果が、キューのコミットの結果として最新の結果になる"):
        assert out["sources"]["latest"] == [
            _carried(G, 90),
            _latest(A, C0, 100, 100, _art(A)),
            _latest(B, C0, 200, 200, _art(B)),
        ]
        assert out["sources"]["runs"] == []
        assert f"PR #7 の run 200 から: {B}" in logs[0]


def _pr_defects() -> list[tuple[str, dict[str, object], dict[str, object]]]:
    fork = {"full_name": "fork/r"}
    return [
        ("path", {"path": ".github/workflows/other.yml"}, {}),
        ("event", {"event": "push"}, {}),
        ("head_repository", {"head_repository": fork}, {}),
        ("head_sha", {"head_sha": C3}, {}),
        ("pr-head-sha", {}, {"head": {"sha": C3, "ref": "feat/x", "repo": {"full_name": _REPO}}}),
        ("pr-head-ref", {}, {"head": {"sha": P, "ref": "other", "repo": {"full_name": _REPO}}}),
        ("pr-head-repo", {}, {"head": {"sha": P, "ref": "feat/x", "repo": fork}}),
        ("pr-base-repo", {}, {"base": {"repo": fork}}),
    ]


@allure.title("PR の run が確かめ（{param_id}）に外れると、その結果を使わず main で実行する")
@pytest.mark.parametrize(
    ("run_over", "pull_over"),
    [(r, p) for _, r, p in _pr_defects()],
    ids=[name for name, _, _ in _pr_defects()],
)
def test_resolve_runs_pull_request_lanes_on_main_when_the_pr_run_is_off(
    tmp_path: Path, run_over: dict[str, object], pull_over: dict[str, object]
) -> None:
    """lane-sources が指す PR の run か PR が、出どころの確かめに合わない場合のテストです。PR の run の結果を拾わず、省かれたテストスイートを main で実行することを確認します。"""
    with given_step("確かめに外れる PR の run がある"):
        fake = FakeGitHub()
        fake.add_queue(100, C0, [A], [B], pr_run=200)
        fake.add_pr_run(200, [B], **run_over)
        fake.pulls[7] = {**fake.pulls[7], **pull_over}
        fake.add_prev(90, C1, dict.fromkeys(_ALL, (C4, 1)))
    with when_step("材料を決める"):
        out, _, _ = _resolve(fake, tmp_path, [C0, C1])
    with then_step("PR の run の結果を使わず、省かれたテストスイートを main で実行する"):
        assert out["sources"]["runs"] == [{"commit": C0, "lanes": [B]}]
        assert out["matrix"] == _matrix([B])
        assert [e["lane"] for e in out["sources"]["latest"]] == [G, A]


@allure.title(
    "マージキューを通らないコミットでは、list-test-lanes.sh で出した変更の届いたテストスイートを main で実行する"
)
def test_resolve_runs_lanes_of_commits_outside_the_queue_on_main(tmp_path: Path) -> None:
    """リリースの land のように、マージキューの run の無いコミットの場合のテストです。`list-test-lanes.sh` のテストスイートのうち、レポートのテストスイートだけを main で実行し、ほかは持ち越すことを確認します。"""
    with given_step("マージキューの run が無いコミットと、前の開発版の run がある"):
        fake = FakeGitHub()
        fake.add_prev(90, C1, dict.fromkeys(_ALL, (C4, 1)))
    with when_step("材料を決める"):
        out, logs, listed = _resolve(
            fake, tmp_path, [C0, C1], changed={C0: [A, "x:test-bash", "y:lint"]}
        )
    with then_step("レポートのテストスイートのうち、届いたテストスイートだけを main で実行する"):
        assert listed == [C0]
        assert out["sources"]["runs"] == [{"commit": C0, "lanes": [A]}]
        assert out["matrix"] == _matrix([A])
        assert out["sources"]["latest"] == [_carried(G, 90), _carried(B, 90)]
        assert logs[0] == (
            f"{C0[:7]}: マージキューの run が無い。list-test-lanes.sh で届いたテストスイートを main で実行する: {A}"
        )


@allure.title(
    "マージキューの run に {param_id} とき、list-test-lanes.sh で届いたテストスイートを main で実行する"
)
@pytest.mark.parametrize(
    ("over", "ci_result", "artifacts"),
    [
        ({"path": ".github/workflows/other.yml"}, "success", True),
        ({"head_repository": {"full_name": "fork/r"}}, "success", True),
        ({"head_sha": C3}, "success", True),
        ({}, "failure", True),
        ({}, "success", False),
    ],
    ids=["path が違う", "リポが違う", "head が違う", "ci-result が落ちた", "lane-sources が無い"],
)
def test_resolve_falls_back_to_list_test_lanes_when_the_queue_run_is_off(
    tmp_path: Path, over: dict[str, object], ci_result: str, artifacts: bool
) -> None:
    """マージキューの run が確かめに外れるか、`lane-sources` を持たない場合のテストです。キューの結果を使わず、`list-test-lanes.sh` で出したテストスイートを main で実行することを確認します。"""
    with given_step("確かめに外れるマージキューの run と、前の開発版の run がある"):
        fake = FakeGitHub()
        fake.add_queue(100, C0, [A, B])
        fake.queue_runs[C0][0].update(over)
        fake.ci_result[100] = ci_result
        if not artifacts:
            del fake.artifacts[100]["lane-sources"]
        fake.add_prev(90, C1, dict.fromkeys(_ALL, (C4, 1)))
    with when_step("材料を決める"):
        out, _, listed = _resolve(fake, tmp_path, [C0, C1], changed={C0: [A]})
    with then_step("キューの結果を使わず、届いたテストスイートを main で実行する"):
        assert listed == [C0]
        assert out["sources"]["runs"] == [{"commit": C0, "lanes": [A]}]
        assert (100, _art(A)) not in fake.downloads
        assert [e["lane"] for e in out["sources"]["latest"]] == [G, B]


@allure.title(
    "一番新しい変更の結果が無いテストスイートは、それより古いコミットの結果を使わず main で実行する"
)
def test_resolve_does_not_fall_back_to_older_results(tmp_path: Path) -> None:
    """新しいコミットのキューの run が、変更の届いたテストスイートの artifact を持たない場合のテストです。古いコミットのキューの run と前の開発版の run に結果があっても、そのテストスイートを main で実行することを確認します。"""
    with given_step("結果を持たない新しいキューの run と、結果を持つ古いキューの run がある"):
        fake = FakeGitHub()
        fake.add_queue(101, C0, [A], results=[])
        fake.add_queue(100, C1, [A, B])
        fake.add_prev(90, C2, dict.fromkeys(_ALL, (C4, 1)))
    with when_step("材料を決める"):
        out, logs, _ = _resolve(fake, tmp_path, [C0, C1, C2])
    with then_step("古い結果を使わずに main で実行し、ほかのテストスイートは新しい順に決まる"):
        assert out["sources"]["runs"] == [{"commit": C0, "lanes": [A]}]
        assert out["sources"]["latest"] == [
            _carried(G, 90),
            _latest(B, C1, 100, 100, _art(B)),
        ]
        assert "結果の artifact が無いので main で実行する: " + A in logs[0]


@allure.title("期限の切れた artifact は、無いものとして main で実行する")
def test_resolve_treats_expired_artifacts_as_missing(tmp_path: Path) -> None:
    """マージキューの run の結果の artifact が、期限切れになっている場合のテストです。その結果を拾わず、そのテストスイートを main で実行することを確認します。"""
    with given_step("期限切れの artifact を持つキューの run と、前の開発版の run がある"):
        fake = FakeGitHub()
        fake.add_queue(100, C0, [A])
        fake.add_artifacts(100, _art(A), expired=True)
        fake.add_prev(90, C1, dict.fromkeys(_ALL, (C4, 1)))
    with when_step("材料を決める"):
        out, _, _ = _resolve(fake, tmp_path, [C0, C1])
    with then_step("期限切れのテストスイートを main で実行する"):
        assert out["sources"]["runs"] == [{"commit": C0, "lanes": [A]}]


@allure.title("前の開発版の run が無いと、決まらなかったテストスイートを main で実行する")
def test_resolve_runs_undecided_lanes_on_main_without_a_previous_run(tmp_path: Path) -> None:
    """最初のコミットまで遡っても、前の開発版の run が無い場合のテストです。キューの結果で決まったテストスイートのほかは、すべて main で実行することを確認します。"""
    with given_step("前の開発版の run が無い履歴と、一部のテストスイートのキューの run がある"):
        fake = FakeGitHub()
        fake.add_queue(100, C1, [A])
    with when_step("材料を決める"):
        out, logs, _ = _resolve(fake, tmp_path, [C0, C1])
    with then_step("キューの結果で決まったテストスイートのほかを main で実行する"):
        assert out["sources"]["latest"] == [_latest(A, C1, 100, 100, _art(A))]
        assert out["sources"]["runs"] == [{"commit": C0, "lanes": [G, B]}]
        assert out["matrix"] == _matrix([G, B])
        assert (
            logs[-1] == f"前の開発版の run が 50 コミット以内に無いので、main で実行する: {G}, {B}"
        )


@allure.title("前の開発版の run が遡る上限の {param_id} にあるとき、持ち越すかを決める")
@pytest.mark.parametrize(
    ("position", "carried"), [(2, True), (3, False)], ids=["上限ちょうど", "上限の外"]
)
def test_resolve_stops_at_max_commits(tmp_path: Path, position: int, carried: bool) -> None:
    """`--max-commits` を 2 にして、前の開発版の run を上限の位置と、その外に置く場合のテストです。上限ちょうどなら持ち越し、外なら遡りを止めて、決まらなかったテストスイートを main で実行することを確認します。"""
    with given_step("前の開発版の run が、遡る上限の内か外の位置にある"):
        commits = [C0, C1, C2, C3]
        fake = FakeGitHub()
        fake.add_prev(90, commits[position], dict.fromkeys(_ALL, (C4, 1)))
    with when_step("上限を 2 にして材料を決める"):
        out, _, listed = _resolve(fake, tmp_path, commits, max_commits=2)
    with then_step(
        "上限までのコミットだけを調べ、位置に応じて持ち越すか main で実行するかが決まる"
    ):
        assert listed == [C0, C1]
        assert not any(C3 in call for call in fake.calls)
        if carried:
            assert out["sources"]["runs"] == []
            assert [e["lane"] for e in out["sources"]["latest"]] == _ALL
        else:
            assert out["sources"]["runs"] == [{"commit": C0, "lanes": _ALL}]
            assert out["sources"]["latest"] == []


def _dev_defects() -> list[tuple[str, dict[str, object]]]:
    return [
        ("path", {"path": ".github/workflows/pages-build.yml"}),
        ("event", {"event": "pull_request"}),
        ("conclusion", {"conclusion": "failure"}),
        ("head_repository", {"head_repository": {"full_name": "fork/r"}}),
        ("head_sha", {"head_sha": C2}),
    ]


@allure.title("前の開発版の run が確かめ（{param_id}）に外れると、持ち越さない")
@pytest.mark.parametrize("over", [o for _, o in _dev_defects()], ids=[n for n, _ in _dev_defects()])
def test_resolve_skips_previous_runs_off_the_checks(
    tmp_path: Path, over: dict[str, object]
) -> None:
    """前の開発版の run の path・event・conclusion・リポジトリ・head が合わない場合のテストです。その run から持ち越さず、全部のテストスイートを main で実行することを確認します。"""
    with given_step("確かめに外れる前の開発版の run がある"):
        fake = FakeGitHub()
        fake.add_prev(90, C1, dict.fromkeys(_ALL, (C4, 1)))
        fake.dev_runs[C1][0].update(over)
    with when_step("材料を決める"):
        out, _, _ = _resolve(fake, tmp_path, [C0, C1])
    with then_step("持ち越さずに、全部のテストスイートを main で実行する"):
        assert out["sources"]["latest"] == []
        assert out["sources"]["runs"] == [{"commit": C0, "lanes": _ALL}]


@allure.title("前の開発版の run が {param_id} とき、持ち越さない")
@pytest.mark.parametrize(
    "defect",
    ["not-ancestor", "no-lane-latest", "index-commit", "index-shape", "current-run"],
    ids=[
        "祖先でない",
        "lane-latest が無い",
        "index の commit が違う",
        "index の形が違う",
        "この run",
    ],
)
def test_resolve_skips_previous_runs_without_a_usable_index(tmp_path: Path, defect: str) -> None:
    """前の開発版の run が祖先でないか、`lane-latest` と index が使えないか、この run そのものの場合のテストです。その run から持ち越さないことを確認します。"""
    with given_step("使えない前の開発版の run がある"):
        fake = FakeGitHub()
        fake.add_prev(90, C1, dict.fromkeys(_ALL, (C4, 1)))
        index = fake.files[(90, "lane-latest-index")]
        if defect == "no-lane-latest":
            del fake.artifacts[90]["lane-latest"]
        elif defect == "index-commit":
            index["lane-latest-index.json"] = json.dumps({"commit": C2, "lanes": {}})
        elif defect == "index-shape":
            index["lane-latest-index.json"] = json.dumps(
                {"commit": C1, "lanes": {A: {"commit": "x"}}}
            )
    with when_step("材料を決める"):
        out, logs, _ = _resolve(
            fake,
            tmp_path,
            [C0, C1],
            not_ancestor={C1} if defect == "not-ancestor" else None,
            current_run=90 if defect == "current-run" else None,
        )
    with then_step("持ち越さずに、全部のテストスイートを main で実行する"):
        assert out["sources"]["latest"] == []
        assert out["sources"]["runs"] == [{"commit": C0, "lanes": _ALL}]
        if defect != "current-run":
            assert any("前の開発版の run として使わない" in line for line in logs)


@allure.title(
    "前の結果に無いテストスイートは main で実行し、レポートのテストスイートから外れたテストスイートは捨てる"
)
def test_resolve_runs_added_lanes_and_drops_removed_lanes(tmp_path: Path) -> None:
    """前の開発版の run の index と、今の `report-lanes.json` のテストスイートが違う場合のテストです。足したテストスイートを main で実行し、外れたテストスイートを材料に入れないことを確認します。"""
    with given_step(
        "足したテストスイートと外れたテストスイートを持つ index の、前の開発版の run がある"
    ):
        fake = FakeGitHub()
        fake.add_prev(90, C1, {A: (C4, 1), G: (C3, 2), "old:test-hooks": (C4, 1)})
    with when_step("材料を決める"):
        out, logs, _ = _resolve(fake, tmp_path, [C0, C1])
    with then_step("足したテストスイートを main で実行し、外れたテストスイートは材料に入らない"):
        assert out["sources"]["runs"] == [{"commit": C0, "lanes": [B]}]
        assert out["sources"]["latest"] == [_carried(G, 90, C3, 2), _carried(A, 90)]
        assert logs[-1].endswith(f"前の結果に無いので main で実行する: {B}")


S = "s:test-features-github"
_SANDBOX_LANES = [
    *_LANES,
    {
        "project": "s",
        "target": "test-features-github",
        "results": "s/test-results/test-features-github/allure-results",
    },
]


@allure.title(
    "テスト環境につなぐテストスイートの結果が前の開発版の run に無いと、古い run を探さず main で実行する"
)
def test_resolve_runs_a_sandbox_lane_without_results_on_main(tmp_path: Path) -> None:
    """`test-features-github` のテストスイートの結果が前の開発版の run に無い場合のテストです。その run より古いマージキューの run が結果を持っていても、main で実行する `matrix` に入れることを確認します。"""
    with given_step("結果の無い前の開発版の run と、結果を持つ古いキューの run がある"):
        fake = FakeGitHub()
        fake.add_prev(90, C1, dict.fromkeys(_ALL, (C4, 1)))
        fake.add_queue(100, C2, [S])
    with when_step("材料を決める"):
        out, _, _ = _resolve(fake, tmp_path, [C0, C1, C2], lanes=_SANDBOX_LANES)
    with then_step("テストスイートは main で実行し、古いキューの run の結果は使わない"):
        assert out["sources"]["runs"] == [{"commit": C0, "lanes": [S]}]
        assert [job["lane"] for job in out["matrix"]] == [S]
        assert S not in [e["lane"] for e in out["sources"]["latest"]]


def _partial_queue(fake: FakeGitHub, run_id: int, sha: str) -> None:
    """S の一部の Scenario だけを実行した、マージキューの run を置く。"""
    fake.add_queue(run_id, sha, [S])
    fake.add_artifacts(run_id, "lane-scenarios")
    scenarios = {S: ["s/features/x.feature#例"]}
    fake.files[(run_id, "lane-scenarios")] = {"lane-scenarios.json": json.dumps(scenarios)}


@allure.title(
    "一部の Scenario だけを実行した CI の結果は、前の開発版の run の結果を土台にして、古い順に重ねる"
)
def test_resolve_overlays_partial_results_on_the_previous_results(tmp_path: Path) -> None:
    """変更した Scenario だけを実行したテストスイートのテストです。一部の結果を持つコミットが 2 つあり、その前に開発版の run がある場合に、前の run の結果を土台にし、一部の結果を古い順で `overlays` へ並べることを確認します。"""
    with given_step(
        "一部の Scenario だけを実行したキューの run が 2 つと、その前の開発版の run がある"
    ):
        fake = FakeGitHub()
        _partial_queue(fake, 101, C0)
        _partial_queue(fake, 100, C1)
        fake.add_prev(90, C2, dict.fromkeys([*_ALL, S], (C4, 1)))
    with when_step("材料を決める"):
        out, logs, _ = _resolve(
            fake,
            tmp_path,
            [C0, C1, C2],
            changed={C0: [S], C1: [S]},
            lanes=_SANDBOX_LANES,
        )
    with then_step("土台は前の run の結果で、重ねる結果は古い順に並ぶ"):
        expected = Latest(
            S,
            C0,
            101,
            90,
            "lane-latest",
            (Overlay(C1, 100, _art(S)), Overlay(C0, 101, _art(S))),
        ).to_json()
        assert expected in out["sources"]["latest"]
        assert out["sources"]["runs"] == []
        assert any("残りのテストの結果を前のコミットで探す" in line for line in logs)


@allure.title(
    "マージキューが一部の Scenario だけを実行し、PR の run がすべてを実行していると、PR の run の結果を土台にする"
)
def test_resolve_takes_the_pr_results_as_the_base_of_a_partial_queue_run(tmp_path: Path) -> None:
    """マージキューの run が一部の Scenario だけを実行したテストスイートのテストです。同じ PR の run がすべての Scenario を実行している場合に、PR の run の結果を土台にし、キューの結果を重ねることを確認します。"""
    with given_step("一部だけを実行したキューの run と、すべてを実行した PR の run がある"):
        fake = FakeGitHub()
        fake.add_queue(100, C0, [S], pr_run=200)
        fake.add_artifacts(100, "lane-scenarios")
        scenarios = {S: ["s/features/x.feature#例"]}
        fake.files[(100, "lane-scenarios")] = {"lane-scenarios.json": json.dumps(scenarios)}
        fake.add_pr_run(200, [S])
    with when_step("材料を決める"):
        out, _, _ = _resolve(fake, tmp_path, [C0, C1], changed={C0: [S]}, lanes=_SANDBOX_LANES)
    with then_step("土台は PR の run の結果で、キューの結果を重ねる"):
        expected = Latest(S, C0, 100, 200, _art(S), (Overlay(C0, 100, _art(S)),)).to_json()
        assert expected in out["sources"]["latest"]


@allure.title(
    "マージキューと PR の run がどちらも一部の Scenario だけを実行していると、PR の結果、キューの結果の順に重ねる"
)
def test_resolve_overlays_the_pr_results_under_a_partial_queue_run(tmp_path: Path) -> None:
    """マージキューの run と PR の run が、どちらも一部の Scenario だけを実行したテストスイートのテストです。前の開発版の run の結果を土台にし、PR の run の結果、キューの run の結果の順で `overlays` へ並べることを確認します。"""
    with given_step("一部だけを実行したキューの run と PR の run、その前の開発版の run がある"):
        fake = FakeGitHub()
        scenarios = json.dumps({S: ["s/features/x.feature#例"]})
        fake.add_queue(100, C0, [S], pr_run=200)
        fake.add_artifacts(100, "lane-scenarios")
        fake.files[(100, "lane-scenarios")] = {"lane-scenarios.json": scenarios}
        fake.add_pr_run(200, [S])
        fake.add_artifacts(200, "lane-scenarios")
        fake.files[(200, "lane-scenarios")] = {"lane-scenarios.json": scenarios}
        fake.add_prev(90, C1, dict.fromkeys([*_ALL, S], (C4, 1)))
    with when_step("材料を決める"):
        out, _, _ = _resolve(fake, tmp_path, [C0, C1], changed={C0: [S]}, lanes=_SANDBOX_LANES)
    with then_step("重ねる結果は、PR の run、キューの run の順に並ぶ"):
        expected = Latest(
            S,
            C0,
            100,
            90,
            "lane-latest",
            (Overlay(C0, 200, _art(S)), Overlay(C0, 100, _art(S))),
        ).to_json()
        assert expected in out["sources"]["latest"]


@allure.title("一部の Scenario の結果の土台がどこにも無いと、一部の結果を使わず main で実行する")
def test_resolve_runs_partial_results_without_a_base_on_main(tmp_path: Path) -> None:
    """変更した Scenario だけを実行したテストスイートのテストです。前の開発版の run が存在せず、全件を実行した結果も無い場合に、一部の結果を `latest` に入れず、main で実行することを確認します。"""
    with given_step("一部の Scenario だけを実行したキューの run だけがある"):
        fake = FakeGitHub()
        _partial_queue(fake, 101, C0)
    with when_step("材料を決める"):
        out, _, _ = _resolve(fake, tmp_path, [C0, C1], changed={C0: [S]}, lanes=_SANDBOX_LANES)
    with then_step("テストスイートは main で実行し、一部の結果は材料に入らない"):
        assert S in out["sources"]["runs"][0]["lanes"]
        assert S not in [e["lane"] for e in out["sources"]["latest"]]


CI, MAIN = dev_sources.CI_LEVELS, dev_sources.MAIN_LEVELS
_BOTH = {CI, MAIN}
_CI_ONLY = {A: {CI}, B: {CI}, G: {CI}}


@allure.title("PR の範囲と main の範囲の結果がそろうと、古い方を土台にして新しい方を重ねる")
def test_resolve_combines_the_ci_and_main_results(tmp_path: Path) -> None:
    """マージキューの run がシステム統合テスト以外を、main の run がシステム統合テストを実行したテストスイートのテストです。前の開発版の run を使わずに、2 つの結果を合わせることを確認します。"""
    with given_step("同じコミットに、マージキューの run と main の run の結果がある"):
        fake = FakeGitHub()
        fake.add_queue(100, C0, [A])
        fake.add_main(110, C0, [A])
        fake.add_prev(90, C1, dict.fromkeys(_ALL, (C4, 1)))
    with when_step("材料を決める"):
        out, _, _ = _resolve(fake, tmp_path, [C0, C1], suite_levels={**_CI_ONLY, A: _BOTH})
    with then_step("マージキューの結果が土台になり、main の結果をその範囲ごと重ねる"):
        expected = Latest(A, C0, 110, 100, _art(A), (Overlay(C0, 110, _art(A), MAIN),))
        assert expected.to_json() in out["sources"]["latest"]
        assert out["matrix"] == []


@allure.title("main の範囲の結果しか無いと、前の開発版の結果を土台にして重ねる")
def test_resolve_overlays_main_results_on_the_previous_results(tmp_path: Path) -> None:
    """main の run だけがテストスイートを実行した場合のテストです。システム統合テスト以外の結果を前の開発版の run から引き継ぎ、main の結果を重ねることを確認します。"""
    with given_step("main の run の結果と、前の開発版の run がある"):
        fake = FakeGitHub()
        fake.add_queue(100, C0, [])
        fake.add_main(110, C0, [A])
        fake.add_prev(90, C1, dict.fromkeys(_ALL, (C4, 1)))
    with when_step("材料を決める"):
        out, _, _ = _resolve(fake, tmp_path, [C0, C1], suite_levels={**_CI_ONLY, A: _BOTH})
    with then_step("前の開発版の結果が土台になり、main の結果を重ねる"):
        expected = Latest(A, C0, 110, 90, "lane-latest", (Overlay(C0, 110, _art(A), MAIN),))
        assert expected.to_json() in out["sources"]["latest"]


@allure.title("同じ範囲の結果が 2 つのコミットにあると、新しい方だけを重ねる")
def test_resolve_ignores_older_results_of_the_same_levels(tmp_path: Path) -> None:
    """2 つのコミットのマージキューの run が、同じテストスイートを実行した場合のテストです。新しい run が同じ範囲をすべて実行しているので、古い run の結果を重ねないことを確認します。"""
    with given_step("2 つのコミットのマージキューの run と、前の開発版の run がある"):
        fake = FakeGitHub()
        fake.add_queue(101, C0, [A])
        fake.add_queue(100, C1, [A])
        fake.add_prev(90, C2, dict.fromkeys(_ALL, (C4, 1)))
    with when_step("材料を決める"):
        out, _, _ = _resolve(fake, tmp_path, [C0, C1, C2], suite_levels={**_CI_ONLY, A: _BOTH})
    with then_step("新しいコミットの結果だけを、前の開発版の結果に重ねる"):
        expected = Latest(A, C0, 101, 90, "lane-latest", (Overlay(C0, 101, _art(A), CI),))
        assert expected.to_json() in out["sources"]["latest"]


@allure.title("main の run が結果を残さなかったテストスイートは、古い結果を使わず main で実行する")
def test_resolve_runs_lanes_without_main_results_on_main(tmp_path: Path) -> None:
    """main の run が実行したテストスイートの artifact が無い場合のテストです。前の開発版の run に結果があっても引き継がず、`matrix` に入れることを確認します。"""
    with given_step("A を実行したのに結果の無い main の run と、前の開発版の run がある"):
        fake = FakeGitHub()
        fake.add_main(110, C0, [A], results=[], conclusion="failure")
        fake.add_queue(100, C0, [])
        fake.add_prev(90, C1, dict.fromkeys(_ALL, (C4, 1)))
    with when_step("材料を決める"):
        out, logs, _ = _resolve(fake, tmp_path, [C0, C1], suite_levels={**_CI_ONLY, A: _BOTH})
    with then_step("A だけを main で実行する"):
        assert out["matrix"] == _matrix([A])
        assert f"結果の artifact が無いので main で実行する: {A}" in logs[0]


@allure.title("main の run が{name}と、その結果を使わない")
@pytest.mark.parametrize(
    ("name", "over"),
    [
        ("取り消されている", {"conclusion": "cancelled"}),
        ("終わっていない", {"status": "in_progress", "conclusion": None}),
        ("別のワークフローの run になっている", {"path": ".github/workflows/ci.yml"}),
        ("fork のリポジトリの run になっている", {"head_repository": {"full_name": "fork/r"}}),
    ],
)
def test_resolve_skips_main_runs_off_the_checks(
    tmp_path: Path, name: str, over: dict[str, object]
) -> None:
    """main の run の状態・結論・path・リポジトリが条件に合わない場合のテストです。その run の結果を重ねず、前の開発版の結果だけを使うことを確認します。"""
    with given_step(f"{name} main の run と、前の開発版の run がある"):
        fake = FakeGitHub()
        fake.add_main(110, C0, [A], **over)
        fake.add_queue(100, C0, [])
        fake.add_prev(90, C1, dict.fromkeys(_ALL, (C4, 1)))
    with when_step("材料を決める"):
        out, _, _ = _resolve(fake, tmp_path, [C0, C1], suite_levels={**_CI_ONLY, A: _BOTH})
    with then_step("すべてのテストスイートの結果を、前の開発版から引き継ぐ"):
        assert out["sources"]["latest"] == [_carried(lane, 90) for lane in _ALL]


@allure.title("main の実行の完了で起動した開発版の run の結果も、前の開発版の結果として引き継ぐ")
def test_resolve_carries_results_of_runs_started_by_the_main_run(tmp_path: Path) -> None:
    """`workflow_run` の event で起動した開発版の run のテストです。前のコミットの run があるときに、すべてのテストスイートの結果を引き継ぐことを確認します。"""
    with given_step("前のコミットに、main の実行の完了で起動した開発版の run がある"):
        fake = FakeGitHub()
        fake.add_queue(100, C0, [])
        fake.add_prev(90, C1, dict.fromkeys(_ALL, (C4, 1)), event="workflow_run")
    with when_step("材料を決める"):
        out, logs, _ = _resolve(fake, tmp_path, [C0, C1])
    with then_step("すべてのテストスイートの結果を、前の開発版の run から引き継ぐ"):
        assert out["sources"]["latest"] == [_carried(lane, 90) for lane in _ALL]
        assert logs[-1] == f"{C1[:7]}: 前の開発版の run 90 から持ち越す: 3 本"


@allure.title("head が 40 桁の SHA でないと、材料を決めずに例外が発生する")
def test_resolve_rejects_a_head_that_is_not_a_full_sha(tmp_path: Path) -> None:
    """`resolve` に `HEAD` という名前を渡す場合のテストです。`DevSourcesError` が発生し、40 桁の SHA でない旨のメッセージが含まれることを確認します。"""
    with given_step("40 桁の SHA でない HEAD という名前の head がある"):
        fake = FakeGitHub()
    with when_step("その head で材料を決める"):
        with pytest.raises(DevSourcesError) as raised:
            _resolve(fake, tmp_path, ["HEAD"])
    with then_step("40 桁の SHA でない旨のメッセージを持つ DevSourcesError が発生する"):
        assert re.search("40 桁の SHA", str(raised.value))


# ---------------------------------------------------------------- fetch・pack


def _root(tmp_path: Path) -> Path:
    root = tmp_path / "root"
    lanes = root / dev_sources.REPORT_LANES
    lanes.parent.mkdir(parents=True)
    lanes.write_text(json.dumps(_LANES), encoding="utf-8")
    return root


def _results(lane: str) -> str:
    return next(job["results"] for job in dev_sources.report_matrix(_LANES) if job["lane"] == lane)


def _sources(runs: list[str], latest: list[Latest]) -> dev_sources.SourcesFile:
    data = {
        "side": "dev",
        "runs": [{"commit": C0, "lanes": runs}] if runs else [],
        "missing": [],
        "latest": [entry.to_json() for entry in latest],
    }
    return dev_sources.parse_sources(data)


def _scenario_result(name: str, status: str, *stories: str) -> str:
    labels = [{"name": "story", "value": story} for story in stories]
    full_name = f"@pecot/a:features/x.feature#{name}"
    return json.dumps({"fullName": full_name, "status": status, "labels": labels})


@allure.title(
    "fetch は、一部の Scenario の結果を土台の結果に重ね、今の .feature に無い Scenario の結果を外す"
)
def test_fetch_overlays_partial_results_and_drops_removed_scenarios(tmp_path: Path) -> None:
    """`overlays` を持つテストスイートの取り出しのテストです。土台に 3 つの Scenario の結果があり、1 つを実行し直した結果を重ねる場合に、その Scenario の結果だけを置き換え、今は存在しない Scenario の結果を消すことを確認します。"""
    with given_step("3 つの Scenario の土台の結果と、1 つの Scenario を実行し直した結果がある"):
        root = _root(tmp_path)
        fake = FakeGitHub()
        fake.files[(90, "lane-latest")] = {
            f"{_results(A)}/1-result.json": _scenario_result("残る", "passed"),
            f"{_results(A)}/2-result.json": _scenario_result("実行し直す", "failed"),
            f"{_results(A)}/3-result.json": _scenario_result("削除した", "passed"),
        }
        fake.files[(100, _art(A))] = {
            f"{_results(A)}/9-result.json": _scenario_result("実行し直す", "passed"),
            f"{_results(A)}/9-attachment.txt": "log",
        }
        sources = _sources(
            [], [Latest(A, C0, 100, 90, "lane-latest", (Overlay(C0, 100, _art(A)),))]
        )
        work = tmp_path / "work"
        work.mkdir()
        keys = {A: {"a/features/x.feature#残る": "", "a/features/x.feature#実行し直す": ""}}
    with when_step("今の Scenario の一覧を渡して fetch を実行する"):
        gh = GitHub(_REPO, fake.api, fake.download, work)
        dev_sources.fetch(sources, root, gh, scenarios=keys)
    with then_step("実行し直した Scenario は新しい結果になり、削除した Scenario の結果は無い"):
        results = root / _results(A)
        assert sorted(path.name for path in results.iterdir()) == [
            "1-result.json",
            "9-attachment.txt",
            "9-result.json",
        ]
        assert json.loads((results / "9-result.json").read_text(encoding="utf-8"))["status"] == (
            "passed"
        )
        source = json.loads((results.parent / "source.json").read_text(encoding="utf-8"))
        assert source == {"lane": A, "commit": C0}


@allure.title("今の Scenario の一覧が、どの結果にも当たらないと、fetch は結果を消さない")
def test_fetch_keeps_results_when_no_key_matches(tmp_path: Path) -> None:
    """`overlays` を持つテストスイートの取り出しのテストです。今の Scenario のキーが結果の `fullName` と 1 つも合わない場合に、キーの形が違うとみなして、結果を 1 つも消さないことを確認します。"""
    with given_step("土台の結果と重ねる結果があり、今の Scenario のキーが別の形になっている"):
        root = _root(tmp_path)
        fake = FakeGitHub()
        fake.files[(90, "lane-latest")] = {
            f"{_results(A)}/1-result.json": _scenario_result("残る", "passed"),
        }
        fake.files[(100, _art(A))] = {
            f"{_results(A)}/9-result.json": _scenario_result("実行し直す", "passed"),
        }
        sources = _sources(
            [], [Latest(A, C0, 100, 90, "lane-latest", (Overlay(C0, 100, _art(A)),))]
        )
        work = tmp_path / "work"
        work.mkdir()
    with when_step("別の形のキーを渡して fetch を実行する"):
        gh = GitHub(_REPO, fake.api, fake.download, work)
        dev_sources.fetch(sources, root, gh, scenarios={A: {"別の形のキー": "新しい Rule"}})
    with then_step("2 つの結果がどちらも残る"):
        names = sorted(path.name for path in (root / _results(A)).iterdir())
        assert names == ["1-result.json", "9-result.json"]


@allure.title(
    "重ねる結果の無いテストスイートでも、fetch は今の .feature に無い Scenario の結果を外す"
)
def test_fetch_drops_removed_scenarios_without_overlays(tmp_path: Path) -> None:
    """Scenario を削除しただけの変更の後の取り出しのテストです。`overlays` を持たないテストスイートに今は存在しない Scenario の結果がある場合に、その結果だけを消すことを確認します。"""
    with given_step(
        "前の run が 2 つの Scenario の結果を持ち、片方の Scenario が今の .feature に無い"
    ):
        root = _root(tmp_path)
        fake = FakeGitHub()
        fake.files[(90, "lane-latest")] = {
            f"{_results(A)}/1-result.json": _scenario_result("残る", "passed"),
            f"{_results(A)}/2-result.json": _scenario_result("削除した", "passed"),
        }
        sources = _sources([], [Latest(A, C0, 90, 90, "lane-latest")])
        work = tmp_path / "work"
        work.mkdir()
    with when_step("今の Scenario の一覧を渡して fetch を実行する"):
        gh = GitHub(_REPO, fake.api, fake.download, work)
        dev_sources.fetch(sources, root, gh, scenarios={A: {"a/features/x.feature#残る": ""}})
    with then_step("今もある Scenario の結果だけが残る"):
        names = sorted(path.name for path in (root / _results(A)).iterdir())
        assert names == ["1-result.json"]


@allure.title("fetch は、前の run の結果の Rule の文を、今の .feature の Rule の文に置き換える")
def test_fetch_replaces_rule_text_with_the_current_one(tmp_path: Path) -> None:
    """Rule の文だけを変更した後の取り出しのテストです。シナリオを実行し直さなくても、結果の `story` のラベルが今の Rule の文になり、Rule の無いシナリオからは `story` が消えることを確認します。"""
    with given_step("前の run の結果に、変更する前の Rule の文か、Rule の文の無い記録がある"):
        root = _root(tmp_path)
        fake = FakeGitHub()
        fake.files[(90, "lane-latest")] = {
            f"{_results(A)}/1-result.json": _scenario_result("文を変更", "passed", "前の Rule"),
            f"{_results(A)}/2-result.json": _scenario_result("記録が無い", "passed"),
            f"{_results(A)}/3-result.json": _scenario_result("Rule の外", "passed", "前の Rule"),
        }
        sources = _sources([], [Latest(A, C0, 90, 90, "lane-latest")])
        work = tmp_path / "work"
        work.mkdir()
        rules = {"文を変更": "今の Rule", "記録が無い": "今の Rule", "Rule の外": ""}
        scenarios = {A: {f"a/features/x.feature#{name}": rule for name, rule in rules.items()}}
    with when_step("今の Scenario と Rule の文の一覧を渡して fetch を実行する"):
        gh = GitHub(_REPO, fake.api, fake.download, work)
        dev_sources.fetch(sources, root, gh, scenarios=scenarios)
    with then_step("story のラベルが、今の Rule の文になる"):
        files = sorted((root / _results(A)).iterdir())
        labels = [json.loads(path.read_text(encoding="utf-8"))["labels"] for path in files]
        current = [{"name": "story", "value": "今の Rule"}]
        assert labels == [current, current, []]


@allure.title("step の名前に絵文字の前半だけの文字があっても、Rule の文を今の文に置き換える")
def test_apply_scenarios_keeps_step_name_cut_in_the_middle_of_emoji(tmp_path: Path) -> None:
    """絵文字の途中で切り詰められた step の名前を持つシナリオの結果に、今の Rule の文を記録する処理のテストです。UTF-8 に変換できない文字があっても例外にならず、step の名前が変わらないことを確認します。"""
    with given_step("絵文字の途中で切り詰められた step の名前を持つ、シナリオの結果がある"):
        steps = [{"name": "expect(\ud83d... <truncated>)"}]
        result = {**json.loads(_scenario_result("例", "passed", "前の Rule")), "steps": steps}
        file = tmp_path / "1-result.json"
        file.write_text(json.dumps(result), encoding="utf-8")
    with when_step("今の Rule の文を結果に記録する"):
        dev_sources.apply_scenarios(tmp_path, {"a/features/x.feature#例": "今の Rule"})
    with then_step("Rule の文が今の文になり、step の名前は変わらない"):
        updated = json.loads(file.read_text(encoding="utf-8"))
        current = [{"name": "story", "value": "今の Rule"}]
        assert (updated["labels"], updated["steps"]) == (current, steps)


def _level_result(name: str, layer: str) -> str:
    labels = [{"name": "layer", "value": layer}]
    return json.dumps({"fullName": f"@pecot/a:tests/x.ts#{name}", "labels": labels})


@allure.title("fetch は、重ねる結果の範囲のテストレベルの、土台の結果をすべて置き換える")
def test_fetch_replaces_results_of_the_overlay_levels(tmp_path: Path) -> None:
    """テストレベルの範囲を持つ `overlays` の取り出しのテストです。土台にあるシステム統合テストの結果は、重ねる結果に同じテストが無くても消え、ほかのテストレベルの結果は残ることを確認します。"""
    with given_step("2 つのテストレベルの土台の結果と、システム統合テストだけの結果がある"):
        root = _root(tmp_path)
        fake = FakeGitHub()
        fake.files[(90, "lane-latest")] = {
            f"{_results(A)}/1-result.json": _level_result("システムテスト", "system"),
            f"{_results(A)}/2-result.json": _level_result("削除した", "system-integration"),
        }
        fake.files[(110, _art(A))] = {
            f"{_results(A)}/9-result.json": _level_result("新しい", "system-integration"),
        }
        overlay = Overlay(C0, 110, _art(A), MAIN)
        sources = _sources([], [Latest(A, C0, 110, 90, "lane-latest", (overlay,))])
        work = tmp_path / "work"
        work.mkdir()
    with when_step("fetch を実行する"):
        dev_sources.fetch(sources, root, GitHub(_REPO, fake.api, fake.download, work))
    with then_step("システムテストの結果と、新しいシステム統合テストの結果だけが残る"):
        names = sorted(path.name for path in (root / _results(A)).iterdir())
        assert names == ["1-result.json", "9-result.json"]


@allure.title("report-sources.json の overlays のテストレベルの範囲が違うと、読み込みを止める")
def test_parse_sources_rejects_overlay_with_wrong_levels() -> None:
    """`overlays` を持つ材料の読み込みのテストです。`levels` が決められた 2 つの値のどちらでもない場合に、`DevSourcesError` が発生することを確認します。"""
    with given_step("重ねる結果の levels が unit になっている材料がある"):
        entry = Latest(A, C0, 100, 90, "lane-latest", (Overlay(C0, 100, _art(A), "unit"),))
    with when_step("材料を読み込む"), pytest.raises(DevSourcesError) as error:
        _sources([], [entry])
    with then_step("範囲が違うことを伝える"):
        assert "overlays のテストレベルの範囲が違います: unit" in str(error.value)


@allure.title("report-sources.json の overlays の artifact の名前が違うと、読み込みを止める")
def test_parse_sources_rejects_overlay_with_wrong_artifact() -> None:
    """`overlays` を持つ材料の読み込みのテストです。重ねる結果の artifact の名前がテストスイートから決まる名前と違う場合に、`DevSourcesError` が発生することを確認します。"""
    with given_step("重ねる結果の artifact が lane-latest になっている材料がある"):
        entry = Latest(A, C0, 100, 90, "lane-latest", (Overlay(C0, 100, "lane-latest"),))
    with when_step("材料を読み込む"), pytest.raises(DevSourcesError) as error:
        _sources([], [entry])
    with then_step("artifact の名前が違うことを伝える"):
        assert "overlays の artifact の名前が違います" in str(error.value)


@allure.title(
    "fetch は、取り出し元ごとに 1 回ずつ artifact を取り、テストスイートの結果と source.json をルートに置く"
)
def test_fetch_copies_results_and_writes_source(tmp_path: Path) -> None:
    """キューの run と前の開発版の run から結果を取り出す場合のテストです。取り出し元ごとに 1 回ずつ取り、前の中身を消して写し、親に `source.json` を書くことを確認します。"""
    with given_step("2 つの取り出し元を持つ材料と、前の結果の残るルートがある"):
        root = _root(tmp_path)
        stale = root / _results(A) / "old-result.json"
        stale.parent.mkdir(parents=True)
        stale.write_text("{}", encoding="utf-8")
        fake = FakeGitHub()
        fake.files[(100, _art(A))] = {f"{_results(A)}/1-result.json": '{"a":1}'}
        fake.files[(90, "lane-latest")] = {
            f"{_results(B)}/2-result.json": '{"b":1}',
            f"{_results(G)}/3-result.json": '{"g":1}',
            "b/test-results/test-hooks/source.json": '{"lane":"b:test-hooks","commit":"x"}',
        }
        sources = _sources(
            [],
            [
                Latest(A, C1, 100, 100, _art(A)),
                Latest(B, C3, 2, 90, "lane-latest"),
                Latest(G, C4, 1, 90, "lane-latest"),
            ],
        )
        work = tmp_path / "work"
        work.mkdir()
    with when_step("fetch を実行する"):
        dev_sources.fetch(sources, root, GitHub(_REPO, fake.api, fake.download, work))
    with then_step("取り出し元ごとに 1 回ずつ取り、テストスイートの結果と source.json を写す"):
        assert sorted(fake.downloads) == [(90, "lane-latest"), (100, _art(A))]
        assert not stale.exists()
        for lane, name, body, commit in [
            (A, "1-result.json", '{"a":1}', C1),
            (B, "2-result.json", '{"b":1}', C3),
            (G, "3-result.json", '{"g":1}', C4),
        ]:
            results = root / _results(lane)
            assert (results / name).read_text(encoding="utf-8") == body
            source = json.loads((results.parent / "source.json").read_text(encoding="utf-8"))
            assert source == {"lane": lane, "commit": commit}
        assert list(work.iterdir()) == []


@allure.title(
    "fetch は、artifact にテストスイートの結果が無いと、テストスイートと artifact の名前を示す例外が発生する"
)
def test_fetch_fails_when_the_artifact_lacks_the_lane(tmp_path: Path) -> None:
    """取り出した artifact に、テストスイートの結果のディレクトリが無い場合のテストです。`DevSourcesError` が発生し、run・artifact・テストスイートの名前がメッセージに含まれることを確認します。"""
    with given_step("テストスイートの結果のディレクトリを持たない artifact がある"):
        root = _root(tmp_path)
        fake = FakeGitHub()
        fake.files[(100, _art(A))] = {"other/x.json": "{}"}
        sources = _sources([], [Latest(A, C1, 100, 100, _art(A))])
        gh = GitHub(_REPO, fake.api, fake.download, tmp_path)
    with when_step("その artifact で fetch を実行する"):
        with pytest.raises(DevSourcesError) as raised:
            dev_sources.fetch(sources, root, gh)
    with then_step("run・artifact・テストスイートの名前を含む DevSourcesError が発生する"):
        assert re.search(
            re.escape(f"run 100 の {_art(A)} に {A} の結果がありません"), str(raised.value)
        )


@allure.title(
    "pack は、全テストスイートの結果と source.json の木と、テストスイートのコミットと run の index を作る"
)
def test_pack_writes_lane_latest_and_index(tmp_path: Path) -> None:
    """main で実行したテストスイートと拾ったテストスイートの結果がルートにある場合のテストです。`lane-latest` に全テストスイートの結果と `source.json` が入り、index に HEAD とテストスイートごとのコミットと run が入ることを確認します。"""
    with given_step("全テストスイートの結果を持つルートと材料がある"):
        root = _root(tmp_path)
        for lane in _ALL:
            (root / _results(lane)).mkdir(parents=True)
            (root / _results(lane) / "r-result.json").write_text(lane, encoding="utf-8")
        sources = _sources(
            [G], [Latest(A, C1, 100, 100, _art(A)), Latest(B, C3, 2, 90, "lane-latest")]
        )
        out = tmp_path / "out"
    with when_step("pack を実行する"):
        dev_sources.pack(sources, root, out, commit=C0, run_id=500)
    with then_step("lane-latest の木と、コミットと run の index ができる"):
        tree = out / "lane-latest"
        for lane, commit in [(A, C1), (B, C3), (G, C0)]:
            assert (tree / _results(lane) / "r-result.json").read_text(encoding="utf-8") == lane
            source = json.loads((tree / _results(lane)).parent.joinpath("source.json").read_text())
            assert source == {"lane": lane, "commit": commit}
        index = json.loads((out / "lane-latest-index/lane-latest-index.json").read_text())
        assert index == {
            "commit": C0,
            "lanes": {
                G: {"commit": C0, "run_id": 500},
                A: {"commit": C1, "run_id": 100},
                B: {"commit": C3, "run_id": 2},
            },
        }
        assert sorted(p.name for p in (out / "lane-latest-index").iterdir()) == [
            "lane-latest-index.json"
        ]


@allure.title("pack は、runs のコミットが --commit と違うと、例外が発生する")
def test_pack_rejects_runs_of_another_commit(tmp_path: Path) -> None:
    """report-sources.json の `runs` のコミットが、pack に渡したコミットと違う場合のテストです。`DevSourcesError` が発生することを確認します。"""
    with given_step("runs のコミットが、pack に渡すコミットと違う材料がある"):
        sources = _sources([G], [])
    with when_step("違うコミットで pack を実行する"):
        with pytest.raises(DevSourcesError) as raised:
            dev_sources.pack(sources, _root(tmp_path), tmp_path / "out", commit=C1, run_id=1)
    with then_step("コミットが違う旨のメッセージを持つ DevSourcesError が発生する"):
        assert re.search("runs のコミットが --commit と違います", str(raised.value))


@allure.title("pack は、リリース版の材料を渡すと、例外が発生する")
def test_pack_rejects_release_sources(tmp_path: Path) -> None:
    """`lane-latest` を作る `pack` に、リリース版の report-sources.json を渡す場合のテストです。`DevSourcesError` が発生し、開発版の材料からだけ作る旨のメッセージが含まれることを確認します。"""
    with given_step("リリース版の材料がある"):
        sources = dev_sources.SourcesFile([], [], side="release")
    with when_step("その材料で pack を実行する"):
        with pytest.raises(DevSourcesError) as raised:
            dev_sources.pack(sources, _root(tmp_path), tmp_path / "out", commit=C0, run_id=1)
    with then_step("開発版の材料からだけ作る旨のメッセージを持つ DevSourcesError が発生する"):
        assert re.search("開発版の report-sources.json からだけ作ります", str(raised.value))


@allure.title(
    "report-sources.json の latest の artifact が {param_id} だと、読まずに例外が発生する"
)
@pytest.mark.parametrize(
    ("artifact", "side"),
    [("ci-base", "dev"), (_art(B), "dev"), (_art(A), "pr")],
    ids=["決まりの外の名前", "ほかのテストスイートの名前", "開発版とリリース版のどちらでもない"],
)
def test_parse_sources_rejects_unexpected_artifacts(artifact: str, side: str) -> None:
    """`latest` の artifact の名前がテストスイートから決まる名前でないか、側が開発版とリリース版のどちらでもない場合のテストです。`DevSourcesError` が発生することを確認します。"""
    with given_step("決まりの外の artifact の名前か側を持つ材料がある"):
        data = {
            "side": side,
            "runs": [],
            "missing": [],
            "latest": [Latest(A, C1, 1, 1, artifact).to_json()],
        }
    with when_step("その材料を読む"):
        with pytest.raises(DevSourcesError) as raised:
            dev_sources.parse_sources(data)
    with then_step("DevSourcesError が発生する"):
        assert isinstance(raised.value, DevSourcesError)


# ---------------------------------------------------------------- CLI


@allure.title("CLI の pack は、材料のファイルから lane-latest を作り、終了コード 0 で終わる")
def test_cli_pack_writes_the_tree(tmp_path: Path) -> None:
    """`dev_sources.py pack` を、材料のファイルとルートを渡して実行する場合のテストです。終了コード 0 で終わり、index のファイルができることを確認します。"""
    with given_step("材料のファイルとルートがある"):
        root = _root(tmp_path)
        (root / _results(A)).mkdir(parents=True)
        sources = tmp_path / "report-sources.json"
        sources.write_text(
            json.dumps(
                {"side": "dev", "runs": [{"commit": C0, "lanes": [A]}], "missing": [], "latest": []}
            ),
            encoding="utf-8",
        )
        args = [
            "pack",
            "--sources",
            str(sources),
            "--root",
            str(root),
            "--out",
            str(tmp_path / "out"),
        ]
    with when_step("dev_sources.py pack を実行する"):
        result = run_attached(
            [sys.executable, str(_SCRIPT), *args, "--commit", C0, "--run-id", "7"],
            capture_output=True,
            text=True,
            check=False,
        )
    with then_step("終了コード 0 で終わり、index のファイルができる"):
        assert result.returncode == 0, result.stderr
        index = json.loads((tmp_path / "out/lane-latest-index/lane-latest-index.json").read_text())
        assert index == {"commit": C0, "lanes": {A: {"commit": C0, "run_id": 7}}}


@allure.title("CLI は、引数が {param_id} だと、終了コード {code} で終わる")
@pytest.mark.parametrize(
    ("args", "code", "message"),
    [
        (["resolve", "--head", "HEAD", "--repo", "o/r/x"], 2, "owner/repo の形ではありません"),
        (["resolve", "--head", "HEAD", "--repo", "o/r", "--max-commits", "0"], 2, "1 以上"),
        (
            [
                "pack",
                "--sources",
                "missing.json",
                "--root",
                ".",
                "--out",
                "o",
                "--commit",
                C0,
                "--run-id",
                "1",
            ],
            1,
            "ERROR:",
        ),
    ],
    ids=["repo の形が違う", "上限が 0", "材料のファイルが無い"],
)
def test_cli_rejects_wrong_arguments(
    tmp_path: Path, args: list[str], code: int, message: str
) -> None:
    """`dev_sources.py` に誤った引数か、無いファイルを渡す場合のテストです。API を呼ぶ前に、決まった終了コードで終わり、理由を標準エラーに出力することを確認します。"""
    with given_step("誤った引数か、存在しないファイルを指す引数がある"):
        pass
    with when_step("誤った引数で CLI を実行する"):
        result = run_attached(
            [sys.executable, str(_SCRIPT), *args],
            cwd=tmp_path,
            capture_output=True,
            text=True,
            check=False,
        )
    with then_step("決まった終了コードで終わり、理由を標準エラーに出力する"):
        assert result.returncode == code
        assert message in result.stderr
