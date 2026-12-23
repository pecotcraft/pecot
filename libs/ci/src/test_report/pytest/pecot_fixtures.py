"""pytest の共通の fixture。libs/ci/bin/run-pytest.sh が `-p pecot_fixtures` で読み込む。

hook（.githooks/tests/）と CI の処理（libs/ci/tests/）のテストが共有する。
内容は GIT_* の隔離・一時の git のリポの作成・nx のスタブの配置・Allure のラベル。
"""

from __future__ import annotations

import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Callable
from pathlib import Path
from typing import Any, cast

import allure
import pytest

# pre-push 配下の GIT_* が temp repo の git 操作へ漏れるのを防ぐため、autouse の fixture が GIT_ 始まりを一括で剥がす。
# hooks/conftest.py と違い、.githooks 側は GIT_CONFIG_GLOBAL を足す pass2 を持たないので、7 キー限定にしない。

# push の範囲を決める env（lib/push-range.sh が読む）。引き継ぐと temp repo の base 解決が実リポの値で上書きされる (#1225)。
_PUSH_RANGE_ENV = ("PECOT_VERSION_PLAN_BASE", "PRE_COMMIT_FROM_REF", "PRE_COMMIT_TO_REF")

# CI の run-pr-checks.sh が立てる env。引き継ぐと、手元の既定を確かめるテストが CI の動きで落ちる。
_CI_ENV = (
    "PECOT_NX_CI",
    "PECOT_NX_PARALLEL",
    "NX_SKIP_NX_CACHE",
    "NO_PREV",
    "PECOT_CI_SUMMARY",
    "PECOT_CI_IMAGE",
    "PECOT_CI_NX_CACHE",
    "NX_SELF_HOSTED_REMOTE_CACHE_SERVER",
    "NX_SELF_HOSTED_REMOTE_CACHE_ACCESS_TOKEN",
    "SKIP",
    # tests の job が 1 テストスイートを動かすときに渡す。
    "PECOT_NX_LANE",
    "CHECKS_LANE",
    "CHECKS_NAME",
    "CHECKS_SLUG",
    "CHECKS_PART",
    "PECOT_TEST_SHARD",
    "PECOT_NX_LINT_GROUP",
    "PECOT_CI_BROWSER",
)


# 外の nx の task が渡す変数。引き継ぐと、テストの nx が外の task の中と見なされる。
_NX_TASK_ENV = (
    "NX_TASK_TARGET_PROJECT",
    "NX_TASK_TARGET_TARGET",
    "NX_TASK_TARGET_CONFIGURATION",
    "NX_TASK_HASH",
    "LERNA_PACKAGE_NAME",
    "NX_WORKSPACE_ROOT",
    "NX_TERMINAL_OUTPUT_PATH",
    "NX_TERMINAL_CAPTURE_STDERR",
    "NX_STREAM_OUTPUT",
    "NX_PREFIX_OUTPUT",
    "NX_FORKED_TASK_EXECUTOR",
    "NX_PROFILE",
    "NX_LOAD_DOT_ENV_FILES",
    "NX_BASE",
    "NX_HEAD",
)


_nx_state_roots: list[str] = []

# Allure の結果に付けるラベル。run.sh が nx のテストスイートから動いたときに -o で渡す。
_REPORT_LABELS = {"pecot_report_project": "project", "pecot_report_lane": "lane"}


def pytest_addoption(parser: pytest.Parser) -> None:
    for name, label in _REPORT_LABELS.items():
        parser.addini(name, f"Allure の結果に付ける {label} のラベル", default="")


def _repo_root(path: Path, fallback: Path, found: dict[Path, Path]) -> Path:
    # conftest を一時ディレクトリへ写して動かすテストでは nx.json が無く、pytest の rootpath にする。
    directory = path.parent
    if directory not in found:
        found[directory] = next(
            (
                parent
                for parent in [directory, *directory.parents]
                if (parent / "nx.json").is_file()
            ),
            fallback,
        )
    return found[directory]


