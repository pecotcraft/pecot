"""test_report/report-lanes.json の決まりと、test_report/lanes.py が出す GitHub Actions の matrix のテスト。"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path, PurePosixPath
from typing import Any

import allure
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import run_attached  # noqa: E402
from lane_targets import (  # noqa: E402
    excluded_lane_targets,
    extra_test_targets,
)
from scenario import given_step, then_step, when_step  # noqa: E402

_REPO = Path(__file__).resolve().parents[3]
_REPORT_LANES = _REPO / "tools/ci/src/test_report/report-lanes.json"
_LANES = _REPO / "tools/ci/src/test_report/lanes.py"
_LIST_TEST_LANES = _REPO / "tools/ci/bin/list-test-lanes.sh"
_PAGES_SITE = _REPO / "tools/ci/src/pages_site"
if str(_PAGES_SITE) not in sys.path:
    sys.path.insert(0, str(_PAGES_SITE))

from release_sources import units as release_units  # noqa: E402

_INCLUDED = [
    "ci:test-features",
    "ci:test-features-aws",
    "ci:test-features-github",
    "ci:test-lib",
    "ci:test-nx-affected",
    "ci:test-nx-cache",
    "ci:test-repo",
    "docs-site:test-features",
    "docs-site:test-lib",
    "githooks:test-features",
    "githooks:test-hooks",
    "ja-writing:test-features",
    "ja-writing:test-lib",
    "living-docs:test-features",
    "living-docs:test-lib",
    "nx-release:test-features",
    "nx-release:test-lib",
    "pecot-actions:test-features",
    "pecot-actions:test-features-github",
    "pecot-actions:test-lib",
    "pecot-coordinator:eval-records",
    "pecot-coordinator:test-skills",
    "pecot-tools:test-features",
    "pecot-tools:test-features-aws",
    "pecot-tools:test-mcp",
    "pecot-tools:test-release",
    "pecot-visual:eval-records",
    "pecot-visual:test-assets",
    "pecot-visual:test-features",
    "pecot-visual:test-hooks",
    "pecot-visual:test-mcp",
    "pecot-visual:test-release",
    "pecot-visual:test-skills",
    "pecot-workflow:eval-records",
    "pecot-workflow:test-features",
    "pecot-workflow:test-features-github",
    "pecot-workflow:test-hooks",
    "pecot-workflow:test-mcp",
    "pecot-workflow:test-release",
    "pecot-workflow:test-skills",
    "scenario-runs:test-features",
    "scenario-runs:test-lib",
    "text-rules:test-features",
    "text-rules:test-lib",
    "workflow-core:test-features",
    "workflow-core:test-lib",
]


# CLAUDE.md の「リポジトリ構成」の、テストの target の名前の分類。増やすには、ユーザーの明示の同意が要る。
_CATEGORIES = ("mcp", "skills", "hooks", "release", "features", "assets", "lib")
# 分類に入らない target。ci の 3 つだけで、増やさない。
_UNCATEGORIZED = {"ci:test-nx-cache", "ci:test-nx-affected", "ci:test-repo"}
# test-<分類> か、外の環境につなぐ test-features-<つなぐ先>。
_CATEGORY_NAME = re.compile(rf"^test-(?:{'|'.join(_CATEGORIES)})$|^test-features-[a-z]+$")


def _project_files() -> list[str]:
    # リポのファイルの一覧はテストの入力で、テスト対象の出力でないので添付しない。
    out = subprocess.run(
        ["git", "ls-files"], cwd=_REPO, capture_output=True, text=True, check=True
    ).stdout
    return [path for path in out.splitlines() if PurePosixPath(path).name == "project.json"]


def _test_targets() -> dict[tuple[str, str], tuple[str, dict[str, Any]]]:
    """全部の project.json のテストスイートの target を、(project, target) から (project の root, 定め) で引く。名前が `test`・`test-*` か、`NX_LANE_EXTRA_TEST_TARGETS` にあるもので、nx:noop は除く。"""
    found: dict[tuple[str, str], tuple[str, dict[str, Any]]] = {}
    extra = extra_test_targets()
    for path in _project_files():
        project = json.loads((_REPO / path).read_text(encoding="utf-8"))
        root = str(PurePosixPath(path).parent)
        for target, definition in project.get("targets", {}).items():
            named = target == "test" or target.startswith("test-") or target in extra
            if named and definition.get("executor") != "nx:noop":
                found[(project["name"], target)] = (root, definition)
    return found


def _entries() -> list[dict[str, Any]]:
    return json.loads(_REPORT_LANES.read_text(encoding="utf-8"))


def _entry_ids() -> list[str]:
    return [f"{entry['project']}:{entry['target']}" for entry in _entries()]


def _roots() -> dict[str, str]:
    return {project: root for (project, _), (root, _) in _test_targets().items()}


@allure.title("`project.json` の収集結果に、置き場所の 5 種類がすべて含まれる")
def test_project_files_include_all_kinds() -> None:
    """`git ls-files` から `project.json` を集める処理のテストです。`.githooks`・`libs`・`packages`・`plugins`・`tools` の 5 種類の置き場所が、いずれも収集結果に含まれることを確認します。"""
    with given_step("リポジトリが git で管理するファイルの一覧がある"):
        pass
    with when_step("project.json の一覧を読む"):
        # 集め方が狭まると、下の突き合わせが抜けに気づかず通るので、置き場所の 5 種類を確かめる。
        files = _project_files()
    with then_step("5 種類の置き場所の project.json がすべて含まれる"):
        assert ".githooks/project.json" in files
        assert "libs/workflow-core/project.json" in files
        assert "packages/pecot-actions/project.json" in files
        assert "tools/docs-site/project.json" in files
        assert "plugins/pecot-workflow/project.json" in files


@allure.title("テストの target の名前は、分類の一覧の `test-<分類>` だけを使う")
def test_test_target_names_use_the_categories() -> None:
    """`project.json` のテストの target の名前のテストです。名前が `test` か `test-` で始まる target を、`CLAUDE.md` の 7 つの分類の `test-<分類>` と比べます。分類から外れる ci の 3 つの target を除き、一覧に無い名前が 1 件も存在しないことを確認します。"""
    with given_step("project.json の、名前が test か test- で始まる target がある"):
        names = [
            f"{project['name']}:{target}"
            for project in (
                json.loads((_REPO / path).read_text(encoding="utf-8")) for path in _project_files()
            )
            for target in project.get("targets", {})
            if target == "test" or target.startswith("test-")
        ]
    with when_step("target の名前を、分類の一覧と突き合わせる"):
        unknown = sorted(
            name
            for name in names
            if name not in _UNCATEGORIZED and not _CATEGORY_NAME.match(name.split(":")[1])
        )
    with then_step("分類の一覧に無い名前の target が 1 件も無い"):
        assert len(names) > len(_UNCATEGORIZED)
        assert unknown == [], f"分類の一覧に無い名前の target: {unknown}"


@allure.title("nx の test target は、すべて report-lanes.json に載っている")
def test_every_test_target_is_listed() -> None:
    """`project.json` に定義されたテストスイートの target（`test`・`test-*`・`eval-records`）のテストです。`report-lanes.json` に載っていない target が 1 件も存在しないことを確認します。"""
    with given_step("project.json の test target と report-lanes.json がある"):
        pass
    with when_step("nx の test target を読み、report-lanes.json に載る項目と突き合わせる"):
        listed = {(entry["project"], entry["target"]) for entry in _entries()}
        missing = sorted(f"{p}:{t}" for p, t in set(_test_targets()) - listed)
    with then_step("すべての test target が report-lanes.json に載っている"):
        assert missing == [], f"report-lanes.json に無い target: {missing}"


@allure.title("report-lanes.json の項目は、すべて実在する nx の target を指す")
def test_every_entry_is_a_real_target() -> None:
    """`report-lanes.json` の各項目のテストです。project と target の組み合わせが、nx に存在しない項目が 1 件も存在しないことを確認します。"""
    with given_step("report-lanes.json と project.json の test target がある"):
        pass
    with when_step("report-lanes.json の項目を読み、nx の test target と突き合わせる"):
        targets = _test_targets()
        unknown = sorted(
            f"{entry['project']}:{entry['target']}"
            for entry in _entries()
            if (entry["project"], entry["target"]) not in targets
        )
    with then_step("すべての項目が、nx に存在する target を指す"):
        assert unknown == [], f"nx に無い target: {unknown}"


@allure.title("report-lanes.json の項目は、project と target の組み合わせが重ならない")
def test_entries_are_unique() -> None:
    """`report-lanes.json` の項目の識別子（`project:target`）に、重複が存在しないことを確認するテストです。"""
    with given_step("report-lanes.json の項目がある"):
        pass
    with when_step("項目の識別子を集める"):
        ids = _entry_ids()
    with then_step("識別子が重ならない"):
        assert len(ids) == len(set(ids))


@allure.title("項目 {param_id} は、results と excluded のどちらか一方だけを持つ")
@pytest.mark.parametrize("entry", _entries(), ids=_entry_ids())
def test_entry_has_either_results_or_excluded(entry: dict[str, Any]) -> None:
    """`report-lanes.json` の各項目のテストです。使える項目名が決まった範囲に収まり、`results` と `excluded` のうち一方だけが存在し、値が空でない文字列であることを確認します。"""
    with given_step("レポートの項目がある"):
        pass
    with when_step("項目のキーを集める"):
        keys = set(entry)
        kinds = [key for key in ("results", "excluded") if key in entry]
    with then_step(
        "使える項目名の範囲に収まり、results と excluded のどちらか一方だけが空でない文字列で存在する"
    ):
        assert keys <= {"project", "target", "plugin", "results", "excluded"}
        assert len(kinds) == 1, f"results と excluded のどちらか一方だけが要ります: {kinds}"
        assert isinstance(entry[kinds[0]], str) and entry[kinds[0]]


@allure.title("レポートに載せるテストスイートは、期待する一覧と一致する")
def test_included_lanes_match_the_list() -> None:
    """`results` を持つ項目、つまりレポートに載せるテストスイートのテストです。テストスイートの一覧が、期待する一覧と過不足なく一致することを確認します。"""
    with given_step("report-lanes.json と、期待するテストスイートの一覧がある"):
        pass
    with when_step("results を持つ項目を集める"):
        included = sorted(f"{e['project']}:{e['target']}" for e in _entries() if "results" in e)
    with then_step("含めるテストスイートが、期待の一覧と過不足なく一致する"):
        assert included == _INCLUDED


@allure.title(
    "report-lanes.json で除外するテストスイートは、CI のテストスイートにしない target のテストスイートだけになる"
)
def test_excluded_reasons() -> None:
    """`excluded` を持つ項目のテストです。除外するテストスイートが `test-features-eval` だけであることを確認します。あわせて、target が `NX_LANE_EXCLUDED_TARGETS` にあり、理由がその変数の名前を示すことを確認します。"""
    with given_step("report-lanes.json の excluded を持つ項目がある"):
        pass
    with when_step("除外の理由を集める"):
        reasons = {
            f"{e['project']}:{e['target']}": e["excluded"] for e in _entries() if "excluded" in e
        }
    with then_step(
        "除外するテストスイートは、eval の test-features-eval だけで、理由が変数の名前を示す"
    ):
        assert sorted(reasons) == [
            "pecot-coordinator:test-features-eval",
            "pecot-visual:test-features-eval",
            "pecot-workflow:test-features-eval",
        ]
        assert {lane.split(":")[1] for lane in reasons} <= excluded_lane_targets()
        assert all("NX_LANE_EXCLUDED_TARGETS" in reason for reason in reasons.values())


@allure.title("テストスイート {param_id} の results は、target の outputs に含まれる")
@pytest.mark.parametrize(
    "entry",
    [e for e in _entries() if "results" in e],
    ids=lambda e: f"{e['project']}:{e['target']}",
)
def test_results_is_in_outputs(entry: dict[str, Any]) -> None:
    """レポートに載せる各テストスイートの `results` のテストです。`project.json` の `outputs` から求めたパスの一覧に、`results` の値が含まれることを確認します。"""
    with given_step("レポートに載せるテストスイートの項目がある"):
        pass
    with when_step("target の outputs を読む"):
        root, definition = _test_targets()[(entry["project"], entry["target"])]
        outputs = [
            output.replace("{projectRoot}", root).replace("{workspaceRoot}/", "").rstrip("/")
            for output in definition.get("outputs", [])
        ]
    with then_step("results が outputs に含まれる"):
        assert entry["results"] in outputs, (
            f"{entry['project']}:{entry['target']} の outputs: {outputs}"
        )


def _scenario_targets() -> list[tuple[str, str]]:
    # @eval の Scenario だけを実行する target は、Cucumber Messages を書かない。
    return [
        key
        for key, (_, definition) in sorted(_test_targets().items())
        if "features/cucumber.mjs" in (command := definition["options"]["command"])
        or ("test-features.mjs" in command and "--eval" not in command)
    ]


@allure.title(
    "テストスイート {param_id} の Cucumber Messages の出力先は、target の outputs に含まれる"
)
@pytest.mark.parametrize("key", _scenario_targets(), ids=":".join)
def test_scenario_targets_write_cucumber_messages(key: tuple[str, str]) -> None:
    """シナリオを実行する各 target の Cucumber Messages の出力先のテストです。`outputs` に `test-results/<target>/cucumber-messages` が含まれることを確認します。`cucumber-js` を直接実行するコマンドでは、前の結果の削除と `--format` の出力先も、同じ場所であることを確認します。"""
    with given_step("シナリオを実行する target がある"):
        _, definition = _test_targets()[key]
    with when_step("コマンドと outputs を読む"):
        directory = f"test-results/{key[1]}/cucumber-messages"
        command, outputs = definition["options"]["command"], definition["outputs"]
    with then_step("Cucumber Messages の出力先が、outputs に含まれる"):
        assert f"{{projectRoot}}/{directory}" in outputs
        if "cucumber-js" in command:
            assert command.startswith(f"rm -rf test-results/{key[1]}/allure-results {directory} &&")
            assert f"--format message:{directory}/messages.ndjson" in command


@allure.title("テストスイート {param_id} の results は、project のルート配下の決まった形にする")
@pytest.mark.parametrize(
    "entry",
    [e for e in _entries() if "results" in e],
    ids=lambda e: f"{e['project']}:{e['target']}",
)
def test_results_path_shape(entry: dict[str, Any]) -> None:
    """レポートに載せる各テストスイートの `results` のテストです。名前が `allure-results` で、パスが `<project のルート>/test-results/<target>/allure-results` の形であることを確認します。"""
    with given_step("レポートに載せるテストスイートの項目がある"):
        pass
    with when_step("project のルートを読む"):
        root = _roots()[entry["project"]]
    with then_step("results のパスが、project のルート配下の決まった形になる"):
        # allure-reporter.ts と run.sh が、この形でディレクトリを作る。
        assert PurePosixPath(entry["results"]).name == "allure-results"
        assert entry["results"] == f"{root}/test-results/{entry['target']}/allure-results"


@allure.title(
    "項目 {param_id} は、リリース版の単位の project にだけ、project 名と同じ plugin を持つ"
)
@pytest.mark.parametrize("entry", _entries(), ids=_entry_ids())
def test_plugin_only_for_release_units(entry: dict[str, Any]) -> None:
    """`report-lanes.json` の各項目の `plugin` のテストです。リリース版の単位（`targets.json` のプラグインと、スキルのあるプラグイン）の project では `plugin` が project 名と一致することを確認します。ほかの project では `plugin` が存在しないことを確認します。"""
    with given_step("report-lanes.json の項目と、リリース版の単位の一覧がある"):
        pass
    with when_step("リリース版の単位の名前を読む"):
        units = set(release_units(_REPO))
    with then_step("plugin の項目は、リリース版の単位の project にだけある"):
        if entry["project"] in units:
            assert entry.get("plugin") == entry["project"]
        else:
            assert "plugin" not in entry


@allure.title("リリース版の単位は、どれも report-lanes.json に、results を持つテストスイートがある")
def test_every_release_unit_has_a_lane_in_the_report() -> None:
    """リリース版の単位（`targets.json` のプラグインと、スキルのあるプラグイン）のテストです。どの単位も、`plugin` が単位の名前で `results` を持つテストスイートを、`report-lanes.json` に 1 つ以上持つことを確認します。"""
    with given_step("リリース版の単位の一覧と、report-lanes.json がある"):
        pass
    with when_step("リリース版の単位と、レポートに載るテストスイートの plugin を読む"):
        units = set(release_units(_REPO))
        owners = {e["plugin"] for e in _entries() if "results" in e and "plugin" in e}
    with then_step("どの単位にも、results を持つテストスイートがある"):
        assert sorted(units - owners) == []


def _run(*args: str) -> subprocess.CompletedProcess[str]:
    return run_attached(
        [sys.executable, str(_LANES), *args], capture_output=True, text=True, check=False
    )


def _js_slug(lanes: list[str]) -> list[str]:
    """ci.yml の matrix を作る list-test-lanes.sh の JS の式で slug を作る。"""
    source = _LIST_TEST_LANES.read_text(encoding="utf-8")
    match = re.search(r"slug: (lane\.replace\(/.+?/g, \"-\"\))", source)
    assert match, "list-test-lanes.sh に slug の式が見つかりません"
    script = f"const lanes = JSON.parse(process.argv[1]); console.log(JSON.stringify(lanes.map((lane) => {match.group(1)})));"
    out = run_attached(
        ["node", "-e", script, json.dumps(lanes)], capture_output=True, text=True, check=True
    )
    return json.loads(out.stdout)


@allure.title(
    "実際の report-lanes.json から、すべてのテストスイートの job を 1 行の JSON で出力する"
)
def test_real_lanes_make_one_job_per_lane_on_one_line() -> None:
    """`lanes.py` を引数なしで実行した場合のテストです。標準出力が改行 1 つの JSON で、job の順序と先頭の内容が期待どおりであり、slug が ci.yml の matrix と一致することを確認します。"""
    with given_step("実際の report-lanes.json がある"):
        pass
    with when_step("引数なしで lanes.py を実行する"):
        result = _run()
    with then_step("終了コード 0 で、1 行の matrix にテストスイートごとの job が並ぶ"):
        assert result.returncode == 0, result.stderr
        assert result.stdout.count("\n") == 1
        matrix = json.loads(result.stdout)
        assert [job["lane"] for job in matrix] == _INCLUDED
        assert matrix[0] == {
            "lane": "ci:test-features",
            "slug": "ci-test-features",
            "results": "tools/ci/test-results/test-features/allure-results",
        }
        assert {job["slug"] for job in matrix} == set(_js_slug(_INCLUDED))


@allure.title("テストスイート名から作る slug は、ci.yml の matrix の式と一致する")
def test_slug_matches_ci_matrix(tmp_path: Path) -> None:
    """記号や空白を含むテストスイート名を持つ `report-lanes.json` から、`lanes.py` が slug を作る場合のテストです。`list-test-lanes.sh` の JavaScript の式と同じ slug になり、除外したテストスイートは出力に含まれないことを確認します。"""
    with given_step(
        "記号や空白を含むテストスイート名と除外したテストスイートを持つ report-lanes.json がある"
    ):
        lanes = ["p:test-a", "p/x:test b", "p.q_r:test-c"]
        path = tmp_path / "report-lanes.json"
        path.write_text(
            json.dumps(
                [
                    {"project": lane.split(":")[0], "target": lane.split(":")[1], "results": f"{i}"}
                    for i, lane in enumerate(lanes)
                ]
                + [{"project": "p", "target": "test-z", "excluded": "bash の *.test.sh"}]
            ),
            encoding="utf-8",
        )
    with when_step("その report-lanes.json で lanes.py を実行する"):
        result = _run(str(path))
    with then_step("slug が CI の matrix の式と合い、除外したテストスイートは出力に含まれない"):
        assert result.returncode == 0, result.stderr
        by_lane = {job["lane"]: job["slug"] for job in json.loads(result.stdout)}
        assert [by_lane[lane] for lane in lanes] == _js_slug(lanes)
        assert "p:test-z" not in by_lane


@allure.title("{param_id} の形式の report-lanes.json を渡すと、1 行のエラーで止まる")
@pytest.mark.parametrize(
    ("lanes", "message"),
    [
        (
            [
                {"project": "p", "target": "test/a", "results": "a"},
                {"project": "p", "target": "test:a", "results": "b"},
            ],
            "p-test-a",
        ),
        ([{"project": "p", "results": "a"}], "#1"),
        ([{"project": "p", "target": "test-a", "results": "a", "excluded": "x"}], "#1"),
        ([{"project": "p", "target": "test-a"}], "#1"),
        ([{"project": "p", "target": "test-a", "results": "a", "ci_only": "yes"}], "ci_only"),
        ({"project": "p"}, "配列"),
    ],
    ids=[
        "duplicate-slug",
        "missing-target",
        "both-kinds",
        "no-kind",
        "ci-only-not-bool",
        "not-a-list",
    ],
)
def test_broken_lanes_stop_with_one_line(tmp_path: Path, lanes: object, message: str) -> None:
    """形式が正しくない `report-lanes.json` を渡した場合のテストです。終了コードが 1 になり、標準出力が空で、標準エラー出力に原因を示す 1 行のメッセージが表示されることを確認します。"""
    with given_step("形式が正しくない report-lanes.json がある"):
        path = tmp_path / "report-lanes.json"
        path.write_text(json.dumps(lanes), encoding="utf-8")
    with when_step("その report-lanes.json で lanes.py を実行する"):
        result = _run(str(path))
    with then_step("終了コード 1 で、標準出力が空になり、原因を示す 1 行のエラーを出力する"):
        assert result.returncode == 1
        assert result.stdout == ""
        assert message in result.stderr
        assert result.stderr.count("\n") == 1


@allure.title("report-lanes.json が存在しないと、`ERROR:` で始まるメッセージを表示して止まる")
def test_missing_file_stops(tmp_path: Path) -> None:
    """存在しないファイルのパスを渡して `lanes.py` を実行した場合のテストです。終了コードが 1 になり、標準出力が空で、標準エラー出力が `ERROR: ` で始まることを確認します。"""
    with given_step("存在しない report-lanes.json のパスがある"):
        pass
    with when_step("そのパスで lanes.py を実行する"):
        result = _run(str(tmp_path / "none.json"))
    with then_step("終了コード 1 で、標準出力が空になり、ERROR で始まるエラーを出力する"):
        assert result.returncode == 1
        assert result.stdout == ""
        assert result.stderr.startswith("ERROR: ")


def _declared_system_integration_tests() -> tuple[set[str], set[str]]:
    """project.json の systemIntegrationTests が宣言するファイルと、宣言したのに PECOT_TEST_LEVELS が inputs に無い target。"""
    files = subprocess.run(
        [
            "git",
            "ls-files",
            "--",
            ".githooks/project.json",
            "libs/*/project.json",
            "packages/*/project.json",
            "tools/*/project.json",
            "plugins/*/project.json",
        ],
        cwd=_REPO,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.split()
    declared: set[str] = set()
    without_env: set[str] = set()
    for file in files:
        project = json.loads((_REPO / file).read_text(encoding="utf-8"))
        for target, config in project.get("targets", {}).items():
            tests = config.get("metadata", {}).get("systemIntegrationTests", [])
            declared |= set(tests)
            if tests and {"env": "PECOT_TEST_LEVELS"} not in config["inputs"]:
                without_env.add(f"{project['name']}:{target}")
    return declared, without_env


@allure.title(
    "test-levels.txt がシステム統合テストにするファイルを、実行する target がすべて宣言する"
)
def test_system_integration_files_are_declared() -> None:
    """`.feature` でないシステム統合テストのファイルのテストです。宣言が抜けると main で実行されません。`test-levels.txt` の `system-integration` の行と、`project.json` の `systemIntegrationTests` が一致することを確認します。"""
    with given_step("各 project の test-levels.txt と project.json がある"):
        tables = subprocess.run(
            ["git", "ls-files", "--", "*test-levels.txt"],
            cwd=_REPO,
            capture_output=True,
            text=True,
            check=True,
        ).stdout.split()
    with when_step("システム統合テストの行と、宣言を集める"):
        rows = {
            str(PurePosixPath(table).parent / line.split()[1])
            for table in tables
            for line in (_REPO / table).read_text(encoding="utf-8").splitlines()
            if line.startswith("system-integration ")
        }
        declared, without_env = _declared_system_integration_tests()
    with then_step("両方の一覧が一致し、宣言した target は PECOT_TEST_LEVELS を inputs に持つ"):
        assert declared == rows
        assert without_env == set()
