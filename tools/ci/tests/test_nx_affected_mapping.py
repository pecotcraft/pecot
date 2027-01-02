"""nx affected のファイル→project マッピングを pin するリグレッションテスト（#1021）。

このディレクトリの他テスト（test_run_affected_tests.py 等）は、temp repo に nx スタブを置く。
どれも hermetic なユニットテストで、フック側のシェルロジックだけを検証する。
本テストはそれとは意図的に異なる。
リポジトリ実体の nx を実際に起動する。
起動するのは node_modules/.bin/nx で、`.nxignore` と `nx.json` の namedInputs が生む affected の範囲そのものを検証する。
スタブでは、「どのファイルがどの project を affected にするか」を捕捉できない。
今回のリグレッションの対象である、プロジェクト外ファイルでの全 project 発火も、スタブでは見つからない。

実 nx に依存する代償として、次の制約を置く。
  - node_modules/.bin/nx が無ければ skip する。fresh clone の npm ci 前は、正当な未整備として扱う。
  - NX_DAEMON=false を明示し、デーモンのグラフキャッシュによる結果の揺れを排除する。
"""

from __future__ import annotations

import fnmatch
import json
import os
import posixpath
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import allure
import pytest
import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import attach_json, attach_output, run_attached  # noqa: E402
from lane_targets import (  # noqa: E402
    excluded_lane_targets,
    extra_test_targets,
    outside_lane_targets,
)
from scenario import given_step, then_step, when_step  # noqa: E402

pytestmark = [allure.feature("CI-WORKFLOW-CI"), pytest.mark.component_integration]

_REPO_ROOT = Path(__file__).resolve().parents[3]

# nx の判定を左右する root 設定ファイル。
# --base/--head ケースの複製リポへ、作業ツリー側の内容を持ち込むために使う。
# 本テストは、未コミットの設定変更も対象にする。
_NX_CONFIG_FILES = (".nxignore", "nx.json", "pnpm-workspace.yaml", "pnpm-lock.yaml", "package.json")

# nx が認識する project の集合。入れ子のメンバーは `nx.root` / `nx.name` でプラグインの project へ束ねる (#113)。
_EXPECTED_PROJECTS = {
    "pecot-actions",
    "ci",
    "dev-skills",
    "docs-site",
    "githooks",
    "ja-writing",
    "living-docs",
    "pecot",
    "pecot-coordinator",
    "pecot-tools",
    "pecot-visual",
    "pecot-workflow",
    "scenario-runs",
    "text-rules",
    "workflow-core",
}


class _Lanes(frozenset[str]):
    # Allure の history ID が実行ごとに変わらないように、要素を並べて表す。
    def __repr__(self) -> str:
        return "{" + ", ".join(repr(item) for item in sorted(self)) + "}" if self else "set()"


def _is_test_lane(target: str) -> bool:
    """nx-lanes.sh が test のテストスイートとして集める target の名前か。"""
    named = target == "test" or target.startswith("test-") or target in extra_test_targets()
    return named and target not in excluded_lane_targets()


def _lane_cases(cases: list[tuple]) -> list[tuple]:
    return [
        tuple(_Lanes(v) if isinstance(v, set | frozenset) else v for v in case) for case in cases
    ]


def _nx_env(isolation: dict[str, str] | None = None) -> dict[str, str]:
    # キャッシュと索引 db の置き場は、conftest.py が立てた env を引き継ぐ。
    return {**os.environ, "NX_DAEMON": "false", **(isolation or {})}


@pytest.fixture(scope="session")
def nx_bin() -> Path:
    """リポジトリ実体の nx 実行ファイル。未導入なら skip。"""
    candidate = _REPO_ROOT / "node_modules" / ".bin" / "nx"
    if not candidate.exists():
        pytest.skip("node_modules/.bin/nx が無い（npm ci 前）ため実 nx テストを skip する")
    return candidate


def _affected(nx_bin: Path, cwd: Path, *args: str, nx_state: Path | None = None) -> list[str]:
    """`nx show projects --affected --json` を実行して project 名リストを返す。

    nx_state を渡すと、キャッシュと索引 db をそこへ向ける。一時 clone など `_REPO_ROOT` 以外で
    動かすときに渡す（nx 24 は repo ごとの id で `~/.nx/<id>/` を作り、一時リポの分が残るため）。
    省くと、conftest.py が 1 回の実行に 1 つ作り、worker で共有する置き場に向く。
    """
    isolation = (
        {
            "NX_CACHE_DIRECTORY": str(nx_state / "cache"),
            "NX_WORKSPACE_DATA_DIRECTORY": str(nx_state / "workspace-data"),
        }
        if nx_state
        else None
    )
    result = run_attached(
        [str(nx_bin), "show", "projects", "--affected", "--json", *args],
        cwd=cwd,
        capture_output=True,
        text=True,
        timeout=180,
        env=_nx_env(isolation),
    )
    assert result.returncode == 0, f"nx 失敗: {result.stderr}"
    return json.loads(result.stdout.strip().splitlines()[-1])


# -----------------------------------------------------------------------------
#
# --files ケース。軽量で、単一ファイルの変更に対する project 集合を pin する
#
# -----------------------------------------------------------------------------


@allure.title("{changed_file} を変更しても、どの project も affected にならない")
@pytest.mark.parametrize(
    "changed_file",
    [
        # root lockfile では、@nx/js の lockfile locator が全 project を touched にする。
        # この既定を、.nxignore の /pnpm-lock.yaml で止めている。
        "pnpm-lock.yaml",
    ],
)
def test_outside_project_file_affects_nothing(nx_bin: Path, changed_file: str) -> None:
    """実際の nx を使った、ファイルと project の対応のテストです。project の外にあるルートの lockfile を変更したときに、`nx show projects --affected` が空の一覧を返すことを確認します。"""
    with given_step("project の外にあるルートのファイルを変更したことにする"):
        files_option = f"--files={changed_file}"
    with when_step("変更したファイルを指定して affected の project を調べる"):
        affected = _affected(nx_bin, _REPO_ROOT, files_option)
    with then_step("affected の project が 1 つも無い"):
        assert affected == []


@allure.title(
    "プラグインの外の {changed_file} を変更すると、ルートの project だけが affected になる"
)
@pytest.mark.parametrize(
    "changed_file",
    [
        # markdownlint 設定: nx の lint target は markdownlint を実行しない（実行元は
        # .pre-commit-config.yaml の外部 hook）。sharedGlobals から外して発火を止めている。
        ".markdownlint-cli2.jsonc",
        # プロジェクト外の一般ファイル。どの namedInputs にも載らない。
        ".pecot/config/projects/github.com_pecotcraft_1.json",
        # CI で使わない .devcontainer のファイル。sharedGlobals に載せていない。
        ".devcontainer/tmux/tmux.conf",
    ],
)
def test_outside_project_file_affects_only_the_root_project(
    nx_bin: Path, changed_file: str
) -> None:
    """実際の nx を使った、ファイルと project の対応のテストです。`.markdownlint-cli2.jsonc` など、プラグインの外にあるファイルを変更した場合に、affected になる project がルートの `pecot` だけであることを確認します。"""
    with given_step("プラグインの外にあるファイルを変更したことにする"):
        files_option = f"--files={changed_file}"
    with when_step("変更したファイルを指定して affected の project を調べる"):
        affected = _affected(nx_bin, _REPO_ROOT, files_option)
    with then_step("affected の project がルートの pecot だけになる"):
        assert affected == ["pecot"]


@allure.title("nx が認識する project の集合は、期待する 9 件と一致する")
def test_project_set_is_the_expected_one(nx_bin: Path) -> None:
    """実際の nx が認識する project の一覧のテストです。入れ子になったメンバーが独立した project にならず、`nx show projects` の結果が期待する集合と一致することを確認します。"""
    with given_step("リポジトリ実体の nx を使う"):
        command = [str(nx_bin), "show", "projects", "--json"]
    with when_step("nx show projects を動かす"):
        result = run_attached(
            command,
            cwd=_REPO_ROOT,
            capture_output=True,
            text=True,
            timeout=180,
            env=_nx_env(),
        )
    with then_step("終了コード 0 で、project の集合が期待する集合と一致する"):
        assert result.returncode == 0, f"nx 失敗: {result.stderr}"
        assert set(json.loads(result.stdout.strip().splitlines()[-1])) == _EXPECTED_PROJECTS


@allure.title("{changed_file} を変更すると、そのソースを持つ project が affected になる")
@pytest.mark.parametrize(
    ("changed_file", "expected"),
    _lane_cases(
        [
            ("plugins/pecot-workflow/cli/src/main.ts", {"pecot-workflow"}),
            ("plugins/pecot-visual/cli/src/main.ts", {"pecot-visual"}),
            ("libs/text-rules/index.ts", {"text-rules"}),
            # pecot-workflow は package.json の依存で、actions は implicitDependencies で workflow-core を読む。
            (
                "libs/workflow-core/src/domain/config.ts",
                {"workflow-core", "pecot-workflow", "pecot-actions"},
            ),
            # pecot-workflow は pecot-actions のワークフローの写しを持ち、implicitDependencies で actions に頼る。
            ("packages/pecot-actions/src/entry.ts", {"pecot-actions", "pecot-workflow"}),
        ]
    ),
)
def test_plugin_source_affects_own_projects(
    nx_bin: Path, changed_file: str, expected: frozenset[str]
) -> None:
    """プラグインやライブラリのソースを変更した場合のテストです。`nx show projects --affected` の結果に、そのソースを持つ project が含まれることを確認します。`workflow-core` の変更では、依存する `pecot-workflow` も含まれます。"""
    with given_step("プラグインやライブラリのソースの代表ファイルが実在する"):
        # 存在しないパスを --files に渡すと、nx は何も言わずに [] を返す。
        # そのため代表ファイルの移動や改名は、「affected が空」ではなく明示的な失敗として出す。
        assert (_REPO_ROOT / changed_file).exists(), f"代表ファイルが移動している: {changed_file}"
    with when_step("変更したファイルを指定して affected の project を調べる"):
        affected = set(_affected(nx_bin, _REPO_ROOT, f"--files={changed_file}"))
    with then_step("そのソースを持つ project が affected に含まれる"):
        assert expected <= affected


@allure.title("nx.json を変更すると、すべての project が affected になる")
def test_nx_json_still_affects_all_projects(nx_bin: Path) -> None:
    """`nx.json` を変更した場合のテストです。`nx.json` は共通の入力に含める設計のため、`pecot-workflow` や `pecot-visual` など、主要な project がすべて affected になることを確認します。"""
    with given_step("リポジトリ実体の nx を使う"):
        files_option = "--files=nx.json"
    with when_step("nx.json を変更したことにして affected の project を調べる"):
        affected = set(_affected(nx_bin, _REPO_ROOT, files_option))
    with then_step("全プラグインの project が affected に含まれる"):
        assert {"pecot-workflow", "pecot-visual", "pecot-tools", "text-rules"} <= affected


