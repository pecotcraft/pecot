"""sandbox-environment.sh のテスト。gh のテストダブルは、リポごとのブランチと commit を state.json に持つ。"""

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
A = "pecotcraft/env-a"
B = "pecotcraft/env-b"

_FAKE_GH = r"""#!/usr/bin/env python3
import json, os, sys
from pathlib import Path

path = Path(__file__).resolve().parent.parent / "fake" / "state.json"
state = json.loads(path.read_text())
args = sys.argv[2:]
method, url, fields, jq = "GET", "", {}, ""
i = 0
while i < len(args):
    a = args[i]
    if a == "-X":
        method = args[i + 1]; i += 2
    elif a in ("-f", "-F"):
        k, v = args[i + 1].split("=", 1); fields.setdefault(k, []).append(v); i += 2
    elif a == "--jq":
        jq = args[i + 1]; i += 2
    else:
        url = a; i += 1
state["calls"].append(f"{method} {url}")
state.setdefault("tokens", {})[url] = os.environ.get("GH_TOKEN", "")

def done(body, code=0):
    path.write_text(json.dumps(state))
    if code:
        print(body, file=sys.stderr); sys.exit(code)
    if jq == ".sha":
        print(body["sha"])
    elif jq == ".status":
        print(body["status"])
    elif jq == ".commit.tree.sha":
        print(body["commit"]["tree"]["sha"])
    else:
        print(json.dumps(body))
    sys.exit(0)

parts = url.split("/")
repo = "/".join(parts[1:3])
rest = "/".join(parts[3:])
if rest.startswith("actions/runs/"):
    status = state["runs"].get(f"{repo} {parts[5]} {parts[7]}")
    done({"status": status}) if status else done("gh: Not Found (HTTP 404)", 1)
r = state["repos"].get(repo)
if r is None:
    done("gh: Not Found (HTTP 404)", 1)
if rest == "git/ref/heads/ci-lock" and method == "GET":
    if state.get("fail_read") == repo:
        done("gh: Server Error (HTTP 500)", 1)
    done({"object": {"sha": r["tip"]}}) if r["tip"] else done("gh: Not Found (HTTP 404)", 1)
if rest.startswith("git/commits/") and method == "GET":
    done(r["commits"][parts[-1]])
if rest == "commits/main":
    done({"commit": {"tree": {"sha": "tree-main"}}})
if rest == "git/commits" and method == "POST":
    sha = f"c{len(r['commits']) + 1}"
    r["commits"][sha] = {
        "message": fields["message"][0],
        "tree": {"sha": fields["tree"][0]},
        "parents": fields.get("parents[]", []),
        "committer": {"date": state.get("now", "2026-12-23T00:00:00Z")},
    }
    done({"sha": sha})
if rest == "git/refs" and method == "POST":
    if r["tip"]:
        done("gh: Reference already exists (HTTP 422)", 1)
    r["tip"] = fields["sha"][0]
    done({})
if rest == "git/refs/heads/ci-lock" and method == "PATCH":
    sha = fields["sha"][0]
    race = state.get("race")
    if race == repo:
        state["race"] = None
        r["commits"]["other"] = {"message": "ci-lock: busy pecotcraft/pecot 999 1 [skip ci]", "tree": {"sha": "t"}, "parents": [r["tip"]], "committer": {"date": "2026-12-23T00:00:00Z"}}
        r["tip"] = "other"
    if r["commits"][sha]["parents"] != [r["tip"]] or fields["force"] != ["false"]:
        done("gh: Update is not a fast forward (HTTP 422)", 1)
    r["tip"] = sha
    done({})
done(f"unexpected: {method} {url}", 1)
"""