def _hierarchy_labels(
    config: pytest.Config, item: pytest.Item, found: dict[Path, Path]
) -> dict[str, str]:
    story = item.path.relative_to(_repo_root(item.path, config.rootpath, found)).as_posix()
    return {
        "epic": config.getini("pecot_report_project"),
        "feature": Path(story).parent.as_posix(),
        "story": story,
    }


def _layer(
    item: pytest.Item,
    projects: dict[Path, Path | None],
    tables: dict[Path, list[tuple[str, str]]],
) -> str:
    # テストレベルは project の root の test-levels.txt で決める（.claude/rules/test-levels.md の「test-levels.txt」）。
    if any(m.kwargs.get("label_type") == "layer" for m in item.iter_markers("allure_label")):
        return ""
    directory = item.path.parent
    if directory not in projects:
        projects[directory] = next(
            (p for p in [directory, *directory.parents] if (p / "project.json").is_file()), None
        )
    project = projects[directory]
    if project is None:
        return ""
    if project not in tables:
        table = project / "test-levels.txt"
        lines = table.read_text(encoding="utf-8").splitlines() if table.is_file() else []
        fields = [
            line.split() for line in lines if line.strip() and not line.strip().startswith("#")
        ]
        tables[project] = [(field[0], field[1]) for field in fields if len(field) == 2]
    relative = item.path.relative_to(project).as_posix()
    hits = [
        (len(path), layer)
        for layer, path in tables[project]
        if relative == path or (path.endswith("/") and relative.startswith(path))
    ]
    return max(hits)[1] if hits else ""


def _has_severity(item: pytest.Item) -> bool:
    # allure-pytest の allure_labels() と同じく、関数・クラス・モジュールの印を見る。
    return any(
        mark.kwargs.get("label_type") == "severity"
        for mark in item.iter_markers(name="allure_label")
    )


def pytest_collection_modifyitems(config: pytest.Config, items: list[pytest.Item]) -> None:
    labels = {label: config.getini(name) for name, label in _REPORT_LABELS.items()}
    if not any(labels.values()):
        return
    # allure.label は型を持たない。allure-pytest では pytest の印を返す。
    mark = cast("Callable[[str, str], pytest.MarkDecorator]", allure.label)  # pyright: ignore[reportUnknownMemberType]
    found: dict[Path, Path] = {}
    projects: dict[Path, Path | None] = {}
    tables: dict[Path, list[tuple[str, str]]] = {}
    for item in items:
        layer = {"layer": _layer(item, projects, tables)}
        for label, value in {**labels, **_hierarchy_labels(config, item, found), **layer}.items():
            if value:
                item.add_marker(mark(label, value))
        # この plugin が動く githooks・ci のテストスイートは、重大度の表で minor の project。
        if labels["project"] and not _has_severity(item):
            item.add_marker(mark("severity", "minor"))


# 実行全体で同じ値を、Allure のレポートのメタデータに出すファイル。
_ENVIRONMENT_FILE = "environment.properties"
_CONTROL_ESCAPES = {"\t": "\\t", "\n": "\\n", "\f": "\\f", "\r": "\\r"}
# os-release(5) の読む順と、行の形・エスケープの外し方。行の形は platform.freedesktop_os_release と同じ。
_OS_RELEASE_PATHS = ("/etc/os-release", "/usr/lib/os-release")
_OS_RELEASE_LINE = re.compile(r"^(?P<name>[a-zA-Z0-9_]+)=(?P<quote>[\"']?)(?P<value>.*)(?P=quote)$")
_OS_RELEASE_UNESCAPE = re.compile(r"\\([\\\$\"\'`])")


def _alluredir(config: pytest.Config) -> Path | None:
    value = cast("str | None", config.getoption("allure_report_dir", None))
    return config.invocation_params.dir / value if value else None