@allure.title("{changed_file} を変更すると、すべての project が affected になる")
@pytest.mark.parametrize(
    "changed_file",
    [
        ".devcontainer/devcontainer.json",
        ".devcontainer/features/playwright-deps/install.sh",
        ".devcontainer/post-create.sh",
        ".devcontainer/post-start.sh",
    ],
)
def test_devcontainer_change_affects_all_projects(nx_bin: Path, changed_file: str) -> None:
    """CI のイメージや起動に関わる、`.devcontainer` のファイルを変更した場合のテストです。代表ファイルが存在し、主要な project がすべて affected になることを確認します。"""
    with given_step("devcontainer の代表ファイルが実在する"):
        assert (_REPO_ROOT / changed_file).exists(), f"代表ファイルが移動している: {changed_file}"
    with when_step("変更したファイルを指定して affected の project を調べる"):
        affected = set(_affected(nx_bin, _REPO_ROOT, f"--files={changed_file}"))
    with then_step("全プラグインの project が affected に含まれる"):
        assert {"pecot-workflow", "pecot-visual", "pecot-tools", "text-rules"} <= affected


# -----------------------------------------------------------------------------
#
# テストスイートの inputs ケース。どのファイルの変更でどのテストスイートが再実行されるかを見る
#
# -----------------------------------------------------------------------------
#
# 1 プラグイン = 1 project で、テストスイートは project の test-* target になる。
# affected になった project の中で、実際に実行されるのは inputs の変わったテストスイートだけで、
# ほかはキャッシュを再利用する。
# そのため、ファイルの変更で再実行されるテストスイートは、各テストスイートの inputs で決まる。


def _nx(nx_bin: Path, *args: str, attach: bool = True) -> str:
    # stdout はパイプでなくファイルで受ける。nx は stdout がパイプのとき大きな JSON を書き切る前に
    # 終了することがあり、切れた出力を受け取って JSONDecodeError になる (#1217)。
    # attach が偽なら、一部だけを判定に使う大きな出力なので、落ちたときだけ添付する。
    with tempfile.TemporaryFile("w+", encoding="utf-8") as out:
        result = subprocess.run(
            [str(nx_bin), *args],
            cwd=_REPO_ROOT,
            stdout=out,
            stderr=subprocess.PIPE,
            text=True,
            timeout=180,
            env=_nx_env(),
        )
        out.seek(0)
        text = out.read()
        if attach or result.returncode != 0:
            attach_output(f"nx {' '.join(args)}", text, result.stderr, result.returncode)
        assert result.returncode == 0, f"nx 失敗: {result.stderr}"
        return text


@pytest.fixture(scope="module")
def lane_input_files(nx_bin: Path, tmp_path_factory: pytest.TempPathFactory) -> dict[str, set[str]]:
    """全 project の test-* テストスイート（`project:target`）→ そのテストスイートの inputs に入るファイル。nx-lanes.sh が除く target は数えない。"""
    graph_file = tmp_path_factory.mktemp("graph") / "graph.json"
    _nx(nx_bin, "graph", f"--file={graph_file}")
    nodes = json.loads(graph_file.read_text(encoding="utf-8"))["graph"]["nodes"]
    lanes = [
        f"{project}:{target}"
        for project, node in nodes.items()
        for target in node["data"]["targets"]
        if _is_test_lane(target)
    ]
    attach_json("graph.json の test- のテストスイート", lanes)
    return {
        lane: set(
            json.loads(_nx(nx_bin, "show", "target", "inputs", lane, "--json", attach=False))[
                "files"
            ]
        )
        for lane in lanes
    }


def _lanes_reading(lane_input_files: dict[str, set[str]], changed_file: str) -> set[str]:
    assert (_REPO_ROOT / changed_file).exists(), f"代表ファイルが移動している: {changed_file}"
    lanes = {lane for lane, files in lane_input_files.items() if changed_file in files}
    attach_json(f"inputs に {changed_file} を持つテストスイート", sorted(lanes))
    return lanes


@allure.title("{changed_file} は、それを読むテストスイートの inputs にだけ含まれる")
@pytest.mark.parametrize(
    ("changed_file", "expected"),
    _lane_cases(
        [
            # w-plan-reviewer.md を読むテストは 2 つある。
            # 1 つは CUJ 定義の単一化を確かめるテストで、test-hooks が持つ (#1091)。
            # 1 つは本文のツール名と入力名を COMMANDS の定義と比べるテスト（cli/tests/skills/）で、test-skills が持つ (#1185, #350)。
            # エージェントの定義の一致は cli/tests/plugin-manifests.test.ts が確かめるので、test も読む。
            (
                "plugins/pecot-workflow/agents/w-plan-reviewer.md",
                {
                    "pecot-workflow:test-mcp",
                    "pecot-workflow:test-hooks",
                    "pecot-workflow:test-skills",
                },
            ),
            # cli/tests/ci の *.bats を実行するのは、run-tests.sh --scope=skills だけとなる (#1225)。
            # pecotvPluginTestGlobals（pecot-visual 全テストスイート共有）に置くと、1 ファイルの変更で全テストスイートが再実行される。
            (
                "plugins/pecot-visual/cli/tests/ci/references-path-existence.bats",
                {"pecot-visual:test-skills"},
            ),
            # fake-aws を使うのは、pecot-tools の cli のテストとシナリオだけ (#1225)。
            (
                "plugins/pecot-tools/cli/tests/_fixtures/fake-aws/aws",
                {
                    "pecot-tools:test-mcp",
                    "pecot-tools:test-features",
                    "pecot-tools:test-features-aws",
                },
            ),
            # manifest のテストは vitest で確かめる test だけに届く。
            ("plugins/pecot-visual/cli/tests/plugin-manifests.test.ts", {"pecot-visual:test-mcp"}),
            # hooks.json の形を確かめるのは hooks テストスイートだけ。
            (
                "plugins/pecot-visual/hooks/tests/hooks-json.bats",
                {"pecot-visual:test-hooks"},
            ),
            # 出力の行の期待結果は、Node の出力のテストと githooks の一致のテストが読む (#205)。
            (
                "libs/workflow-core/tests/output/cases.json",
                {"workflow-core:test-lib", "ci:test-repo"},
            ),
            # 診断行の期待は、3 プラグインの一致のテストが読む (#215)。
            (
                "plugins/pecot-visual/cli/tests/diagnostics-cases.json",
                {"pecot-visual:test-mcp", "ci:test-repo"},
            ),
            (
                "plugins/pecot-tools/cli/tests/diagnostics-cases.json",
                {"pecot-tools:test-mcp", "ci:test-repo"},
            ),
            # vitest の題の重なりを止める setupFiles。読む vitest の設定を持つテストスイートだけに届く。
            (
                "tools/living-docs/src/vitest/unique-titles.ts",
                {
                    "pecot-actions:test-lib",
                    "pecot-coordinator:test-skills",
                    "docs-site:test-lib",
                    "ci:test-lib",
                    "pecot-tools:test-mcp",
                    "pecot-visual:test-mcp",
                    "pecot-visual:test-assets",
                    "pecot-workflow:test-mcp",
                    "pecot-workflow:test-hooks",
                    "pecot-workflow:test-skills",
                    "ja-writing:test-lib",
                    "scenario-runs:test-lib",
                    "text-rules:test-lib",
                    "workflow-core:test-lib",
                    "living-docs:test-lib",
                    "living-docs:test-features",
                },
            ),
            # Allure の結果を残す reporter。題の重なりの setupFiles と同じ viテストスイートに届く。
            (
                "tools/living-docs/src/vitest/allure-reporter.ts",
                {
                    "pecot-actions:test-lib",
                    "pecot-actions:test-features",
                    "pecot-actions:test-features-github",
                    "pecot-coordinator:test-skills",
                    "docs-site:test-lib",
                    "ci:test-lib",
                    "pecot-tools:test-mcp",
                    "pecot-visual:test-mcp",
                    "pecot-visual:test-assets",
                    "pecot-workflow:test-mcp",
                    "pecot-workflow:test-hooks",
                    "pecot-workflow:test-skills",
                    "ja-writing:test-lib",
                    "scenario-runs:test-lib",
                    "text-rules:test-lib",
                    "workflow-core:test-lib",
                    "living-docs:test-lib",
                    "living-docs:test-features",
                },
            ),
            # verifies の本体。pecot-tools と pecot-workflow の _helpers/verifies.ts が re-export し、cli のテストだけが読む (#695)。
            (
                "tools/living-docs/src/vitest/verifies.ts",
                {
                    "pecot-tools:test-mcp",
                    "pecot-workflow:test-mcp",
                    "living-docs:test-lib",
                    "living-docs:test-features",
                },
            ),
            # 判定に使った出力や成果物の添付。各プラグイン・ライブラリの vitest の補助が読む (#696, #816)。
            (
                "tools/living-docs/src/vitest/attach.ts",
                {
                    "pecot-visual:test-mcp",
                    "pecot-visual:test-assets",
                    "pecot-tools:test-mcp",
                    "pecot-workflow:test-mcp",
                    "pecot-workflow:test-hooks",
                    "pecot-workflow:test-skills",
                    "ja-writing:test-lib",
                    "scenario-runs:test-lib",
                    "text-rules:test-lib",
                    "workflow-core:test-lib",
                    "living-docs:test-lib",
                    "living-docs:test-features",
                },
            ),
            # step の無いテストを止める quality gate。gate を置いたテストスイートだけに届く (#814, #838, #839)。
            (
                "tools/ci/src/test_report/step-gate.mjs",
                {
                    "pecot-actions:test-lib",
                    "githooks:test-hooks",
                    "ci:test-repo",
                    "ci:test-lib",
                    "ci:test-nx-affected",
                    "ci:test-nx-cache",
                    "docs-site:test-lib",
                    "pecot-coordinator:test-skills",
                    "pecot-tools:test-mcp",
                    "pecot-visual:test-mcp",
                    "pecot-visual:test-assets",
                    "pecot-workflow:test-mcp",
                    "pecot-workflow:test-hooks",
                    "pecot-workflow:test-skills",
                    "pecot-workflow:test-release",
                    "ja-writing:test-lib",
                    "scenario-runs:test-lib",
                    "text-rules:test-lib",
                    "workflow-core:test-lib",
                    "living-docs:test-lib",
                },
            ),
            # テストレポートを作るスクリプト。docs-site の test-features は、このスクリプトが作るレポートを tag で絞り込めるかを確かめる (#695)。
            (
                "tools/ci/src/test_report/generate.py",
                {
                    "ci:test-features",
                    "ci:test-lib",
                    "docs-site:test-features",
                    "scenario-runs:test-features",
                },
            ),
            # 階層の製品の名前を決めるときに hierarchy.py が読み、hook と要件の識別子の検査も読む、製品と project の一覧 (#1890)。
            (
                ".githooks/src/requirement-projects.json",
                {
                    "ci:test-features",
                    "ci:test-lib",
                    "ci:test-nx-affected",
                    "ci:test-nx-cache",
                    "ci:test-repo",
                    "githooks:test-features",
                    "githooks:test-hooks",
                    "docs-site:test-features",
                    "scenario-runs:test-features",
                },
            ),
            # generate.py が読み込む、階層と重大度を決めるモジュール (#1890)。
            (
                "tools/ci/src/test_report/hierarchy.py",
                {
                    "ci:test-features",
                    "ci:test-lib",
                    "docs-site:test-features",
                    "scenario-runs:test-features",
                },
            ),
            # bats の formatter と run.sh が共有する、Allure の結果を書く関数 (#844)。
            (
                "tools/ci/src/test_report/allure-result.sh",
                {
                    "ci:test-features",
                    "ci:test-lib",
                    "pecot-workflow:test-release",
                    "pecot-visual:test-hooks",
                    "pecot-visual:test-release",
                    "pecot-visual:test-skills",
                    "pecot-tools:test-release",
                },
            ),
            # bats のテストを動かす仕組み。bats に移したテストスイートだけが読む (#844)。
            (
                "tools/ci/src/test_report/bats/run.sh",
                {
                    "ci:test-lib",
                    "pecot-visual:test-hooks",
                    "pecot-visual:test-skills",
                    "pecot-visual:test-release",
                    "pecot-tools:test-release",
                    "pecot-workflow:test-release",
                },
            ),
        ]
    ),
)
def test_out_of_lane_input_reruns_only_consumer_lane(
    lane_input_files: dict[str, set[str]], changed_file: str, expected: frozenset[str]
) -> None:
    """テストスイートのディレクトリの外にあるファイルが、テストスイートの inputs に含まれるかのテストです。そのファイルを使うテストスイートだけが inputs に宣言していて、ほかのテストスイートは再実行されないことを確認します。"""
    with given_step("全テストスイートの inputs のファイルを集めてある"):
        lane_inputs = lane_input_files
    with when_step("変更したファイルを inputs に持つテストスイートを調べる"):
        lanes = _lanes_reading(lane_inputs, changed_file)
    with then_step("そのファイルを使うテストスイートだけが inputs に持つ"):
        assert lanes == expected


