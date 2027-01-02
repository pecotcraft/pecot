"""sandbox-repo.sh のテスト。gh のテストダブルは、組織のリポと run の状態と、返すエラーを state.json に持つ。"""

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

pytestmark = [allure.feature("CI-WORKFLOW-CI"), pytest.mark.component_integration]

TEMPLATES = "plugins/pecot-workflow/cli/workflows"
COPIED = ["pecot-board-sync.yml", "pecot-github-ops.yml", "pecot-handoff.yml", "pecot-review.yml"]
NAME = "pecot-ci-tmp-700-2-1"
REPO = f"repos/pecotcraft/{NAME}"
CREATE_REPO = "POST orgs/pecotcraft/repos"
CREATE_RULESET = f"POST {REPO}/rulesets"
CREATE_VARIABLE = f"POST {REPO}/actions/variables PECOT_REVIEW_MODEL"
LINK = "POST graphql link"
OUTPUT = f"repository=pecotcraft/{NAME}\nproject_number=33\n"
EMPTY = "unexpected end of JSON input"

_FAKE_GH = r"""#!/usr/bin/env python3
import json, os, re, sys
from pathlib import Path

path = Path(__file__).resolve().parent.parent / "fake" / "state.json"
state = json.loads(path.read_text())
args = sys.argv[2:]
method, url, body, fields, include = "", "", None, {}, False
i = 0
while i < len(args):
    a = args[i]
    if a == "-X":
        method = args[i + 1]; i += 2
    elif a in ("-H", "--jq"):
        i += 2
    elif a == "-i":
        include = True; i += 1
    elif a in ("-f", "-F"):
        key, _, value = args[i + 1].partition("="); fields[key] = value; i += 2
    elif a == "--input":
        source = args[i + 1]
        body = json.loads(sys.stdin.read() if source == "-" else Path(source).read_text()); i += 2
    else:
        url = a; i += 1
method = method or ("POST" if fields else "GET")
call = f"{method} {url}" + (" link" if "linkProjectV2ToRepository" in fields.get("query", "") else "")
if url.endswith("/actions/variables"):
    call += f" {body['name']}"
state["calls"].append(call)
failure = next((f for f in state["failures"] if f["request"] == call and f["times"] != 0), None)
if failure:
    failure["times"] -= 1

def respond(status, out, error, code):
    path.write_text(json.dumps(state))
    if include and status:
        sys.stdout.write(f"HTTP/2.0 {status} Status\nContent-Type: application/json\r\n\r\n")
    sys.stdout.write(out)
    if error:
        print(error, file=sys.stderr)
    sys.exit(code)

def respond_failure():
    respond(failure["status"], failure["body"], failure["error"], failure["code"])

def done(out="", code=0, status=200):
    if failure:
        respond_failure()
    if code:
        found = re.search(r"HTTP (\d+)", out)
        respond(int(found[1]) if found else status, '{"message": "error"}', out, code)
    respond(status, out + "\n", "", 0)

if failure and not failure["applied"]:
    respond_failure()
pecot = "repos/pecotcraft/pecot/"
if url == "orgs/pecotcraft/repos" and method == "POST":
    if fields["name"] in state["repos"]:
        done("gh: Repository creation failed. (HTTP 422)\nname already exists on this account", 1)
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
    respond(200, state["source"][name], "", 0)
if url.startswith(pecot + "actions/runs/"):
    status = state["runs"].get(url[len(pecot + "actions/runs/"):])
    assert os.environ["GH_TOKEN"] == "run"
    done(status, 0) if status else done("gh: Not Found (HTTP 404)", 1)
if url == "graphql":
    if "linkProjectV2ToRepository" in fields["query"]:
        if state.get("linked"):
            done("gh: Repository is already linked to this project", 1)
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
    if "ruleset" in repo:
        done("gh: Validation Failed (HTTP 422)\nName must be unique", 1)
    repo["ruleset"] = body
    done("{}")
if rest == "actions/variables" and method == "POST":
    assert all(isinstance(value, str) for value in body.values())
    variables = repo.setdefault("variables", {})
    if body["name"] in variables:
        done("gh: Already exists - Variable already exists (HTTP 409)", 1)
    variables[body["name"]] = body["value"]
    done("{}", status=201)
if rest.startswith("actions/variables/"):
    found = rest.split("/")[-1] in repo.get("variables", {})
    done("{}") if found else done("gh: Not Found (HTTP 404)", 1)
if rest == "rulesets?includes_parents=false":
    done(repo["ruleset"]["name"] if "ruleset" in repo else "")
done(f"unexpected: {method} {url}", 1)
"""

