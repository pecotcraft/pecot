"""sandbox-environment-add.sh のテスト。gh はテストダブルに、GitHub のリポは手元の bare リポに差し替える。"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import run_attached  # noqa: E402

ORG = "pecotcraft"
SOURCE = "pecot-ci-sandbox"
TARGET = "pecot-ci-sandbox-2"
WORKFLOW = ["Backlog", "Ready", "Blocked", "Active", "In Review", "Done", "Pending"]
STATUS = ["Todo", "In Progress", "Needs Attention"]

_FAKE_GH = r"""#!/usr/bin/env python3
import json, os, subprocess, sys
from pathlib import Path

path = Path(__file__).resolve().parent.parent / "fake" / "state.json"
state = json.loads(path.read_text())
args = sys.argv[2:]
method, url, fields, jq, source, silent = "GET", "", {}, "", "", False
i = 0
while i < len(args):
    a = args[i]
    if a == "-X":
        method = args[i + 1]; i += 2
    elif a in ("-f", "-F"):
        k, v = args[i + 1].split("=", 1); fields[k] = v; i += 2
    elif a == "--jq":
        jq = args[i + 1]; i += 2
    elif a == "--input":
        source = args[i + 1]; i += 2
    elif a == "--silent":
        silent = True; i += 1
    elif a == "--paginate":
        i += 1
    else:
        url = a; i += 1
if fields and method == "GET" and url != "graphql":
    method = "POST"
payload = None
if source:
    payload = json.loads(sys.stdin.read() if source == "-" else Path(source).read_text())
state["calls"].append(f"{method} {url}")

def done(body, code=0):
    tmp = path.with_name(f"state.{os.getpid()}.tmp")
    tmp.write_text(json.dumps(state))
    os.replace(tmp, path)
    if code:
        print(json.dumps({"message": body})); print(body, file=sys.stderr); sys.exit(code)
    if silent:
        sys.exit(0)
    text = json.dumps(body)
    if jq:
        text = subprocess.run(["jq", "-r", jq], input=text, capture_output=True, text=True, check=True).stdout
    sys.stdout.write(text)
    sys.exit(0)

def board(number):
    b = state["boards"][str(number)]
    return {"id": b["id"], "number": int(number), "title": b["title"], "public": False, "url": f"https://example.test/{number}",
            "fields": {"nodes": [{}] + b["fields"]}}

if url == "graphql":
    q = fields["query"]
    if "copyProjectV2" in q:
        number = max(int(n) for n in state["boards"]) + 1
        state["boards"][str(number)] = {"id": f"P{number}", "title": fields["title"], "fields": [
            {"id": f"F{number}-{f['name']}", "name": f["name"],
             "options": [{"id": f"O{number}-{o['name']}", "name": o["name"]} for o in f["options"] if o["name"] != state.get("drop")]}
            for f in state["boards"]["33"]["fields"]]}
        done({"data": {"copyProjectV2": {"projectV2": {"number": number}}}})
    if "linkProjectV2ToRepository" in q:
        state["links"].append([fields["project"], fields["repo"]]); done({})
    if "updateProjectV2" in q:
        done({})
    if "projectsV2(" in q:
        done({"data": {"organization": {"projectsV2": {"nodes": [
            {"number": int(n), "title": b["title"], "closed": False} for n, b in state["boards"].items()]}}}})
    done({"data": {"organization": {"id": "ORG", "projectV2": board(fields["number"])}}})

parts = url.split("?")[0].split("/")
if parts[0] == "orgs" and parts[2:] == ["repos"]:
    state["repos"][fields["name"]] = {"lock": "", "rulesets": []}
    done({})
if parts[0] == "orgs":
    done({parts[3]: []})
name = parts[2]
rest = "/".join(parts[3:])
r = state["repos"].get(name)
if r is None:
    done("gh: Not Found (HTTP 404)", 1)
if rest == "" and method == "GET":
    done({"id": 1, "node_id": f"R-{name}", "visibility": "public", "has_issues": True})
if rest == "" and method == "PATCH":
    done({})
