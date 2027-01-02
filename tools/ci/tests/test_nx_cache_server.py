"""nx-cache-server.mjs のテスト。

nx 公式の self-hosted HTTP リモートキャッシュの口（GET/PUT /v1/cache/{hash}）を、実サーバに HTTP で当てて確かめる。
さらに実 nx を一時リポで動かし、1 回目の PUT と、ローカルを消した 2 回目のリモートからの再生を確かめる。
"""

from __future__ import annotations

import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from collections.abc import Iterator
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import attach_output, read_output, run_attached  # noqa: E402

_REPO_ROOT = Path(__file__).resolve().parents[3]
_SERVER = _REPO_ROOT / "tools" / "ci" / "bin" / "nx-cache-server.mjs"
_TOKEN = "secret-token"

pytestmark = [
    allure.feature("CI-WORKFLOW-CI"),
    pytest.mark.skipif(shutil.which("node") is None, reason="node が無い"),
    pytest.mark.component_integration,
]


class _Server:
    def __init__(self, proc: subprocess.Popen, dir: Path, port: int) -> None:
        self.proc = proc
        self.dir = dir
        self.url = f"http://127.0.0.1:{port}"

    def request(
        self, method: str, path: str, body: bytes | None = None, token: str | None = _TOKEN
    ) -> tuple[int, bytes]:
        req = urllib.request.Request(self.url + path, data=body, method=method)
        if token is not None:
            req.add_header("Authorization", f"Bearer {token}")
        try:
            with urllib.request.urlopen(req, timeout=10) as res:
                return res.status, res.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()

    def stop(self) -> str:
        self.proc.send_signal(signal.SIGTERM)
        out, err = self.proc.communicate(timeout=10)
        attach_output(" ".join(map(str, self.proc.args)), out, err, self.proc.returncode)
        return out


def _start(dir: Path, port_file: Path, used_file: Path | None = None) -> _Server:
    extra = [f"--used-file={used_file}"] if used_file else []
    proc = subprocess.Popen(
        ["node", str(_SERVER), f"--dir={dir}", f"--port-file={port_file}", *extra],
        env={**os.environ, "NX_SELF_HOSTED_REMOTE_CACHE_ACCESS_TOKEN": _TOKEN},
        stdout=subprocess.PIPE,
        text=True,
    )
    for _ in range(100):
        if port_file.exists() and port_file.read_text().strip():
            return _Server(proc, dir, int(port_file.read_text()))
        time.sleep(0.1)
    proc.kill()
    raise AssertionError("サーバが port を書かなかった")


@pytest.fixture
def server(tmp_path: Path) -> Iterator[_Server]:
    srv = _start(tmp_path / "store", tmp_path / "port")
    yield srv
    if srv.proc.poll() is None:
        srv.proc.kill()
        srv.proc.communicate()


@allure.title("存在しない hash を GET すると、404 を返す")
def test_get_miss_is_404(server: _Server) -> None:
    """`nx-cache-server.mjs` の `GET /v1/cache/{hash}` のテストです。保存されていない hash を指定した場合に、ステータス 404 を返すことを確認します。"""
    with given_step("何も保存していないキャッシュサーバがある"):
        cache_server = server
    with when_step("存在しない hash を GET する"):
        status = cache_server.request("GET", "/v1/cache/abc123")[0]
    with then_step("404 を返す"):
        assert status == 404