_FAKE_SLEEP = """#!/usr/bin/env bash
echo "$1" >> "$(dirname "$0")/../fake/sleeps"
"""


class Env:
    def __init__(self, tmp_path: Path, script: Path) -> None:
        self.fake = tmp_path / "fake"
        self.fake.mkdir()
        gh = tmp_path / "bin" / "gh"
        gh.parent.mkdir()
        gh.write_text(_FAKE_GH)
        gh.chmod(0o755)
        sleep = gh.parent / "sleep"
        sleep.write_text(_FAKE_SLEEP)
        sleep.chmod(0o755)
        self.bin = gh.parent
        self.script = script
        workflow = "jobs:\n  run:\n    steps:\n      - uses: pecotcraft/pecot/actions/ops@pecot-actions/v2.2.0\n"
        self.state: dict = {
            "source": {f"{TEMPLATES}/{n}": workflow for n in COPIED},
            "repos": {},
            "runs": {},
            "blobs": [],
            "calls": [],
            "failures": [],
        }

    def fail(
        self,
        request: str,
        error: str = "gh: Bad Gateway (HTTP 502)",
        *,
        status: int | None = 502,
        body: str = '{"message": "Bad Gateway"}',
        code: int = 1,
        times: int = 1,
        applied: bool = False,
    ) -> None:
        """request に返すエラーを追加する。times が負の値なら返し続け、applied なら処理の完了の後に返す。"""
        self.state["failures"].append(
            {
                "request": request, "error": error, "status": status, "body": body,
                "code": code, "times": times, "applied": applied,
            }
        )  # fmt: skip

    def count(self, request: str) -> int:
        return self.state["calls"].count(request)

    def sleeps(self) -> list[str]:
        path = self.fake / "sleeps"
        return path.read_text().split() if path.exists() else []

    def go(self, *args: str, run: bool = True, **extra: str):
        (self.fake / "state.json").write_text(json.dumps(self.state))
        env = {
            **os.environ,
            "PATH": f"{self.bin}:{os.environ['PATH']}",
            "GH_TOKEN": "sandbox",
            "PECOT_RUN_TOKEN": "run",
        }
        env.pop("GITHUB_RUN_ID", None)
        env.pop("GITHUB_RUN_ATTEMPT", None)
        env.pop("GITHUB_EVENT_NAME", None)
        if run:
            env |= {"GITHUB_RUN_ID": "700", "GITHUB_RUN_ATTEMPT": "2"}
        env |= extra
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
        assert r.stdout == OUTPUT
        repo = env.state["repos"][NAME]
        assert repo["fields"]["visibility"] == "public"
        files = env.files(NAME)
        assert {f".github/workflows/{n}" for n in [*COPIED, "ci.yml", "codeql.yml"]} <= set(files)
        assert "sandbox-ops.yml" not in "".join(files)
        assert (
            "uses: pecotcraft/pecot/packages/pecot-actions/ops@main"
            in files[".github/workflows/pecot-review.yml"]
        )
        config = json.loads(files[".pecot/config/projects/github.com_pecotcraft_33.json"])
        assert config["repositories"][0]["name"] == NAME
        assert files["README.md"].startswith(f"# {NAME}\n")
        assert repo["settings"]["allow_squash_merge"] is True
        assert repo["ruleset"]["name"] == "main"
        assert env.state["linked"] == ["board-33", "node-1"]


