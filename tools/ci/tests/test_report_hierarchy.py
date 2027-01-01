"""test_report/hierarchy.py のテスト。結果の階層と重大度を、テストスイートとテストのファイルから決める。"""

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

_HIERARCHY = ("epic", "category", "feature", "story")


def _suite(root: Path, directory: str, project: str, target: str) -> hierarchy.Suite:
    return hierarchy.Suite(root, root / directory, project, target)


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
        ("nx-release", "lib", "blocker"),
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


_VITEST = (("parentSuite", "tests/a.test.ts"), ("suite", "外の見出し"))


@allure.title("{param_id} の結果は、ファイル {feature} の下になる")
@pytest.mark.parametrize(
    ("directory", "target", "result", "feature", "story"),
    [
        pytest.param(
            "plugins/p",
            "test-mcp",
            _result("vitest", "@pecot/p-cli:tests/a.test.ts#外の見出し 例", *_VITEST),
            "cli/tests/a.test.ts",
            ["外の見出し"],
            id="vitest",
        ),
        pytest.param(
            "plugins/p",
            "test-mcp",
            _result(
                "vitest",
                "@pecot/p-cli:tests/a.test.ts#外の見出し 中 奥 例",
                *_VITEST,
                ("subSuite", "中 > 奥"),
            ),
            "cli/tests/a.test.ts",
            ["外の見出し > 中 > 奥"],
            id="見出しが入れ子の vitest",
        ),
        pytest.param(
            "plugins/p",
            "test-mcp",
            _result("vitest", "@pecot/old-name:tests/a.test.ts#例", ("parentSuite", "tests/a.test.ts")),
            "tests/a.test.ts",
            [],
            id="今は無い package の vitest",
        ),
        pytest.param(
            "libs/p",
            "test-lib",
            _result(
                "pytest",
                "libs.p.tests.test_a.TestSample#test_b",
                ("subSuite", "TestSample"),
                titlePath=["libs", "p", "tests", "test_a.py", "TestSample"],
            ),
            "tests/test_a.py",
            ["TestSample"],
            id="クラスのある pytest",
        ),
        pytest.param(
            "libs/p",
            "test-lib",
            _result("pytest", "tests.test_c#test_d", titlePath=["tests", "test_c.py"]),
            "docs/tests/test_c.py",
            [],
            id="設定ファイルのディレクトリで実行した pytest",
        ),
        pytest.param(
            "plugins/p",
            "test-release",
            _result("bats", "p:test-release x#例", ("parentSuite", "plugins/p/cli/tests/a.bats")),
            "cli/tests/a.bats",
            [],
            id="bats",
        ),
        pytest.param(
            "plugins/p",
            "test-release",
            _result("bats", "p:test-release x#例", ("parentSuite", "tools/ci/tests/a.bats")),
            "tools/ci/tests/a.bats",
            [],
            id="project の外の bats",
        ),
        pytest.param(
            "plugins/p",
            "test-features",
            _result("cucumberjs", "@pecot/p:features/a.feature#例", ("feature", "機能"), ("story", "Rule の文")),
            "機能",
            ["Rule の文"],
            id="シナリオ",
        ),
        pytest.param(
            "plugins/p",
            "test-features",
            _result("cucumberjs", "@pecot/p:features/a.feature#例", ("feature", "機能")),
            "機能",
            [],
            id="Rule の無いシナリオ",
        ),
    ],
)  # fmt: skip
def test_hierarchy_of_result(
    tmp_path: Path,
    directory: str,
    target: str,
    result: dict[str, Any],
    feature: str,
    story: list[str],
) -> None:
    """テストの結果に、階層のラベルを付ける関数のテストです。フレームワークのアダプターが記録した値から、ファイルと見出しを決めることを確認します。"""
    with given_step("package.json と pytest の設定ファイルを持つ project がある"):
        _write(tmp_path / "plugins/p/cli/package.json", '{"name": "@pecot/p-cli"}')
        _write(tmp_path / "libs/p/tests/test_a.py", "")
        _write(tmp_path / "libs/p/docs/pyproject.toml", "")
        _write(tmp_path / "libs/p/docs/tests/test_c.py", "")
        suite = _suite(tmp_path, directory, "p", target)
    with when_step("階層のラベルを付ける"):
        labelled = hierarchy.relabel(result, suite)
    with then_step("project・分類・ファイル・見出しのラベルが付く"):
        assert _values(labelled, *_HIERARCHY) == {
            "epic": ["p"],
            "category": [hierarchy.category_of(target)],
            "feature": [feature],
            "story": story,
        }