@allure.title(
    "{changed_file} は、テスト環境につなぐテストスイートのうち、期待するものの inputs にだけ含まれる"
)
@pytest.mark.parametrize(
    ("changed_file", "expected"),
    [
        # テスト環境で動かすワークフロー・その写し・ワークフローが呼ぶ action は、pecot-actions のシナリオが読む。
        (
            "packages/pecot-actions/workflows/pecot-review.yml",
            {"pecot-actions:test-features-github"},
        ),
        (".github/workflows/pecot-review.yml", {"pecot-actions:test-features-github"}),
        ("packages/pecot-actions/src/board-sync.ts", {"pecot-actions:test-features-github"}),
        ("packages/pecot-actions/board-sync/action.yml", {"pecot-actions:test-features-github"}),
        (
            "packages/pecot-actions/board-sync/dist/index.mjs",
            {"pecot-actions:test-features-github"},
        ),
        # lint-dist のシナリオは、project.json の command と、build が dist を消す処理を実行する。
        ("packages/pecot-actions/project.json", {"pecot-actions:test-features-github"}),
        (
            "packages/pecot-actions/bin/clean-distribution.ts",
            {"pecot-actions:test-features-github"},
        ),
        # 開発者向けのコマンドのシナリオは、bin のコマンドと、コマンドが読み書きする写し・定義書を読む。
        (
            "packages/pecot-actions/bin/sync-plugin-templates.ts",
            {"pecot-actions:test-features-github"},
        ),
        (
            "plugins/pecot-workflow/cli/workflows/pecot-review.yml",
            {"pecot-actions:test-features-github"},
        ),
        ("packages/pecot-actions/interface/generated.json", {"pecot-actions:test-features-github"}),
        # pecot-workflow のシナリオは、PR に画像を添付するツールが起動する github-ops だけを読む。
        (
            "packages/pecot-actions/workflows/pecot-github-ops.yml",
            {"pecot-actions:test-features-github", "pecot-workflow:test-features-github"},
        ),
        (
            "packages/pecot-actions/github-ops/dist/index.mjs",
            {"pecot-actions:test-features-github", "pecot-workflow:test-features-github"},
        ),
        # ci のシナリオは、GitHub に書き込むリリースと公開サイトの処理を読む。
        ("tools/ci/bin/release-land.sh", {"ci:test-features-github"}),
        ("tools/ci/src/pages_site/previews.py", {"ci:test-features-github"}),
        # ci のシナリオは、pecot-tools の npm パッケージを作成し、GitHub の Release に添付する。
        (
            "plugins/pecot-tools/cli/src/main.ts",
            {"ci:test-features-github", "pecot-tools:test-features-aws"},
        ),
        # ci のシナリオは、ボードを同期する Lambda を、テスト用の AWS のアカウントのキューで実行する。
        ("tools/ci/src/board-sync/handler.mjs", {"ci:test-features-aws"}),
        ("tools/ci/templates/board-sync/template.yaml", {"ci:test-features-aws"}),
        ("tools/ci/bin/update-board-sync.sh", {"ci:test-features-aws"}),
        # ci のシナリオは、本番の更新の結果を通知する Issue を、テスト環境のリポに作成する。
        ("tools/ci/bin/notify-board-sync-deploy.sh", {"ci:test-features-github"}),
        # MCP サーバのソースは、ツールを呼び出す Scenario が読む。
        ("plugins/pecot-workflow/cli/src/main.ts", {"pecot-workflow:test-features-github"}),
        # シナリオの実行の仕組みは、テスト環境につなぐどのテストスイートも読む。
        (
            "tools/scenario-runs/src/test-features.ts",
            {
                "ci:test-features-aws",
                "ci:test-features-github",
                "pecot-actions:test-features-github",
                "pecot-tools:test-features-aws",
                "pecot-workflow:test-features-github",
            },
        ),
        # 文書は読まない。
        ("plugins/pecot-workflow/features/support/mocks/github/_server.md", set()),
        ("packages/pecot-actions/README.md", set()),
    ],
)
def test_outside_scenario_lanes_read_only_their_inputs(
    lane_input_files: dict[str, set[str]], changed_file: str, expected: set[str]
) -> None:
    """テスト環境につなぐ `test-features-github` と `test-features-aws` の inputs のテストです。シナリオが動かすワークフロー・action・CLI と実行の仕組みを変えたときだけ、それを読むプラグインのテストスイートが選ばれ、文書の変更では選ばれないことを確認します。"""
    with given_step("全テストスイートの inputs のファイルを集めてある"):
        lane_inputs = lane_input_files
    with when_step("変更したファイルを inputs に持つ、テスト環境につなぐテストスイートを調べる"):
        lanes = {
            lane
            for lane in _lanes_reading(lane_inputs, changed_file)
            if lane.split(":")[1] in outside_lane_targets()
        }
    with then_step("期待するテストスイートだけが inputs に持つ"):
        assert lanes == expected


@allure.title("{changed_file} を変更すると、pecot-workflow:test-hooks テストスイートが再実行される")
@pytest.mark.parametrize(
    "changed_file",
    [
        "plugins/pecot-workflow/skills/w-pr/SKILL.md",
        "plugins/pecot-visual/skills/v-slidev/SKILL.md",
    ],
)
def test_skill_definition_change_runs_definition_check(
    lane_input_files: dict[str, set[str]], changed_file: str
) -> None:
    """`SKILL.md` を変更した場合のテストです。frontmatter を確認する `pecot-workflow:test-hooks` テストスイートの inputs に、そのファイルが含まれることを確認します。"""
    with given_step("全テストスイートの inputs のファイルを集めてある"):
        lane_inputs = lane_input_files
    with when_step("SKILL.md を inputs に持つテストスイートを調べる"):
        lanes = _lanes_reading(lane_inputs, changed_file)
    with then_step("pecot-workflow の hooks テストスイートが含まれる"):
        assert "pecot-workflow:test-hooks" in lanes


@allure.title(
    "{changed_file} を変更すると、pecot-workflow:test-skills テストスイートが再実行される"
)
@pytest.mark.parametrize(
    "changed_file",
    [
        "plugins/pecot-workflow/skills/w-pr/SKILL.md",
        "plugins/pecot-workflow/agents/w-plan-reviewer.md",
        "plugins/pecot-workflow/cli/src/main.ts",
    ],
)
def test_skill_body_change_runs_skills_lane(
    lane_input_files: dict[str, set[str]], changed_file: str
) -> None:
    """スキルやエージェントの本文、または `main.ts` を変更した場合のテストです。本文を確認する `pecot-workflow:test-skills` テストスイートの inputs に、そのファイルが含まれることを確認します。"""
    with given_step("全テストスイートの inputs のファイルを集めてある"):
        lane_inputs = lane_input_files
    with when_step("スキルの本文などを inputs に持つテストスイートを調べる"):
        lanes = _lanes_reading(lane_inputs, changed_file)
    with then_step("pecot-workflow の skills テストスイートが含まれる"):
        assert "pecot-workflow:test-skills" in lanes


@allure.title("{changed_file} を変更しても、{release_lane} はキャッシュを再利用する")
@pytest.mark.parametrize(
    ("changed_file", "release_lane"),
    [
        ("plugins/pecot-visual/cli/src/domain/drawio/url.ts", "pecot-visual:test-release"),
        ("plugins/pecot-visual/skills/v-slidev/SKILL.md", "pecot-visual:test-release"),
        ("plugins/pecot-visual/hooks/hooks.json", "pecot-visual:test-release"),
        ("plugins/pecot-tools/cli/src/main.ts", "pecot-tools:test-release"),
        ("plugins/pecot-workflow/cli/src/main.ts", "pecot-workflow:test-release"),
    ],
)
def test_release_lane_is_cached_and_not_run_by_unrelated_changes(
    nx_bin: Path,
    tmp_path: Path,
    lane_input_files: dict[str, set[str]],
    changed_file: str,
    release_lane: str,
) -> None:
    """`cli/src` や `SKILL.md` などを変更した場合の、release テストスイートのテストです。そのファイルが release テストスイートの inputs に含まれず、テストスイートの `cache` が `true` であることを確認します。"""
    with given_step("全テストスイートの inputs のファイルを集めてある"):
        graph_file = tmp_path / "graph.json"
        lane_inputs = lane_input_files
    with when_step(
        "変更したファイルを inputs に持つテストスイートを調べ、nx graph から release テストスイートの設定を取り出す"
    ):
        lanes = _lanes_reading(lane_inputs, changed_file)
        _nx(nx_bin, "graph", f"--file={graph_file}")
        project, target = release_lane.split(":")
        nodes = json.loads(graph_file.read_text(encoding="utf-8"))["graph"]["nodes"]
        config = nodes[project]["data"]["targets"][target]
        attach_json(f"graph.json の {release_lane}", config)
    with then_step("release テストスイートは変更を読まず、cache は true になる"):
        assert release_lane not in lanes
        assert config.get("cache") is True


@allure.title("{changed_file} を変更すると、ci:test-lib テストスイートが再実行される")
@pytest.mark.parametrize(
    "changed_file",
    [
        "tools/ci/src/release/version-actions.cjs",
        "package.json",  # nx 本体の版
        "libs/text-rules/project.json",  # versionActions / manifestRootsToUpdate
        "libs/text-rules/package.json",  # 実体の版
        "tools/ci/src/release/package-version-actions.cjs",
        "plugins/pecot-workflow/project.json",  # versionActions / manifestRootsToUpdate
        "plugins/pecot-tools/.claude-plugin/plugin.json",
    ],
)
def test_ci_lib_lane_follows_its_inputs(
    lane_input_files: dict[str, set[str]], changed_file: str
) -> None:
    """nx の本体やリリースの設定を変更した場合のテストです。`ci:test-lib` テストスイートの inputs に、そのファイルが含まれることを確認します。"""
    with given_step("全テストスイートの inputs のファイルを集めてある"):
        lane_inputs = lane_input_files
    with when_step("nx や release の設定のファイルを inputs に持つテストスイートを調べる"):
        lanes = _lanes_reading(lane_inputs, changed_file)
    with then_step("ci:test-lib が含まれる"):
        assert "ci:test-lib" in lanes