def commit(title: str, date: str = "2026-12-23T00:00:00Z") -> dict:
    return {
        "message": f"{title} [skip ci]",
        "tree": {"sha": "t"},
        "parents": [],
        "committer": {"date": date},
    }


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
        self.list = tmp_path / "environments.json"
        self.state: dict = {"repos": {}, "runs": {}, "calls": []}
        self.environments([(A, 11), (B, 12)])

    def environments(self, rows: list[tuple[str, int]]) -> None:
        self.list.write_text(json.dumps([{"repository": r, "project_number": n} for r, n in rows]))
        for r, _ in rows:
            self.state["repos"].setdefault(r, {"tip": "", "commits": {}})

    def tip(self, repo: str, title: str, date: str = "2026-12-23T00:00:00Z") -> None:
        self.state["repos"][repo] = {"tip": "c0", "commits": {"c0": commit(title, date)}}

    def run(self, run_id: int, attempt: int, status: str) -> None:
        self.state["runs"][f"{PECOT} {run_id} {attempt}"] = status

    def go(self, *args: str, run_id: int = 100, attempt: int = 1, **extra: str):
        (self.fake / "state.json").write_text(json.dumps(self.state))
        env = {
            **os.environ,
            "PATH": f"{self.bin}:{os.environ['PATH']}",
            "PECOT_SANDBOX_ENVIRONMENTS": str(self.list),
            "PECOT_SANDBOX_CLAIM_INTERVAL": "0",
            "PECOT_SANDBOX_CLAIM_TIMEOUT": "0",
            "GITHUB_REPOSITORY": PECOT,
            "GITHUB_RUN_ID": str(run_id),
            "GITHUB_RUN_ATTEMPT": str(attempt),
            "GH_TOKEN": "sandbox",
            "PECOT_RUN_TOKEN": "run",
            **extra,
        }
        r = run_attached([str(self.script), *args], env=env, capture_output=True, text=True)
        self.state = json.loads((self.fake / "state.json").read_text())
        return r

    def title(self, repo: str) -> str:
        r = self.state["repos"][repo]
        return r["commits"][r["tip"]]["message"]


@pytest.fixture
def env(tmp_path: Path, ci_dir: Path) -> Env:
    return Env(tmp_path, ci_dir / "bin" / "sandbox-environment.sh")


def chosen(repo: str, project: int) -> str:
    return f"repository={repo}\nproject_number={project}\n"


@allure.title("names を指定すると、一覧のリポの名前を owner を除いて 1 行に 1 つ出力する")
def test_names_lists_repository_names(env: Env) -> None:
    """テスト環境の一覧からリポの名前を取り出す `names` のテストです。一覧に 2 つのリポがある場合に、owner を除いた名前を一覧の順に出力することを確認します。"""
    with given_step("一覧にテスト環境が 2 つある"):
        pass
    with when_step("names を実行する"):
        r = env.go("names")
    with then_step("2 つの名前を一覧の順に出力する"):
        assert (r.returncode, r.stdout) == (0, "env-a\nenv-b\n")


@allure.title(
    "使用中を記録するブランチが無いテスト環境では、ブランチを作成してそのテスト環境を選ぶ"
)
def test_claim_creates_branch_when_missing(env: Env) -> None:
    """初めて使用するテスト環境を選ぶ `claim` のテストです。ブランチ `ci-lock` が存在しない場合に、ブランチを作成して使用中と記録し、そのテスト環境を出力することを確認します。"""
    with given_step("どのテスト環境にもブランチ `ci-lock` が無い"):
        pass
    with when_step("claim を実行する"):
        r = env.go("claim")
    with then_step("1 つ目のテスト環境を出力し、使用中と記録する"):
        assert (r.returncode, r.stdout) == (0, chosen(A, 11)), r.stderr
        assert env.title(A) == f"ci-lock: busy {PECOT} 100 1 [skip ci]"


@allure.title(
    "記録が「空き」のテスト環境を選び、先頭の commit を親にした commit で使用中と記録する"
)
def test_claim_takes_free_environment(env: Env) -> None:
    """空いているテスト環境を選ぶ `claim` のテストです。記録が「空き」の場合に、先頭の commit を親にした commit を作成して、そのテスト環境を出力することを確認します。"""
    with given_step("1 つ目のテスト環境の記録が「空き」"):
        env.tip(A, "ci-lock: free")
    with when_step("claim を実行する"):
        r = env.go("claim")
    with then_step("1 つ目のテスト環境を出力し、作成した commit の親が前の先頭になる"):
        assert (r.returncode, r.stdout) == (0, chosen(A, 11)), r.stderr
        assert env.state["repos"][A]["commits"][env.state["repos"][A]["tip"]]["parents"] == ["c0"]