@allure.title(
    "前のリリースのコミットで記録した結果は、記録済みの階層と重大度を、今の決まりの値に置き換える"
)
def test_labels_of_old_results_are_replaced(tmp_path: Path) -> None:
    """記録のときに階層と重大度のラベルを付けていた、前のコミットの結果のテストです。振る舞いの項目の名前・ID・`critical` と、ID のタグが残らず、今の決まりの値が 1 つずつになることを確認します。"""
    with given_step("記録のときに階層と重大度のラベルを付けた結果がある"):
        _write(tmp_path / "plugins/p/cli/package.json", '{"name": "@pecot/p-cli"}')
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
        labelled = hierarchy.relabel(result, _suite(tmp_path, "plugins/p", "p", "test-mcp"))
    with then_step("今の決まりの値と、ID でないタグだけになる"):
        assert _values(labelled, *_HIERARCHY, "severity", "tag") == {
            "epic": ["p"],
            "category": ["mcp"],
            "feature": ["cli/tests/a.test.ts"],
            "story": [],
            "severity": ["normal"],
            "tag": ["@req-issue_create-001"],
        }


@allure.title("テストのコードに指定した重大度は、置き換えない")
def test_severity_written_in_test_is_kept(tmp_path: Path) -> None:
    """重大度をテストのコードに指定した結果のテストです。指定した `trivial` だけが残ることを確認します。"""
    with given_step("テストのコードで重大度を trivial にした結果がある"):
        result = _result("bats", "x", ("parentSuite", "plugins/p/a.bats"), ("severity", "trivial"))
    with when_step("階層のラベルを付ける"):
        labelled = hierarchy.relabel(result, _suite(tmp_path, "plugins/p", "p", "test-hooks"))
    with then_step("重大度が trivial の 1 つだけになる"):
        assert _values(labelled, "severity") == {"severity": ["trivial"]}


@allure.title("グラフに使用するラベルは、同じ名前の機能と Rule を project ごとに区別する")
def test_chart_labels_include_the_project(tmp_path: Path) -> None:
    """グラフの集計に使用するラベルのテストです。2 つの project に同じ名前の機能と Rule がある場合に、値が重ならないことを確認します。"""
    with given_step("2 つの project に、同じ名前の機能と Rule のシナリオの結果がある"):
        labels = (("feature", "データ"), ("story", "同じ Rule"))
        results = {project: _result("cucumberjs", "x", *labels) for project in ("alpha", "beta")}
    with when_step("それぞれに階層のラベルを付ける"):
        labelled = [
            hierarchy.relabel(result, _suite(tmp_path, f"plugins/{project}", project, "test-features"))
            for project, result in results.items()
        ]  # fmt: skip
    with then_step("グラフに使用するラベルの値が、project ごとに異なる"):
        assert [_values(result, "chartFeature", "chartStory") for result in labelled] == [
            {"chartFeature": ["alpha: データ"], "chartStory": ["alpha: データ: 同じ Rule"]},
            {"chartFeature": ["beta: データ"], "chartStory": ["beta: データ: 同じ Rule"]},
        ]


@allure.title("結果の写しには添付も含め、元の結果のファイルは変更しない")
def test_copy_keeps_attachments_and_originals(tmp_path: Path) -> None:
    """結果のディレクトリの写しを作成する関数のテストです。写しの結果にだけ階層のラベルが付き、添付は同じ内容になり、JSON として読めない結果はそのまま写すことを確認します。"""
    with given_step("結果・添付・読めない結果のファイルがある"):
        source, output = tmp_path / "plugins/p/test-results/x", tmp_path / "out"
        original = json.dumps(_result("bats", "x", ("parentSuite", "plugins/p/a.bats")))
        _write(source / "1-result.json", original)
        _write(source / "2-result.json", "{")
        _write(source / "a-attachment.txt", "添付")
    with when_step("写しを作成する"):
        hierarchy.copy_results(source, output, _suite(tmp_path, "plugins/p", "p", "test-hooks"))
    with then_step("写しにだけラベルが付き、ほかのファイルは同じ内容になる"):
        copied = json.loads((output / "1-result.json").read_text(encoding="utf-8"))
        assert _values(copied, "feature") == {"feature": ["a.bats"]}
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
        hierarchy.copy_results(source, output, _suite(tmp_path, "plugins/p", "p", "test-mcp"))
    with then_step("写しの step の名前が、元の結果と同じになる"):
        copied = json.loads((output / "1-result.json").read_text(encoding="utf-8"))
        assert copied["steps"] == steps