def _os_name() -> str:
    # freedesktop_os_release は PRETTY_NAME の無いファイルに "Linux" を補うので使わない。
    for path in _OS_RELEASE_PATHS:
        try:
            text = Path(path).read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        lines = (_OS_RELEASE_LINE.match(line) for line in text.split("\n"))
        names = [m["value"] for m in lines if m and m["name"] == "PRETTY_NAME"]
        if names:
            return _OS_RELEASE_UNESCAPE.sub(r"\1", names[-1])
        break
    return f"{platform.system()} {platform.release()}"


def _escape_property(text: str, *, key: bool) -> str:
    # allure-js-commons の stringifyEnvInfo と同じエスケープ。JS と同じく UTF-16 の単位で見る。
    raw = text.encode("utf-16-le", "surrogatepass")
    escaped: list[str] = []
    leading = True
    for code in (int.from_bytes(raw[i : i + 2], "little") for i in range(0, len(raw), 2)):
        char = chr(code)
        leading = leading and char in " \t\f"
        if key and char in "=:":
            escaped.append(f"\\{char}")
        elif 31 < code < 127:
            space = char == " " and (key or leading)
            escaped.append("\\ " if space else "\\\\" if char == "\\" else char)
        elif char in _CONTROL_ESCAPES:
            escaped.append(_CONTROL_ESCAPES[char])
        elif code < 160 or code >= 256:
            escaped.append(f"\\u{code:04x}")
        else:
            escaped.append(char)
    return "".join(escaped)


@pytest.fixture(autouse=True)
def allure_python_label(request: pytest.FixtureRequest) -> None:
    # Python の版はテストスイートで違うので、テストのラベルにする。パラメータにすると木の全行に出る。
    if _alluredir(request.config) is not None:
        # pyright は別名で import された allure.dynamic を読めない。
        allure.dynamic.label("Python", platform.python_version())  # pyright: ignore[reportUnknownMemberType]


def pytest_sessionfinish(session: pytest.Session) -> None:
    # xdist の worker は書かない。既にあるファイルは、同じディレクトリの別の書き手のものなので残す。
    results = _alluredir(session.config)
    if hasattr(session.config, "workerinput") or results is None:
        return
    environment = results / _ENVIRONMENT_FILE
    if environment.exists():
        return
    results.mkdir(parents=True, exist_ok=True)
    line = f"{_escape_property('OS', key=True)}={_escape_property(_os_name(), key=False)}"
    environment.write_text(line, encoding="utf-8")


def pytest_configure(config: pytest.Config) -> None:
    # 外の nx の索引 db と分けた置き場を、実行ごとに 1 つ作る。worker は controller の env を引き継いで共有する。
    if hasattr(config, "workerinput"):
        return
    root = tempfile.mkdtemp(prefix="nx-real-repo-")
    _nx_state_roots.append(root)
    os.environ["NX_CACHE_DIRECTORY"] = f"{root}/cache"
    os.environ["NX_WORKSPACE_DATA_DIRECTORY"] = f"{root}/workspace-data"
    for key in _NX_TASK_ENV:
        os.environ.pop(key, None)


def pytest_unconfigure(config: pytest.Config) -> None:
    for root in _nx_state_roots:
        shutil.rmtree(root, ignore_errors=True)


@pytest.fixture(autouse=True)
def _isolate_git_env(monkeypatch: pytest.MonkeyPatch) -> None:  # pyright: ignore[reportUnusedFunction]
    for key in list(os.environ):
        if (
            key.startswith("GIT_")
            or key in _PUSH_RANGE_ENV
            or key in _CI_ENV
            or key in _NX_TASK_ENV
        ):
            monkeypatch.delenv(key, raising=False)


# パス解決（フックスクリプトのディレクトリ）
#
def _workspace_root() -> Path:
    here = Path(__file__).resolve()
    return next((p for p in here.parents if (p / "nx.json").is_file()), here.parents[5])


@pytest.fixture(scope="session")
def repo_root() -> Path:
    """リポのルート。"""
    return _workspace_root()