@allure.title(
    "{event} の実行で create を呼び出すと、実行中の commit のワークフローと action を書き込む"
)
@pytest.mark.parametrize("event", ["pull_request", "merge_group"])
def test_create_copies_the_tested_commit(env: Env, event: str) -> None:
    """マージの前の CI で `sandbox-repo.sh create` を呼び出すテストです。main を読まず、`GITHUB_SHA` の commit のワークフローを写し、action の参照も同じ commit にすることを確認します。"""
    with given_step(f"{event} の実行の commit がある"):
        sha = "0123456789abcdef0123456789abcdef01234567"
    with when_step("create に連番 1 を渡して実行する"):
        r = env.go("create", "1", GITHUB_EVENT_NAME=event, GITHUB_SHA=sha)
    with then_step("実行中の commit のワークフローと action を書き込む"):
        assert r.returncode == 0, r.stderr
        assert env.count("GET repos/pecotcraft/pecot/commits/main") == 0
        sources = [c for c in env.state["calls"] if "/contents/" in c]
        assert sources and all(c.endswith(f"?ref={sha}") for c in sources)
        review = env.files(NAME)[".github/workflows/pecot-review.yml"]
        assert f"uses: pecotcraft/pecot/packages/pecot-actions/ops@{sha}" in review


@allure.title("create は、自動レビューと引き継ぎの、テスト環境用の変数を、作成したリポに登録する")
def test_create_registers_test_variables(env: Env) -> None:
    """リポを作成する `sandbox-repo.sh create` の、変数の登録のテストです。自動レビューと引き継ぎのモデル・effort・起動を許可する bot の値を、作成したリポの変数に登録することを確認します。"""
    with given_step("run の id に 700、attempt に 2 を渡す"):
        pass
    with when_step("create に連番 1 を渡して実行する"):
        r = env.go("create", "1")
    with then_step("モデルは haiku、effort は low、bot は CI の App の値で登録する"):
        assert r.returncode == 0, r.stderr
        bots = '["pecot-ci-sandbox-writer[bot]"]'
        assert env.state["repos"][NAME].get("variables") == {
            "PECOT_REVIEW_MODEL": "haiku",
            "PECOT_REVIEW_EFFORT": "low",
            "PECOT_REVIEW_ALLOWED_BOTS": bots,
            "PECOT_HANDOFF_MODEL": "haiku",
            "PECOT_HANDOFF_EFFORT": "low",
            "PECOT_HANDOFF_ALLOWED_BOTS": bots,
        }


@allure.title("create は、リポを作成できないと、何も出力せずに終了コード 1 で終了する")
def test_create_fails_when_repository_cannot_be_created(env: Env) -> None:
    """リポを作成する `sandbox-repo.sh create` のテストです。リポの作成の要求が失敗した場合に、リポの名前を出力せずに終了コード 1 で終了することを確認します。"""
    with given_step("リポの作成の要求が失敗する"):
        env.fail(CREATE_REPO, times=-1)
    with when_step("create に連番 1 を渡して実行する"):
        r = env.go("create", "1")
    with then_step("何も出力せずに終了コード 1 で終了する"):
        assert r.returncode == 1
        assert r.stdout == ""
        assert "作成できない" in r.stderr