if rest == "commits/ci-lock":
    done({"commit": {"message": r["lock"]}}) if r["lock"] else done("gh: Not Found (HTTP 404)", 1)
if rest == "commits/main":
    done("gh: Not Found (HTTP 404)", 1)
if rest == "rulesets" and method == "GET":
    done(r["rulesets"])
if rest == "rulesets" and method == "POST":
    if name not in state["installed"]:
        done("gh: Validation Failed (HTTP 422)", 1)
    r["rulesets"].append({"id": len(r["rulesets"]) + 1, **payload}); done({})
if rest.startswith("rulesets/") and method == "DELETE":
    r["rulesets"] = [x for x in r["rulesets"] if str(x["id"]) != parts[-1]]; done({})
if rest.startswith("rulesets/"):
    done(next(x for x in r["rulesets"] if str(x["id"]) == parts[-1]))
if rest == "actions/permissions/workflow":
    done({})
if rest == "labels":
    done([])
done(f"unexpected: {method} {url}", 1)
"""


def git(cwd: Path, *args: str, home: Path) -> str:
    env = {**os.environ, "HOME": str(home)}
    return subprocess.run(
        ["git", *args], cwd=cwd, env=env, check=True, capture_output=True, text=True
    ).stdout


def fields(prefix: str) -> list[dict]:
    return [
        {
            "id": f"{prefix}-{name}",
            "name": name,
            "options": [{"id": f"{prefix}-{o}", "name": o} for o in options],
        }
        for name, options in (("pecot-status", WORKFLOW), ("Status", STATUS))
    ]


def key(name: str) -> str:
    return name.lower().replace(" ", "_")


class Env:
    def __init__(self, tmp_path: Path, script: Path) -> None:
        self.tmp = tmp_path
        self.script = script
        self.home = tmp_path / "home"
        self.home.mkdir()
        self.remotes = tmp_path / "remotes" / ORG
        self.remotes.mkdir(parents=True)
        (self.home / ".gitconfig").write_text(
            f'[url "file://{tmp_path}/remotes/"]\n\tinsteadOf = https://github.com/\n'
            "[user]\n\tname = test\n\temail = test@example.test\n[init]\n\tdefaultBranch = main\n"
        )
        gh = tmp_path / "bin" / "gh"
        gh.parent.mkdir()
        gh.write_text(_FAKE_GH)
        gh.chmod(0o755)
        (tmp_path / "fake").mkdir()
        self.list = tmp_path / "environments.json"
        self.list.write_text(json.dumps([{"repository": f"{ORG}/{SOURCE}", "project_number": 33}]))
        ruleset = {
            "id": 1,
            "name": "main",
            "target": "branch",
            "enforcement": "active",
            "bypass_actors": [{"actor_id": 9, "actor_type": "Integration"}],
            "conditions": {},
            "rules": [],
        }
        self.state: dict = {
            "boards": {"33": {"id": "P33", "title": "pecot ci sandbox", "fields": fields("F33")}},
            "repos": {SOURCE: {"lock": "", "rulesets": [ruleset]}},
            "installed": [],
            "links": [],
            "calls": [],
        }
        self.seed_source()
        for name in (TARGET,):
            git(self.remotes, "init", "--quiet", "--bare", f"{name}.git", home=self.home)

    def seed_source(self) -> None:
        work = self.tmp / "seed"
        config = work / ".pecot" / "config" / "projects"
        config.mkdir(parents=True)
        (config / f"github.com_{ORG}_33.json").write_text(
            json.dumps(
                {
                    "project": {
                        "number": 33,
                        "id": "P33",
                        "board_url": "https://example.test/33",
                        "fields": {
                            "workflow": {
                                "id": "F33-pecot-status",
                                "options": {key(o): f"F33-{o}" for o in WORKFLOW},
                            },
                            "status": {
                                "id": "F33-Status",
                                "options": {key(o): f"F33-{o}" for o in STATUS},
                            },
                        },
                    },
                    "repositories": [{"owner": ORG, "name": SOURCE}],
                    "aggregation_repo": f"{ORG}/{SOURCE}",
                }
            )
        )
        (work / "README.md").write_text(
            f"# {SOURCE}\n\nボードは pecot ci sandbox（{ORG} の 33 番）です。\n"
        )
        ops = work / ".github" / "workflows" / "sandbox-ops.yml"
        ops.parent.mkdir(parents=True)
        ops.write_text(
            "# CI 専用のテスト環境（ボード 33）を比べる。\n"
            "env:\n  PECOT_SANDBOX_PROJECT_NUMBER: '33'\n"
        )
        git(work, "init", "--quiet", home=self.home)
        git(work, "add", "-A", home=self.home)
        git(work, "commit", "--quiet", "-m", "chore: 設定を置く", home=self.home)
        (work / "scenario.txt").write_text("x\n")
        git(work, "add", "-A", home=self.home)
        git(work, "commit", "--quiet", "-m", "cuj: Scenario の commit", home=self.home)
        git(self.remotes, "clone", "--quiet", "--bare", str(work), f"{SOURCE}.git", home=self.home)

    def go(self, *names: str):
        (self.tmp / "fake" / "state.json").write_text(json.dumps(self.state))
        env = {
            **os.environ,
            "PATH": f"{self.tmp / 'bin'}:{os.environ['PATH']}",
            "HOME": str(self.home),
            "PECOT_SANDBOX_ENVIRONMENTS": str(self.list),
        }
        r = run_attached([str(self.script), *names], env=env, capture_output=True, text=True)
        self.state = json.loads((self.tmp / "fake" / "state.json").read_text())
        return r

    def pushed(self, name: str, path: str) -> str:
        return git(self.remotes / f"{name}.git", "show", f"main:{path}", home=self.home)

    def has_main(self, name: str) -> bool:
        return bool(git(self.remotes / f"{name}.git", "branch", "--list", "main", home=self.home))


@pytest.fixture
def env(tmp_path: Path, ci_dir: Path) -> Env:
    return Env(tmp_path, ci_dir / "bin" / "sandbox-environment-add.sh")


@allure.title(
    "新しいテスト環境には、ボードを複製し、設定ファイルを新しいリポとボードの値に書き換えた main を写す"
)
def test_add_writes_config_for_new_environment(env: Env) -> None:
    """テスト環境を追加するスクリプトのテストです。App を入れたリポを追加する場合に、Scenario の commit を除いた main を写すことを確認します。設定ファイルと `sandbox-ops.yml` は、新しいボードとリポの値に書き換えます。"""
    with given_step("追加するリポに、bypass の App が入っている"):
        env.state["installed"] = [TARGET]
    with when_step("リポの名前を渡して実行する"):
        r = env.go(TARGET)
    with then_step("設定ファイルは、複製したボードと新しいリポを指す"):
        assert r.returncode == 0, r.stderr
        config = json.loads(env.pushed(TARGET, f".pecot/config/projects/github.com_{ORG}_34.json"))
        assert config["project"]["number"] == 34
        assert config["project"]["id"] == "P34"
        assert config["project"]["fields"]["workflow"]["id"] == "F34-pecot-status"
        assert config["project"]["fields"]["workflow"]["options"] == {
            key(o): f"O34-{o}" for o in WORKFLOW
        }
        assert config["project"]["fields"]["status"]["options"] == {
            key(o): f"O34-{o}" for o in STATUS
        }
        assert config["repositories"][0]["name"] == TARGET
        assert config["aggregation_repo"] == f"{ORG}/{TARGET}"
    with then_step("README と sandbox-ops.yml は新しいボードを指し、Scenario の commit は写さない"):
        readme = env.pushed(TARGET, "README.md")
        assert readme.startswith(f"# {TARGET}\n")
        assert f"pecot ci sandbox 2（{ORG} の 34 番）" in readme
        ops = env.pushed(TARGET, ".github/workflows/sandbox-ops.yml")
        assert "PECOT_SANDBOX_PROJECT_NUMBER: '34'" in ops
        assert "33" not in ops
        tree = git(env.remotes / f"{TARGET}.git", "ls-tree", "--name-only", "main", home=env.home)
        assert "scenario.txt" not in tree
    with then_step("ruleset を写し、ボードをリポにつなぎ、一覧に追加する行を出力する"):
        assert [x["name"] for x in env.state["repos"][TARGET]["rulesets"]] == ["main"]
        assert env.state["links"] == [["P34", f"R-{TARGET}"]]
        assert f'"repository": "{ORG}/{TARGET}"' in r.stdout
        assert '"project_number": 34' in r.stdout


@allure.title(
    "bypass の App が入っていないリポでは、ruleset を写せないリポの名前を出力して失敗する"
)
def test_add_fails_when_ruleset_cannot_be_copied(env: Env) -> None:
    """テスト環境を追加するスクリプトのテストです。bypass の App が入っていないリポを追加する場合に、main は写し、ruleset を写せないリポの名前を出力して終了コード 1 で終了することを確認します。"""
    with given_step("追加するリポに、bypass の App が入っていない"):
        pass
    with when_step("リポの名前を渡して実行する"):
        r = env.go(TARGET)
    with then_step("main は写し、ruleset を写せないリポの名前を出力して失敗する"):
        assert r.returncode == 1
        assert f"ruleset を写せていないリポ: {TARGET}" in r.stderr
        assert env.has_main(TARGET)
        assert env.state["repos"][TARGET]["rulesets"] == []


@allure.title("CI の job が使用中のテスト環境は写さず、名前を出力して失敗する")
def test_add_skips_environment_in_use(env: Env) -> None:
    """作成済みのテスト環境を写し直すときのテストです。使用中の記録があるリポを渡す場合に、main と ruleset を書き換えず、リポの名前を出力して終了コード 1 で終了することを確認します。"""
    with given_step("作成済みのリポに、使用中の記録と ruleset がある"):
        env.state["installed"] = [TARGET]
        env.state["repos"][TARGET] = {
            "lock": "ci-lock: busy pecotcraft/pecot 100 1 [skip ci]",
            "rulesets": [{"id": 5, "name": "main"}],
        }
    with when_step("リポの名前を渡して実行する"):
        r = env.go(TARGET)
    with then_step("main と ruleset を書き換えず、リポの名前を出力して失敗する"):
        assert r.returncode == 1
        assert f"CI の job が使用中で、写していないリポ: {TARGET}" in r.stderr
        assert not env.has_main(TARGET)
        assert env.state["repos"][TARGET]["rulesets"] == [{"id": 5, "name": "main"}]


@allure.title("記録が「空き」の作成済みのテスト環境は、写し直す")
def test_add_copies_free_environment(env: Env) -> None:
    """作成済みのテスト環境を写し直すときのテストです。記録が「空き」のリポを渡す場合に、main を写すことを確認します。"""
    with given_step("作成済みのリポの記録が「空き」になっている"):
        env.state["installed"] = [TARGET]
        env.state["repos"][TARGET] = {"lock": "ci-lock: free [skip ci]", "rulesets": []}
    with when_step("リポの名前を渡して実行する"):
        r = env.go(TARGET)
    with then_step("main を写す"):
        assert r.returncode == 0, r.stderr
        assert env.has_main(TARGET)


@allure.title(
    "複製したボードの欄の選択肢が元の設定ファイルと合わないときは、main を写さずに失敗する"
)
def test_add_fails_when_board_options_differ(env: Env) -> None:
    """設定ファイルを書き換える処理のテストです。複製したボードに選択肢が 1 つ足りない場合に、main を写さず、終了コード 1 で終了することを確認します。"""
    with given_step("複製したボードに、選択肢 Pending が無い"):
        env.state["installed"] = [TARGET]
        env.state["drop"] = "Pending"
    with when_step("リポの名前を渡して実行する"):
        r = env.go(TARGET)
    with then_step("選択肢が合わないと出力して失敗し、main を写さない"):
        assert r.returncode == 1
        assert "欄の選択肢が" in r.stderr
        assert not env.has_main(TARGET)
