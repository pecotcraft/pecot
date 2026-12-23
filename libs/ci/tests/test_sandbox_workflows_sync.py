"""sandbox-workflows-sync.sh のテスト。gh のテストダブルは、pecot の main のファイルとテスト環境のワークフローを state.json に持つ。"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import run_attached  # noqa: E402

PECOT = "pecotcraft/pecot"
SANDBOX = "pecotcraft/env-a"
TEMPLATES = "plugins/pecot-workflow/cli/workflows"
OPS_SOURCE = "libs/ci/src/sandbox-ops.yml"
COPIED = ["pecot-board-sync.yml", "pecot-github-ops.yml", "pecot-handoff.yml", "pecot-review.yml"]
OPS = (
    "# テスト環境（ボード 0）\n"
    "jobs:\n"
    "  diff:\n"
    "    PECOT_SANDBOX_PROJECT_NUMBER: '0'\n"
    "  sweep:\n"
    "    PECOT_SANDBOX_PROJECT_NUMBER: '0'\n"
)

_FAKE_GH = r"""#!/usr/bin/env python3
import base64, hashlib, json, sys
from pathlib import Path

path = Path(__file__).resolve().parent.parent / "fake" / "state.json"
state = json.loads(path.read_text())
args = sys.argv[2:]
method, url, jq, body = "GET", "", "", None
i = 0
while i < len(args):
    a = args[i]
    if a == "-X":
        method = args[i + 1]; i += 2
    elif a == "-H":
        i += 2
    elif a == "--jq":
        jq = args[i + 1]; i += 2
    elif a == "--input":
        body = json.loads(sys.stdin.read()); i += 2
    else:
        url = a; i += 1
state["calls"].append(f"{method} {url}")

def blob_sha(data):
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()

def done(out="", code=0):
    path.write_text(json.dumps(state))
    print(out, file=sys.stderr if code else sys.stdout)
    sys.exit(code)

if state.get("fail") and state["fail"] in f"{method} {url}":
    done("gh: Server Error (HTTP 500)", 1)
pecot = "repos/pecotcraft/pecot/"
sandbox = "repos/pecotcraft/env-a/"
if url == pecot + "commits/main":
    done("abcdef1234567890")
if url.startswith(pecot + "contents/"):
    name = url[len(pecot + "contents/"):].split("?")[0]
    text = state["source"].get(name)
    if text is None:
        done("gh: Not Found (HTTP 404)", 1)
    sys.stdout.write(text); path.write_text(json.dumps(state)); sys.exit(0)
if url == sandbox + "contents/.github/workflows?ref=main":
    done(json.dumps([{"name": n, "sha": blob_sha(t.encode())} for n, t in state["workflows"].items()]))
if url == sandbox + "git/blobs" and method == "POST":
    data = base64.b64decode(body["content"])
    sha = blob_sha(data)
    state["blobs"][sha] = data.decode()
    done(sha)
if url == sandbox + "git/ref/heads/main":
    done("main-0")
if url == sandbox + "git/commits/main-0":
    done("tree-0")
if url == sandbox + "git/trees" and method == "POST":
    assert body["base_tree"] == "tree-0"
    state["tree"] = body["tree"]
    done("tree-1")
if url == sandbox + "git/commits" and method == "POST":
    assert body["tree"] == "tree-1" and body["parents"] == ["main-0"]
    state["message"] = body["message"]
    done("main-1")
if url == sandbox + "git/refs/heads/main" and method == "PATCH":
    assert body == {"sha": "main-1", "force": False}
    for entry in state["tree"]:
        state["workflows"][entry["path"].split("/")[-1]] = state["blobs"][entry["sha"]]
    state["updated"] = True
    done("{}")