@allure.title("create は、{case}と、同じ要求を 1 秒後に再送して作成を完了する")
@pytest.mark.parametrize(
    ("case", "request_name", "failure"),
    [
        (
            "ruleset の作成に本文の無い 502 が 1 回返る",
            CREATE_RULESET,
            {"error": EMPTY, "body": ""},
        ),
        ("tree の作成に JSON の 502 が 1 回返る", f"POST {REPO}/git/trees", {}),
        (
            "blob の作成に本文を読めない 201 が 1 回返る",
            f"POST {REPO}/git/blobs",
            {"error": EMPTY, "status": 201, "body": ""},
        ),
        (
            "main の読み取りに 409 が 1 回返る",
            f"GET {REPO}/git/ref/heads/main",
            {"error": "gh: Git Repository is empty. (HTTP 409)", "status": 409},
        ),
        (
            "commit の作成で接続が 1 回失敗する",
            f"POST {REPO}/git/commits",
            {"error": "error connecting to api.github.com", "status": None, "body": ""},
        ),
        (
            "ボードの読み取りに GraphQL の一時的なエラーが 1 回返る",
            "POST graphql",
            {
                "error": "gh: Something went wrong while executing your query on 2026-12-31.",
                "status": 200,
                "body": '{"errors": []}',
            },
        ),
    ],
    ids=["ruleset-502", "tree-502", "blob-201", "ref-409", "commit-connection", "graphql"],
)
def test_create_resends_after_transient_error(
    env: Env, case: str, request_name: str, failure: dict
) -> None:
    """リポを作成する `sandbox-repo.sh create` の、要求の再送のテストです。GitHub が一時的なエラーを 1 回返した場合に、1 秒後に同じ要求を再送し、main・ruleset・ボードへのリンクの書き込みを完了することを確認します。"""
    with given_step(case):
        env.fail(request_name, **failure)
    with when_step("create に連番 1 を渡して実行する"):
        r = env.go("create", "1")
    with then_step("1 秒後に 1 回だけ再送し、リポとボードを出力する"):
        assert r.returncode == 0, r.stderr
        assert r.stdout == OUTPUT
        assert env.sleeps() == ["1"]
        assert env.state["repos"][NAME]["main"] == "main-1"
        assert env.state["repos"][NAME]["ruleset"]["name"] == "main"
        assert env.state["linked"] == ["board-33", "node-1"]


@allure.title(
    "create は、{target}の作成の完了の後に 502 が返ると、作成済みであることを確認し、再送せずに続行する"
)
@pytest.mark.parametrize(
    ("target", "request_name"),
    [
        ("リポ", CREATE_REPO),
        ("ruleset", CREATE_RULESET),
        ("変数 PECOT_REVIEW_MODEL ", CREATE_VARIABLE),
    ],
    ids=["repository", "ruleset", "variable"],
)
def test_create_continues_when_already_created(env: Env, target: str, request_name: str) -> None:
    """リポを作成する `sandbox-repo.sh create` の、作成の確認のテストです。GitHub が作成を完了した後に 502 を返した場合に、作成の要求を 1 回だけ送信して、残りの処理を完了することを確認します。"""
    with given_step(f"{target}の作成の完了の後に 502 が返る"):
        env.fail(request_name, applied=True)
    with when_step("create に連番 1 を渡して実行する"):
        r = env.go("create", "1")
    with then_step("作成の要求を再送せずに、リポとボードを出力する"):
        assert r.returncode == 0, r.stderr
        assert r.stdout == OUTPUT
        assert env.count(request_name) == 1
        assert env.sleeps() == []


@allure.title(
    "create は、{target}の作成の再送に {status} が返ると、作成済みであることを確認して続行する"
)
@pytest.mark.parametrize(
    ("target", "request_name", "lookup", "status"),
    [
        ("リポ", CREATE_REPO, f"GET {REPO}", 422),
        ("ruleset", CREATE_RULESET, f"GET {REPO}/rulesets?includes_parents=false", 422),
        (
            "変数 PECOT_REVIEW_MODEL ",
            CREATE_VARIABLE,
            f"GET {REPO}/actions/variables/PECOT_REVIEW_MODEL",
            409,
        ),
    ],
    ids=["repository", "ruleset", "variable"],
)
def test_create_continues_when_resend_is_rejected_as_duplicate(
    env: Env, target: str, request_name: str, lookup: str, status: int
) -> None:
    """リポを作成する `sandbox-repo.sh create` の、作成の再送のテストです。作成の完了の後のエラーと、作成済みかの確認のエラーが続いた場合に、再送への作成済みのエラーを失敗とせず、もう一度確認して残りの処理を完了することを確認します。"""
    with given_step(f"{target}の作成の完了の後に 502 が返り、作成済みかの確認にも 502 が返る"):
        env.fail(request_name, applied=True)
        env.fail(lookup)
    with when_step("create に連番 1 を渡して実行する"):
        r = env.go("create", "1")
    with then_step(f"再送への {status} の後に作成済みであることを確認し、リポとボードを出力する"):
        assert r.returncode == 0, r.stderr
        assert r.stdout == OUTPUT
        assert env.count(request_name) == 2