# -----------------------------------------------------------------------------
#
# task graph ケース。pecot-visual のテストスイートが共有ステップを nx target に寄せている配線を pin する
#
# -----------------------------------------------------------------------------
#
# pecot-visual の各テストスイートは、run-tests.sh を別プロセスで起動する。
# install や cli build をテストスイート内で重ねると、並列実行中の別テストスイートから CLI を奪うことがある。
# 奪われるのは、test の E2E が起動する bin/pecotv で、prebuild の dist 削除が原因になる。
# #1084 で実 push の間欠的な失敗として観測した。
# pecot-visual の全テストスイートは install に、cli/dist を読むテストスイートは build-cli に dependsOn する。
# これを実 nx の task graph で確かめる。


@allure.title("pecot-visual のテストスイートは、共有の install と build-cli のタスクに依存する")
def test_pecotv_test_lanes_depend_on_shared_install_and_build(tmp_path: Path, nx_bin: Path) -> None:
    """`pecot-visual` のテストスイートの、task graph のテストです。すべてのテストスイートが `install` に依存し、`test` などの dist を読むテストスイートが `build-cli` にも依存することを確認します。"""
    with given_step("pecot-visual の test の依存を書き出す graph ファイルの置き場を決める"):
        graph_file = tmp_path / "graph.json"
    with when_step("pecot-visual の test の依存を graph に書き出して集める"):
        targets = ",".join(_graph_lane_names(nx_bin, tmp_path, "test"))
        _nx(nx_bin, "run-many", "-t", targets, "-p", "pecot-visual", f"--graph={graph_file}")
        tasks = json.loads(graph_file.read_text(encoding="utf-8"))["tasks"]
        # nx 24 の dependencies は、task id から `[{"id": <依存 task id>}]` への対応になる。
        # nx 22 では、id の文字列の配列だった。
        deps = {
            task: {dep["id"] for dep in entries} for task, entries in tasks["dependencies"].items()
        }
        attach_json("graph.json のタスクの依存", {task: sorted(ids) for task, ids in deps.items()})
        lanes = [t for t in tasks["tasks"] if re.match(r"pecot-visual:test-", t)]
    with then_step("テストスイートが install と build を共有して待つ"):
        assert "pecot-visual:test-release" in lanes, lanes
        for lane in lanes:
            assert "pecot-visual:install" in deps[lane], f"{lane} が install に依存しない"
        for lane in (
            "pecot-visual:test-mcp",
            "pecot-visual:test-release",
        ):
            assert "pecot-visual:build-cli" in deps[lane], f"{lane} が build-cli に依存しない"
        # 共有ステップは task graph 上で project ごとの 1 件が載る。
        # text-rules:build が text-rules:install を連れてくるので、install は 3 件になる (#1281)。
        # どの project の install も、root の pecot:install（pnpm install --frozen-lockfile）に依存する (#113)。
        assert sorted(t for t in tasks["tasks"] if t.endswith(":install")) == [
            "pecot-visual:install",
            "pecot:install",
            "text-rules:install",
        ]
        assert "pecot:install" in deps["pecot-visual:install"]
        assert "pecot:install" in deps["text-rules:install"]
        # 配布ツリーに同梱する text-rules の dist を、release テストスイートが先に build する。
        assert "text-rules:build" in deps["pecot-visual:test-release"]
        # pecot:install → text-rules:install → text-rules:build → build-slidev。
        assert "text-rules:install" in deps["text-rules:build"]
        assert "text-rules:build" in deps["pecot-visual:build-slidev"]
        assert "pecot-visual:install" in deps["pecot-visual:build-slidev"]


# -----------------------------------------------------------------------------
#
# --base/--head ケース。実際の呼び方で、使い捨て複製リポ上にプローブコミットを作る
#
# -----------------------------------------------------------------------------
#
# --files 指定の affected は、全て WholeFileChange 扱いになる。
# そのため、JSON の構造差分を見る locator（getTouchedNpmPackages 等）が動かない。
# 実際の pre-push の確認（run-affected-tests.sh）と version-plan ガードは、--base/--head で評価する。
# lockfile のように locator の有無で結果が変わるケースは、こちらで pin する。


@allure.title(
    "lockfile だけを変更したコミットは、base と head の指定でも、どの project も affected にしない"
)
def test_lockfile_only_commit_affects_nothing_via_base_head(nx_bin: Path, tmp_path: Path) -> None:
    """複製したリポジトリで、`pnpm-lock.yaml` の依存の版だけを変更してコミットした場合のテストです。`--base` と `--head` を指定した `nx show projects --affected` が、空の一覧を返すことを確認します。"""
    with given_step("nx の設定を写した base の commit を持つ probe のリポがある"):
        probe = tmp_path / "probe"
        # --no-hardlinks は必須とする。
        # tmp_path はリポジトリと別マウントになり得る。
        # devcontainer の bind mount 構成では、実際に別デバイスになる。
        # その場合、既定のハードリンク複製は "Invalid cross-device link" で失敗する。
        run_attached(
            ["git", "clone", "--local", "--no-hardlinks", "-q", str(_REPO_ROOT), str(probe)],
            check=True,
            capture_output=True,
        )
        # 複製には node_modules が無いので実体を貼る（nx 本体と plugin 依存の解決用）。
        (probe / "node_modules").symlink_to(_REPO_ROOT / "node_modules")

        def git(*args: str) -> None:
            run_attached(
                [
                    "git",
                    "-c",
                    "commit.gpgsign=false",
                    "-c",
                    "user.email=t@example.com",
                    "-c",
                    "user.name=t",
                    *args,
                ],
                cwd=probe,
                check=True,
                capture_output=True,
            )

        # プローブ 1: 作業ツリー側の nx 設定を複製へ持ち込んで base を作る。clone は
        # コミット済みの内容しか持たないため、未コミットの .nxignore / nx.json 変更でも
        # 同じ判定が pin されるようにする。
        for name in _NX_CONFIG_FILES:
            shutil.copyfile(_REPO_ROOT / name, probe / name)
        git("add", "-A")
        git("commit", "-q", "--allow-empty", "-m", "probe: sync nx config")
        base = run_attached(
            ["git", "rev-parse", "HEAD"], cwd=probe, check=True, capture_output=True, text=True
        ).stdout.strip()

    with when_step("lockfile の推移的な版を上げて commit し、base と head で affected を調べる"):
        # プローブ 2: root lockfile だけを変更する（packages の 1 件の版を、キーと参照箇所の両方で書き換える）。
        # 実際の依存の変更にしておく。末尾へのコメント追加では、projectsAffectedByDependencyUpdates が
        # 'auto' でも通ってしまい、.nxignore を外した退行を検出できない。
        lockfile = probe / "pnpm-lock.yaml"
        lock = lockfile.read_text(encoding="utf-8")
        bumped = lock.replace("@antfu/install-pkg@1.1.0", "@antfu/install-pkg@1.1.0-probe")
        assert bumped != lock
        lockfile.write_text(bumped, encoding="utf-8")
        git("add", "-A")
        git("commit", "-q", "-m", "probe: bump transitive lockfile version")
        head = run_attached(
            ["git", "rev-parse", "HEAD"], cwd=probe, check=True, capture_output=True, text=True
        ).stdout.strip()
        affected = _affected(
            nx_bin, probe, f"--base={base}", f"--head={head}", nx_state=tmp_path / "nx-state"
        )
    with then_step("どの project も affected にならない"):
        assert affected == []


# -----------------------------------------------------------------------------
#
# pre-commit と pre-push が要求するテストスイート単位の affected ケース（#1232）
#
# -----------------------------------------------------------------------------
#
# pre-commit と pre-push の確認は、`nx affected -t <テストスイート名の列挙>` を呼ぶ。
# 呼ぶのは run-affected-tests.sh と run-affected-lint.sh になる。
# nx 24 のタスク単位 affected は、変更が届いた「要求 target のタスク」だけを選ぶ。
# そのため、起点となる target（lint の nx:noop）を要求すると、project 全体を入力にして全 target を連れてくる。
# テストスイートを直接要求すれば、変更が届いたテストスイートだけが選ばれる。
# nx 22 は project 単位で選ぶので、affected になった project の全テストスイートが残る。このテストは nx 22 で失敗する。


def _graph_lane_names(nx_bin: Path, tmp_path: Path, kind: str) -> list[str]:
    """pre-push と pre-commit の確認と同じ規則で、graph から集めた target 名を返す。

    対象は、test なら `test`・`test-*` と NX_LANE_EXTRA_TEST_TARGETS の target、lint なら `^lint(-|$)` に合う target とする。
    ただし executor が nx:noop（起点の target）の場合と、nx:run-script（package.json の scripts 由来）の場合は除く。
    nx-lanes.sh の NX_LANE_EXCLUDED_TARGETS にある target（test-features-eval）も除く。
    """
    pattern = re.compile(r"^lint(-|$)")
    graph_file = tmp_path / f"graph-{kind}.json"
    _nx(nx_bin, "graph", f"--file={graph_file}")
    nodes = json.loads(graph_file.read_text(encoding="utf-8"))["graph"]["nodes"]
    names = {
        target
        for node in nodes.values()
        for target, config in node["data"]["targets"].items()
        if (_is_test_lane(target) if kind == "test" else pattern.match(target))
        and config.get("executor") not in ("nx:noop", "nx:run-script")
    }
    attach_json(f"graph.json の {kind} のテストスイート", sorted(names))
    assert names, f"{kind} のテストスイートが graph に無い"
    return sorted(names)


def _selected_lanes(nx_bin: Path, tmp_path: Path, lanes: list[str], changed_file: str) -> set[str]:
    """`nx affected -t <lanes> --files=<file>` が選んだテストスイートのタスク（`project:target`）。

    install / build などの依存タスクは含めない。何も選ばれないと nx は graph を書かないことがある。
    """
    assert (_REPO_ROOT / changed_file).exists(), f"代表ファイルが移動している: {changed_file}"
    graph_file = tmp_path / "affected-tasks.json"
    graph_file.unlink(missing_ok=True)
    _nx(
        nx_bin,
        "affected",
        "-t",
        ",".join(lanes),
        f"--files={changed_file}",
        f"--graph={graph_file}",
    )
    if not graph_file.exists():
        return set()
    tasks = json.loads(graph_file.read_text(encoding="utf-8"))["tasks"]["tasks"]
    attach_json("affected-tasks.json のタスク", sorted(tasks))
    wanted = set(lanes)
    return {task for task in tasks if task.split(":")[1] in wanted}


# hook のテスト（githooks）と、CI・設定のテスト（ci）。graph を作るファイル（package.json など）には、ci の 2 本も反応する。
_HOOK_CHECKS = {"githooks:test-hooks"}
_CI_CHECKS = {"ci:test-repo"}
_GITHOOKS_CHECKS = _HOOK_CHECKS | _CI_CHECKS
_GITHOOKS_GRAPH = _GITHOOKS_CHECKS | {"ci:test-nx-cache", "ci:test-nx-affected"}
# sharedGlobals のファイルは、Cucumber.js で実行する 4 つのテストスイートにも届く。
_FEATURES = {
    "ci:test-features",
    "ci:test-features-aws",
    "ci:test-features-github",
    "githooks:test-features",
}