@allure.title("PUT した内容を GET すると、同じバイト列を返す")
def test_put_then_get_returns_stored_bytes(server: _Server) -> None:
    """`PUT /v1/cache/{hash}` で保存した内容の、読み出しのテストです。同じ hash の `GET` が 200 と保存したバイト列を返し、ストアに `abc123.tar.gz` の 1 ファイルだけが残ることを確認します。"""
    with given_step("何も保存していないキャッシュサーバがある"):
        assert list(server.dir.iterdir()) == []
    with when_step("hash abc123 に内容を PUT し、同じ hash を GET する"):
        put_status = server.request("PUT", "/v1/cache/abc123", b"tarball")[0]
        status, body = server.request("GET", "/v1/cache/abc123")
    with then_step(
        "PUT が 200、GET が 200 と保存したバイト列を返し、ストアにはそのファイルだけが残る"
    ):
        assert put_status == 200
        assert (status, body) == (200, b"tarball")
        assert (server.dir / "abc123.tar.gz").read_bytes() == b"tarball"
        assert [p.name for p in server.dir.iterdir()] == ["abc123.tar.gz"]


@allure.title("すでに存在する hash を PUT すると、409 を返し、元の内容を保つ")
def test_put_existing_is_409_and_keeps_content(server: _Server) -> None:
    """同じ hash に 2 回 `PUT` するテストです。2 回目が 409 を返し、`GET` の結果は 1 回目の内容のままであることを確認します。"""
    with given_step("hash abc123 に内容 first を保存済みのキャッシュサーバがある"):
        server.request("PUT", "/v1/cache/abc123", b"first")
    with when_step("同じ hash に別の内容を PUT し、その hash を GET する"):
        put_status = server.request("PUT", "/v1/cache/abc123", b"second")[0]
        body = server.request("GET", "/v1/cache/abc123")[1]
    with then_step("PUT が 409 を返し、GET は最初の内容を返す"):
        assert put_status == 409
        assert body == b"first"


@allure.title("トークンが {token} のとき、GET と PUT の両方で 401 を返し、何も保存しない")
@pytest.mark.parametrize("token", [None, "wrong"])
def test_bad_token_is_401(server: _Server, token: str | None) -> None:
    """`Authorization` のトークンがない場合と、誤っている場合のテストです。`GET` と `PUT` のどちらも 401 を返し、ストアに何も保存しないことを確認します。"""
    with given_step(
        f"Authorization のトークンが {token} で、何も保存していないキャッシュサーバがある"
    ):
        cache_server = server
    with when_step("そのトークンで GET と PUT を実行する"):
        get_status = cache_server.request("GET", "/v1/cache/abc123", token=token)[0]
        put_status = cache_server.request("PUT", "/v1/cache/abc123", b"x", token=token)[0]
    with then_step("どちらも 401 を返し、ストアに何も保存しない"):
        assert get_status == 401
        assert put_status == 401
        assert not list(cache_server.dir.iterdir())


@allure.title("hash に {bad} のような英数字以外の文字があると、400 を返し、何も保存しない")
@pytest.mark.parametrize("bad", ["a.b", "..", "a%2Fb", "a-b"])
def test_non_alphanumeric_hash_is_400(server: _Server, bad: str) -> None:
    """hash に `.` や `-`、エンコードしたスラッシュなど、英数字以外の文字を含める場合のテストです。`GET` と `PUT` のどちらも 400 を返し、ストアに何も保存しないことを確認します。"""
    with given_step(
        f"英数字以外の文字を含む hash {bad} と、何も保存していないキャッシュサーバがある"
    ):
        cache_server = server
    with when_step("その hash で GET と PUT を実行する"):
        get_status = cache_server.request("GET", f"/v1/cache/{bad}")[0]
        put_status = cache_server.request("PUT", f"/v1/cache/{bad}", b"x")[0]
    with then_step("どちらも 400 を返し、ストアに何も保存しない"):
        assert get_status == 400
        assert put_status == 400
        assert not list(cache_server.dir.iterdir())