@allure.title("実行中の run が使用しているテスト環境を選ばず、次の空いているテスト環境を選ぶ")
def test_claim_skips_environment_in_use(env: Env) -> None:
    """ほかの job が使用しているテスト環境を避ける `claim` のテストです。1 つ目が実行中の run の使用中で 2 つ目が「空き」の場合に、2 つ目を出力し、1 つ目の記録を変更しないことを確認します。"""
    with given_step("1 つ目は実行中の run が使用中で、2 つ目は「空き」"):
        env.tip(A, f"ci-lock: busy {PECOT} 7 1")
        env.run(7, 1, "in_progress")
        env.tip(B, "ci-lock: free")
    with when_step("claim を実行する"):
        r = env.go("claim")
    with then_step("2 つ目のテスト環境を出力し、1 つ目の記録は変わらない"):
        assert (r.returncode, r.stdout) == (0, chosen(B, 12)), r.stderr
        assert env.title(A) == f"ci-lock: busy {PECOT} 7 1 [skip ci]"


@allure.title("使用中の記録の run が終了していると、そのテスト環境を選ぶ")
def test_claim_takes_environment_whose_run_finished(env: Env) -> None:
    """異常終了した job の記録が残ったテスト環境を選ぶ `claim` のテストです。使用中の記録の run が終了している場合に、そのテスト環境を出力し、API ごとのトークンを使い分けることを確認します。"""
    with given_step("1 つ目の使用中の記録の run が終了している"):
        env.tip(A, f"ci-lock: busy {PECOT} 7 1")
        env.run(7, 1, "completed")
    with when_step("claim を実行する"):
        r = env.go("claim")
    with then_step("1 つ目のテスト環境を出力する"):
        assert (r.returncode, r.stdout) == (0, chosen(A, 11)), r.stderr
    with then_step("run はこのリポのトークンで、テスト環境はテスト環境のトークンで読む"):
        tokens = env.state["tokens"]
        assert tokens[f"repos/{PECOT}/actions/runs/7/attempts/1"] == "run"
        assert {token for url, token in tokens.items() if "/git/" in url} == {"sandbox"}


@allure.title("再実行した attempt が使用中のテスト環境は、前の attempt が終了していても選ばない")
def test_claim_keeps_environment_of_rerun_attempt(env: Env) -> None:
    """再実行した run の記録を読む `claim` のテストです。記録の attempt が実行中の場合に、同じ run の前の attempt が終了していても、そのテスト環境を選ばずに終了コード 1 で終了することを確認します。"""
    with given_step("テスト環境は 1 つで、attempt 2 が使用中、attempt 1 は終了している"):
        env.environments([(A, 11)])
        env.tip(A, f"ci-lock: busy {PECOT} 7 2")
        env.run(7, 1, "completed")
        env.run(7, 2, "in_progress")
    with when_step("claim を待ち時間の上限 0 秒で実行する"):
        r = env.go("claim")
    with then_step("何も出力せず、終了コード 1 で終了する"):
        assert (r.returncode, r.stdout) == (1, ""), r.stderr


@allure.title("run を読めない使用中の記録が上限の秒数より古いと、そのテスト環境を選ぶ")
def test_claim_takes_old_record_when_run_unreadable(env: Env) -> None:
    """run を読めない記録の扱いを確かめる `claim` のテストです。使用中の記録の run が API で読めず、記録の日時が上限の秒数より古い場合に、そのテスト環境を出力することを確認します。"""
    with given_step("テスト環境は 1 つで、2020 年の使用中の記録の run を読めない"):
        env.environments([(A, 11)])
        env.tip(A, f"ci-lock: busy {PECOT} 7 1", date="2020-01-01T00:00:00Z")
    with when_step("claim を実行する"):
        r = env.go("claim")
    with then_step("そのテスト環境を出力する"):
        assert (r.returncode, r.stdout) == (0, chosen(A, 11)), r.stderr


@allure.title("run を読めない使用中の記録が上限の秒数より新しいと、そのテスト環境を選ばない")
def test_claim_keeps_recent_record_when_run_unreadable(env: Env) -> None:
    """run を読めない記録の扱いを確かめる `claim` のテストです。使用中の記録の run が API で読めず、記録の日時が上限の秒数より新しい場合に、終了コード 1 で終了することを確認します。"""
    with given_step("テスト環境は 1 つで、未来の日時の使用中の記録の run を読めない"):
        env.environments([(A, 11)])
        env.tip(A, f"ci-lock: busy {PECOT} 7 1", date="2999-01-01T00:00:00Z")
    with when_step("claim を待ち時間の上限 0 秒で実行する"):
        r = env.go("claim")
    with then_step("終了コード 1 で終了する"):
        assert r.returncode == 1