@pytest.fixture(scope="session")
def githooks_dir() -> Path:
    """.githooks/（stage ごとのディレクトリ・src・tests の親）。"""
    return _workspace_root() / ".githooks"


@pytest.fixture(scope="session")
def ci_dir() -> Path:
    """libs/ci/（bin・src・tests の親）。"""
    return _workspace_root() / "libs" / "ci"


@pytest.fixture(scope="session")
def script_dir(githooks_dir: Path) -> Path:
    """.githooks/pre-commit/（pre-commit stage のフックスクリプトの親）。"""
    return githooks_dir / "pre-commit"


# テスト用 git リポジトリ生成


@pytest.fixture
def git_repo(tmp_path: Path) -> Callable[..., Path]:
    """初期化済み（init/config 済み・コミットは未実施）の git リポを作る factory。

    各 .bats の setup が行っていた `git init -q [-b main]` を実施する。
    加えて user.email/user.name/commit.gpgsign の設定までを実施する。
    初期コミットの有無やブランチ構成はテスト側で組み立てる。
    _isolate_git_env autouse により素の git 呼び出しで隔離される。
    """

    def _make(name: str = "repo", *, initial_branch: str | None = None) -> Path:
        with allure.step(f"git のリポ {name} を用意する"):
            return _init(name, initial_branch)

    def _init(name: str, initial_branch: str | None) -> Path:
        repo_dir = tmp_path / name
        repo_dir.mkdir(parents=True, exist_ok=True)
        init_cmd = ["git", "init", "-q"]
        if initial_branch is not None:
            init_cmd += ["-b", initial_branch]
        subprocess.run(init_cmd, cwd=repo_dir, check=True)
        subprocess.run(
            ["git", "config", "user.email", "test@example.com"],
            cwd=repo_dir,
            check=True,
        )
        subprocess.run(
            ["git", "config", "user.name", "test"],
            cwd=repo_dir,
            check=True,
        )
        subprocess.run(
            ["git", "config", "commit.gpgsign", "false"],
            cwd=repo_dir,
            check=True,
        )
        return repo_dir

    return _make


def _run_attached() -> Callable[..., subprocess.CompletedProcess[Any]]:
    """attach.py の run_attached。fixture を使うときに読む（conftest だけを写して動かすテストがある）。"""
    tests_dir = str(Path(__file__).resolve().parent)
    if tests_dir not in sys.path:
        sys.path.insert(0, tests_dir)
    from attach import run_attached

    return run_attached


# git ヘルパ
#
# importlib import-mode 下では conftest を直接 import できない。
# そのため fixture として公開し、各テストへ callable を注入する。


_SHA = re.compile(r"[0-9a-f]{40}")


def _step_arg(arg: str) -> str:
    # 実行ごとに変わる値を step の名前から外す。SHA は伏せ、一時のパスは末尾の名前だけにする
    if _SHA.fullmatch(arg):
        return "<SHA>"
    return Path(arg).name if os.path.isabs(arg) else arg


@pytest.fixture
def git() -> Callable[..., subprocess.CompletedProcess[Any]]:
    """`git <args...>` を repo_dir で実行して CompletedProcess を返す callable。"""

    run_attached = _run_attached()

    def _git(repo_dir: Path, *args: str) -> subprocess.CompletedProcess[Any]:
        with allure.step(f"git {' '.join(map(_step_arg, args))} を打つ"):
            return run_attached(
                ["git", "-c", "commit.gpgsign=false", *args],
                cwd=repo_dir,
                check=True,
                capture_output=True,
                text=True,
            )

    return _git