@allure.title(
    "create は、ボードへのリンクの再送に、リンク済みのエラーが返ると、リンクを完了として終了する"
)
def test_create_accepts_already_linked_board(env: Env) -> None:
    """リポを作成する `sandbox-repo.sh create` の、ボードへのリンクのテストです。リンクの完了の後に 502 が返り、再送にリンク済みのエラーが返った場合に、終了コード 0 で終了することを確認します。"""
    with given_step("ボードへのリンクの完了の後に 502 が返る"):
        env.fail(LINK, applied=True)
    with when_step("create に連番 1 を渡して実行する"):
        r = env.go("create", "1")
    with then_step("リンクを 1 回再送し、リポとボードを出力する"):
        assert r.returncode == 0, r.stderr
        assert r.stdout == OUTPUT
        assert env.count(LINK) == 2


@allure.title(
    "create は、{target}の作成に 502 が返り続けると、3 回再送した後に、作成できなかったものとステータスコードを出力して失敗する"
)
@pytest.mark.parametrize(
    ("target", "request_name"),
    [
        ("リポ", CREATE_REPO),
        ("blob", f"POST {REPO}/git/blobs"),
        ("tree", f"POST {REPO}/git/trees"),
        ("commit", f"POST {REPO}/git/commits"),
        ("ruleset", CREATE_RULESET),
        ("変数 PECOT_REVIEW_MODEL ", CREATE_VARIABLE),
    ],
    ids=["repository", "blob", "tree", "commit", "ruleset", "variable"],
)
def test_create_fails_after_three_resends(env: Env, target: str, request_name: str) -> None:
    """リポを作成する `sandbox-repo.sh create` の、再送の上限のテストです。本文の無い 502 が返り続ける場合に、1 秒後・4 秒後・9 秒後に再送し、作成できなかったものの名前とステータスコードを標準エラー出力に出力して、終了コード 1 で終了することを確認します。"""
    with given_step(f"{target}の作成に、本文の無い 502 が返り続ける"):
        env.fail(request_name, EMPTY, body="", times=-1)
    with when_step("create に連番 1 を渡して実行する"):
        r = env.go("create", "1")
    with then_step("4 回目の要求の後に、名前とステータスコードを出力して失敗する"):
        assert r.returncode == 1
        assert r.stdout == ""
        assert env.count(request_name) == 4
        assert env.sleeps() == ["1", "4", "9"]
        [error] = [line for line in r.stderr.splitlines() if line.startswith("error: ")]
        assert "作成できない" in error
        assert (NAME if target == "リポ" else target) in error
        assert f"{EMPTY} (HTTP 502)" in error


@allure.title("create は、リポの作成に{case}が返ると、再送せずに失敗する")
@pytest.mark.parametrize(
    ("case", "failure"),
    [
        ("422 ", {"error": "gh: Validation Failed (HTTP 422)", "status": 422}),
        ("429 ", {"error": "gh: Too Many Requests (HTTP 429)", "status": 429}),
        (
            "認証のエラー",
            {"error": "To get started with GitHub CLI", "status": None, "body": "", "code": 4},
        ),
    ],
    ids=["422", "429", "auth"],
)
def test_create_does_not_resend_permanent_error(env: Env, case: str, failure: dict) -> None:
    """リポを作成する `sandbox-repo.sh create` の、再送しないエラーのテストです。再送しても結果の変わらないエラーと、レート制限のエラーが返った場合に、作成の要求を 1 回だけ送信して終了コード 1 で終了することを確認します。"""
    with given_step(f"リポの作成に{case}が返る"):
        env.fail(CREATE_REPO, times=-1, **failure)
    with when_step("create に連番 1 を渡して実行する"):
        r = env.go("create", "1")
    with then_step("再送せずに、エラーの内容を出力して失敗する"):
        assert r.returncode == 1
        assert env.state["calls"] == [CREATE_REPO]
        assert failure["error"] in r.stderr