@allure.title("ほかの job が先にブランチを進めたテスト環境を選ばず、次のテスト環境を選ぶ")
def test_claim_moves_on_when_other_job_advances_first(env: Env) -> None:
    """2 つの job が同じテスト環境を同時に選ぼうとしたときの `claim` のテストです。ブランチの更新を GitHub が fast-forward でないとして断った場合に、次のテスト環境を出力することを確認します。"""
    with given_step("2 つとも「空き」で、1 つ目はほかの job が先にブランチを進める"):
        env.tip(A, "ci-lock: free")
        env.tip(B, "ci-lock: free")
        env.state["race"] = A
    with when_step("claim を実行する"):
        r = env.go("claim")
    with then_step("2 つ目のテスト環境を出力し、1 つ目の先頭はほかの job の commit のまま"):
        assert (r.returncode, r.stdout) == (0, chosen(B, 12)), r.stderr
        assert env.state["repos"][A]["tip"] == "other"


@allure.title("ブランチを読めないテスト環境を選ばず、次のテスト環境を選ぶ")
def test_claim_moves_on_when_environment_unreadable(env: Env) -> None:
    """API の失敗があるときの `claim` のテストです。1 つ目のテスト環境のブランチの読み取りが HTTP 500 で失敗した場合に、2 つ目のテスト環境を出力することを確認します。"""
    with given_step("2 つとも「空き」で、1 つ目のブランチの読み取りが失敗する"):
        env.tip(A, "ci-lock: free")
        env.tip(B, "ci-lock: free")
        env.state["fail_read"] = A
    with when_step("claim を実行する"):
        r = env.go("claim")
    with then_step("2 つ目のテスト環境を出力する"):
        assert (r.returncode, r.stdout) == (0, chosen(B, 12)), r.stderr


@allure.title("同じ run が使用中のテスト環境が 2 つあっても、run の状態を 1 回だけ読む")
def test_claim_reads_run_status_once_per_run(env: Env) -> None:
    """空きを待つ `claim` が run の状態を読む回数のテストです。同じ実行中の run が 2 つのテスト環境を使用している場合に、run の状態の読み出しが 1 回だけであることを確認します。"""
    with given_step("2 つとも同じ実行中の run が使用中"):
        for repo in (A, B):
            env.tip(repo, f"ci-lock: busy {PECOT} 7 1")
        env.run(7, 1, "in_progress")
    with when_step("claim を待ち時間の上限 0 秒で実行する"):
        r = env.go("claim")
    with then_step("run の状態を 1 回だけ読み、終了コード 1 で終了する"):
        assert r.returncode == 1
        assert [c for c in env.state["calls"] if "/actions/runs/" in c] == [
            f"GET repos/{PECOT}/actions/runs/7/attempts/1"
        ]


@allure.title("すべてのテスト環境が使用中のまま待ち時間の上限を超えると、終了コード 1 で終了する")
def test_claim_fails_after_timeout_when_all_in_use(env: Env) -> None:
    """空きを待つ `claim` のテストです。すべてのテスト環境を実行中の run が使用している場合に、上限の秒数の後に、空いているテスト環境が無いと表示して終了コード 1 で終了することを確認します。"""
    with given_step("2 つとも実行中の run が使用中"):
        for repo in (A, B):
            env.tip(repo, f"ci-lock: busy {PECOT} 7 1")
        env.run(7, 1, "in_progress")
    with when_step("claim を待ち時間の上限 0 秒で実行する"):
        r = env.go("claim")
    with then_step("何も出力せず、空いているテスト環境が無いと表示して終了コード 1 で終了する"):
        assert (r.returncode, r.stdout) == (1, "")
        assert "空いているテスト環境が無い" in r.stderr


@allure.title("残す数より多くテスト環境が空いていると、空いているテスト環境を選ぶ")
def test_claim_takes_environment_when_more_than_keep_free(env: Env) -> None:
    """空きを残して選ぶ `claim` のテストです。残す数が 1 で、2 つのテスト環境がどちらも「空き」の場合に、1 つ目のテスト環境を出力することを確認します。"""
    with given_step("2 つのテスト環境がどちらも「空き」"):
        env.tip(A, "ci-lock: free")
        env.tip(B, "ci-lock: free")
    with when_step("残す数を 1 にして claim を実行する"):
        r = env.go("claim", PECOT_SANDBOX_CLAIM_KEEP_FREE="1")
    with then_step("1 つ目のテスト環境を出力する"):
        assert (r.returncode, r.stdout) == (0, chosen(A, 11)), r.stderr


