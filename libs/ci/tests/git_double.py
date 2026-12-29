#!/usr/bin/env python3
"""git のテストダブル。`install` が PATH の先頭に配置し、テストは git の実物を使用しない。

GIT_DOUBLE_RESPONSES の JSON に引数の行があれば、その応答を返す。無ければ、ディレクトリに保存した状態で動く。
GIT_DOUBLE_REMOTES の JSON は、origin の URL ごとに、リモートの状態を保存したディレクトリを指定する。
GIT_DOUBLE_BEFORE_PUSH の JSON の配列の要素（パスと内容）は、push の直前に 1 つずつ、別の保管としてリモートに追加する。
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import sys
import uuid
from pathlib import Path

_STATE = "double.json"
_BRANCH = "refs/heads/pages-store"
_TRACKING = "refs/remotes/origin/pages-store"


def install(
    tmp_path: Path, responses: dict[str, dict[str, object]] | None = None
) -> dict[str, str]:
    """`git` を tmp_path/git-double/ に配置し、それを PATH の先頭に置く環境変数を返す。"""
    directory = tmp_path / "git-double"
    directory.mkdir(exist_ok=True)
    script = directory / "git"
    script.write_text(f'#!/bin/sh\nexec "{sys.executable}" "{Path(__file__).resolve()}" "$@"\n')
    script.chmod(0o755)
    env = {"PATH": f"{directory}{os.pathsep}{os.environ['PATH']}"}
    if responses is not None:
        table = directory / "responses.json"
        table.write_text(json.dumps(responses), encoding="utf-8")
        env["GIT_DOUBLE_RESPONSES"] = str(table)
    return env


def init_remote(remote: Path) -> None:
    remote.mkdir(parents=True, exist_ok=True)
    _save(remote, {"head": "", "commits": {}, "trees": {}})


def init_history(history: Path, main: list[str], outside: list[str]) -> None:
    """main に並ぶ commit と、main に無い commit を持つリポジトリの状態を作成する。"""
    history.mkdir(parents=True, exist_ok=True)
    _save(history, {"main": main, "outside": outside})


def remote_files(remote: Path) -> dict[str, str] | None:
    """リモートの保管用のブランチの内容。ブランチが無ければ None。"""
    state = _load(remote)
    if not state["head"]:
        return None
    return state["trees"][state["commits"][state["head"]]["tree"]]


def remote_log(remote: Path) -> list[str]:
    """保管用のブランチの先頭から親をたどった、commit の作者の一覧。"""
    state = _load(remote)
    authors: list[str] = []
    commit = state["head"]
    while commit:
        authors.append(state["commits"][commit]["author"])
        parents = state["commits"][commit]["parents"]
        commit = parents[0] if parents else ""
    return authors


def _load(directory: Path) -> dict:
    return json.loads((directory / _STATE).read_text(encoding="utf-8"))


def _save(directory: Path, state: dict) -> None:
    (directory / _STATE).write_text(json.dumps(state), encoding="utf-8")


def _work_files(cwd: Path) -> dict[str, str]:
    return {
        path.relative_to(cwd).as_posix(): path.read_text(encoding="utf-8")
        for path in sorted(cwd.rglob("*"))
        if path.is_file() and ".git" not in path.relative_to(cwd).parts
    }


def _fail(code: int, message: str) -> int:
    print(message, file=sys.stderr)
    return code


def _canned(args: list[str]) -> int | None:
    table = os.environ.get("GIT_DOUBLE_RESPONSES")
    if table is None:
        return None
    response = json.loads(Path(table).read_text(encoding="utf-8")).get(" ".join(args))
    if response is None:
        return _fail(99, f"git のテストダブルに応答が無い: {' '.join(args)}")
    sys.stdout.write(response.get("stdout", ""))
    sys.stderr.write(response.get("stderr", ""))
    return int(response.get("code", 0))


def _history(cwd: Path, args: list[str]) -> int:
    state = _load(cwd)
    older, newer = args[2], args[3]
    tip = state["main"][-1] if newer in ("main", "origin/main") else newer
    if older in state["outside"] or tip in state["outside"]:
        return 1
    return 0 if state["main"].index(older) <= state["main"].index(tip) else 1


def _remote_of(origin: str) -> Path:
    return Path(json.loads(os.environ.get("GIT_DOUBLE_REMOTES", "{}")).get(origin, origin))


def _store_before_push(shared: dict) -> None:
    pending = Path(os.environ.get("GIT_DOUBLE_BEFORE_PUSH", os.devnull))
    entries = json.loads(pending.read_text(encoding="utf-8") or "[]")
    if not entries:
        return
    files = {**shared["trees"][shared["commits"][shared["head"]]["tree"]], **entries[0]}
    commit = _commit(shared, _add_tree(shared, files), [shared["head"]], "other")
    shared["head"] = commit
    pending.write_text(json.dumps(entries[1:]), encoding="utf-8")


def _add_tree(shared: dict, files: dict[str, str]) -> str:
    tree = hashlib.sha1(json.dumps(files, sort_keys=True).encode()).hexdigest()
    shared["trees"][tree] = files
    return tree


def _commit(shared: dict, tree: str, parents: list[str], author: str) -> str:
    commit = uuid.uuid4().hex + uuid.uuid4().hex[:8]
    shared["commits"][commit] = {"tree": tree, "parents": parents, "author": author}
    return commit


def _clone(cwd: Path, args: list[str]) -> int:
    local = cwd / ".git"
    command = args[0]
    if command == "init":
        local.mkdir()
        _save(local, {"origin": "", "tracking": ""})
        return 0
    state = _load(local)
    if command == "remote":
        state["origin"] = args[3]
        _save(local, state)
        return 0
    remote = _remote_of(state["origin"])
    shared = _load(remote)
    if command == "fetch":
        if not shared["head"]:
            return _fail(128, "fatal: couldn't find remote ref refs/heads/pages-store")
        state["tracking"] = shared["head"]
        _save(local, state)
    elif command == "ls-remote":
        if not shared["head"]:
            return 2 if "--exit-code" in args else 0
        print(f"{shared['head']}\t{_BRANCH}")
    elif command == "rev-parse":
        target = args[1]
        print(state["tracking"] if target == _TRACKING else shared["commits"][target[:40]]["tree"])
    elif command == "checkout":
        for name, text in shared["trees"][shared["commits"][args[-1]]["tree"]].items():
            path = cwd / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
    elif command == "write-tree":
        tree = _add_tree(shared, _work_files(cwd))
        _save(remote, shared)
        print(tree)
    elif command == "commit-tree":
        parents = [args[i + 1] for i, arg in enumerate(args) if arg == "-p"]
        commit = _commit(shared, args[1], parents, os.environ.get("GIT_DOUBLE_AUTHOR", ""))
        _save(remote, shared)
        print(commit)
    elif command == "push":
        _store_before_push(shared)
        _save(remote, shared)
        lease = next(arg for arg in args if arg.startswith("--force-with-lease=")).rsplit(":", 1)[1]
        if shared["head"] != lease:
            return _fail(1, " ! [rejected] pages-store (stale info)")
        shared["head"] = args[-1].split(":", 1)[0]
        _save(remote, shared)
    elif command != "add":
        return _fail(99, f"git のテストダブルが知らない引数: {' '.join(args)}")
    return 0


def main(argv: list[str]) -> int:
    args = argv[1:]
    identity: dict[str, str] = {}
    while args[:1] == ["-c"]:
        key, _, value = args[1].partition("=")
        identity[key] = value
        args = args[2:]
    if "user.name" in identity:
        os.environ["GIT_DOUBLE_AUTHOR"] = f"{identity['user.name']} <{identity['user.email']}>"
    canned = _canned(args)
    if canned is not None:
        return canned
    cwd = Path.cwd()
    if args[:2] == ["merge-base", "--is-ancestor"]:
        return _history(cwd, args)
    if args[0] == "init":
        shutil.rmtree(cwd / ".git", ignore_errors=True)
    return _clone(cwd, args)


if __name__ == "__main__":
    sys.exit(main(sys.argv))