_PECOTV_TEST_LANES = {
    "pecot-visual:test-mcp",
    *(f"pecot-visual:test-{lane}" for lane in ("assets", "hooks", "release", "skills")),
}


@allure.title("{changed_file} を変更すると、その変更が届くテストスイートだけが選ばれる")
@pytest.mark.parametrize(
    ("changed_file", "expected"),
    _lane_cases(
        [
            # 1 パッケージのソースだけの変更は、そのソースを読むテストスイートだけが選ばれる。
            (
                "plugins/pecot-visual/cli/src/version.ts",
                {
                    "ci:test-features",
                    "pecot-visual:test-mcp",
                    "pecot-visual:test-features",
                },
            ),
            (
                "plugins/pecot-tools/cli/src/version.ts",
                {
                    "ci:test-features-github",
                    "ci:test-features",
                    "pecot-tools:test-mcp",
                    "pecot-tools:test-features",
                    "pecot-tools:test-features-aws",
                },
            ),
            # テスト環境のスクリプトと、それが読む spec は、vitest で確かめる test だけに届く (#562)。
            # sandbox-sweep.sh は、CI の test-features-github の job がテストの前と後に実行するので、そこにも届く (#1442)。
            (
                "plugins/pecot-workflow/cli/bin/sandbox-sweep.sh",
                {
                    "pecot-workflow:test-mcp",
                    "pecot-workflow:test-features-github",
                    "pecot-actions:test-features-github",
                },
            ),
            # 写しを更新するスクリプトと sandbox-ops.yml の元は、CI の test-features-github の job が実行して読む (#1445)。
            (
                "tools/ci/bin/sandbox-workflows-sync.sh",
                {
                    "ci:test-features-github",
                    "ci:test-lib",
                    "ci:test-features",
                    "pecot-workflow:test-features-github",
                    "pecot-actions:test-features-github",
                },
            ),
            (
                "tools/ci/src/sandbox-ops.yml",
                {
                    # action のバージョンを、写しの元のワークフローと比べる。
                    "ci:test-repo",
                    "ci:test-features-github",
                    "ci:test-lib",
                    "ci:test-features",
                    "pecot-workflow:test-features-github",
                    "pecot-actions:test-features-github",
                },
            ),
            # リポを作成・削除するスクリプトと、リポの元のファイルは、CI の test-features-github の job が実行して読む (#1469)。
            (
                "tools/ci/bin/sandbox-repo.sh",
                {
                    "ci:test-features-github",
                    "ci:test-features",
                    "ci:test-lib",
                    "pecot-workflow:test-features-github",
                    "pecot-actions:test-features-github",
                },
            ),
            (
                "tools/ci/src/sandbox-repo/README.md",
                {
                    "ci:test-features-github",
                    "ci:test-lib",
                    "pecot-workflow:test-features-github",
                    "pecot-actions:test-features-github",
                },
            ),
            (
                "tools/ci/src/sandbox-repo-ruleset.json",
                {
                    "ci:test-features-github",
                    "ci:test-lib",
                    "pecot-workflow:test-features-github",
                    "pecot-actions:test-features-github",
                },
            ),
            (
                "tools/ci/src/sandbox-repo-variables.json",
                {
                    "ci:test-features-github",
                    "ci:test-lib",
                    "pecot-workflow:test-features-github",
                    "pecot-actions:test-features-github",
                },
            ),
            ("specs/026-pre-merge-test-env/spec.md", {"pecot-workflow:test-mcp"}),
            # pnpm の解決のファイルは Globals が test・test-release に引く。
            (
                "plugins/pecot-tools/cli/src/pnpm-lib.sh",
                {
                    "ci:test-features-github",
                    "ci:test-features",
                    "pecot-tools:test-mcp",
                    "pecot-tools:test-release",
                },
            ),
            (
                "plugins/pecot-visual/cli/src/pnpm-lib.sh",
                _PECOTV_TEST_LANES | {"ci:test-features", "pecot-visual:test-features"},
            ),
            # root の package.json は pecot-visual の全テストスイートの Globals と、nx 本体の版を読む ci:test-lib が読む。
            # bats の版を持つので、bats を動かす pecot-tools・pecot-workflow の test-release も読む。
            # ci の test-features は、ワークスペースの写しで pnpm の install を実行するので読む。
            (
                "package.json",
                _PECOTV_TEST_LANES
                | {
                    "ci:test-features",
                    "ci:test-lib",
                    "pecot-tools:test-release",
                    "pecot-workflow:test-release",
                }
                | _GITHOOKS_GRAPH,
            ),
            # libs/text-rules のテストスイートは test-lib と test-features の 2 本。test-features の入力は、vitest のテストのファイルを含まない。
            # ソースの変更は、配布ツリーに同梱する dist の元になるので、pecot-visual の release テストスイートにも届く (#1281)。
            # pecot-visual は text-rules をリンク（vendor/text-rules）で載せていて、nx がリンク先の変更を検知しない。
            # そのため text-constraints を使う test-mcp / test-assets も inputs に持つ (#1297)。
            # ci の dependabot-plans は、作った plan に check-text をかける (#67)。
            (
                "libs/text-rules/index.ts",
                {
                    "ci:test-features",
                    "text-rules:test-lib",
                    "text-rules:test-features",
                    "ci:test-lib",
                    "pecot-visual:test-release",
                    "pecot-visual:test-mcp",
                    "pecot-visual:test-assets",
                    "pecot-visual:test-features",
                    "githooks:test-features",
                    *_HOOK_CHECKS,
                },
            ),
            # 依存だけの変更も同じ。root の lock が libs/text-rules の importer を持つため、
            # package.json の変更はそのテストスイートに届く (#1297)。
            (
                "libs/text-rules/package.json",
                {
                    "ci:test-features",
                    "text-rules:test-lib",
                    "text-rules:test-features",
                    "ci:test-lib",
                    "pecot-visual:test-release",
                    "pecot-visual:test-mcp",
                    "pecot-visual:test-assets",
                    "pecot-visual:test-features",
                    "githooks:test-features",
                    *_GITHOOKS_GRAPH,
                },
            ),
            ("libs/text-rules/tests/index.test.ts", {"text-rules:test-lib"}),
            # text-rules の step 定義が、テスト用の補助関数を読む (#1986)。
            (
                "libs/text-rules/tests/helpers/strings.ts",
                {"text-rules:test-lib", "text-rules:test-features"},
            ),
            # project root の外を読む入力（check-engines-node-drift.sh は 2 つの cli のテストが起動する）。
            (
                ".githooks/pre-commit/check-engines-node-drift.sh",
                {
                    "pecot-tools:test-mcp",
                    "pecot-visual:test-mcp",
                    "githooks:test-features",
                    *_HOOK_CHECKS,
                },
            ),
            # pecot-visual:test-mcp と ci:test-features も、projectRoot の外のこのファイルを読む。
            (
                "plugins/pecot-tools/package.json",
                {
                    "ci:test-features-github",
                    "ci:test-features",
                    "pecot-tools:test-mcp",
                    "pecot-tools:test-release",
                    "pecot-tools:test-features",
                    "pecot-tools:test-features-aws",
                    "pecot-visual:test-mcp",
                    *_GITHOOKS_GRAPH,
                },
            ),
            # pecot-tools の node-runtime.ts は、2 つの複製の一致を確かめる pecot-visual:test-mcp も読む。
            (
                "plugins/pecot-tools/cli/src/node-runtime.ts",
                {
                    "ci:test-features-github",
                    "ci:test-features",
                    "pecot-tools:test-mcp",
                    "pecot-tools:test-features",
                    "pecot-tools:test-features-aws",
                    "pecot-visual:test-mcp",
                },
            ),
            # pnpm の解決のファイルは pecotPluginNodeInputs が引くテストスイートに届く。
            (
                "plugins/pecot-workflow/cli/src/pnpm-lib.sh",
                {
                    "ci:test-features",
                    "pecot-workflow:test-mcp",
                    "pecot-workflow:test-hooks",
                    "pecot-workflow:test-skills",
                    "pecot-workflow:test-release",
                },
            ),
            # pecot-workflow の Node の CLI のソースは、次のテストスイートを選ぶ (#1313)。
            # cli/src/ は COMMANDS を持ち、本文を確認する test-skills も読む。
            # test-hooks の state-directory-resolution は、build 済みの CLI を起動する。
            # test-features と test-features-github の step 定義は、cli/src の MCP サーバを直に呼ぶ。
            (
                "plugins/pecot-workflow/cli/src/main.ts",
                {
                    "ci:test-features",
                    "pecot-workflow:test-mcp",
                    "pecot-workflow:test-hooks",
                    "pecot-workflow:test-skills",
                    "pecot-workflow:test-features",
                    "pecot-workflow:test-features-github",
                    "scenario-runs:test-features",
                },
            ),
            # libs/workflow-core のソースは、dist を読む pecot-workflow・actions の各テストスイートへ ^production で届く。
            # ci の issue-surface-extract の Scenario は、workflow-core の dist を読むコマンドを実行する。
            ("tools/ci/bin/issue-surface-extract.ts", {"ci:test-features"}),
            (
                "libs/workflow-core/src/domain/config.ts",
                {
                    "ci:test-features",
                    "workflow-core:test-features",
                    "workflow-core:test-lib",
                    "pecot-actions:test-lib",
                    "pecot-actions:test-features-github",
                    "pecot-workflow:test-mcp",
                    "pecot-workflow:test-hooks",
                    "pecot-workflow:test-skills",
                    "pecot-workflow:test-release",
                    "pecot-workflow:test-features",
                    "scenario-runs:test-features",
                },
            ),
            ("libs/workflow-core/src/domain/tests/config.test.ts", {"workflow-core:test-lib"}),
            # workflow-core の step 定義が、テスト用の補助関数を読む (#1986)。
            (
                "libs/workflow-core/tests/_helpers/prerequisites.ts",
                {
                    "pecot-actions:test-features",
                    "pecot-actions:test-features-github",
                    "pecot-workflow:test-mcp",
                    "pecot-workflow:test-skills",
                    "workflow-core:test-features",
                    "workflow-core:test-lib",
                },
            ),
            # baseline.json は test の閾値と、test-hooks の起動スクリプトの実在確認と、test-skills の並べ替えの関数（baseline.ts と対）が読む。
            (
                "plugins/pecot-workflow/cli/tests/parity/baseline.json",
                {
                    "pecot-workflow:test-mcp",
                    "pecot-workflow:test-hooks",
                    "pecot-workflow:test-skills",
                },
            ),
            # hooks/ を読むテストは tests/hooks/ に置き、test-hooks だけが実行する。
            (
                "plugins/pecot-workflow/cli/tests/hooks/baseline-scripts.test.ts",
                {"pecot-workflow:test-hooks"},
            ),
            # docs-site の test はソースの変更で動く。
            (
                "tools/docs-site/src/cli.ts",
                {
                    "docs-site:test-lib",
                    "docs-site:test-features",
                },
            ),
            # pecot-tools・pecot-visual の書き出しが import する 3 ファイルは、それぞれの test にも届く。
            # actions の lint-interface の Scenario も、export-interface.ts が import するこのファイルを読む。
            (
                "tools/docs-site/src/domain/diff.ts",
                {
                    "docs-site:test-lib",
                    "docs-site:test-features",
                    "pecot-actions:test-features-github",
                    "pecot-tools:test-mcp",
                    "pecot-visual:test-mcp",
                    "pecot-workflow:test-mcp",
                },
            ),
            # docs-site の package.json（zod の版）は、pecot-tools・pecot-visual の test にも届く。
            (
                "tools/docs-site/package.json",
                {
                    "docs-site:test-lib",
                    "docs-site:test-features",
                    "pecot-tools:test-mcp",
                    "pecot-visual:test-mcp",
                    "pecot-workflow:test-mcp",
                    *_GITHOOKS_GRAPH,
                },
            ),
            # 定義書の書き出し結果は、一致のテストの test-mcp と、配布物のツール名を比べる test-release に届く。
            # 3 つのプラグインの generated.json は、docs-site の出力の形のテストも読む。
            (
                "plugins/pecot-visual/interface/generated.json",
                {
                    "pecot-visual:test-mcp",
                    "pecot-visual:test-release",
                    "docs-site:test-lib",
                    "docs-site:test-features",
                },
            ),
            (
                "plugins/pecot-tools/interface/generated.json",
                {
                    "pecot-tools:test-mcp",
                    "pecot-tools:test-release",
                    "docs-site:test-lib",
                    "docs-site:test-features",
                },
            ),
            # 配布物と配布スクリプトの変更は、pecot-workflow の test-release に届く。
            (
                "plugins/pecot-workflow/cli/templates/comment/plan.md",
                {
                    "ci:test-features",
                    "pecot-workflow:test-mcp",
                    "pecot-workflow:test-release",
                    "pecot-workflow:test-skills",
                    "pecot-workflow:test-features",
                },
            ),
            (
                "plugins/pecot-workflow/hooks/src/core/pecot-gitignore-ensure.sh",
                {
                    "pecot-workflow:test-mcp",
                    "pecot-workflow:test-features",
                    "pecot-workflow:test-features-github",
                    "pecot-workflow:test-hooks",
                    "pecot-workflow:test-release",
                },
            ),
            (
                "plugins/pecot-workflow/cli/bin/publish-mcp-dist.sh",
                {"ci:test-features", "pecot-workflow:test-release"},
            ),
            (
                "tools/ci/bin/attach-mcp-tgz.sh",
                {
                    "ci:test-features-github",
                    "ci:test-features",
                    "pecot-visual:test-features",
                    "pecot-tools:test-release",
                    "pecot-visual:test-release",
                    "pecot-workflow:test-release",
                },
            ),
            # 3 つの publish-mcp-dist.sh が source する共通の関数は、3 つの test-release にだけ届く。
            (
                "tools/ci/src/mcp-publish-common.sh",
                {
                    "ci:test-features-github",
                    "ci:test-features",
                    "pecot-visual:test-features",
                    "pecot-tools:test-release",
                    "pecot-visual:test-release",
                    "pecot-workflow:test-release",
                },
            ),
            (
                "tools/ci/tests/mcp-publish-common.bats",
                {
                    "pecot-tools:test-release",
                    "pecot-visual:test-release",
                },
            ),
            # pecot-workflow の定義書は、一致のテストの test に届く。
            (
                "plugins/pecot-workflow/interface/generated.json",
                {
                    "pecot-workflow:test-mcp",
                    "pecot-workflow:test-release",
                    "docs-site:test-lib",
                    "docs-site:test-features",
                },
            ),
            # 定義書の本文は、サイトの画面を測定し、定義書を一時のリポに写す test-features にも届く。
            (
                "plugins/pecot-workflow/interface/authored.yaml",
                {
                    "pecot-workflow:test-mcp",
                    "docs-site:test-features",
                },
            ),
            # サイトの CSS は、サイトを組む pytest（test-lib）と、画面を測定する test-features に届く。
            (
                "tools/docs-site/docs/_static/pecot.css",
                {
                    "docs-site:test-lib",
                    "docs-site:test-features",
                },
            ),
            # root の lockfile は .nxignore で入力から外す。依存の変更は、各 project の package.json で届く。
            ("pnpm-lock.yaml", set()),
        ]
    ),
)
def test_gate_selects_only_the_lanes_the_change_reaches(
    nx_bin: Path, tmp_path: Path, changed_file: str, expected: frozenset[str]
) -> None:
    """pre-push の確認と同じ、`nx affected` にテストスイート名を指定する呼び方のテストです。変更したファイルを読むテストスイートだけが選ばれ、関係のないテストスイートは選ばれないことを確認します。"""
    with given_step("graph から テストスイート名を集めてある"):
        lanes = _graph_lane_names(nx_bin, tmp_path, "test")
    with when_step("変更したファイルを指定してテストスイートを選ぶ"):
        selected = _selected_lanes(nx_bin, tmp_path, lanes, changed_file)
    with then_step("選ばれたテストスイートが期待するテストスイートと一致する"):
        assert selected == expected