@allure.title("SIGTERM を受けると、GET と PUT の件数を 1 行で出力して終了する")
def test_summary_line_on_sigterm(server: _Server) -> None:
    """`GET` の命中と未命中、`PUT` を実行したあとに、SIGTERM を送るテストです。標準出力に `GET hit=1 miss=1 PUT=1 conflict=0 保存=1` の 1 行を出力することを確認します。"""
    with given_step(
        "PUT を 1 回、GET の命中を 1 回、GET の未命中を 1 回実行したキャッシュサーバがある"
    ):
        server.request("PUT", "/v1/cache/abc123", b"x")
        server.request("GET", "/v1/cache/abc123")
        server.request("GET", "/v1/cache/zzz")
    with when_step("サーバに SIGTERM を送る"):
        output = server.stop()
    with then_step("GET と PUT の件数を 1 行で出力する"):
        assert "GET hit=1 miss=1 PUT=1 conflict=0 保存=1" in output


@allure.title("POST と DELETE は、405 を返し、何も保存しない")
def test_other_methods_are_405(server: _Server) -> None:
    """`POST` と `DELETE` で `/v1/cache/abc123` を呼ぶテストです。どちらも 405 を返し、ストアに何も保存しないことを確認します。"""
    with given_step("何も保存していないキャッシュサーバがある"):
        cache_server = server
    with when_step("POST と DELETE で同じパスを呼び出す"):
        statuses = [
            cache_server.request(method, "/v1/cache/abc123", b"x" if method == "POST" else None)[0]
            for method in ("POST", "DELETE")
        ]
    with then_step("どちらも 405 を返し、ストアに何も保存しない"):
        assert statuses == [405, 405]
        assert not list(cache_server.dir.iterdir())


@allure.title("{path} のようなキャッシュ以外のパスは、GET と PUT の両方で 404 を返す")
@pytest.mark.parametrize("path", ["/", "/v1/other/abc", "/v1/cache/", "/v1/cache/a/b"])
def test_other_paths_are_404(server: _Server, path: str) -> None:
    """`/v1/cache/{hash}` の形ではないパスを呼ぶテストです。`GET` と `PUT` のどちらも 404 を返すことを確認します。"""
    with given_step(f"キャッシュの形ではないパス {path} と、キャッシュサーバがある"):
        cache_server = server
    with when_step("そのパスで GET と PUT を実行する"):
        get_status = cache_server.request("GET", path)[0]
        put_status = cache_server.request("PUT", path, b"x")[0]
    with then_step("どちらも 404 を返す"):
        assert get_status == 404
        assert put_status == 404


