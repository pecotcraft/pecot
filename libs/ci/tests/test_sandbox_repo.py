"""sandbox-repo.sh のテスト。gh のテストダブルは、組織のリポと run の状態を state.json に持つ。"""

from __future__ import annotations

import base64
import json
import os
import sys
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import run_attached  # noqa: E402

TEMPLATES = "plugins/pecot-workflow/cli/workflows"
COPIED = ["pecot-board-sync.yml", "pecot-github-ops.yml", "pecot-handoff.yml", "pecot-review.yml"]
NAME = "pecot-ci-tmp-700-2-1"

_FAKE_GH = r"""#!/usr/bin/env python3
import json, os, sys
from pathlib import Path

path = Path(__file__).resolve().parent.parent / "fake" / "state.json"
state = json.loads(path.read_text())
args = sys.argv[2:]
method, url, body, fields = "GET", "", None, {}
i = 0
while i < len(args):
    a = args[i]
    if a == "-X":
        method = args[i + 1]; i += 2
    elif a in ("-H", "--jq"):
        i += 2
    elif a in ("-f", "-F"):
        key, _, value = args[i + 1].partition("="); fields[key] = value; i += 2
    elif a == "--input":
        source = args[i + 1]
        body = json.loads(sys.stdin.read() if source == "-" else Path(source).read_text()); i += 2
    else:
        url = a; i += 1
state["calls"].append(f"{method} {url}")

def done(out="", code=0):
    path.write_text(json.dumps(state))
    print(out, file=sys.stderr if code else sys.stdout)
    sys.exit(code)

if state.get("fail") and state["fail"] in f"{method} {url}":
    done("gh: Server Error (HTTP 500)", 1)
pecot = "repos/pecotcraft/pecot/"
if url == "orgs/pecotcraft/repos" and method == "POST":
    state["repos"][fields["name"]] = {"created_at": "2026-01-01T00:00:00Z", "fields": fields}
    done("{}")
if url.startswith("orgs/pecotcraft/repos?"):
    page = int(url.split("page=")[-1])
    rows = [f"{n}\t{r['created_at']}" for n, r in state["repos"].items()]
    done("\n".join(rows[(page - 1) * 2 : page * 2]))
if url == pecot + "commits/main":
    done("abcdef1234567890")
if url.startswith(pecot + "contents/"):
    name = url[len(pecot + "contents/"):].split("?")[0]
    sys.stdout.write(state["source"][name]); path.write_text(json.dumps(state)); sys.exit(0)
if url.startswith(pecot + "actions/runs/"):
    status = state["runs"].get(url[len(pecot + "actions/runs/"):])
    assert os.environ["GH_TOKEN"] == "run"
    done(status, 0) if status else done("gh: Not Found (HTTP 404)", 1)
if url == "graphql":
    if "linkProjectV2ToRepository" in fields["query"]:
        state["linked"] = [fields["project"], fields["repo"]]
        done("{}")
    assert fields["number"] == "33"
    done("board-33")
name = url.split("/")[2]
rest = "/".join(url.split("/")[3:])
if name not in state["repos"]:
    done("gh: Not Found (HTTP 404)", 1)
repo = state["repos"][name]
if rest == "" and method == "DELETE":
    del state["repos"][name]
    done("")
if rest == "" and method == "PATCH":
    repo["settings"] = body
    done("{}")
if rest == "":
    done("node-1")
if rest == "git/blobs":
    state["blobs"].append(body["content"])
    done(f"blob-{len(state['blobs']) - 1}")
if rest == "git/ref/heads/main":
    done("main-0")
if rest == "git/trees":
    assert "base_tree" not in body
    repo["tree"] = body["tree"]
    done("tree-1")
if rest == "git/commits":
    assert body["tree"] == "tree-1" and body["parents"] == ["main-0"]
    done("main-1")
if rest == "git/refs/heads/main" and method == "PATCH":
    assert body == {"sha": "main-1", "force": False}
    repo["main"] = "main-1"
    done("{}")
if rest == "rulesets" and method == "POST":
    assert repo.get("main") == "main-1"
    repo["ruleset"] = body
    done("{}")
done(f"unexpected: {method} {url}", 1)
"""