done(f"unexpected: {method} {url}", 1)
"""


def template(name: str, version: str = "v2.2.0") -> str:
    return f"name: {name}\njobs:\n  run:\n    steps:\n      - uses: pecotcraft/pecot/actions/ops@pecot-actions/{version}\n"


def copy_of(name: str) -> str:
    return f"name: {name}\njobs:\n  run:\n    steps:\n      - uses: pecotcraft/pecot/actions/ops@main\n"


def ops_of(board: int) -> str:
    return OPS.replace("ボード 0", f"ボード {board}").replace("'0'", f"'{board}'")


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
        self.state: dict = {
            "source": {**{f"{TEMPLATES}/{n}": template(n) for n in COPIED}, OPS_SOURCE: OPS},
            "workflows": {**{n: copy_of(n) for n in COPIED}, "sandbox-ops.yml": ops_of(11)},
            "blobs": {},
            "calls": [],
        }

    def go(self, *args: str):
        (self.fake / "state.json").write_text(json.dumps(self.state))
        env = {**os.environ, "PATH": f"{self.bin}:{os.environ['PATH']}", "GH_TOKEN": "sandbox"}
        r = run_attached([str(self.script), *args], env=env, capture_output=True, text=True)
        self.state = json.loads((self.fake / "state.json").read_text())
        return r

    def writes(self) -> list[str]:
        return [c for c in self.state["calls"] if not c.startswith("GET ")]


@pytest.fixture
def env(tmp_path: Path, ci_dir: Path) -> Env:
    return Env(tmp_path, ci_dir / "bin" / "sandbox-workflows-sync.sh")


@allure.title("写しが main の中身と同じ場合は、何も書き込まずに終了コード 0 で終了する")
def test_no_difference_writes_nothing(env: Env) -> None:
    """写しを更新する `sandbox-workflows-sync.sh` のテストです。テスト環境の 5 つのファイルが main から作成した中身と同じ場合に、何も書き込まずに終了コード 0 で終了することを確認します。"""
    with given_step("テスト環境の 5 つのファイルと、main から作成した中身に差が無い"):
        pass
    with when_step("スクリプトを実行する"):
        r = env.go(SANDBOX, "11")
    with then_step("差が無いと出力し、何も書き込まない"):
        assert r.returncode == 0, r.stderr
        assert "差が無い" in r.stdout
        assert env.writes() == []


@allure.title("中身が異なるファイルだけを、1 つの commit で main に書き込む")
def test_changed_files_are_written_in_one_commit(env: Env) -> None:
    """写しを更新する `sandbox-workflows-sync.sh` のテストです。main でワークフロー 1 つと `sandbox-ops.yml` の元が変更された場合に、その 2 つだけを 1 つの commit で書き込むことを確認します。action の参照が `@main` に、ボードの番号がテスト環境の番号に置き換わることも確認します。"""
    with given_step("main の pecot-github-ops.yml と sandbox-ops.yml の元が、写しと異なる"):
        env.state["source"][f"{TEMPLATES}/pecot-github-ops.yml"] = (
            template("pecot-github-ops.yml", "v3.0.0") + "# 版 8\n"
        )
        env.state["source"][OPS_SOURCE] = OPS + "# new\n"
    with when_step("スクリプトを実行する"):
        r = env.go(SANDBOX, "11")
    with then_step("2 つのファイルだけを書き込み、題を cuj で始めない"):
        assert r.returncode == 0, r.stderr
        assert sorted(e["path"] for e in env.state["tree"]) == [
            ".github/workflows/pecot-github-ops.yml",
            ".github/workflows/sandbox-ops.yml",
        ]
        assert env.state["workflows"]["pecot-github-ops.yml"] == (
            copy_of("pecot-github-ops.yml") + "# 版 8\n"
        )
        assert env.state["workflows"]["sandbox-ops.yml"] == ops_of(11) + "# new\n"
        assert env.state["message"].startswith("chore: ")
        assert "abcdef1" in env.state["message"]
        assert len([c for c in env.writes() if c.endswith("git/commits")]) == 1


@allure.title("テスト環境に無いファイルは、新しく書き込む")
def test_missing_file_is_created(env: Env) -> None:
    """写しを更新する `sandbox-workflows-sync.sh` のテストです。テスト環境に `sandbox-ops.yml` が無い場合に、main の元から作成して書き込むことを確認します。"""
    with given_step("テスト環境に sandbox-ops.yml が無い"):
        del env.state["workflows"]["sandbox-ops.yml"]
    with when_step("スクリプトを実行する"):
        r = env.go(SANDBOX, "11")
    with then_step("sandbox-ops.yml を書き込む"):
        assert r.returncode == 0, r.stderr
        assert env.state["workflows"]["sandbox-ops.yml"] == ops_of(11)


@allure.title("main に sandbox-ops.yml の元が無い場合は、checkout のファイルから作成する")
def test_ops_source_falls_back_to_checkout(env: Env, ci_dir: Path) -> None:
    """写しを更新する `sandbox-workflows-sync.sh` のテストです。main に `sandbox-ops.yml` の元が無い（404）場合に、checkout の `libs/ci/src/sandbox-ops.yml` から作成することを確認します。元を追加する PR の CI が、この場合にあたります。"""
    with given_step("main に sandbox-ops.yml の元が無い"):
        del env.state["source"][OPS_SOURCE]
    with when_step("スクリプトを実行する"):
        r = env.go(SANDBOX, "11")
    with then_step("checkout のファイルのボードの番号を置き換えて書き込む"):
        assert r.returncode == 0, r.stderr
        local = (ci_dir / "src" / "sandbox-ops.yml").read_text(encoding="utf-8")
        written = env.state["workflows"]["sandbox-ops.yml"]
        assert written == local.replace("（ボード 0）", "（ボード 11）").replace(
            "PECOT_SANDBOX_PROJECT_NUMBER: '0'", "PECOT_SANDBOX_PROJECT_NUMBER: '11'"
        )
        assert written.count("PECOT_SANDBOX_PROJECT_NUMBER: '11'") == 2


@pytest.mark.parametrize(
    ("fail", "message"),
    [
        (f"GET repos/{PECOT}/contents/{TEMPLATES}/pecot-review.yml", "pecot-review.yml を読めない"),
        (f"GET repos/{PECOT}/contents/{OPS_SOURCE}", "sandbox-ops.yml を読めない"),
        (f"PATCH repos/{SANDBOX}/git/refs/heads/main", "main を更新できない"),
    ],
    ids=["read-template", "read-ops", "update-main"],
)
@allure.title("読み書きに失敗した場合（{param_id}）は、終了コード 1 で終了する")
def test_failure_exits_with_one(env: Env, fail: str, message: str) -> None:
    """写しを更新する `sandbox-workflows-sync.sh` のテストです。main の読み取りか、テスト環境の main の更新が失敗した場合に、失敗した操作を標準エラーに出力して、終了コード 1 で終了することを確認します。404 でない読み取りの失敗では、checkout のファイルを使用しないことも確認します。"""
    with given_step("main のワークフローが写しと異なり、API の 1 つが失敗する"):
        env.state["source"][f"{TEMPLATES}/pecot-handoff.yml"] += "# changed\n"
        env.state["fail"] = fail
    with when_step("スクリプトを実行する"):
        r = env.go(SANDBOX, "11")
    with then_step("終了コード 1 で終了し、main は更新されない"):
        assert r.returncode == 1, r.stdout
        assert message in r.stderr
        assert "updated" not in env.state


@pytest.mark.parametrize(
    "args",
    [[], [SANDBOX], [SANDBOX, "0"], ["other/repo", "3"], [PECOT, "1"]],
    ids=["none", "no-board", "zero", "other-owner", "pecot"],
)
@allure.title("引数が誤っている場合（{param_id}）は、API を呼び出さずに終了コード 2 で終了する")
def test_bad_arguments_exit_with_two(env: Env, args: list[str]) -> None:
    """写しを更新する `sandbox-workflows-sync.sh` のテストです。引数の数・リポの名前・ボードの番号が誤っている場合と、書き先に `pecotcraft/pecot` を渡した場合に、API を呼び出さずに終了コード 2 で終了することを確認します。"""
    with given_step("誤った引数がある"):
        pass
    with when_step("スクリプトを実行する"):
        r = env.go(*args)
    with then_step("終了コード 2 で終了し、API を呼び出さない"):
        assert r.returncode == 2, r.stdout
        assert env.state["calls"] == []