@allure.title(
    "create は、ボードへのリンクに一時的でない GraphQL のエラーが返ると、再送せずに失敗する"
)
def test_create_does_not_resend_graphql_error(env: Env) -> None:
    """リポを作成する `sandbox-repo.sh create` の、GraphQL のエラーのテストです。ステータスコードが 200 で、権限の不足のエラーが返った場合に、リンクの要求を 1 回だけ送信して終了コード 1 で終了することを確認します。"""
    with given_step("ボードへのリンクに、権限の不足のエラーが返る"):
        error = "gh: Resource not accessible by integration"
        env.fail(LINK, error, status=200, times=-1)
    with when_step("create に連番 1 を渡して実行する"):
        r = env.go("create", "1")
    with then_step("再送せずに、エラーの内容を出力して失敗する"):
        assert r.returncode == 1
        assert env.count(LINK) == 1
        assert "Resource not accessible by integration" in r.stderr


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


@allure.title(
    "sweep は、削除の完了の後に 502 が返り、再送に 404 が返ると、削除を完了として終了する"
)
def test_sweep_accepts_missing_repository_after_resend(env: Env) -> None:
    """残ったリポを削除する `sandbox-repo.sh sweep` の、削除の再送のテストです。削除の完了の後に 502 が返り、再送に 404 が返った場合に、終了コード 0 で終了することを確認します。"""
    with given_step("終了した run のリポがあり、削除の完了の後に 502 が返る"):
        env.state["repos"][NAME] = {"created_at": "2026-01-01T00:00:00Z"}
        env.state["runs"] = {"700/attempts/2": "completed"}
        env.fail(f"DELETE {REPO}", applied=True)
    with when_step("sweep を実行する"):
        r = env.go("sweep", run=False)
    with then_step("削除を 1 回再送し、終了コード 0 で終了する"):
        assert r.returncode == 0, r.stderr
        assert env.state["repos"] == {}
        assert env.count(f"DELETE {REPO}") == 2


@allure.title("sweep は、run の読み取りに 502 が 1 回返っても、実行中の run の古いリポを削除しない")
def test_sweep_keeps_running_repository_after_transient_error(env: Env) -> None:
    """残ったリポを削除する `sandbox-repo.sh sweep` の、run の読み取りのテストです。作成から 3 時間たったリポで、run の読み取りが 1 回失敗した場合に、読み取りを再送し、実行中の run のリポを残すことを確認します。"""
    with given_step("実行中の run の古いリポがあり、run の読み取りに 502 が 1 回返る"):
        env.state["repos"][NAME] = {"created_at": "2026-01-01T00:00:00Z"}
        env.state["runs"] = {"700/attempts/2": "in_progress"}
        env.fail("GET repos/pecotcraft/pecot/actions/runs/700/attempts/2")
    with when_step("sweep を実行する"):
        r = env.go("sweep", run=False)
    with then_step("リポを削除せずに、終了コード 0 で終了する"):
        assert r.returncode == 0, r.stderr
        assert list(env.state["repos"]) == [NAME]
        assert env.count(f"DELETE {REPO}") == 0


@allure.title("sweep は、run の読み取りに 502 が返り続けると、古いリポでも削除せずに残す")
def test_sweep_keeps_old_repository_when_run_state_is_unknown(env: Env) -> None:
    """残ったリポを削除する `sandbox-repo.sh sweep` の、run の読み取りのテストです。作成から 3 時間たったリポで、再送の後も run の読み取りが失敗した場合に、リポを残して、エラーの内容を標準エラー出力に出力することを確認します。"""
    with given_step("実行中の run の古いリポがあり、run の読み取りに 502 が返り続ける"):
        env.state["repos"][NAME] = {"created_at": "2026-01-01T00:00:00Z"}
        env.state["runs"] = {"700/attempts/2": "in_progress"}
        env.fail("GET repos/pecotcraft/pecot/actions/runs/700/attempts/2", times=-1)
    with when_step("sweep を実行する"):
        r = env.go("sweep", run=False)
    with then_step("リポを削除せずに、run を読めないことを出力する"):
        assert r.returncode == 0, r.stderr
        assert list(env.state["repos"]) == [NAME]
        assert f"{NAME} の run を読めない" in r.stderr
        assert "HTTP 502" in r.stderr