class Env:
    def __init__(self, tmp_path: Path, script: Path) -> None:
        self.fake = tmp_path / "fake"
        self.fake.mkdir()
        gh = tmp_path / "bin" / "gh"
        gh.parent.mkdir()
        gh.write_text(_FAKE_GH)
        gh.chmod(0o755)
        self.bin = gh.parent
        self.script = script
        workflow = "jobs:\n  run:\n    steps:\n      - uses: pecotcraft/pecot/actions/ops@pecot-actions/v2.2.0\n"
        self.state: dict = {
            "source": {f"{TEMPLATES}/{n}": workflow for n in COPIED},
            "repos": {},
            "runs": {},
            "blobs": [],
            "calls": [],
        }

    def go(self, *args: str, run: bool = True):
        (self.fake / "state.json").write_text(json.dumps(self.state))
        env = {
            **os.environ,
            "PATH": f"{self.bin}:{os.environ['PATH']}",
            "GH_TOKEN": "sandbox",
            "PECOT_RUN_TOKEN": "run",
        }
        env.pop("GITHUB_RUN_ID", None)
        env.pop("GITHUB_RUN_ATTEMPT", None)
        if run:
            env |= {"GITHUB_RUN_ID": "700", "GITHUB_RUN_ATTEMPT": "2"}
        r = run_attached([str(self.script), *args], env=env, capture_output=True, text=True)
        self.state = json.loads((self.fake / "state.json").read_text())
        return r

    def files(self, name: str) -> dict[str, str]:
        tree = self.state["repos"][name]["tree"]
        blobs = self.state["blobs"]
        return {
            e["path"]: base64.b64decode(blobs[int(e["sha"].split("-")[1])]).decode() for e in tree
        }


@pytest.fixture
def env(tmp_path: Path, ci_dir: Path) -> Env:
    return Env(tmp_path, ci_dir / "bin" / "sandbox-repo.sh")


@allure.title("create は、run の名前のリポを作成し、main・設定・ruleset を書き込んで出力する")
def test_create_writes_main_settings_and_ruleset(env: Env) -> None:
    """リポを作成する `sandbox-repo.sh create` のテストです。run の id と attempt の付いた名前でリポを作成し、main にワークフローの写しと設定ファイルを書き込むことを確認します。ruleset の作成とボードへのリンクの後に、リポとボードの番号を出力することも確認します。"""
    with given_step("run の id に 700、attempt に 2 を渡す"):
        pass
    with when_step("create に連番 1 を渡して実行する"):
        r = env.go("create", "1")
    with then_step("リポを作成し、main・設定・ruleset を書き込み、リポとボードを出力する"):
        assert r.returncode == 0, r.stderr
        assert r.stdout == f"repository=pecotcraft/{NAME}\nproject_number=33\n"
        repo = env.state["repos"][NAME]
        assert repo["fields"]["visibility"] == "public"
        files = env.files(NAME)
        assert {f".github/workflows/{n}" for n in [*COPIED, "ci.yml", "codeql.yml"]} <= set(files)
        assert "sandbox-ops.yml" not in "".join(files)
        assert "actions/ops@main" in files[".github/workflows/pecot-review.yml"]
        config = json.loads(files[".pecot/config/projects/github.com_pecotcraft_33.json"])
        assert config["repositories"][0]["name"] == NAME
        assert files["README.md"].startswith(f"# {NAME}\n")
        assert repo["settings"]["allow_squash_merge"] is True
        assert repo["ruleset"]["name"] == "main"
        assert env.state["linked"] == ["board-33", "node-1"]