@allure.title("空いているテスト環境が残す数以下だと、選ばずに終了コード 1 で終了する")
def test_claim_leaves_environments_when_free_is_not_more_than_keep_free(env: Env) -> None:
    """空きを残して選ぶ `claim` のテストです。残す数が 1 で、空いているテスト環境が 1 つだけの場合に、記録を変更せずに終了コード 1 で終了することを確認します。"""
    with given_step("1 つ目はこの run が使用中で、2 つ目は「空き」"):
        env.tip(A, f"ci-lock: busy {PECOT} 100 1")
        env.run(100, 1, "in_progress")
        env.tip(B, "ci-lock: free")
    with when_step("残す数を 1 にして claim を実行する"):
        r = env.go("claim", PECOT_SANDBOX_CLAIM_KEEP_FREE="1")
    with then_step("何も出力せず、2 つ目の記録は「空き」のまま、終了コード 1 で終了する"):
        assert (r.returncode, r.stdout) == (1, ""), r.stderr
        assert env.title(B) == "ci-lock: free [skip ci]"


@allure.title("release は、この job が使用中と記録したテスト環境を「空き」に戻す")
def test_release_marks_own_environment_free(env: Env) -> None:
    """テストの後にテスト環境を返す `release` のテストです。使用中の記録がこの job の run のものである場合に、記録を「空き」に変更することを確認します。"""
    with given_step("1 つ目の使用中の記録が、この job の run のもの"):
        env.tip(A, f"ci-lock: busy {PECOT} 100 1")
    with when_step("release を 1 つ目のテスト環境に実行する"):
        r = env.go("release", A)
    with then_step("記録が「空き」になる"):
        assert r.returncode == 0, r.stderr
        assert env.title(A) == "ci-lock: free [skip ci]"


@allure.title("release は、ほかの run が使用中と記録したテスト環境の記録を変更しない")
def test_release_leaves_environment_taken_by_other_run(env: Env) -> None:
    """ほかの job に引き継がれたテスト環境への `release` のテストです。使用中の記録がほかの run のものである場合に、記録を変更せずに終了コード 0 で終了することを確認します。"""
    with given_step("1 つ目の使用中の記録が、ほかの run のもの"):
        env.tip(A, f"ci-lock: busy {PECOT} 200 1")
    with when_step("release を 1 つ目のテスト環境に実行する"):
        r = env.go("release", A)
    with then_step("記録は変わらず、終了コード 0 で終了する"):
        assert r.returncode == 0, r.stderr
        assert env.title(A) == f"ci-lock: busy {PECOT} 200 1 [skip ci]"


@allure.title("一覧の形が違うと、終了コード 2 で終了する（{param_id}）")
@pytest.mark.parametrize(
    "rows",
    [
        pytest.param([], id="空の一覧"),
        pytest.param(
            [{"repository": "other/repo", "project_number": 1}], id="pecotcraft でないリポ"
        ),
        pytest.param([{"repository": A, "project_number": "1"}], id="文字列のボードの番号"),
        pytest.param(
            [{"repository": A, "project_number": 1}, {"repository": A, "project_number": 2}],
            id="同じリポが 2 つ",
        ),
    ],
)
def test_rejects_malformed_list(env: Env, rows: list) -> None:
    """テスト環境の一覧の形を確認する処理のテストです。一覧が空の場合や、リポの名前・ボードの番号の形が違う場合に、終了コード 2 で終了することを確認します。"""
    with given_step("形の違う一覧がある"):
        env.list.write_text(json.dumps(rows))
    with when_step("names を実行する"):
        r = env.go("names")
    with then_step("終了コード 2 で終了する"):
        assert r.returncode == 2


@allure.title("リポの一覧の 1 行目は、pecot-ci-sandbox とボード 33 になっている")
def test_repository_list_has_ci_sandbox(ci_dir: Path) -> None:
    """リポで管理するテスト環境の一覧のテストです。1 行目が `pecotcraft/pecot-ci-sandbox` とボード 33 であることを確認します。"""
    with given_step("リポの一覧のファイルがある"):
        path = ci_dir / "src" / "sandbox-environments.json"
    with when_step("一覧を読む"):
        rows = json.loads(path.read_text())
    with then_step("1 行目が pecot-ci-sandbox とボード 33 になっている"):
        assert rows[0] == {"repository": "pecotcraft/pecot-ci-sandbox", "project_number": 33}