@allure.title("{changed_file} を変更すると、それを読む githooks のテストスイートだけが選ばれる")
@pytest.mark.parametrize(
    ("changed_file", "expected"),
    _lane_cases(
        [
            # 当たる側。.githooks/ の外のファイルも、テストが読むなら、それを読むテストスイートが動く。
            ("tools/ci/bin/run-pr-checks.sh", {"ci:test-lib"}),
            # run.sh が step-gate.sh を通して呼ぶので、githooks のすべてのテストスイートが読む。
            (
                "tools/ci/bin/run-pnpm.sh",
                _GITHOOKS_GRAPH | {"ci:test-lib", "ci:test-features", "ci:test-features-aws"},
            ),
            (
                "tools/ci/src/board-sync/handler.mjs",
                _CI_CHECKS | {"ci:test-features", "ci:test-features-aws"},
            ),
            (
                "tools/ci/templates/board-sync/template.yaml",
                _CI_CHECKS | {"ci:test-features", "ci:test-features-aws"},
            ),
            (
                "tools/ci/bin/update-board-sync.sh",
                _CI_CHECKS | {"ci:test-features", "ci:test-features-aws"},
            ),
            (
                "tools/ci/bin/notify-board-sync-deploy.sh",
                _CI_CHECKS | {"ci:test-features", "ci:test-features-github"},
            ),
            (".github/workflows/deploy-board-sync.yml", _CI_CHECKS | {"ci:test-features"}),
            (".github/workflows/dependabot-commit.yml", _CI_CHECKS),
            # sync-template-pins のシナリオは、action のバージョンの写し元を読む。
            (".github/workflows/pecot-board-sync.yml", _CI_CHECKS | {"ci:test-features"}),
            (
                "packages/pecot-actions/workflows/pecot-board-sync.yml",
                _CI_CHECKS | {"ci:test-features"},
            ),
            (".github/workflows/pecot-review.yml", _CI_CHECKS | {"ci:test-features"}),
            (
                "packages/pecot-actions/workflows/pecot-review.yml",
                _CI_CHECKS | {"ci:test-features"},
            ),
            (".github/workflows/pecot-handoff.yml", _CI_CHECKS | {"ci:test-features"}),
            (
                "packages/pecot-actions/workflows/pecot-handoff.yml",
                _CI_CHECKS | {"ci:test-features"},
            ),
            ("plugins/pecot-workflow/cli/bin/run-tests.sh", _HOOK_CHECKS),
            ("plugins/pecot-workflow/cli/bin/run-lint.sh", _HOOK_CHECKS),
            ("pyproject.toml", _GITHOOKS_CHECKS),
            ("uv.lock", _GITHOOKS_CHECKS),
            # nx 24.0.7 から、差分の無い --files の pnpm-workspace.yaml は overrides を読めず、全 project を選ぶ。
            ("pnpm-workspace.yaml", _GITHOOKS_GRAPH | _FEATURES | {"ci:test-lib"}),
            ("nx.json", _GITHOOKS_GRAPH | _FEATURES | {"ci:test-lib"}),
            (".nxignore", _GITHOOKS_GRAPH | _FEATURES | {"ci:test-lib"}),
            # test の test_report_lanes.py は、全部の project.json の target と outputs を読む。
            (
                "libs/text-rules/project.json",
                _GITHOOKS_GRAPH | {"ci:test-lib", "ci:test-features", "githooks:test-features"},
            ),
            # test-repo が読む設定。外れると、整合の確認が古い成功を返す。
            (".pre-commit-config.yaml", _HOOK_CHECKS | {"githooks:test-features"}),
            (".textlintignore", _HOOK_CHECKS),
            (".github/workflows/ci.yml", _CI_CHECKS | {"ci:test-features"}),
            (".github/workflows/system-integration.yml", _CI_CHECKS | {"ci:test-features"}),
            (".devcontainer/exclude-pages-store.sh", _CI_CHECKS | {"ci:test-features"}),
            # 開発コンテナの作成のシナリオが実行する (#1641)。
            (".devcontainer/install-git-hooks.sh", {"ci:test-features"}),
            (".github/rulesets/main.json", _CI_CHECKS),
            (".gitlint", _HOOK_CHECKS | {"githooks:test-features"}),
            (".claude-plugin/marketplace.json", _HOOK_CHECKS),
            (".claude/rules/repo-root-layout.md", _HOOK_CHECKS),
            (
                "libs/text-rules/index.ts",
                _HOOK_CHECKS | {"ci:test-lib", "ci:test-features", "githooks:test-features"},
            ),
            (
                "tools/ci/bin/run-affected-tests.sh",
                {"ci:test-lib", "ci:test-features"},
            ),
            (
                "libs/text-rules/package.json",
                _GITHOOKS_GRAPH | {"ci:test-lib", "ci:test-features", "githooks:test-features"},
            ),
            # 新しいテストのファイルは tests/test_*.py の glob で test-repo に届く。自分のテストスイートの入力にも載る。
            ("tools/ci/tests/test_ruleset_main.py", _CI_CHECKS),
            (
                "tools/ci/tests/test_nx_task_cache.py",
                _CI_CHECKS | {"ci:test-nx-cache"},
            ),
            # graph を作るファイル。nx は .gitignore に従ってファイルの一覧を作る。
            (".gitignore", _GITHOOKS_GRAPH | _FEATURES | {"ci:test-lib"}),
            ("plugins/pecot-visual/.gitignore", _GITHOOKS_GRAPH),
            # pnpm-workspace.yaml の packages にある package.json だけが graph を作る。
            (
                "plugins/pecot-visual/cli/tests/fixtures/minimal-slidev/package.json",
                _GITHOOKS_GRAPH,
            ),
            (
                "plugins/pecot-visual/assets/slidev/scripts/eslint/2layer/package.json",
                _GITHOOKS_GRAPH | {"ci:test-features"},
            ),
            # リリース版の単位を、スキルのあるプラグインからも決める (#1221)。
            ("plugins/pecot-workflow/skills/w-pr/SKILL.md", {"ci:test-lib"}),
            # 当たらない側。githooks のテストスイートは選ばれない。
            ("plugins/pecot-visual/cli/tests/fixtures/themes/with-declaration/package.json", set()),
            ("plugins/pecot-visual/cli/bin/run-lint.sh", set()),
            ("README.md", set()),
            ("plugins/pecot-visual/CHANGELOG.md", set()),
            ("plugins/pecot-visual/cli/src/infra/drawio/pdf.ts", {"ci:test-features"}),
            (
                "plugins/pecot-tools/cli/src/main.ts",
                {"ci:test-features", "ci:test-features-github"},
            ),
            ("libs/workflow-core/src/commands-shared/output.ts", {"ci:test-features"}),
        ]
    ),
)
def test_gate_selects_the_githooks_lanes_that_read_the_change(
    nx_bin: Path, tmp_path: Path, changed_file: str, expected: frozenset[str]
) -> None:
    """githooks のテストスイートだけを対象にした、`nx affected` のテストです。変更したファイルを読む githooks のテストスイートだけが選ばれ、読まないファイルでは 1 つも選ばれないことを確認します。"""
    with given_step("graph から テストスイート名を集めてある"):
        lanes = _graph_lane_names(nx_bin, tmp_path, "test")
    with when_step("変更したファイルを指定してテストスイートを選ぶ"):
        selected = _selected_lanes(nx_bin, tmp_path, lanes, changed_file)
    with then_step("選ばれた githooks のテストスイートが期待するテストスイートと一致する"):
        assert {lane for lane in selected if lane.startswith(("githooks:", "ci:"))} == expected