@allure.title("同じ hash への PUT が同時に 8 件あっても、成功するのは 1 件だけにする")
def test_concurrent_puts_one_wins(server: _Server) -> None:
    """同じ hash に、1 MB の内容を 8 件同時に `PUT` するテストです。200 が 1 件、409 が 7 件で、ストアに `race.tar.gz` の 1 ファイルだけが残ることを確認します。"""
    with given_step("1 MB の内容と、何も保存していないキャッシュサーバがある"):
        codes: list[int] = []
        body = b"x" * 1_000_000

        def put() -> None:
            codes.append(server.request("PUT", "/v1/cache/race", body)[0])

    with when_step("同じ hash へ 8 件の PUT を同時に実行する"):
        threads = [threading.Thread(target=put) for _ in range(8)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
    with then_step("200 が 1 件、409 が 7 件で、ストアにファイルが 1 つだけ残る"):
        assert sorted(codes) == [200] + [409] * 7
        assert [p.name for p in server.dir.iterdir()] == ["race.tar.gz"]


@allure.title("PUT の途中で接続を切っても、一時ファイルを残さない")
def test_aborted_put_leaves_no_temp_file(server: _Server) -> None:
    """`Content-Length` が 100 のリクエストを、5 バイトだけ送って切断するテストです。ストアに、一時ファイルを含めて何も残らないことを確認します。"""
    with given_step("何も保存していないキャッシュサーバがある"):
        port = int(server.url.rsplit(":", 1)[1])
    with when_step("Content-Length が 100 の PUT を、5 バイトだけ送って切断する"):
        with socket.create_connection(("127.0.0.1", port)) as s:
            s.sendall(
                f"PUT /v1/cache/cut HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer {_TOKEN}\r\n"
                "Content-Length: 100\r\n\r\nshort".encode()
            )
        time.sleep(1)
    with then_step("ストアに一時ファイルが残らない"):
        assert not list(server.dir.iterdir())


@allure.title("ストアに書き込めないと、PUT は 409 ではなく 500 を返す")
@pytest.mark.skipif(os.geteuid() == 0, reason="root は書き込み権限を無視する")
def test_unwritable_store_is_500_not_409(server: _Server) -> None:
    """ストアのディレクトリの権限を `500`（書き込み不可）にして、`PUT` するテストです。ステータスが 409 ではなく 500 になることを確認します。"""
    with given_step("ストアのディレクトリが書き込み不可のキャッシュサーバがある"):
        server.dir.chmod(0o500)
    try:
        with when_step("hash abc123 に内容を PUT する"):
            status = server.request("PUT", "/v1/cache/abc123", b"x")[0]
        with then_step("409 ではなく 500 を返す"):
            assert status == 500
    finally:
        server.dir.chmod(0o700)


@allure.title("--used-file には、GET で命中した hash と PUT で保存した hash だけを書く")
def test_used_file_lists_hits_and_puts_only(tmp_path: Path) -> None:
    """`--used-file` を指定して起動し、`GET` の命中と未命中、新規と既存の hash への `PUT` を実行するテストです。終了後のファイルに、命中した `old1` と新規に保存した `new1` だけが 1 回ずつ書かれ、一時ファイルが残らないことを確認します。"""
    with given_step("--used-file を指定し、old1 と old2 が保存済みのキャッシュサーバがある"):
        used = tmp_path / "used.txt"
        srv = _start(tmp_path / "store", tmp_path / "port", used)
        (srv.dir / "old1.tar.gz").write_bytes(b"o")
        (srv.dir / "old2.tar.gz").write_bytes(b"o")
    with when_step("命中と未命中の GET、新規と既存の hash への PUT を実行して、サーバを止める"):
        srv.request("GET", "/v1/cache/old1")
        srv.request("GET", "/v1/cache/old1")
        srv.request("GET", "/v1/cache/missing")
        srv.request("PUT", "/v1/cache/new1", b"n")
        srv.request("PUT", "/v1/cache/new1", b"n")
        srv.request("PUT", "/v1/cache/old2", b"n")
        srv.stop()
    with then_step("使った hash のファイルに、命中した hash と新規に保存した hash だけが書かれる"):
        assert sorted(read_output(used).splitlines()) == ["new1", "old1"]
        assert not list(tmp_path.glob("used.txt.tmp"))


@allure.title("--used-file を指定しないと、used のファイルを作らない")
def test_no_used_file_without_arg(server: _Server, tmp_path: Path) -> None:
    """`--used-file` を指定せずに起動して、`PUT` したあとに終了するテストです。`used` で始まるファイルが作られないことを確認します。"""
    with given_step("--used-file を指定せずに起動したキャッシュサーバがある"):
        cache_server = server
    with when_step("hash abc123 に内容を PUT して、サーバを止める"):
        cache_server.request("PUT", "/v1/cache/abc123", b"x")
        cache_server.stop()
    with then_step("used で始まるファイルが作られない"):
        assert not any(p.name.startswith("used") for p in tmp_path.iterdir())


@allure.title("ストアのディレクトリが存在しなくても、SIGTERM を受けると終了コード 0 で終了する")
def test_sigterm_exits_when_store_is_gone(server: _Server) -> None:
    """ストアのディレクトリを削除してから、SIGTERM を送るテストです。サーバが終了コード 0 で終了することを確認します。"""
    with given_step("ストアのディレクトリを削除したキャッシュサーバを用意する"):
        shutil.rmtree(server.dir)
    with when_step("サーバに SIGTERM を送る"):
        server.stop()
    with then_step("サーバが終了コード 0 で終了する"):
        assert server.proc.returncode == 0


@allure.title("必須の引数を渡さずに起動すると、終了コード 2 で終了する")
def test_missing_args_exit_2() -> None:
    """`nx-cache-server.mjs` を引数なしで起動するテストです。終了コード 2 で終了することを確認します。"""
    with given_step("nx-cache-server.mjs がある"):
        command = ["node", str(_SERVER)]
    with when_step("引数なしでサーバを起動する"):
        result = run_attached(command, capture_output=True, text=True, timeout=10)
    with then_step("終了コード 2 で終了する"):
        assert result.returncode == 2


@allure.title("実際の nx は、1 回目の結果を PUT し、ローカルを分けた 2 回目はリモートから再生する")
def test_real_nx_puts_then_replays_from_remote(tmp_path: Path, git_repo, git) -> None:
    """実際の `nx` を一時リポジトリで 2 回実行するテストです。1 回目の結果がサーバに `PUT` され、ローカルのキャッシュを分けた 2 回目の出力に `remote cache` が含まれることを確認します。"""
    nx_bin = _REPO_ROOT / "node_modules" / ".bin" / "nx"
    if not nx_bin.exists():
        pytest.skip("node_modules/.bin/nx が無い（npm ci 前）")
    with given_step(
        "echo を実行する test の target を持つ nx のリポジトリと、キャッシュサーバがある"
    ):
        repo = git_repo("nxrepo", initial_branch="main")
        (repo / "package.json").write_text('{"name": "fx", "private": true}\n')
        (repo / "nx.json").write_text(json.dumps({"targetDefaults": {"test": {"cache": True}}}))
        (repo / "fx").mkdir()
        (repo / "fx" / "project.json").write_text(
            json.dumps(
                {
                    "name": "fx",
                    "targets": {
                        "test": {"executor": "nx:run-commands", "options": {"command": "echo hi"}}
                    },
                }
            )
        )
        (repo / "fx" / "src.txt").write_text("v0\n")
        (repo / ".gitignore").write_text("node_modules/\n.nx/\n")
        (repo / "node_modules").symlink_to(_REPO_ROOT / "node_modules")
        git(repo, "add", "-A")
        git(repo, "commit", "-q", "-m", "chore: init")
        srv = _start(tmp_path / "store", tmp_path / "port")
    try:
        with when_step("実際の nx を、ローカルのキャッシュを分けて 2 回実行する"):

            def run_nx(state: str) -> str:
                env = {
                    **os.environ,
                    "NX_DAEMON": "false",
                    "NX_CACHE_DIRECTORY": str(tmp_path / state / "cache"),
                    "NX_WORKSPACE_DATA_DIRECTORY": str(tmp_path / state / "data"),
                    "NX_SELF_HOSTED_REMOTE_CACHE_SERVER": srv.url,
                    "NX_SELF_HOSTED_REMOTE_CACHE_ACCESS_TOKEN": _TOKEN,
                }
                env.pop("NX_SKIP_NX_CACHE", None)
                result = run_attached(
                    [str(nx_bin), "run", "fx:test", "--outputStyle=static"],
                    cwd=repo,
                    capture_output=True,
                    text=True,
                    timeout=120,
                    env=env,
                )
                assert result.returncode == 0, result.stdout + result.stderr
                return result.stdout + result.stderr

            run_nx("first")
            deadline = time.time() + 15
            while time.time() < deadline and not list((tmp_path / "store").glob("*.tar.gz")):
                time.sleep(0.2)
            stored = list((tmp_path / "store").glob("*.tar.gz"))
            second = run_nx("second")
        with then_step(
            "1 回目の結果がサーバに PUT され、2 回目の出力にリモートからの再生が含まれる"
        ):
            assert stored, "1 回目の結果が PUT されていない"
            assert "remote cache" in second, second
    finally:
        srv.stop()