@pytest.fixture
def nx_stub_graph_branch() -> Callable[[dict[str, Any], dict[str, Any]], str]:
    """記録型 nx スタブの `graph` 分岐（bash）を組む callable。

    lib/nx-lanes.sh（テストスイート名の収集）が呼ぶ `nx graph --file=<path>` を模す。
    呼び出しは $STUB_NX_LOG.graph に分け、affected / run-many の記録に混ぜない。
    STUB_NX_GRAPH_FAIL で失敗する。
    STUB_NX_GRAPH_NO_LANES で no_lanes_graph を書く。それ以外は lanes_graph を書く。
    各テストファイルは自分の graph JSON だけを渡し、スタブ本体の先頭に差し込む。
    """

    def _branch(lanes_graph: dict[str, Any], no_lanes_graph: dict[str, Any]) -> str:
        lanes = json.dumps(lanes_graph, separators=(",", ":"))
        no_lanes = json.dumps(no_lanes_graph, separators=(",", ":"))
        return (
            r"""if [ "${1:-}" = "graph" ]; then
    printf '%s\n' "$*" >> "$STUB_NX_LOG.graph"
    if [ -n "${STUB_NX_GRAPH_FAIL:-}" ]; then
        echo "simulated nx graph failure" >&2
        exit 1
    fi
    for arg in "$@"; do
        case "$arg" in --file=*) graph_file="${arg#--file=}" ;; esac
    done
    if [ -n "${STUB_NX_GRAPH_NO_LANES:-}" ]; then
        cat > "$graph_file" <<'NO_LANES'
"""
            + no_lanes
            + r"""
NO_LANES
    else
        cat > "$graph_file" <<'GRAPH'
"""
            + lanes
            + r"""
GRAPH
    fi
    exit 0
fi
"""
        )

    return _branch


@pytest.fixture
def git_rev_parse() -> Callable[..., str]:
    """`git rev-parse <ref>` の結果（SHA）を返す callable。"""

    def _rev_parse(repo_dir: Path, ref: str = "HEAD") -> str:
        with allure.step(f"{_step_arg(ref)} のコミットを読む"):
            return subprocess.run(
                ["git", "rev-parse", ref],
                cwd=repo_dir,
                check=True,
                capture_output=True,
                text=True,
            ).stdout.strip()

    return _rev_parse


# モックコマンド配置（PATH 先頭の mock-bin）
#


class _MockBin:
    """PATH 先頭に挿入した mock-bin ディレクトリへ実行可能スクリプトを配置する。"""

    def __init__(self, bin_dir: Path) -> None:
        self.bin_dir = bin_dir

    def install(self, name: str, script_body: str) -> Path:
        target = self.bin_dir / name
        body = script_body if script_body.startswith("#!") else f"#!/bin/bash\n{script_body}"
        target.write_text(body)
        target.chmod(0o755)
        return target


@pytest.fixture
def mock_bin(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> _MockBin:
    """tmp/mock-bin を PATH 先頭に挿入し install() でモックコマンドを置く。"""
    bin_dir = tmp_path / "mock-bin"
    bin_dir.mkdir(parents=True, exist_ok=True)
    monkeypatch.setenv("PATH", f"{bin_dir}{os.pathsep}{os.environ.get('PATH', '')}")
    return _MockBin(bin_dir)


# スクリプト実行ヘルパ


@pytest.fixture
def run_script() -> Callable[..., subprocess.CompletedProcess[Any]]:
    """`bash <script> [args...]` を実行する薄いラッパを返す。

    env 契約: env=None なら subprocess に env= を渡さない。
    _isolate_git_env と monkeypatch 済みの os.environ を、そのまま継承する。
    env が dict のときは {**os.environ, **env} でマージして渡す。
    GIT_* 再注入や PATH 喪失を防ぐ。
    """

    run_attached = _run_attached()

    def _run(
        script: str | Path,
        *args: str,
        stdin: str | None = None,
        cwd: str | Path | None = None,
        env: dict[str, str] | None = None,
    ) -> subprocess.CompletedProcess[Any]:
        kwargs: dict[str, Any] = {}
        if env is not None:
            kwargs["env"] = {**os.environ, **env}
        with allure.step(f"{Path(script).name} を動かす"):
            return run_attached(
                ["bash", str(script), *args],
                input=stdin,
                capture_output=True,
                text=True,
                cwd=cwd,
                timeout=25,
                **kwargs,
            )

    return _run