def _probe_workspace_yaml_commit(tmp_path: Path, section: str) -> tuple[Path, str, str]:
    """複製したリポで、`pnpm-workspace.yaml` の `section` の最初の値だけを変えて commit する。

    作業ツリーの nx の設定を写した commit を base、値を変えた commit を head として返す。
    """
    probe = tmp_path / "probe"
    run_attached(
        ["git", "clone", "--local", "--no-hardlinks", "-q", str(_REPO_ROOT), str(probe)],
        check=True,
        capture_output=True,
    )
    (probe / "node_modules").symlink_to(_REPO_ROOT / "node_modules")

    def commit(message: str) -> str:
        identity = [
            "-c",
            "commit.gpgsign=false",
            "-c",
            "user.email=t@example.com",
            "-c",
            "user.name=t",
        ]
        for args in (["add", "-A"], ["commit", "-q", "--allow-empty", "-m", message]):
            run_attached(["git", *identity, *args], cwd=probe, check=True, capture_output=True)
        return run_attached(
            ["git", "rev-parse", "HEAD"], cwd=probe, check=True, capture_output=True, text=True
        ).stdout.strip()

    for name in _NX_CONFIG_FILES:
        shutil.copyfile(_REPO_ROOT / name, probe / name)
    base = commit("probe: sync nx config")
    workspace = probe / "pnpm-workspace.yaml"
    text = workspace.read_text(encoding="utf-8")
    before = yaml.safe_load(text)[section]
    # 行末のコメントを除き、値の末尾にだけ付ける。
    bumped = re.sub(
        rf"(^{section}:\n(?:  #.*\n)*  [^\s#][^\s#]*: *[^\s#]+)",
        r"\1-probe",
        text,
        count=1,
        flags=re.M,
    )
    assert yaml.safe_load(bumped)[section] != before, (
        f"pnpm-workspace.yaml の {section} の値を変えられない"
    )
    workspace.write_text(bumped, encoding="utf-8")
    return probe, base, commit(f"probe: bump {section}")


def _selected_lanes_between(
    nx_bin: Path, probe: Path, lanes: list[str], base: str, head: str, nx_state: Path
) -> set[str]:
    """複製したリポで `nx affected -t <lanes> --base --head` が選んだテストスイートのタスク。"""
    graph_file = probe.parent / "affected-tasks.json"
    result = run_attached(
        [
            str(nx_bin),
            "affected",
            "-t",
            ",".join(lanes),
            f"--base={base}",
            f"--head={head}",
            f"--graph={graph_file}",
        ],
        cwd=probe,
        capture_output=True,
        text=True,
        timeout=180,
        env=_nx_env(
            {
                "NX_CACHE_DIRECTORY": str(nx_state / "cache"),
                "NX_WORKSPACE_DATA_DIRECTORY": str(nx_state / "workspace-data"),
            }
        ),
    )
    assert result.returncode == 0, f"nx 失敗: {result.stderr}"
    if not graph_file.exists():
        return set()
    tasks = json.loads(graph_file.read_text(encoding="utf-8"))["tasks"]["tasks"]
    attach_json("affected-tasks.json のタスク", sorted(tasks))
    return {task for task in tasks if task.split(":")[1] in set(lanes)}


@allure.title(
    "pnpm-workspace.yaml の catalog だけを変えた commit は、graph を読むテストスイートと ci:test-lib・ci:test-features だけを選ぶ"
)
def test_workspace_catalog_commit_selects_graph_lanes_via_base_head(
    nx_bin: Path, tmp_path: Path
) -> None:
    """複製したリポジトリで、`pnpm-workspace.yaml` の `catalog` の値だけを変更してコミットした場合のテストです。`--base` と `--head` を指定した `nx affected` が選ぶ githooks と ci のテストスイートを確認します。graph を読む 4 つと、catalog の vitest で実行する `ci:test-lib`、`pnpm install` を実行する `ci:test-features` だけになります。"""
    with given_step("graph から テストスイート名を集めてある"):
        lanes = _graph_lane_names(nx_bin, tmp_path, "test")
    with when_step(
        "probe のリポで catalog の値を変えて commit し、base と head でテストスイートを選ぶ"
    ):
        probe, base, head = _probe_workspace_yaml_commit(tmp_path, "catalog")
        selected = _selected_lanes_between(nx_bin, probe, lanes, base, head, tmp_path / "nx-state")
    with then_step(
        "選ばれたテストスイートが、graph を読む 4 つと ci:test-lib・ci:test-features に一致する"
    ):
        assert {
            lane for lane in selected if lane.startswith(("githooks:", "ci:"))
        } == _GITHOOKS_GRAPH | {"ci:test-lib", "ci:test-features"}


@allure.title(
    "pnpm-workspace.yaml の overrides を変えた commit は、base と head の指定で、すべての project を affected にする"
)
def test_workspace_overrides_commit_affects_every_project_via_base_head(
    nx_bin: Path, tmp_path: Path
) -> None:
    """複製したリポジトリで、`pnpm-workspace.yaml` の `overrides` の値を変更してコミットした場合のテストです。`--base` と `--head` を指定した `nx show projects --affected` が、すべての project を返すことを確認します。"""
    with given_step("pnpm-workspace.yaml の overrides を変える先の置き場を決める"):
        nx_state = tmp_path / "nx-state"
    with when_step(
        "probe のリポで overrides の値を変えて commit し、base と head で affected を調べる"
    ):
        probe, base, head = _probe_workspace_yaml_commit(tmp_path, "overrides")
        affected = _affected(nx_bin, probe, f"--base={base}", f"--head={head}", nx_state=nx_state)
    with then_step("すべての project が affected になる"):
        assert set(affected) == _EXPECTED_PROJECTS


@allure.title("{lane} は、ワークスペースのすべての package.json を入力として読む")
@pytest.mark.parametrize(
    "lane", ["ci:test-nx-cache", "ci:test-nx-affected", "ci:test-repo", "githooks:test-hooks"]
)
def test_graph_lanes_read_every_workspace_package_json(
    lane_input_files: dict[str, set[str]], lane: str
) -> None:
    """graph を作る `package.json` の、入力の宣言のテストです。`pnpm-workspace.yaml` の `packages` にある `package.json` とルートの `package.json` が、テストスイートの入力と過不足なく一致することを確認します。"""
    with given_step("pnpm-workspace.yaml の packages から、期待する package.json の一覧を作る"):
        workspace = yaml.safe_load((_REPO_ROOT / "pnpm-workspace.yaml").read_text(encoding="utf-8"))
        expected = {f"{package}/package.json" for package in workspace["packages"]} | {
            "package.json"
        }
    with when_step("追跡している package.json のうち、テストスイートが読むものを集める"):
        tracked = run_attached(
            ["git", "ls-files", "--", "*package.json"],
            cwd=_REPO_ROOT,
            capture_output=True,
            text=True,
            check=True,
        ).stdout.split()
        read = {f for f in lane_input_files[lane] if f in set(tracked)}
    with then_step("テストスイートが読む package.json が、期待する一覧と過不足なく一致する"):
        assert read == expected & set(tracked), sorted(read ^ expected)


