"""test_report/hierarchy.py のテスト。結果の階層を機能とシナリオの識別子から、重大度をテストスイートから決める。"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import allure
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src/test_report"))

import hierarchy  # noqa: E402
from scenario import given_step, then_step, when_step  # noqa: E402

pytestmark = [allure.feature("CI-WORKFLOW-TEST_REPORT"), pytest.mark.component_integration]

_SUITE = hierarchy.Suite("pecot-workflow", "test-mcp")


def _write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def _result(
    framework: str, full_name: str, *labels: tuple[str, str], **over: Any
) -> dict[str, Any]:
    pairs = (("framework", framework), *labels)
    return {
        "name": "例",
        "fullName": full_name,
        "labels": [{"name": name, "value": value} for name, value in pairs],
        **over,
    }


def _values(result: dict[str, Any], *names: str) -> dict[str, list[str]]:
    return {
        name: [label["value"] for label in result["labels"] if label["name"] == name]
        for name in names
    }


@allure.title("target {target} の分類は {expected} になる")
@pytest.mark.parametrize(
    ("target", "expected"),
    [
        ("test-mcp", "mcp"),
        ("test-features", "features"),
        ("test-features-github", "features"),
        ("test-features-aws", "features"),
        ("eval-records", "features"),
        ("test-nx-affected", "nx-affected"),
    ],
)
def test_category_of_target(target: str, expected: str) -> None:
    """nx の target の名前から、テストの分類を決める関数のテストです。外の環境に接続する target と eval の記録は、`features` にまとめることを確認します。"""
    with given_step("nx の target の名前がある"):
        name = target
    with when_step("テストの分類を求める"):
        category = hierarchy.category_of(name)
    with then_step("分類が期待どおりになる"):
        assert category == expected


@allure.title("{project} の分類 {category} のテストの重大度は、{expected} になる")
@pytest.mark.parametrize(
    ("project", "category", "expected"),
    [
        ("ci", "lib", "minor"),
        ("docs-site", "lib", "minor"),
        ("githooks", "hooks", "minor"),
        ("ja-writing", "features", "minor"),
        ("living-docs", "lib", "minor"),
        ("scenario-runs", "lib", "minor"),
        ("pecot-tools", "release", "blocker"),
        ("pecot-tools", "mcp", "normal"),
        ("text-rules", "lib", "normal"),
    ],
)
def test_severity_of_suite(project: str, category: str, expected: str) -> None:
    """重大度の表（`.claude/rules/test-report-labels.md`）のとおりに、project とテストの分類から重大度を決める関数のテストです。"""
    with given_step("project の名前と、テストの分類がある"):
        suite = (project, category)
    with when_step("重大度を求める"):
        severity = hierarchy.severity_of(*suite)
    with then_step("重大度が期待どおりになる"):
        assert severity == expected


@allure.title("{param_id} の結果は、製品・「共通」か「機能別」・種類・機能の下の決まった段に並ぶ")
@pytest.mark.parametrize(
    ("labels", "expected"),
    [
        pytest.param(
            (("tag", "@system"), ("tag", "@PW-MCP-ISSUE_CHECK-002-001"), ("layer", "system")),
            ("pecot-workflow", "機能別", "コネクタ", "PW-MCP-ISSUE_CHECK", "カスタマーテスト", "PW-MCP-ISSUE_CHECK-002", "PW-MCP-ISSUE_CHECK-002-001", None),
            id="シナリオ",
        ),
        pytest.param(
            (("feature", "Issue を検証する"), ("tag", "@PW-ALL-RELIABILITY-001-002")),
            ("pecot-workflow", "共通", None, "PW-ALL-RELIABILITY", "カスタマーテスト", "PW-ALL-RELIABILITY-001", "PW-ALL-RELIABILITY-001-002", None),
            id="機能の文が記録された、製品の全体の要件のシナリオ",
        ),
        pytest.param(
            (("feature", "PW-MCP-ISSUE_CHECK"), ("layer", "component")),
            ("pecot-workflow", "機能別", "コネクタ", "PW-MCP-ISSUE_CHECK", "プログラマーテスト", None, None, "コンポーネントテスト"),
            id="コンポーネントテスト",
        ),
        pytest.param(
            (("feature", "LIVING_DOCS-COMMAND-LINT"), ("layer", "component-integration")),
            ("living-docs", "機能別", "コマンド", "LIVING_DOCS-COMMAND-LINT", "プログラマーテスト", None, None, "コンポーネント統合テスト"),
            id="開発ツールのコンポーネント統合テスト",
        ),
        pytest.param(
            (("feature", "DEV_SKILLS-SKILL-RELEASE"), ("layer", "component")),
            ("開発スキル", "機能別", "スキル", "DEV_SKILLS-SKILL-RELEASE", "プログラマーテスト", None, None, "コンポーネントテスト"),
            id="開発スキルのテスト",
        ),
    ],
)  # fmt: skip
def test_hierarchy_of_result(
    labels: tuple[tuple[str, str], ...], expected: tuple[str | None, ...]
) -> None:
    """テストの結果に、階層のラベルを付ける関数のテストです。シナリオの結果はシナリオの識別子のタグから、ほかの結果は機能の識別子とテストレベルから、階層の各段の値を決めることを確認します。"""
    with given_step("識別子とテストレベルを記録した結果がある"):
        result = _result("vitest", "x", *labels)
    with when_step("階層のラベルを付ける"):
        labelled = hierarchy.relabel(result, _SUITE)
    with then_step("階層の各段の値が期待どおりになる"):
        assert _values(labelled, *hierarchy.HIERARCHY) == {
            name: [] if value is None else [value]
            for name, value in zip(hierarchy.HIERARCHY, expected, strict=True)
        }


@allure.title("pytest のマーク {mark} を記録した結果には、テストレベルのタグを残さない")
@pytest.mark.parametrize(
    "mark", ["component", "component_integration", "system", "system_integration"]
)
def test_level_marks_are_not_kept_as_tags(mark: str) -> None:
    """allure-pytest が、テストレベルのマークの名前をタグに記録した結果のテストです。同じ値が `layer` にあるので、テストレベルのタグだけを削除し、ほかのタグを残すことを確認します。"""
    with given_step("テストレベルのマークと、ほかのタグを記録した結果がある"):
        result = _result("pytest", "x", ("tag", mark), ("tag", "slow"), ("layer", "component"))
    with when_step("階層のラベルを付ける"):
        labelled = hierarchy.relabel(result, _SUITE)
    with then_step("ほかのタグだけが残る"):
        assert _values(labelled, "tag", "layer") == {"tag": ["slow"], "layer": ["component"]}


@allure.title("{param_id}結果には、階層のラベルを付けない")
@pytest.mark.parametrize(
    "labels",
    [
        pytest.param((), id="機能の識別子が無い"),
        pytest.param((("feature", "Issue を検証する"),), id="機能の値が識別子でない"),
        pytest.param((("feature", "XX-MCP-ISSUE_CHECK"),), id="製品の語が一覧に無い"),
        pytest.param((("feature", "PW-TOOL-ISSUE_CHECK"),), id="種類の語が一覧に無い"),
    ],
)
def test_unknown_feature_is_not_placed(labels: tuple[tuple[str, str], ...]) -> None:
    """製品・適用する範囲・機能のどれかが決まらない結果のテストです。一部の段だけを持つ行を作らないように、階層のラベルをすべて付けないことを確認します。"""
    with given_step("機能を決められない結果がある"):
        result = _result("vitest", "x", ("layer", "component"), *labels)
    with when_step("階層のラベルを付ける"):
        labelled = hierarchy.relabel(result, _SUITE)
    with then_step("階層のラベルが無い"):
        assert not any(_values(labelled, *hierarchy.HIERARCHY).values())


@allure.title("種類の名前の表は、識別子の種類の一覧とそろっている")
def test_scopes_match_the_identifier_scopes() -> None:
    """種類の名前の表のテストです。`requirement-projects.json` に種類の語を追加したときに、名前の追加を忘れると失敗することを確認します。製品の全体を表す `ALL` は種類ではないので、表に無いことも確認します。"""
    with given_step("識別子の種類の一覧がある"):
        path = Path(__file__).resolve().parents[3] / ".githooks/src/requirement-projects.json"
        scopes = json.loads(path.read_text(encoding="utf-8"))["scopes"]
    with when_step("種類の名前の表の語を読む"):
        named = [*hierarchy.SCOPES, "ALL"]
    with then_step("2 つの一覧が同じになる"):
        assert named == scopes


@allure.title("前のリリースのコミットで記録した結果には、記録済みの階層と重大度を残さない")
def test_labels_of_old_results_are_replaced() -> None:
    """記録のときに階層と重大度のラベルを付けていた、前のコミットの結果のテストです。今の識別子が無いので、記録済みの階層と `critical` と、振る舞いの項目の ID のタグが残らず、重大度だけが今の規約の値になることを確認します。"""
    with given_step("記録のときに階層と重大度のラベルを付けた結果がある"):
        result = _result(
            "vitest",
            "@pecot/p-cli:tests/a.test.ts#例",
            ("parentSuite", "tests/a.test.ts"),
            ("epic", "p"),
            ("feature", "issue_create"),
            ("story", "PW-ISSUE-CREATE-01"),
            ("severity", "critical"),
            ("tag", "PW-ISSUE-CREATE-01"),
            ("tag", "PW-COMMON-02"),
            ("tag", "@req-issue_create-001"),
        )
    with when_step("階層のラベルを付ける"):
        labelled = hierarchy.relabel(result, _SUITE)
    with then_step("今の規約の重大度と、ID でないタグだけになる"):
        assert _values(labelled, *hierarchy.HIERARCHY, "severity", "tag") == {
            **dict.fromkeys(hierarchy.HIERARCHY, []),
            "severity": ["normal"],
            "tag": ["@req-issue_create-001"],
        }


@allure.title("テストのコードに指定した重大度は、置き換えない")
def test_severity_written_in_test_is_kept() -> None:
    """重大度をテストのコードに指定した結果のテストです。指定した `trivial` だけが残ることを確認します。"""
    with given_step("テストのコードで重大度を trivial にした結果がある"):
        result = _result("bats", "x", ("severity", "trivial"))
    with when_step("階層のラベルを付ける"):
        labelled = hierarchy.relabel(result, _SUITE)
    with then_step("重大度が trivial の 1 つだけになる"):
        assert _values(labelled, "severity") == {"severity": ["trivial"]}


@allure.title("グラフに使用するラベルの値には、製品の名前が入る")
def test_chart_labels_include_the_product() -> None:
    """グラフの集計に使用するラベルのテストです。グラフには階層が表示されないので、機能と要件の識別子の前に製品の名前を付けることを確認します。"""
    with given_step("シナリオの結果がある"):
        result = _result("cucumberjs", "x", ("tag", "@CI-WORKFLOW-RELEASE-001-002"))
    with when_step("階層のラベルを付ける"):
        labelled = hierarchy.relabel(result, _SUITE)
    with then_step("グラフに使用するラベルの値が、製品の名前で始まる"):
        assert _values(labelled, "chartFeature", "chartStory") == {
            "chartFeature": ["ci: CI-WORKFLOW-RELEASE"],
            "chartStory": ["ci: CI-WORKFLOW-RELEASE-001"],
        }


@allure.title("結果の写しには添付も含め、元の結果のファイルは変更しない")
def test_copy_keeps_attachments_and_originals(tmp_path: Path) -> None:
    """結果のディレクトリの写しを作成する関数のテストです。写しの結果にだけ階層のラベルが付き、添付は同じ内容になり、JSON として読めない結果はそのまま写すことを確認します。"""
    with given_step("結果・添付・読めない結果のファイルがある"):
        source, output = tmp_path / "plugins/p/test-results/x", tmp_path / "out"
        original = json.dumps(_result("bats", "x", ("feature", "PW-MCP-ISSUE_CHECK")))
        _write(source / "1-result.json", original)
        _write(source / "2-result.json", "{")
        _write(source / "a-attachment.txt", "添付")
    with when_step("写しを作成する"):
        unplaced = hierarchy.copy_results(source, output, _SUITE)
    with then_step("写しにだけラベルが付き、ほかのファイルは同じ内容になる"):
        copied = json.loads((output / "1-result.json").read_text(encoding="utf-8"))
        assert _values(copied, "epic") == {"epic": ["pecot-workflow"]}
        assert unplaced == []
        assert (output / "2-result.json").read_text(encoding="utf-8") == "{"
        assert (output / "a-attachment.txt").read_text(encoding="utf-8") == "添付"
        assert (source / "1-result.json").read_text(encoding="utf-8") == original


@allure.title("step の名前に絵文字の前半だけの文字があっても、同じ名前の step を持つ写しを作成する")
def test_copy_keeps_step_name_cut_in_the_middle_of_emoji(tmp_path: Path) -> None:
    """絵文字の途中で切り詰められた step の名前を持つ結果の写しのテストです。UTF-8 に変換できない文字があっても例外にならず、写しの step の名前が元の結果と一致することを確認します。"""
    with given_step("絵文字の途中で切り詰められた step の名前を持つ結果がある"):
        source, output = tmp_path / "plugins/p/test-results/x", tmp_path / "out"
        steps = [{"name": "expect(\ud83d... <truncated>)"}]
        result = _result("vitest", "x", ("parentSuite", "a.test.ts"), steps=steps)
        _write(source / "1-result.json", json.dumps(result))
    with when_step("写しを作成する"):
        hierarchy.copy_results(source, output, _SUITE)
    with then_step("写しの step の名前が、元の結果と同じになる"):
        copied = json.loads((output / "1-result.json").read_text(encoding="utf-8"))
        assert copied["steps"] == steps


@allure.title("結果の写しを作成すると、機能が決まらない結果の fullName を返す")
def test_copy_returns_unplaced_results(tmp_path: Path) -> None:
    """機能の識別子の無い結果の写しのテストです。テストレポートの作成で警告を表示できるように、機能が決まらない結果の `fullName` だけを返すことを確認します。"""
    with given_step("機能の識別子のある結果と、無い結果がある"):
        source = tmp_path / "results"
        placed = _result("vitest", "決まる", ("feature", "PW-MCP-ISSUE_CHECK"))
        _write(source / "1-result.json", json.dumps(placed))
        _write(source / "2-result.json", json.dumps(_result("vitest", "決まらない")))
    with when_step("写しを作成する"):
        unplaced = hierarchy.copy_results(source, tmp_path / "out", _SUITE)
    with then_step("機能が決まらない結果の fullName だけを返す"):
        assert unplaced == ["決まらない"]
