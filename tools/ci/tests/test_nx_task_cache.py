"""通過済みテストスイートを nx の task cache で省く設定のリグレッションテスト（#1225）。

リポ実体の nx（node_modules/.bin/nx）を NX_DAEMON=false で起動し、各 test / lint target の入力の宣言を、nx の解決結果で確認する。
前回の結果を使用する振る舞いの確認は、tools/ci/features/ci-all-performance.feature にある。
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import attach_json, attach_output, run_attached  # noqa: E402
from lane_targets import (  # noqa: E402
    excluded_lane_targets,
    extra_test_targets,
)

pytestmark = [allure.feature("CI-WORKFLOW-CI"), pytest.mark.component_integration]

_REPO_ROOT = Path(__file__).resolve().parents[3]
_NX_JSON = _REPO_ROOT / "nx.json"

_ANY_VERSION = re.compile(r"\d+\.\d+")


@pytest.fixture(scope="session")
def nx_bin() -> Path:
    """リポジトリ実体の nx 実行ファイル。未導入なら skip。"""
    candidate = _REPO_ROOT / "node_modules" / ".bin" / "nx"
    if not candidate.exists():
        pytest.skip("node_modules/.bin/nx が無い（npm ci 前）ため実 nx テストを skip する")
    return candidate


def _nx_env(extra: dict[str, str] | None = None) -> dict[str, str]:
    env = {**os.environ, "NX_DAEMON": "false"}
    # 呼び出し元の nx 設定がキャッシュの有無を変えないようにする。
    # NX_WORKSPACE_DATA_DIRECTORY は索引 db の場所。outputs の無い test は索引だけで再利用されるため、
    # 設定されていると xdist で並ぶテスト同士が同じ索引を共有して「初回は success」が揺れる。
    for key in (
        "NX_SKIP_NX_CACHE",
        "NX_CACHE_DIRECTORY",
        "NX_WORKSPACE_DATA_DIRECTORY",
        "NX_PROFILE",
        "NX_BASE",
        "NX_HEAD",
    ):
        env.pop(key, None)
    env.update(extra or {})
    return env


# 実リポの cwd で起動する nx の置き場。conftest.py が立てた env を、_nx_env が剥がす前に控える。
_REAL_REPO_NX_STATE = {
    key: os.environ[key] for key in ("NX_CACHE_DIRECTORY", "NX_WORKSPACE_DATA_DIRECTORY")
}


def _nx_output(nx_bin: Path, *args: str, attach: bool = True) -> str:
    # stdout はパイプでなくファイルで受ける。nx は stdout がパイプのとき大きな JSON を書き切る前に
    # 終了することがあり、64 KiB 前後で切れた出力を受け取って JSONDecodeError になる (#1217)。
    # attach が偽なら、一部だけを判定に使う大きな出力なので、落ちたときだけ添付する。
    with tempfile.TemporaryFile("w+", encoding="utf-8") as out:
        result = subprocess.run(
            [str(nx_bin), *args],
            cwd=_REPO_ROOT,
            stdout=out,
            stderr=subprocess.PIPE,
            text=True,
            timeout=180,
            env=_nx_env(_REAL_REPO_NX_STATE),
        )
        out.seek(0)
        text = out.read()
        if attach or result.returncode != 0:
            attach_output(f"nx {' '.join(args)}", text, result.stderr, result.returncode)
        assert result.returncode == 0, f"nx 失敗: {result.stderr}"
        return text


# ====
# 入力の宣言のコマンド
# ====


@allure.title("aws のバージョンの入力のコマンドは、カーネルのバージョンが違っても同じ値を出力する")
def test_aws_runtime_ignores_the_kernel_version_in_its_output(tmp_path: Path) -> None:
    """`nx.json` の `pecotToolsPluginTestGlobals` が宣言する、aws のバージョンのコマンドのテストです。`aws --version` の出力のカーネルのバージョンだけが違う場合に、どちらも `aws-cli/2.0.0` を出力することを確認します。"""
    with given_step("カーネルのバージョンを環境変数で指定できる aws のテストダブルがある"):
        named = json.loads(_NX_JSON.read_text(encoding="utf-8"))["namedInputs"]
        commands = [
            entry["runtime"]
            for entry in named["pecotToolsPluginTestGlobals"]
            if isinstance(entry, dict) and entry.get("runtime", "").startswith("aws --version")
        ]
        script = tmp_path / "runtime.sh"
        script.write_text("\n".join(commands) + "\n", encoding="utf-8")
        aws = tmp_path / "bin" / "aws"
        aws.parent.mkdir()
        aws.write_text(
            '#!/bin/sh\necho "aws-cli/2.0.0 Python/3.13.0 Linux/$KERNEL exe/x86_64.debian.12"\n',
            encoding="utf-8",
        )
        aws.chmod(0o755)
        path = f"{aws.parent}{os.pathsep}{os.environ.get('PATH', '')}"
    with when_step("カーネルのバージョンを変えて、入力のコマンドを 2 回実行する"):
        outputs = [
            run_attached(
                ["bash", str(script)],
                env={**os.environ, "PATH": path, "KERNEL": kernel},
                text=True,
                capture_output=True,
            ).stdout
            for kernel in ("7.0.0-38-generic", "7.0.0-41-generic")
        ]
    with then_step("コマンドは 1 つで、2 回とも aws のバージョンだけを出力する"):
        assert (len(commands), outputs) == (1, ["aws-cli/2.0.0\n", "aws-cli/2.0.0\n"])


# ====
# 設定: リポ実体の target が runtime / env を持ち、cache の有無を明示している
# ====


def _declared_env(nx_json: dict, input_name: str = "env") -> list[str]:
    entries = nx_json["namedInputs"].get(input_name, [])
    return [e["env"] for e in entries if isinstance(e, dict) and "env" in e]


def _project_jsons() -> list[Path]:
    roots = [
        _REPO_ROOT / "plugins",
        _REPO_ROOT / "libs",
        _REPO_ROOT / "packages",
        _REPO_ROOT / "tools",
        _REPO_ROOT / ".githooks",
    ]
    found: list[Path] = []
    for root in roots:
        for path in sorted(root.rglob("project.json")):
            if "node_modules" not in path.parts:
                found.append(path)
    return found


_EXCLUDED_LANE_TARGETS = excluded_lane_targets()


def _is_test_or_lint(target: str) -> bool:
    """キャッシュする target（test / lint と、test-* / lint-* と、NX_LANE_EXTRA_TEST_TARGETS の target）。

    nx-lanes.sh がテストスイートから除く target は含めない。
    """
    if target in _EXCLUDED_LANE_TARGETS:
        return False
    named = target in {"test", "lint"} or target.startswith(("test-", "lint-"))
    return named or target in extra_test_targets()


def _declared_targets() -> list[tuple[str, str, dict]]:
    """project.json に書かれた test / lint の target (project, target, 設定)。

    テストスイートを束ねる起点（nx:noop）は何も実行しないので含めない。
    """
    out: list[tuple[str, str, dict]] = []
    for path in _project_jsons():
        data = json.loads(path.read_text(encoding="utf-8"))
        for target, config in data.get("targets", {}).items():
            if _is_test_or_lint(target) and config.get("executor") != "nx:noop":
                out.append((data["name"], target, config))
    return out


# プラグインのディレクトリ名 → そのプラグインのテストスイートが使う env の namedInput。
_PLUGIN_ENV_INPUT = {
    "pecot-workflow": "pecotPluginEnv",
    "pecot-visual": "pecotvPluginEnv",
}


# プラグインに同梱し、そのプラグインの env を入力に持つライブラリの project。
_BUNDLED_LIB_PLUGIN = {"workflow-core": "pecot-workflow"}


def _project_plugins() -> dict[str, str]:
    """project 名 → それが属するプラグインのディレクトリ名（plugins/ 配下と、同梱するライブラリ）。"""
    out: dict[str, str] = dict(_BUNDLED_LIB_PLUGIN)
    for path in _project_jsons():
        rel = path.relative_to(_REPO_ROOT).parts
        if rel[0] == "plugins":
            out[json.loads(path.read_text(encoding="utf-8"))["name"]] = rel[1]
    return out


_PROJECT_PLUGIN = _project_plugins()
_TEST_LINT = _declared_targets()
_TEST_LINT_IDS = [f"{project}:{target}" for project, target, _ in _TEST_LINT]


@pytest.fixture(scope="session")
def resolved_targets(nx_bin: Path, tmp_path_factory: pytest.TempPathFactory) -> dict[str, dict]:
    """nx が targetDefaults を畳んだ後の全 target 設定（`project:target` → 設定）。"""
    out = tmp_path_factory.mktemp("graph") / "graph.json"
    _nx_output(nx_bin, "graph", f"--file={out}")
    nodes = json.loads(out.read_text(encoding="utf-8"))["graph"]["nodes"]
    resolved = {
        f"{project}:{target}": config
        for project, node in nodes.items()
        for target, config in node["data"]["targets"].items()
    }
    attach_json(
        "graph.json の target の executor・cache・dependsOn",
        {
            key: {name: config.get(name) for name in ("executor", "cache", "dependsOn")}
            for key, config in resolved.items()
        },
    )
    return resolved


def _target_inputs(nx_bin: Path, project_target: str) -> dict:
    """files は大きいので、files を判定するテストが自分で読んだ分だけを添付する。"""
    inputs = json.loads(
        _nx_output(nx_bin, "show", "target", "inputs", project_target, "--json", attach=False)
    )
    attach_json(
        f"{project_target} の inputs（files を除く）",
        {key: value for key, value in inputs.items() if key != "files"},
    )
    return inputs


@allure.title("project.json に宣言していない test と lint の target は、graph に存在しない")
def test_graph_has_no_test_or_lint_target_outside_project_json(
    resolved_targets: dict[str, dict],
) -> None:
    """graph に現れる test と lint の target のテストです。`package.json` などから推論された target が含まれず、`project.json` に宣言した target と一致することを確認します。"""
    with given_step(
        "nx が解決した target の一覧と、project.json に宣言した test と lint の target がある"
    ):
        targets = resolved_targets
        declared = set(_TEST_LINT_IDS)
    with when_step("解決した target から test と lint のものを集める"):
        resolved = {
            k
            for k, config in targets.items()
            if _is_test_or_lint(k.split(":", 1)[1]) and config.get("executor") != "nx:noop"
        }
    with then_step("project.json の外から推論された target が無く、宣言した target と一致する"):
        assert resolved == declared


@allure.title("起点の lint は、同じ project の lint-* の target だけを束ねる")
def test_entry_targets_only_bundle_lanes(resolved_targets: dict[str, dict]) -> None:
    """`nx:noop` の起点の target のテストです。`dependsOn` が、同じ project の `lint-*` の target と過不足なく一致することを確認します。"""
    with given_step("nx が解決した target の一覧がある"):
        targets = resolved_targets
    with when_step("起点の target ごとに、同じ project のテストスイートを集める"):
        bundled = {}
        for key, config in targets.items():
            project, target = key.split(":", 1)
            if target != "lint" or config.get("executor") != "nx:noop":
                continue
            lanes = {
                t
                for k, t in (s.split(":", 1) for s in targets)
                if k == project and t.startswith(f"{target}-") and _is_test_or_lint(t)
            }
            bundled[key] = (set(config.get("dependsOn", [])), lanes)
    with then_step(
        "起点の target の dependsOn が、同じ project のテストスイートと過不足なく一致する"
    ):
        for key, (depends_on, lanes) in bundled.items():
            assert depends_on == lanes, key


@allure.title("{project_target} は、キャッシュを有効にし、runtime と環境変数を入力に宣言する")
@pytest.mark.parametrize("project_target", _TEST_LINT_IDS)
def test_cacheable_target_declares_runtime_and_env(
    nx_bin: Path, resolved_targets: dict[str, dict], project_target: str
) -> None:
    """test と lint の各 target のテストです。`cache` が `true` で、入力に `node --version` と、共通と自分のプラグインの環境変数が含まれ、ほかのプラグインの変数は含まれないことを確認します。"""
    with given_step(f"nx が解決した {project_target} の target と、nx.json の env がある"):
        config = resolved_targets[project_target]
        nx_json = json.loads(_NX_JSON.read_text(encoding="utf-8"))
    with when_step("target の入力を読む"):
        declared_env = _declared_env(nx_json)
        inputs = _target_inputs(nx_bin, project_target)
    with then_step(
        "cache が true で、runtime に node の版があり、env の入力に宣言した変数があって他のプラグインの変数が無い"
    ):
        assert config.get("cache") is True, f"{project_target} が cache: true でない"
        assert declared_env, "nx.json の env が空"
        assert "node --version" in inputs.get("runtime", []), inputs
        # 共通の env は全テストスイートに、プラグイン別の env はそのプラグインのテストスイートだけに入る。
        expected = set(declared_env)
        unexpected: set[str] = set()
        for plugin, env_input in _PLUGIN_ENV_INPUT.items():
            names = set(_declared_env(nx_json, env_input))
            assert names, f"nx.json の {env_input} が空"
            if _PROJECT_PLUGIN.get(project_target.split(":", 1)[0]) == plugin:
                expected |= names
            else:
                unexpected |= names
        missing = sorted(expected - set(inputs.get("environment", [])))
        assert not missing, f"{project_target} の env 入力に無い変数: {missing}"
        leaked = sorted((unexpected - expected) & set(inputs.get("environment", [])))
        assert not leaked, f"{project_target} の env 入力に他プラグインの変数がある: {leaked}"


@allure.title("{project_target} は、そのテストスイート固有の runtime を入力に宣言する")
@pytest.mark.parametrize(
    ("project_target", "commands"),
    [("pecot-tools:test-mcp", ["aws --version | cut -d' ' -f1"])],
)
def test_lane_specific_runtime_is_declared(
    nx_bin: Path, project_target: str, commands: list[str]
) -> None:
    """`pecot-tools:test-mcp` の runtime のテストです。`aws --version` から版の先頭の 1 語だけを取り出すコマンドが、入力の runtime に含まれることを確認します。"""
    with given_step(f"{project_target} の target がある"):
        target_name = project_target
    with when_step("target の runtime の入力を読む"):
        runtime = _target_inputs(nx_bin, target_name).get("runtime", [])
    with then_step("テストスイートに固有の runtime が宣言されている"):
        assert set(commands) <= set(runtime), runtime


@allure.title("pecot-workflow:{lane} は、uv の版を runtime の入力に宣言しない")
@pytest.mark.parametrize("lane", ["test-hooks", "test-skills"])
def test_pecot_workflow_lanes_do_not_declare_the_uv_runtime(nx_bin: Path, lane: str) -> None:
    """vitest だけで動く、`pecot-workflow` のテストスイートの runtime のテストです。入力の runtime に、`uv --version` が含まれないことを確認します。"""
    with given_step(f"pecot-workflow の {lane} のテストスイートがある"):
        project_target = f"pecot-workflow:{lane}"
    with when_step("テストスイートの runtime の入力を読む"):
        runtime = _target_inputs(nx_bin, project_target).get("runtime", [])
    with then_step("uv の版が runtime に入っていない"):
        assert "uv --version" not in runtime, runtime


@allure.title("nx を起動する環境から、キャッシュの置き場を変える環境変数を除く")
def test_nx_env_drops_the_variables_that_move_the_cache_location(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """`NX_CACHE_DIRECTORY` など 3 つの環境変数を設定した状態で、`_nx_env` を呼ぶテストです。3 つの変数が環境に含まれず、`NX_DAEMON` が `false` であることを確認します。"""
    with given_step("キャッシュの置き場を変える 3 つの環境変数が設定されている"):
        for key in ("NX_CACHE_DIRECTORY", "NX_WORKSPACE_DATA_DIRECTORY", "NX_SKIP_NX_CACHE"):
            monkeypatch.setenv(key, "/somewhere/else")
    with when_step("nx を起動する環境を作る"):
        env = _nx_env()
    with then_step("3 つの変数は環境に含まれず、NX_DAEMON は false になる"):
        assert not {"NX_CACHE_DIRECTORY", "NX_WORKSPACE_DATA_DIRECTORY", "NX_SKIP_NX_CACHE"} & set(
            env
        )
        assert env["NX_DAEMON"] == "false"


_SLIDEV_BUILD = "build-slidev"
_SLIDEV = "plugins/pecot-visual/assets/slidev/"


@allure.title("{project_target} は、eslint plugin の dist を作る build-slidev を先に実行する")
@pytest.mark.parametrize("project_target", ["pecot-visual:test-mcp", "pecot-visual:test-features"])
def test_lane_that_runs_template_eslint_plugins_builds_them_first(
    resolved_targets: dict[str, dict], project_target: str
) -> None:
    """`assets/slidev` の eslint plugin を起動する target のテストです。`dependsOn` に `build-slidev` が含まれることを確認します。"""
    with given_step(f"nx が解決した {project_target} のテストスイートがある"):
        lane = resolved_targets[project_target]
    with when_step("テストスイートの dependsOn を読む"):
        depends_on = lane["dependsOn"]
    with then_step("dependsOn に slidev の build が含まれる"):
        assert _SLIDEV_BUILD in depends_on


@allure.title(
    "pecot-visual:test-mcp の inputs の slidev のファイルは、deck の lint の設定と plugin のソースだけになる"
)
def test_cli_test_inputs_take_the_deck_lint_files_but_not_the_layouts(nx_bin: Path) -> None:
    """`assets/slidev` のうち、`pecot-visual:test-mcp` の inputs に含まれるファイルのテストです。`deck-lint` の設定と eslint plugin のソースは含まれ、`templates/` のレイアウトや plugin のテストは含まれないことを確認します。"""
    with given_step("pecot-visual:test-mcp のテストスイートがある"):
        project_target = "pecot-visual:test-mcp"
    with when_step("テストスイートの inputs から slidev のファイルを集める"):
        files = [
            f for f in _target_inputs(nx_bin, project_target)["files"] if f.startswith(_SLIDEV)
        ]
        attach_json(f"pecot-visual:test-mcp の inputs の {_SLIDEV} の files", files)
    with then_step("eslint の設定と plugin のソースだけが入り、レイアウトとテストは入らない"):
        assert _SLIDEV + "deck-lint.config.js" in files
        assert _SLIDEV + "deck-lint.env.config.js" in files
        assert _SLIDEV + "scripts/eslint/slidev-pages-lint/index.ts" in files
        assert not [f for f in files if f.startswith(_SLIDEV + "templates/")]
        # pecotvPluginTestGlobals の package.json / .npmrc を除くと、残るのは eslint 設定・plugin ソースだけ。
        others = [
            f
            for f in files
            if f.rsplit("/", 1)[-1] not in {"package.json", ".npmrc"}
            and f
            not in {
                _SLIDEV + "deck-lint.config.js",
                _SLIDEV + "deck-lint.env.config.js",
            }
            and not f.startswith(_SLIDEV + "scripts/eslint/")
        ]
        assert not others, (
            f"cli の test の inputs に eslint 設定・plugin ソース以外が入っている: {others[:5]}"
        )
        in_tests = [f for f in files if "/tests/" in f]
        assert not in_tests, f"eslint plugin のテストが inputs に入っている: {in_tests[:3]}"


@allure.title(
    "pecot-visual:test-hooks の inputs は、slidev の資産と fixture を含まず、node-runtime.ts を含む"
)
def test_hooks_test_inputs_do_not_take_slidev_assets(nx_bin: Path) -> None:
    """`pecot-visual:test-hooks` の inputs のテストです。slidev の資産と `cli/tests/fixtures/` のファイルは `package.json` を除いて含まれず、`node-runtime.ts` が含まれることを確認します。"""
    with given_step("pecot-visual:test-hooks のテストスイートがある"):
        project_target = "pecot-visual:test-hooks"
    with when_step("テストスイートの inputs のファイルを集める"):
        files = _target_inputs(nx_bin, project_target)["files"]
        attach_json(
            "pecot-visual:test-hooks の inputs の、判定に使う files",
            [f for f in files if f.startswith(_SLIDEV) or "/cli/tests/fixtures/" in f],
        )

    with then_step("slidev の資産と fixture が入らず、node-runtime.ts が入る"):
        assert not [f for f in files if f.startswith(_SLIDEV) and not f.endswith("/package.json")]
        assert not [
            f for f in files if "/cli/tests/fixtures/" in f and not f.endswith("/package.json")
        ]
        assert "plugins/pecot-visual/cli/src/node-runtime.ts" in files


# 版の文字列を出さない runtime コマンドの出力の形。lock のハッシュと、dpkg の「名前=版」の一覧。
_HASH = re.compile(r"^[0-9a-f]{40}\n$")
_PICKLES_HASH = re.compile(r"^[0-9a-f]{64}\n$")
_RUNTIME_OUTPUT_PATTERNS = {
    "git hash-object pnpm-lock.yaml": _HASH,
    "node tools/scenario-runs/bin/system-pickles.mjs hash plugins/pecot-workflow/features": _PICKLES_HASH,
    "node tools/scenario-runs/bin/system-pickles.mjs hash plugins/pecot-tools/features": _PICKLES_HASH,
    "node tools/scenario-runs/bin/system-pickles.mjs hash packages/pecot-actions/features": _PICKLES_HASH,
    "node tools/scenario-runs/bin/system-pickles.mjs hash tools/ci/features @github": _PICKLES_HASH,
    "node tools/scenario-runs/bin/system-pickles.mjs hash tools/ci/features @aws": _PICKLES_HASH,
    "dpkg-query -W -f='${Package}=${Version}\\n'": re.compile(r"^\S+=\S+$", re.M),
}


@allure.title("runtime の各コマンドは、終了コード 0 で終わり、版を含む出力を返す")
def test_runtime_commands_exit_zero_and_print_a_version(nx_bin: Path) -> None:
    """すべての test と lint の target が、入力に宣言した runtime のコマンドのテストです。ワークスペースのルートで実行して終了コード 0 で終わり、出力が版やハッシュなど、期待する形であることを確認します。"""
    with given_step("test と lint の target が、runtime の入力を宣言している"):
        lanes = list(_TEST_LINT)
    with when_step("すべての runtime のコマンドを、ワークスペースのルートで実行する"):
        commands: set[str] = set()
        for project, target, _ in lanes:
            commands.update(_target_inputs(nx_bin, f"{project}:{target}").get("runtime", []))
        results = {}
        for command in sorted(commands):
            results[command] = run_attached(
                command,
                shell=True,
                cwd=_REPO_ROOT,
                capture_output=True,
                text=True,
                timeout=60,
                env=_nx_env(),
            )
    with then_step(
        "すべてのコマンドが終了コード 0 で終わり、出力が版やハッシュなど期待する形になる"
    ):
        assert commands, "runtime の入力が 1 つも宣言されていない"
        for command, result in results.items():
            assert result.returncode == 0, (
                f"`{command}` が exit {result.returncode}: {result.stderr}"
            )
            # `git ls-files ... | git hash-object --stdin` の形の入力（ファイルの実在）も、hash を出す。
            pattern = (
                _HASH
                if command.endswith("| git hash-object --stdin")
                else _RUNTIME_OUTPUT_PATTERNS.get(command, _ANY_VERSION)
            )
            assert pattern.search(result.stdout), (
                f"`{command}` の出力が期待の形でない: {repr(result.stdout[:200])}"
            )


@allure.title("{project_target} は、cache を false と明示している")
@pytest.mark.parametrize(
    "project_target",
    [
        "pecot-visual:install",
        "pecot-visual:check-pm-guard",
        "pecot-tools:install",
        "pecot-workflow:install",
        "pecot-visual:chromium-preflight",
        "pecot-visual:build-cli",
        "pecot-visual:build-slidev",
        "pecot-tools:build-cli",
        "pecot-workflow:build-cli",
        "pecot-workflow:lint",
        "pecot-visual:lint",
        "text-rules:install",
        "text-rules:build",
        "pecot-workflow:test-features-eval",
        "pecot-visual:test-features-eval",
        "pecot-coordinator:test-features-eval",
    ],
)
def test_non_cacheable_target_says_cache_false(
    resolved_targets: dict[str, dict], project_target: str
) -> None:
    """キャッシュしない target のテストです。graph に解決した設定の `cache` が、`false` であることを確認します。"""
    with given_step(f"nx が解決した {project_target} の target がある"):
        config = resolved_targets[project_target]
    with when_step("target の cache の設定を読む"):
        cache = config.get("cache")
    with then_step("cache は false になる"):
        assert cache is False


@allure.title("nx:noop の起点の target は、inputs を持たない")
def test_noop_entry_targets_have_no_inputs(resolved_targets: dict[str, dict]) -> None:
    """起点の `lint` のテストです。`nx.json` の `nx:noop` の `inputs` が空で、解決後の起点の target も `inputs` が空であることを確認します。"""
    with given_step("nx.json と、nx が解決した target の一覧がある"):
        nx_json_path = _NX_JSON
    with when_step("nx.json を読む"):
        nx_json = json.loads(nx_json_path.read_text(encoding="utf-8"))
    with then_step("nx:noop の既定の inputs と、解決後の起点の target の inputs が空になる"):
        assert nx_json["targetDefaults"]["nx:noop"]["inputs"] == []
        entries = {
            key: config
            for key, config in resolved_targets.items()
            if config.get("executor") == "nx:noop" and key.split(":", 1)[1] == "lint"
        }
        assert {"pecot-visual:lint", "pecot-workflow:lint"} <= set(entries)
        for key, config in entries.items():
            assert config.get("inputs") == [], f"{key} の inputs が空でない: {config.get('inputs')}"


@allure.title("リリースの設定は、0.x の版の上げ方を nx 22 と同じにする")
def test_release_keeps_zero_major_versions_as_before_nx_24() -> None:
    """`nx.json` の `release` の設定のテストです。`adjustSemverBumpsForZeroMajorVersion` が `false` であることを確認します。"""
    with given_step("nx.json がある"):
        nx_json_path = _NX_JSON
    with when_step("nx.json の release の設定を読む"):
        release = json.loads(nx_json_path.read_text(encoding="utf-8"))["release"]
    with then_step("0.x の版の bump を下げない設定になっている"):
        assert release["version"]["adjustSemverBumpsForZeroMajorVersion"] is False


@allure.title("affected の設定は、legacy を置かず、タスク単位の選択を使う")
def test_affected_uses_task_level_selection() -> None:
    """`nx.json` の `affected` の設定のテストです。project 単位の選択に戻す `legacy` が含まれないことを確認します。"""
    with given_step("nx.json がある"):
        nx_json_path = _NX_JSON
    with when_step("nx.json を読む"):
        nx_json = json.loads(nx_json_path.read_text(encoding="utf-8"))
    with then_step("affected に legacy が含まれない"):
        assert "legacy" not in nx_json.get("affected", {})


@allure.title("ci の test-lib は、入っている nx の版を入力として読む")
def test_ci_lib_lane_reads_the_installed_nx_version() -> None:
    """`tools/ci/project.json` の `test-lib` の inputs のテストです。`package-lock.json` を含まず、`nx/package.json` を読む runtime が含まれることを確認します。共通の入力の `githooksTestGlobals` に、`runtime` と `env` が含まれることも確認します。"""
    with given_step("ci の project.json がある"):
        project_json = _REPO_ROOT / "tools" / "ci" / "project.json"
    with when_step("test-lib の inputs を読む"):
        data = json.loads(project_json.read_text("utf-8"))
        inputs = data["targets"]["test-lib"]["inputs"]
    with then_step("入っている nx の版を入力として読む"):
        assert "{workspaceRoot}/package-lock.json" not in inputs
        runtimes = [i["runtime"] for i in inputs if isinstance(i, dict) and "runtime" in i]
        assert any("nx/package.json" in command for command in runtimes), inputs
        shared = json.loads(_NX_JSON.read_text("utf-8"))["namedInputs"]["githooksTestGlobals"]
        assert "githooksTestGlobals" in inputs
        assert "runtime" in shared
        assert "env" in shared