@allure.title("{changed_file} を変更すると、その変更が届く lint の target だけが選ばれる")
@pytest.mark.parametrize(
    ("changed_file", "expected"),
    _lane_cases(
        [
            # pecot-visual の起点の lint（nx:noop）は inputs を持たず、全 target を連れてこない。
            (
                "plugins/pecot-visual/cli/src/version.ts",
                {"pecot-visual:lint-cli", "docs-site:lint-defs"},
            ),
            # 利用者に配布する写しは、pecot-workflow の lint-cli と、ワークフローと比べる pecot-actions の lint-workflows に届く。
            (
                "plugins/pecot-workflow/cli/workflows/pecot-review.yml",
                {"pecot-workflow:lint-cli", "pecot-actions:lint-workflows"},
            ),
            # action.yml は、定義書と比べる lint-interface に届く。
            (
                "packages/pecot-actions/board-sync/action.yml",
                {"pecot-actions:lint", "pecot-actions:lint-dist", "pecot-actions:lint-interface"},
            ),
            # pecot-tools の lint は実体の target。plugins/pecot-tools/package.json は pecot-visual:lint-cli も読む。
            ("plugins/pecot-tools/package.json", {"pecot-tools:lint", "pecot-visual:lint-cli"}),
            ("plugins/pecot-tools/cli/src/pnpm-lib.sh", {"pecot-tools:lint"}),
            # root の package.json は、どのプロジェクトの lint の target にも届かない。
            ("package.json", set()),
            # pecot-workflow の lint は lint-cli だけ。
            (
                "plugins/pecot-workflow/cli/src/main.ts",
                {"pecot-workflow:lint-cli", "docs-site:lint-defs"},
            ),
            # tests/hooks/ のテストも型の確認と eslint の対象。
            (
                "plugins/pecot-workflow/cli/tests/hooks/baseline-scripts.test.ts",
                {"pecot-workflow:lint-cli", "docs-site:lint-defs"},
            ),
            # libs/workflow-core のソースは、自分の lint・lint-cli・actions と ci の lint に届く。自分の lint のほかは dist を読む。
            # まとめ直した dist の確認と、環境変数を確かめる lint-defs にも届く。
            (
                "libs/workflow-core/src/domain/config.ts",
                {
                    "workflow-core:lint",
                    "pecot-workflow:lint-cli",
                    "pecot-actions:lint",
                    "pecot-actions:lint-dist",
                    "ci:lint",
                    "docs-site:lint-defs",
                },
            ),
            # libs/text-rules の lint は実体の target 1 つ。
            # pecot-visual の lint-slidev は、リンクで載せた libs/text-rules を inputs に持つ (#1297)。
            # lint-cli も text-rules:build に依存し、^production で libs/text-rules を取り込む (#1282)。
            (
                "libs/text-rules/index.ts",
                {
                    "text-rules:lint",
                    "pecot-visual:lint-slidev",
                    "pecot-visual:lint-cli",
                },
            ),
            (
                "libs/text-rules/package.json",
                {
                    "text-rules:lint",
                    "pecot-visual:lint-slidev",
                    "pecot-visual:lint-cli",
                },
            ),
            # docs-site のソースは lint と lint-defs の両方、定義書（plugins/*/interface/）は lint-defs だけに届く。
            ("tools/docs-site/src/cli.ts", {"docs-site:lint", "docs-site:lint-defs"}),
            (
                "tools/docs-site/src/domain/diff.ts",
                {
                    "docs-site:lint",
                    "docs-site:lint-defs",
                    "pecot-actions:lint-interface",
                    "pecot-tools:lint",
                    "pecot-visual:lint-cli",
                    "pecot-workflow:lint-cli",
                },
            ),
            (
                "tools/docs-site/package.json",
                {
                    "docs-site:lint",
                    "docs-site:lint-defs",
                    "pecot-tools:lint",
                    "pecot-visual:lint-cli",
                    "pecot-workflow:lint-cli",
                },
            ),
            # lint の target の表には、定義書の変更が lint-defs に届くことも置く。
            (
                "plugins/pecot-visual/interface/generated.json",
                {"docs-site:lint-defs", "pecot-visual:lint-cli"},
            ),
            # describe の題の規則は、living-docs の lint と、これを読む 9 つの lint に届く。
            (
                "tools/living-docs/src/eslint/describe-title.ts",
                {
                    "pecot-actions:lint",
                    "pecot-coordinator:lint",
                    "ci:lint",
                    "pecot-tools:lint",
                    "pecot-visual:lint-cli",
                    "pecot-visual:lint-slidev",
                    "pecot-workflow:lint-cli",
                    "ja-writing:lint",
                    "scenario-runs:lint",
                    "text-rules:lint",
                    "workflow-core:lint",
                    "living-docs:lint",
                },
            ),
            (
                "tools/living-docs/src/eslint/table-key.ts",
                {
                    "pecot-actions:lint",
                    "pecot-coordinator:lint",
                    "docs-site:lint",
                    "ci:lint",
                    "pecot-tools:lint",
                    "pecot-visual:lint-cli",
                    "pecot-visual:lint-slidev",
                    "pecot-workflow:lint-cli",
                    "ja-writing:lint",
                    "scenario-runs:lint",
                    "text-rules:lint",
                    "workflow-core:lint",
                    "living-docs:lint",
                },
            ),
            # シナリオの書式の規則は、living-docs の lint と、これを読む 12 の lint に届く。
            (
                "tools/living-docs/src/eslint/scenario-steps.ts",
                {
                    "pecot-coordinator:lint",
                    "docs-site:lint",
                    "ja-writing:lint",
                    "ci:lint",
                    "pecot-actions:lint",
                    "pecot-tools:lint",
                    "pecot-visual:lint-cli",
                    "pecot-visual:lint-slidev",
                    "pecot-workflow:lint-cli",
                    "scenario-runs:lint",
                    "text-rules:lint",
                    "workflow-core:lint",
                    "living-docs:lint",
                },
            ),
            (
                "tools/docs-site/tests/fixtures/valid/plugins/pecot-tools/interface/authored.yaml",
                {"docs-site:lint"},
            ),
        ]
    ),
)
def test_lint_gate_selects_only_the_lanes_the_change_reaches(
    nx_bin: Path, tmp_path: Path, changed_file: str, expected: frozenset[str]
) -> None:
    """pre-commit の確認と同じ、`nx affected` に lint の target 名を指定する呼び方のテストです。変更したファイルを読む lint の target だけが選ばれることを確認します。"""
    with given_step("graph から lint の target 名を集めてある"):
        lanes = _graph_lane_names(nx_bin, tmp_path, "lint")
    with when_step("変更したファイルを指定してテストスイートを選ぶ"):
        selected = _selected_lanes(nx_bin, tmp_path, lanes, changed_file)
    with then_step("選ばれたテストスイートが期待するテストスイートと一致する"):
        assert selected == expected


@allure.title(
    "{kind} のテストスイート名は、nx-lanes.sh が返す名前と graph から集めた名前が一致する"
)
@pytest.mark.parametrize("kind", ["test", "lint"])
def test_gate_lane_names_match_the_lib(nx_bin: Path, tmp_path: Path, kind: str) -> None:
    """`.githooks/src/nx-lanes.sh` の `nx_lane_targets` のテストです。この関数のテストスイート名が、graph の定義から集めた名前と一致することを確認します。"""
    with given_step("nx-lanes.sh が実在する"):
        lib = _REPO_ROOT / ".githooks" / "src" / "nx-lanes.sh"
        assert lib.exists()
    with when_step("nx-lanes.sh の nx_lane_targets を動かす"):
        result = run_attached(
            ["bash", "-c", f'source "{lib}" && nx_lane_targets "{nx_bin}" "{_REPO_ROOT}" {kind}'],
            capture_output=True,
            text=True,
            timeout=180,
            env=_nx_env(),
        )
    with then_step("終了コード 0 で、graph から集めたテストスイート名と一致する"):
        assert result.returncode == 0, result.stderr
        assert result.stdout.strip().split(",") == _graph_lane_names(nx_bin, tmp_path, kind)


def _parametrized_changed_files() -> set[str]:
    """このファイルの parametrize が `changed_file` に渡す代表ファイルの全部。"""
    found: set[str] = set()
    for obj in globals().values():
        for mark in getattr(obj, "pytestmark", []):
            if mark.name != "parametrize":
                continue
            raw = mark.args[0]
            names = [n.strip() for n in raw.split(",")] if isinstance(raw, str) else list(raw)
            if "changed_file" not in names:
                continue
            index = names.index("changed_file")
            for value in mark.args[1]:
                found.add(value if len(names) == 1 else value[index])
    return found


# 追跡されないか、runtime 入力（pnpm-lock.yaml の hash）が見るため、一覧に載せないもの。
_NOT_LISTED = {"pnpm-lock.yaml", ".pecot/config/projects/github.com_pecotcraft_1.json"}


@allure.title("代表ファイルの一覧は、このファイルの parametrize の代表ファイルと一致する")
def test_representative_files_list_matches_the_parametrized_ones() -> None:
    """`representative-files.txt` のテストです。一覧の内容が、このファイルの `parametrize` が `changed_file` に渡す代表ファイルと一致することを確認します。"""
    with given_step("代表ファイルの一覧が実在する"):
        listing = _REPO_ROOT / "tools/ci/tests/representative-files.txt"
        assert listing.exists()
    with when_step("一覧を読み、このファイルの代表ファイルを集める"):
        listed = set(listing.read_text(encoding="utf-8").split())
        parametrized = _parametrized_changed_files() - _NOT_LISTED
    with then_step("一覧がこのファイルの代表ファイルと一致する"):
        assert parametrized == listed


@allure.title("lint-defs は、すべてのプラグインの定義書を入力に宣言している")
def test_lint_defs_reads_the_definitions_of_every_plugin() -> None:
    """`tools/docs-site/project.json` のテストです。`lint-defs` の inputs に、`plugins/*/interface/` 以下のすべてのファイルが含まれることを確認します。"""
    with given_step("docs-site の project.json が実在する"):
        project_file = _REPO_ROOT / "tools/docs-site/project.json"
        assert project_file.exists()
    with when_step("lint-defs の inputs を読む"):
        project = json.loads(project_file.read_text("utf-8"))
        inputs = project["targets"]["lint-defs"]["inputs"]
    with then_step("全プラグインの定義書を読む宣言が含まれる"):
        assert "{workspaceRoot}/plugins/*/interface/**/*" in inputs


@allure.title("lint-defs の inputs は、各プラグインの sources と tests の glob をすべて含む")
def test_lint_defs_inputs_cover_the_sources_and_tests_of_every_plugin() -> None:
    """`targets.json` に記載した各プラグインの `sources` と `tests` の glob のテストです。それらがすべて、`lint-defs` の inputs に含まれることを確認します。"""
    with given_step("docs-site の targets.json と project.json が実在する"):
        targets_file = _REPO_ROOT / "tools/docs-site/targets.json"
        project_file = _REPO_ROOT / "tools/docs-site/project.json"
        assert targets_file.exists()
        assert project_file.exists()
    with when_step("targets.json と lint-defs の inputs を読む"):
        targets = json.loads(targets_file.read_text("utf-8"))
        project = json.loads(project_file.read_text("utf-8"))
        inputs = {
            entry.removeprefix("{workspaceRoot}/")
            for entry in project["targets"]["lint-defs"]["inputs"]
            if isinstance(entry, str) and entry.startswith("{workspaceRoot}/")
        }
    with then_step("各プラグインの sources と tests の glob が inputs に含まれる"):
        for name, plugin in targets["plugins"].items():
            base = plugin.get("root", f"plugins/{name}")
            for key in ("sources", "tests"):
                for glob in plugin[key]:
                    # glob は root（既定は plugins/<name>）から、inputs はリポのルートから。
                    path = posixpath.normpath(f"{base}/{glob}")
                    assert path in inputs, (
                        f"{name} の {key} の {glob} が lint-defs の inputs に無い"
                    )


def _matches_by_segment(path: str, glob: str) -> bool:
    """** を使わない glob を、/ で区切った段ごとに比べる。"""
    parts, patterns = path.split("/"), glob.split("/")
    return len(parts) == len(patterns) and all(map(fnmatch.fnmatchcase, parts, patterns))


@allure.title(
    "{src_dir} の .ts を持つディレクトリは、すべて pecot-workflow の sources の glob に載る"
)
@pytest.mark.parametrize("src_dir", ["cli/src", "../../libs/workflow-core/src"])
def test_pecot_workflow_sources_list_every_directory_of_cli_node_src(src_dir: str) -> None:
    """`targets.json` の `pecot-workflow` の `sources` のテストです。`tests` を除き、`.ts` を直下に持つディレクトリがすべて、`sources` のいずれかの glob に載ることを確認します。ディレクトリの一部のファイルだけを名指しする glob も、載っていると数えます。"""
    with given_step("docs-site の targets.json が実在する"):
        targets_file = _REPO_ROOT / "tools/docs-site/targets.json"
        assert targets_file.exists()
    with when_step("sources の glob と、.ts を持つディレクトリを集める"):
        sources = json.loads(targets_file.read_text("utf-8"))["plugins"]["pecot-workflow"][
            "sources"
        ]
        globs = [posixpath.normpath(f"plugins/pecot-workflow/{glob}") for glob in sources]
        src = _REPO_ROOT / posixpath.normpath(f"plugins/pecot-workflow/{src_dir}")
        directories = {
            path.parent for path in src.rglob("*.ts") if "tests" not in path.relative_to(src).parts
        }
    with then_step("どのディレクトリも sources の glob に含まれる"):
        assert directories, f"{src_dir} に .ts が無い"
        for directory in sorted(directories):
            relative = directory.relative_to(_REPO_ROOT).as_posix()
            # 一部のファイルだけを名指しする glob も、そのディレクトリを載せたと数える。
            assert any(
                _matches_by_segment(f"{relative}/x.ts", glob) or posixpath.dirname(glob) == relative
                for glob in globs
            ), f"{relative} が targets.json の pecot-workflow の sources に無い"