@allure.title("create は、リポを作成できないと、何も出力せずに終了コード 1 で終了する")
def test_create_fails_when_repository_cannot_be_created(env: Env) -> None:
    """リポを作成する `sandbox-repo.sh create` のテストです。リポの作成の要求が失敗した場合に、リポの名前を出力せずに終了コード 1 で終了することを確認します。"""
    with given_step("リポの作成の要求が失敗する"):
        env.state["fail"] = "POST orgs/pecotcraft/repos"
    with when_step("create に連番 1 を渡して実行する"):
        r = env.go("create", "1")
    with then_step("何も出力せずに終了コード 1 で終了する"):
        assert r.returncode == 1
        assert r.stdout == ""
        assert "作成できない" in r.stderr


@allure.title("delete は、リポを削除し、存在しないリポでも終了コード 0 で終了する")
def test_delete_removes_repository_and_accepts_missing(env: Env) -> None:
    """リポを削除する `sandbox-repo.sh delete` のテストです。作成済みのリポを削除することと、存在しないリポを渡しても終了コード 0 で終了することを確認します。"""
    with given_step("run のリポが 1 つだけ存在する"):
        env.state["repos"][NAME] = {"created_at": "2026-01-01T00:00:00Z"}
    with when_step("存在するリポと存在しないリポに delete を実行する"):
        first = env.go("delete", f"pecotcraft/{NAME}")
        second = env.go("delete", "pecotcraft/pecot-ci-tmp-700-2-2")
    with then_step("リポを削除し、どちらも終了コード 0 で終了する"):
        assert first.returncode == 0, first.stderr
        assert second.returncode == 0, second.stderr
        assert env.state["repos"] == {}


@allure.title("delete は、名前が pecot-ci-tmp- で始まらないリポを削除せずに終了コード 2 で終了する")
def test_delete_refuses_other_repositories(env: Env) -> None:
    """リポを削除する `sandbox-repo.sh delete` のテストです。CI が作成したリポの名前でないリポを渡した場合に、削除の要求を送らずに終了コード 2 で終了することを確認します。"""
    with given_step("pecotcraft/pecot が存在する"):
        env.state["repos"]["pecot"] = {"created_at": "2026-01-01T00:00:00Z"}
    with when_step("delete に pecotcraft/pecot を渡して実行する"):
        r = env.go("delete", "pecotcraft/pecot")
    with then_step("要求を送らずに終了コード 2 で終了する"):
        assert r.returncode == 2
        assert env.state["calls"] == []
        assert "pecot" in env.state["repos"]


@allure.title(
    "sweep は、run が終了したリポと、run を読めない古いリポと、名前に run の無いリポだけを削除する"
)
def test_sweep_deletes_only_finished_repositories(env: Env) -> None:
    """残ったリポを削除する `sandbox-repo.sh sweep` のテストです。名前の run が終了したリポと、run を読めず作成から 3 時間たったリポ、名前に run の無いリポを削除することを確認します。実行中の run のリポと、run を読めない新しいリポ、名前が `pecot-ci-tmp-` で始まらないリポを残すことも確認します。"""
    with given_step("終了した run・実行中の run・run を読めないリポと、ほかのリポがある"):
        old = "2026-01-01T00:00:00Z"
        env.state["repos"] = {
            "pecot-ci-tmp-500-1-1": {"created_at": old},
            "pecot-ci-tmp-600-1-2": {"created_at": old},
            "pecot-ci-tmp-800-1-1": {"created_at": old},
            "pecot-ci-tmp-900-1-1": {"created_at": "2999-01-01T00:00:00Z"},
            "pecot-ci-tmp-probe": {"created_at": "2999-01-01T00:00:00Z"},
            "pecot-ci-sandbox": {"created_at": old},
        }
        env.state["runs"] = {"500/attempts/1": "completed", "600/attempts/1": "in_progress"}
    with when_step("sweep を実行する"):
        r = env.go("sweep", run=False)
    with then_step("終了した run のリポ、古いリポ、名前に run の無いリポだけを削除する"):
        assert r.returncode == 0, r.stderr
        assert sorted(env.state["repos"]) == [
            "pecot-ci-sandbox",
            "pecot-ci-tmp-600-1-2",
            "pecot-ci-tmp-900-1-1",
        ]
