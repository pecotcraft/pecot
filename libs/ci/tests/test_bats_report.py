"""test_report/bats の run.sh と allure-formatter.sh が、bats の @test ごとに Allure の結果を書くことのテスト。

本物の bats（root の node_modules）を動かす。tmp_path をリポのルートに見立て、仕組みのファイルを写す。
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

import allure
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import read_output, run_attached  # noqa: E402
from scenario import given_step, then_step, when_step  # noqa: E402

_REPO = Path(__file__).resolve().parents[3]
_REPORT = "libs/ci/src/test_report"
_LANE = {"NX_TASK_TARGET_PROJECT": "pecot-visual", "NX_TASK_TARGET_TARGET": "test-skills"}
_SETUP = "setup() {\n    bats_load_library pecot-bats\n}\n\n"

pytestmark = pytest.mark.skipif(
    not (_REPO / "node_modules/.bin/bats").exists(), reason="root の node_modules に bats が要る"
)


@pytest.fixture(autouse=True)
def _repo(tmp_path: Path) -> Path:
    """tmp_path をリポのルートに見立て、run.sh・formatter・pecot-bats・allure-result.sh を写し、node_modules をつなぐ。"""
    shutil.copytree(_REPO / _REPORT / "bats", tmp_path / _REPORT / "bats")
    shutil.copy(_REPO / _REPORT / "allure-result.sh", tmp_path / _REPORT)
    (tmp_path / "node_modules").symlink_to(_REPO / "node_modules")
    return tmp_path


def _case(title: str, *commands: str) -> str:
    """題と本体のコマンドから、@test を 1 つ組み立てる。"""
    body = "".join(f"    {command}\n" for command in commands)
    return '@test "' + title + '" {\n' + body + "}\n\n"


def _write_test(directory: Path, *cases: str, prelude: str = "") -> Path:
    with allure.step("bats のテストのファイルを書く"):
        directory.mkdir(parents=True, exist_ok=True)
        path = directory / "sample.bats"
        path.write_text(_SETUP + prelude + "".join(cases), encoding="utf-8")
        return path


def _run(
    tmp_path: Path, *tests: Path, results: Path | None, env: dict[str, str] | None = None
) -> subprocess.CompletedProcess[str]:
    with allure.step("run.sh でテストのファイルを動かす"):
        extra = {"PECOT_REPORT_RESULTS": str(results)} if results else {}
        base = {k: v for k, v in os.environ.items() if k != "PECOT_REPORT_RESULTS"}
        return run_attached(
            ["bash", str(tmp_path / _REPORT / "bats/run.sh"), *map(str, tests)],
            cwd=tmp_path,
            env={**base, **_LANE, **extra, **(env or {})},
            capture_output=True,
            text=True,
        )


def _results(directory: Path) -> dict[str, dict[str, Any]]:
    with allure.step("書かれた Allure の結果を読む"):
        found = [json.loads(read_output(path)) for path in directory.glob("*-result.json")]
        return {result["name"]: result for result in found}


def _label(result: dict[str, Any], name: str) -> list[str]:
    return [label["value"] for label in result["labels"] if label["name"] == name]


def _project(root: Path, table: str | None) -> None:
    with allure.step("project.json とテストレベルの表を置く"):
        root.mkdir(parents=True, exist_ok=True)
        (root / "project.json").write_text("{}", encoding="utf-8")
        if table is not None:
            (root / "test-levels.txt").write_text(table, encoding="utf-8")


@allure.title("@test ごとに、状態・説明・理由・期待結果と実際の結果を持つ結果を 1 件書く")
def test_one_result_per_test(tmp_path: Path) -> None:
    """通る・失敗する・飛ばす `@test` を持つファイルを、結果のディレクトリを指定して `run.sh` で実行するテストです。`@test` ごとに状態と説明を持つ結果が書かれ、`assert_equal` の失敗には理由・期待結果・実際の結果が入り、終了コード 1 で終わることを確認します。"""
    with given_step("通る・失敗する・飛ばす @test を持つファイルがある"):
        test = _write_test(
            tmp_path / "suite",
            _case("通る", 'explains "通るテストです。"', "run true", "assert_success"),
            _case("等しくない", 'explains "失敗するテストです。"', 'assert_equal "a" "b"'),
            _case("飛ばす", 'explains "飛ばすテストです。"', 'skip "環境が無い"'),
        )

    with when_step("結果のディレクトリを指定して run.sh で動かし、結果を読む"):
        done = _run(tmp_path, test, results=tmp_path / "results")
        results = _results(tmp_path / "results")

    with then_step("終了コード 1 で終わり、@test ごとの状態・説明・理由が結果に入る"):
        assert done.returncode == 1, done.stdout + done.stderr
        got = {
            name: (r["status"], r.get("description"), r["statusDetails"].get("message"))
            for name, r in results.items()
        }
        assert got == {
            "通る": ("passed", "通るテストです。", None),
            "等しくない": ("failed", "失敗するテストです。", "values do not equal"),
            "飛ばす": ("skipped", "飛ばすテストです。", "環境が無い"),
        }
        details = results["等しくない"]["statusDetails"]
        # assert_equal は、実際の結果・期待結果の順に取る。
        assert (details["expected"], details["actual"]) == ("b", "a")
        assert "values do not equal" in details["trace"]
        assert "FAILED: 1 本のテストが失敗しました" in done.stderr


@allure.title("複数行の期待結果と実際の結果を、行を保ったまま expected と actual に入れる")
def test_multiline_expected_and_actual(tmp_path: Path) -> None:
    """`assert_equal` に改行を含む値を渡して失敗した `@test` のテストです。bats-assert が複数行で出す期待結果と実際の結果が、改行を保ったまま結果の `expected` と `actual` に入ることを確認します。"""
    with given_step("複数行の値を比べて失敗する @test がある"):
        test = _write_test(
            tmp_path / "suite",
            _case(
                "複数行",
                'explains "複数行の値を比べるテストです。"',
                "assert_equal \"$(printf 'a\\nb')\" \"$(printf 'a\\nc')\"",
            ),
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results")
        [result] = _results(tmp_path / "results").values()

    with then_step("expected と actual に、改行を保った値が入る"):
        details = result["statusDetails"]
        assert (details["expected"], details["actual"]) == ("a\nc", "a\nb")


@allure.title("bats-assert を使わずに失敗した @test は、失敗したコマンドの行を理由にする")
def test_plain_failure_uses_failed_command(tmp_path: Path) -> None:
    """`[ 1 -eq 2 ]` のような、bats-assert の関数でないコマンドが失敗した `@test` のテストです。結果の理由に、bats が出す失敗したコマンドの行が入ることを確認します。"""
    with given_step("bats-assert を使わずに失敗する @test がある"):
        test = _write_test(
            tmp_path / "suite",
            _case("コマンドの失敗", 'explains "コマンドの失敗のテストです。"', "[ 1 -eq 2 ]"),
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results")
        [result] = _results(tmp_path / "results").values()

    with then_step("状態が failed になり、失敗したコマンドの行が理由に入る"):
        assert result["status"] == "failed"
        assert "[ 1 -eq 2 ]' failed" in result["statusDetails"]["message"]


@allure.title(
    "結果にはテストスイート・ファイルのパス・機能の階層・枠組みのラベルを付け、時刻はミリ秒で持つ"
)
def test_labels_and_times(tmp_path: Path) -> None:
    """bats のテストの結果に付くラベルと時刻のテストです。テストスイート・パス・機能の階層と `framework=bats` のラベルが付き、`fullName` にテストスイートとパスと題が入り、start と stop がミリ秒であることを確認します。"""
    with given_step("plugins/p/tests の下に、通る @test を持つファイルがある"):
        test = _write_test(
            tmp_path / "plugins/p/tests", _case("通る", 'explains "通るテストです。"')
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results")
        [result] = _results(tmp_path / "results").values()

    with then_step("テストスイート・パス・機能の階層・枠組みのラベルが付き、時刻はミリ秒になる"):
        path = "plugins/p/tests/sample.bats"
        assert _label(result, "project") == ["pecot-visual"]
        assert _label(result, "lane") == ["test-skills"]
        assert _label(result, "parentSuite") == [path]
        assert _label(result, "epic") == ["pecot-visual"]
        assert _label(result, "feature") == ["plugins/p/tests"]
        assert _label(result, "story") == [path]
        assert _label(result, "language") == ["bash"]
        assert _label(result, "framework") == ["bats"]
        assert result["fullName"] == f"pecot-visual:test-skills {path}#通る"
        assert isinstance(result["start"], int) and isinstance(result["stop"], int)
        assert 1_000_000_000_000 < result["start"] <= result["stop"]


@allure.title(
    "test-levels.txt でテストレベルが決まると、結果にテストレベルと場所から決まる重大度のラベルを付ける"
)
def test_layer_and_default_severity(tmp_path: Path) -> None:
    """project の `test-levels.txt` が bats のファイルに当たる場合の、テストレベルと重大度のラベルのテストです。表のテストレベルが `layer` に入り、`severity` に場所から決まる `normal` が 1 つだけ入ることを確認します。"""
    with given_step("テストレベルの表を持つ project の下に、bats のファイルがある"):
        with allure.step("project.json とテストレベルの表を置く"):
            (tmp_path / "plugins/p").mkdir(parents=True)
            (tmp_path / "plugins/p/project.json").write_text("{}", encoding="utf-8")
            (tmp_path / "plugins/p/test-levels.txt").write_text(
                "component tests/\ncomponent-integration tests/sample.bats\n", encoding="utf-8"
            )
        test = _write_test(
            tmp_path / "plugins/p/tests", _case("通る", 'explains "通るテストです。"')
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results")
        [result] = _results(tmp_path / "results").values()

    with then_step("layer に表のテストレベルが入り、severity に normal が 1 つだけ入る"):
        assert _label(result, "layer") == ["component-integration"]
        assert _label(result, "severity") == ["normal"]


@allure.title(
    "{case}テストのファイルの結果に、project のテストレベルの表で引いたテストレベル {expected} を付ける"
)
@pytest.mark.parametrize(
    ("case", "table", "expected"),
    [
        (
            "ディレクトリの規則に当たる",
            "# テストレベルの表\ncomponent-integration tests/\n",
            ["component-integration"],
        ),
        (
            "ファイルの規則にも当たる",
            "component-integration tests/\n  system   tests/sample.bats\n",
            ["system"],
        ),
        ("どの規則にも当たらない", "component other/\n", []),
        ("テストレベルの表の無い project の", None, []),
    ],
    ids=["directory", "file", "no-match", "no-table"],
)
def test_layer_label_from_project_table(
    tmp_path: Path, case: str, table: str | None, expected: list[str]
) -> None:
    """bats のテストの結果に付くテストレベルのラベルのテストです。テストのファイルの属する project の `test-levels.txt` で、当たる規則のうちパスの長いもののテストレベルが `layer` として付くことを確認します。表が無いか当たらなければ付きません。"""
    with given_step("project のテストレベルの表と、その下の bats のファイルがある"):
        _project(tmp_path / "plugins/p", table)
        test = _write_test(
            tmp_path / "plugins/p/tests", _case("通る", 'explains "通るテストです。"')
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results")
        [result] = _results(tmp_path / "results").values()

    with then_step("テストレベルのラベルが表の規則どおりに付く"):
        assert _label(result, "layer") == expected


@allure.title(
    "run.sh に .. を含むパスでファイルを渡しても、parentSuite はリポのルートからの正規のパスになる"
)
def test_path_with_dot_dot_is_normalized(tmp_path: Path) -> None:
    """`..` を含むパスで bats のファイルを `run.sh` に渡した場合のテストです。parentSuite・feature・story のラベルが、リポのルートからの正規のパスになることを確認します。"""
    with given_step("通る @test を持つファイルと、.. を含むそのパスがある"):
        test = _write_test(
            tmp_path / "plugins/p/tests", _case("通る", 'explains "通るテストです。"')
        )
        detour = tmp_path / "plugins/p/../../plugins/p/tests" / test.name

    with when_step("その .. を含むパスで run.sh を動かし、結果を読む"):
        _run(tmp_path, detour, results=tmp_path / "results")
        [result] = _results(tmp_path / "results").values()

    with then_step("parentSuite・feature・story がリポのルートからの正規のパスになる"):
        assert _label(result, "parentSuite") == ["plugins/p/tests/sample.bats"]
        assert _label(result, "feature") == ["plugins/p/tests"]
        assert _label(result, "story") == ["plugins/p/tests/sample.bats"]


@allure.title("リポのルートの直下のファイルは、feature が . になり、story がファイルの名前になる")
def test_file_at_repo_root_has_dot_as_feature(tmp_path: Path) -> None:
    """リポのルートの直下に置いた bats のファイルのテストです。feature のラベルが `.`、story のラベルがファイルの名前になることを確認します。"""
    with given_step("リポのルートの直下に、通る @test を持つファイルがある"):
        test = _write_test(tmp_path, _case("通る", 'explains "通るテストです。"'))

    with when_step("run.sh で動かし、書かれた結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results")
        [result] = _results(tmp_path / "results").values()

    with then_step("feature が . になり、story がファイルの名前になる"):
        assert _label(result, "feature") == ["."]
        assert _label(result, "story") == ["sample.bats"]


@allure.title("nx の project が無いと、epic と project を付けず、feature と story は付ける")
def test_without_project_no_epic(tmp_path: Path) -> None:
    """`NX_TASK_TARGET_PROJECT` が空の場合のテストです。結果に epic と project のラベルが付かず、feature と story のラベルが付くことを確認します。"""
    with given_step("nx の project が空の環境と、通る @test がある"):
        test = _write_test(tmp_path / "suite", _case("通る", 'explains "通るテストです。"'))

    with when_step("run.sh で動かし、書かれた結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results", env={"NX_TASK_TARGET_PROJECT": ""})
        [result] = _results(tmp_path / "results").values()

    with then_step("epic と project は付かず、feature と story は付く"):
        assert _label(result, "epic") == []
        assert _label(result, "project") == []
        assert _label(result, "feature") == ["suite"]
        assert _label(result, "story") == ["suite/sample.bats"]


@allure.title("{param_id} のテストスイートの結果には、場所から決めた段階の severity を 1 つ付ける")
@pytest.mark.parametrize(
    ("project", "lane", "expected"),
    [
        ("pecot-tools", "test-release", "blocker"),
        ("githooks", "test-ci", "minor"),
        ("pecot-visual", "test-hooks", "normal"),
    ],
    ids=["pecot-tools:test-release", "githooks:test-ci", "pecot-visual:test-hooks"],
)
def test_severity_defaults_by_lane(tmp_path: Path, project: str, lane: str, expected: str) -> None:
    """`severity` を呼ばない `@test` の、重大度のラベルのテストです。nx の project とテストスイートから重大度の表で決めた段階が、結果の severity に 1 つだけ付くことを確認します。"""
    with given_step("project とテストスイートを指定した環境と、通る @test がある"):
        test = _write_test(tmp_path / "suite", _case("通る", 'explains "通るテストです。"'))
        lane_env = {"NX_TASK_TARGET_PROJECT": project, "NX_TASK_TARGET_TARGET": lane}

    with when_step("run.sh で動かし、書かれた結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results", env=lane_env)
        [result] = _results(tmp_path / "results").values()

    with then_step("severity が場所から決めた段階で 1 つ付く"):
        assert _label(result, "severity") == [expected]


@allure.title("結果には host と thread のラベルを 1 つずつ付ける")
def test_host_and_thread_labels(tmp_path: Path) -> None:
    """bats のテストの結果に付く host と thread のラベルのテストです。どちらも値が 1 つだけ付くことを確認します。"""
    with given_step("通る @test がある"):
        test = _write_test(tmp_path / "suite", _case("通る", 'explains "通るテストです。"'))

    with when_step("run.sh で動かし、書かれた結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results")
        [result] = _results(tmp_path / "results").values()

    with then_step("host と thread のラベルが 1 つずつ付く"):
        assert len(_label(result, "host")) == 1
        assert len(_label(result, "thread")) == 1


@allure.title("@test の本体で severity を呼ぶと、その @test だけ書いた段階になる")
def test_severity_overrides_only_that_test(tmp_path: Path) -> None:
    """`severity trivial` を呼ぶ `@test` と呼ばない `@test` を並べたテストです。呼んだ `@test` だけが `trivial` になり、次の `@test` は場所から決まる `normal` に戻ることを確認します。"""
    with given_step("本体で severity を呼ぶ @test と、呼ばない @test がある"):
        test = _write_test(
            tmp_path / "suite",
            _case("書く", 'explains "書くテストです。"', "severity trivial"),
            _case("書かない", 'explains "書かないテストです。"'),
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results")
        results = _results(tmp_path / "results")

    with then_step("呼んだ @test だけ、書いた段階の severity になる"):
        assert _label(results["書く"], "severity") == ["trivial"]
        assert _label(results["書かない"], "severity") == ["normal"]


@allure.title("severity に 5 つの段階のほかの値を渡すと、その @test を失敗にする")
def test_severity_rejects_unknown_level(tmp_path: Path) -> None:
    """`severity` に Allure の段階に無い値を渡した `@test` のテストです。`severity` が理由を出して失敗し、その `@test` が failed になることを確認します。"""
    with given_step("severity に 5 つの段階のほかの値を渡す @test がある"):
        test = _write_test(
            tmp_path / "suite",
            _case("誤った段階", 'explains "誤った段階のテストです。"', "severity high"),
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results")
        [result] = _results(tmp_path / "results").values()

    with then_step("その @test が失敗し、理由が trace に入る"):
        assert result["status"] == "failed"
        assert "渡された値: high" in result["statusDetails"]["trace"]


@allure.title("説明の無い passed の @test があると、ファイルと題を並べてテストスイートを止める")
def test_missing_description_fails_the_run(tmp_path: Path) -> None:
    """`explains` を呼ばない `@test` を持つファイルを、結果のディレクトリを指定して実行するテストです。passed の `@test` だけを説明の抜けとして表示し、bats が通っても終了コード 1 で終わることを確認します。"""
    with given_step("説明の無い、通る @test がある"):
        test = _write_test(
            tmp_path / "suite",
            _case("説明が無い", "true"),
            _case("説明が無く失敗する", "false"),
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        done = _run(tmp_path, test, results=tmp_path / "results")
        results = _results(tmp_path / "results")

    with then_step("終了コードが失敗になり、説明の抜けがファイルと題の一覧で出る"):
        assert done.returncode == 1
        missing = done.stderr.split("MISSING:")[1].split("FAILED:")[0]
        assert " passed の @test が 1 件あります:\n  suite/sample.bats: 説明が無い\n" in missing
        assert "説明が無く失敗する" not in missing
        assert "description" not in results["説明が無い"]


@allure.title("setup_file で失敗したファイルは、broken の結果にする")
def test_setup_file_failure_is_broken(tmp_path: Path) -> None:
    """`setup_file` が失敗する bats のファイルのテストです。bats が出すファイルの単位の失敗が、状態 broken の結果として書かれ、終了コード 1 で終わることを確認します。"""
    with given_step("setup_file で失敗するファイルがある"):
        test = _write_test(
            tmp_path / "suite",
            _case("届かない", 'explains "届かないテストです。"'),
            prelude="setup_file() {\n    false\n}\n\n",
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        done = _run(tmp_path, test, results=tmp_path / "results")
        results = _results(tmp_path / "results")

    with then_step("結果の状態が broken になる"):
        assert done.returncode == 1
        assert [r["status"] for r in results.values()] == ["broken"]
        assert "MISSING" not in done.stderr


@allure.title("bats がファイルを読み込めないと、題「読み込む」の broken の結果を書く")
def test_load_failure_is_broken(tmp_path: Path) -> None:
    """同じ題の `@test` が重なり、bats がファイルを読み込む段階で止まる場合のテストです。題「読み込む」の broken の結果が、終了コードを含む理由と stderr の末尾を添えて書かれることを確認します。"""
    with given_step("bats で読み込めないファイルがある"):
        test = _write_test(
            tmp_path / "suite",
            _case("同じ題", 'explains "1 つ目です。"'),
            _case("同じ題", 'explains "2 つ目です。"'),
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        done = _run(tmp_path, test, results=tmp_path / "results")
        results = _results(tmp_path / "results")

    with then_step("題「読み込む」の broken の結果が、理由と trace つきで書かれる"):
        assert done.returncode == 1
        assert list(results) == ["読み込む"]
        result = results["読み込む"]
        assert result["status"] == "broken"
        assert result["statusDetails"]["message"].startswith(
            "bats がテストを読み込めず、終了コード "
        )
        assert "同じ題" in result["statusDetails"]["trace"]
        assert _label(result, "parentSuite") == ["suite/sample.bats"]


@allure.title("読み込めなかった結果にも、テストのファイルの project のテストレベルのラベルを付ける")
def test_load_failure_has_layer(tmp_path: Path) -> None:
    """同じ題の `@test` が重なり、bats がファイルを読み込む段階で止まる場合の、テストレベルのラベルのテストです。題「読み込む」の broken の結果にも、テストのファイルの属する project の `test-levels.txt` で引いた `layer` が付くことを確認します。"""
    with given_step("テストレベルの表を持つ project の下に、読み込めない bats のファイルがある"):
        _project(tmp_path / "plugins/p", "component-integration tests/\n")
        test = _write_test(
            tmp_path / "plugins/p/tests",
            _case("同じ題", 'explains "1 つ目です。"'),
            _case("同じ題", 'explains "2 つ目です。"'),
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results")
        results = _results(tmp_path / "results")

    with then_step("読み込めなかった結果に、題と layer のラベルが付く"):
        assert {name: _label(r, "layer") for name, r in results.items()} == {
            "読み込む": ["component-integration"]
        }


@allure.title(
    "題と理由に引用符・バックスラッシュ・制御文字・日本語を含めても、JSON の文字列として正しく書く"
)
def test_json_escapes_quotes_backslashes_and_control_characters(tmp_path: Path) -> None:
    """題と理由に特殊な文字を含めた場合のテストです。題の引用符・バックスラッシュ・日本語と、理由の引用符・バックスラッシュ・タブ・制御文字・日本語が、JSON にエスケープされて書かれ、読み戻すと元の文字列と一致することを確認します。"""
    with given_step("題と理由に引用符・バックスラッシュ・制御文字・日本語を含む @test がある"):
        test = _write_test(
            tmp_path / "suite",
            _case(
                '題 \\"引用\\" \\\\ 日本語',
                'explains "特殊な文字のテストです。"',
                'skip "$(printf \'"引用" \\\\ 1行目\\tタブ\\001 日本語\')"',
            ),
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results")
        [result] = _results(tmp_path / "results").values()

    with then_step("題と理由が元の文字のまま読める"):
        assert result["name"] == '題 "引用" \\ 日本語'
        assert result["statusDetails"]["message"] == '"引用" \\ 1行目\tタブ\x01 日本語'


@allure.title("時間の上限で打ち切られた @test は、秒数を理由にした broken の結果にする")
def test_timeout_is_broken(tmp_path: Path) -> None:
    """`BATS_TEST_TIMEOUT` を超えて打ち切られた `@test` のテストです。結果の状態が broken になり、理由に上限の秒数が入ることを確認します。"""
    with given_step("時間の上限を超える @test がある"):
        test = _write_test(
            tmp_path / "suite", _case("長い", 'explains "長いテストです。"', "sleep 5")
        )

    with when_step("時間の上限を 1 秒にして run.sh を動かし、結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results", env={"BATS_TEST_TIMEOUT": "1"})
        [result] = _results(tmp_path / "results").values()

    with then_step("状態が broken になり、秒数が理由に入る"):
        assert result["status"] == "broken"
        assert result["statusDetails"]["message"] == "1 秒で打ち切られた"


@allure.title("結果のディレクトリを渡さないと、結果を書かず、説明の抜けでも止めない")
def test_outside_lane_writes_nothing(tmp_path: Path) -> None:
    """`PECOT_REPORT_RESULTS` を渡さずに `run.sh` を実行した場合のテストです。`explains` の無い `@test` があっても終了コード 0 で終わり、結果のファイルを書かないことを確認します。"""
    with given_step("説明の無い @test がある"):
        test = _write_test(
            tmp_path / "suite",
            _case("説明つき", 'explains "説明つきのテストです。"'),
            _case("説明なし", "true"),
        )

    with when_step("結果のディレクトリを渡さずに run.sh を動かす"):
        done = _run(tmp_path, test, results=None)

    with then_step("終了コードが成功になり、結果は書かれない"):
        assert done.returncode == 0, done.stdout + done.stderr
        assert "ok 1 説明つき" in done.stdout
        assert not (tmp_path / "results").exists()


@allure.title("同じファイルの @test を、並べて同時に動かす")
def test_runs_tests_in_parallel(tmp_path: Path) -> None:
    """互いに相手の目印のファイルを待つ 2 つの `@test` を、`run.sh` で実行するテストです。2 つが同時に動くことで両方とも passed になり、終了コード 0 で終わることを確認します。"""
    with given_step("互いを待ち合わせる @test が複数ある"):
        waits = [
            ('touch "$BATS_FILE_TMPDIR/' + mine + '"', *_wait_for(other))
            for mine, other in (("a", "b"), ("b", "a"))
        ]
        test = _write_test(
            tmp_path / "suite",
            _case("目印 a", 'explains "a を置いて b を待つテストです。"', *waits[0]),
            _case("目印 b", 'explains "b を置いて a を待つテストです。"', *waits[1]),
        )

    with when_step("run.sh を動かす"):
        done = _run(tmp_path, test, results=tmp_path / "results")

    with then_step("終了コードが成功になり、すべて passed になる"):
        assert done.returncode == 0, done.stdout + done.stderr
        statuses = {name: r["status"] for name, r in _results(tmp_path / "results").items()}
        assert statuses == {"目印 a": "passed", "目印 b": "passed"}


def _wait_for(name: str) -> tuple[str, ...]:
    """相手の目印のファイルを、5 秒まで待つコマンド。"""
    path = '"$BATS_FILE_TMPDIR/' + name + '"'
    return (
        "for _ in $(seq 50); do",
        "    [ -e " + path + " ] && break",
        "    sleep 0.1",
        "done",
        "[ -e " + path + " ]",
    )


@allure.title("テストと被テストのスクリプトには、結果のディレクトリを渡さない")
def test_results_dir_is_not_passed_to_tests(tmp_path: Path) -> None:
    """結果のディレクトリを指定して `run.sh` を実行し、`@test` の中で環境変数を読むテストです。`@test` の中では `PECOT_REPORT_RESULTS` が空で、被テストのスクリプトに渡らないことを確認します。"""
    with given_step("結果のディレクトリの環境変数を調べる @test がある"):
        test = _write_test(
            tmp_path / "suite",
            _case(
                "渡らない",
                'explains "環境変数を読むテストです。"',
                '[ -z "${PECOT_REPORT_RESULTS:-}" ]',
            ),
        )

    with when_step("run.sh を動かす"):
        done = _run(tmp_path, test, results=tmp_path / "results")

    with then_step("終了コードが成功になり、@test は通る"):
        assert done.returncode == 0, done.stdout + done.stderr
        assert _results(tmp_path / "results")["渡らない"]["status"] == "passed"


@allure.title("explains に {param_id} の値を渡すと、その @test を失敗にする")
@pytest.mark.parametrize(
    "argument",
    [
        pytest.param('""', id="空"),
        pytest.param("\"$(printf 'a\\nb')\"", id="改行を含む"),
        pytest.param('"a" "b"', id="2 つ"),
    ],
)
def test_explains_rejects_bad_value(tmp_path: Path, argument: str) -> None:
    """`explains` に空の値・改行を含む値・2 つの値を渡した `@test` のテストです。`explains` が理由を出して失敗し、その `@test` が failed になることを確認します。"""
    with given_step("explains に不正な値を渡す @test がある"):
        test = _write_test(tmp_path / "suite", _case("不正な説明", f"explains {argument}"))

    with when_step("run.sh で動かし、書かれた結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results")
        [result] = _results(tmp_path / "results").values()

    with then_step("その @test が失敗し、理由が trace に入る"):
        assert result["status"] == "failed"
        assert "空でなく改行の無い説明を 1 つ渡してください" in result["statusDetails"]["trace"]


_SCENARIO = (
    'given_step "前提 1"',
    'given_step "前提 2"',
    'when_step "操作"',
    'then_step "結果"',
)


@allure.title(
    "given_step・when_step・then_step を呼ぶと、目印の付いた名前の step を呼んだ順に並べる"
)
def test_steps_in_order(tmp_path: Path) -> None:
    """`given_step`・`when_step`・`then_step` を順に呼ぶ passed の `@test` のテストです。結果の `steps` に、`Given:` などの目印を付けた名前の step が呼んだ順に並び、どれも passed で終わった形であることを確認します。"""
    with given_step("given_step・when_step・then_step を呼ぶ @test がある"):
        test = _write_test(
            tmp_path / "suite", _case("場面", 'explains "場面のテストです。"', *_SCENARIO)
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        done = _run(tmp_path, test, results=tmp_path / "results")
        [result] = _results(tmp_path / "results").values()

    with then_step("目印の付いた名前の step が、呼んだ順に並ぶ"):
        assert done.returncode == 0, done.stdout + done.stderr
        got = [(s["name"], s["status"], s["stage"], s["steps"]) for s in result["steps"]]
        assert got == [
            ("Given: 前提 1", "passed", "finished", []),
            ("Given: 前提 2", "passed", "finished", []),
            ("When: 操作", "passed", "finished", []),
            ("Then: 結果", "passed", "finished", []),
        ]


@allure.title("各 step は次の step の開始で終わり、最後の step はテストの終わりで終わる")
def test_step_times(tmp_path: Path) -> None:
    """step の間に待ち時間を置いた `@test` のテストです。各 step の終了の時刻が次の step の開始の時刻に等しく、最後の step がテストの終了の時刻で終わり、テストの開始が最初の step より後にならないことを確認します。"""
    with given_step("step の間に時間を置く @test がある"):
        test = _write_test(
            tmp_path / "suite",
            _case(
                "時刻",
                'explains "step の時刻のテストです。"',
                'given_step "前提"',
                "sleep 0.05",
                'when_step "操作"',
                "sleep 0.05",
                'then_step "結果"',
            ),
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results")
        [result] = _results(tmp_path / "results").values()

    with then_step("step の時刻が次の step の開始で終わり、最後の step はテストの終わりで終わる"):
        steps = result["steps"]
        assert [s["stop"] for s in steps[:-1]] == [s["start"] for s in steps[1:]]
        assert steps[-1]["stop"] == result["stop"]
        assert result["start"] <= steps[0]["start"]
        assert all(s["start"] < s["stop"] for s in steps[:-1])
        assert all(isinstance(s["start"], int) and s["start"] > 1_000_000_000_000 for s in steps)


@allure.title(
    "Then の step で失敗した @test は、最後の step を failed にして失敗の理由を付け、前の step を passed にする"
)
def test_failed_test_fails_last_step(tmp_path: Path) -> None:
    """`then_step` の後の `assert_equal` で失敗する `@test` のテストです。テストが failed になり、最後の Then の step が failed、前の Given と When の step が passed になることを確認します。失敗の理由と trace は、テストと同じものを最後の step にも付けます。"""
    with given_step("Then の step で失敗する @test がある"):
        test = _write_test(
            tmp_path / "suite",
            _case(
                "失敗", 'explains "失敗する場面のテストです。"', *_SCENARIO, 'assert_equal "a" "b"'
            ),
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results")
        [result] = _results(tmp_path / "results").values()

    with then_step("最後の step が failed で失敗の理由を持ち、前の step は passed になる"):
        assert result["status"] == "failed"
        assert [(s["name"], s["status"]) for s in result["steps"]] == [
            ("Given: 前提 1", "passed"),
            ("Given: 前提 2", "passed"),
            ("When: 操作", "passed"),
            ("Then: 結果", "failed"),
        ]
        details = result["statusDetails"]
        assert result["steps"][-1]["statusDetails"] == {
            "message": details["message"],
            "trace": details["trace"],
        }
        assert result["steps"][0]["statusDetails"] == {}


@allure.title("時間の上限で打ち切られた @test は、最後の step を broken にする")
def test_timeout_breaks_last_step(tmp_path: Path) -> None:
    """When の step の中で `BATS_TEST_TIMEOUT` を超えて打ち切られた `@test` のテストです。テストが broken になり、最後の When の step が broken、前の Given の step が passed になることを確認します。"""
    with given_step("時間の上限を超える step つきの @test がある"):
        test = _write_test(
            tmp_path / "suite",
            _case(
                "長い",
                'explains "打ち切られる場面のテストです。"',
                'given_step "前提"',
                'when_step "操作"',
                "sleep 5",
            ),
        )

    with when_step("時間の上限を 1 秒にして run.sh を動かし、結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results", env={"BATS_TEST_TIMEOUT": "1"})
        [result] = _results(tmp_path / "results").values()

    with then_step("最後の step が broken になる"):
        assert result["status"] == "broken"
        assert [(s["name"], s["status"]) for s in result["steps"]] == [
            ("Given: 前提", "passed"),
            ("When: 操作", "broken"),
        ]


@allure.title("step を呼ばない @test の結果には steps を書かない")
def test_no_steps_without_helpers(tmp_path: Path) -> None:
    """step の補助を呼ばない `@test` と呼ぶ `@test` を、同じファイルで並べて実行するテストです。補助を呼ばない `@test` の結果に `steps` の項目が無く、ほかの `@test` の step が混ざらないことを確認します。"""
    with given_step("step を呼ばない @test がある"):
        test = _write_test(
            tmp_path / "suite",
            _case("無い", 'explains "step の無いテストです。"'),
            _case("有る", 'explains "step の有るテストです。"', *_SCENARIO),
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results")
        results = _results(tmp_path / "results")

    with then_step("結果に steps は書かれない"):
        assert "steps" not in results["無い"]
        assert len(results["有る"]["steps"]) == 4


@allure.title("結果のディレクトリを渡さないと、step の補助は何も書かずに通る")
def test_steps_outside_lane_write_nothing(tmp_path: Path) -> None:
    """`PECOT_REPORT_RESULTS` を渡さずに、step の補助を呼ぶ `@test` を `run.sh` で実行するテストです。`@test` が通り、bats の出力に step の行が表示されず、結果のファイルを書かないことを確認します。"""
    with given_step("step を呼ぶ @test がある"):
        test = _write_test(
            tmp_path / "suite",
            _case("外", 'explains "テストスイートの外のテストです。"', *_SCENARIO),
        )

    with when_step("結果のディレクトリを渡さずに run.sh を動かす"):
        done = _run(tmp_path, test, results=None)

    with then_step("step の補助は通り、結果は書かれない"):
        assert done.returncode == 0, done.stdout + done.stderr
        assert "ok 1 外" in done.stdout
        assert "pecot-step" not in done.stdout + done.stderr
        assert not (tmp_path / "results").exists()


@allure.title("given_step に {param_id} の値を渡すと、その @test を失敗にする")
@pytest.mark.parametrize(
    "argument",
    [
        pytest.param("", id="無い"),
        pytest.param('""', id="空"),
        pytest.param("\"$(printf 'a\\nb')\"", id="改行を含む"),
        pytest.param('"a" "b"', id="2 つ"),
    ],
)
def test_given_step_rejects_bad_value(tmp_path: Path, argument: str) -> None:
    """`given_step` に値を渡さない場合・空の値・改行を含む値・2 つの値を渡した `@test` のテストです。`given_step` が理由を出して失敗し、その `@test` が failed になることを確認します。"""
    with given_step("given_step に不正な値を渡す @test がある"):
        test = _write_test(
            tmp_path / "suite",
            _case("不正な名前", 'explains "不正な名前のテストです。"', f"given_step {argument}"),
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results")
        [result] = _results(tmp_path / "results").values()

    with then_step("その @test が失敗し、理由が trace に入る"):
        assert result["status"] == "failed"
        assert "given_step: pass one non-empty single-line name" in result["statusDetails"]["trace"]


def _attachments(directory: Path, result: dict[str, Any]) -> list[tuple[str, str, str]]:
    """結果の attachments を、名前・型・添付のファイルの中身の組にする。"""
    with allure.step("結果の添付と、添付のファイルの中身を読む"):
        return [
            (item["name"], item["type"], read_output(directory / item["source"]))
            for item in result.get("attachments", [])
        ]


_MINIMUM = "bats_require_minimum_version 1.5.0\n\n"


@allure.title(
    "run_attached で動かすと、コマンドと終了コードを名前にした stdout と stderr を添付し、run と同じ値を残す"
)
def test_run_attached_attaches_output(tmp_path: Path) -> None:
    """`run_attached` でコマンドを動かす `@test` のテストです。vitest の `attachOutput` と同じ名前・型で空でない stdout・stderr が添付され、`$status`・`$output` が `run` の値に一致することを確認します。"""
    with given_step("run_attached を呼ぶ @test がある"):
        test = _write_test(
            tmp_path / "suite",
            _case(
                "添付する",
                'explains "出力を添付するテストです。"',
                "run_attached bash -c 'echo out; echo err >&2; exit 3'",
                'assert_equal "$status" 3',
                "assert_output \"$(printf 'out\\nerr')\"",
                "run_attached --separate-stderr bash -c 'echo out; echo err >&2'",
                'assert_equal "$stderr" err',
                "run_attached true",
            ),
            prelude=_MINIMUM,
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        done = _run(tmp_path, test, results=tmp_path / "results")
        [result] = _results(tmp_path / "results").values()
        attached = _attachments(tmp_path / "results", result)

    with then_step("状態が passed になり、stdout と stderr の添付が名前・型・中身つきで残る"):
        assert done.returncode == 0, done.stdout + done.stderr
        merged = "bash -c echo out; echo err >&2; exit 3（終了コード 3）"
        separate = "bash -c echo out; echo err >&2（終了コード 0）"
        assert attached == [
            (f"{merged} stdout", "text/plain", "out\nerr"),
            (f"{separate} stdout", "text/plain", "out"),
            (f"{separate} stderr", "text/plain", "err"),
            ("true（終了コード 0） stdout", "text/plain", ""),
        ]


@allure.title("判定か run の終了コードで落ちた @test にも、run_attached の出力を添付する")
def test_failed_test_has_attachments(tmp_path: Path) -> None:
    """`run_attached` の後の判定で落ちる `@test` と、`run_attached -1` が終了コードの違いで落ちる `@test` のテストです。どちらも failed になり、動かしたコマンドの出力が添付されることを確認します。"""
    with given_step("判定か run の終了コードで落ちる @test がある"):
        test = _write_test(
            tmp_path / "suite",
            _case(
                "判定で落ちる",
                'explains "判定で落ちるテストです。"',
                "run_attached echo hi",
                "assert_output bye",
            ),
            _case(
                "終了コードで落ちる",
                'explains "終了コードで落ちるテストです。"',
                "run_attached -1 echo hi",
            ),
            prelude=_MINIMUM,
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results")
        results = _results(tmp_path / "results")

    with then_step("落ちた @test にも、run_attached の出力の添付が残る"):
        for name in ("判定で落ちる", "終了コードで落ちる"):
            assert results[name]["status"] == "failed"
            assert _attachments(tmp_path / "results", results[name]) == [
                ("echo hi（終了コード 0） stdout", "text/plain", "hi")
            ]


@allure.title(
    "read_output で読むと、中身を出してファイル名で添付し、同じファイルは 1 回だけ添付する"
)
def test_read_output_attaches_file_once(tmp_path: Path) -> None:
    """`run read_output` で判定に使うファイルを読む `@test` のテストです。`.md` と `.json` はその型で、ほかの拡張子は `text/plain` で添付され、同じファイルを 2 回読んでも添付が 1 つであることを確認します。"""
    with given_step("read_output で同じファイルを読む @test がある"):
        test = _write_test(
            tmp_path / "suite",
            _case(
                "読む",
                'explains "ファイルを読むテストです。"',
                "printf '# 見出し\\n' > \"$BATS_TEST_TMPDIR/a.md\"",
                "printf '{}' > \"$BATS_TEST_TMPDIR/b.json\"",
                "printf 'log' > \"$BATS_TEST_TMPDIR/c.log\"",
                'run read_output "$BATS_TEST_TMPDIR/a.md"',
                'assert_output "# 見出し"',
                'run read_output "$BATS_TEST_TMPDIR/a.md"',
                'assert_equal "$(read_output "$BATS_TEST_TMPDIR/b.json")" "{}"',
                'run read_output "$BATS_TEST_TMPDIR/c.log"',
            ),
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        done = _run(tmp_path, test, results=tmp_path / "results")
        [result] = _results(tmp_path / "results").values()

    with then_step("中身が出力され、ファイルは 1 回だけ添付される"):
        assert done.returncode == 0, done.stdout + done.stderr
        assert _attachments(tmp_path / "results", result) == [
            ("a.md", "text/markdown", "# 見出し\n"),
            ("b.json", "application/json", "{}"),
            ("c.log", "text/plain", "log"),
        ]


@allure.title("read_output に読めないファイルを渡すと、その @test を失敗にする")
def test_read_output_rejects_missing_file(tmp_path: Path) -> None:
    """存在しないファイルを `read_output` に渡す `@test` のテストです。`read_output` が理由を出して失敗し、その `@test` が添付の無い failed になることを確認します。"""
    with given_step("read_output で読めないファイルを渡す @test がある"):
        test = _write_test(
            tmp_path / "suite",
            _case(
                "読めない",
                'explains "読めないファイルのテストです。"',
                'read_output "$BATS_TEST_TMPDIR/no-such.md"',
            ),
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results")
        [result] = _results(tmp_path / "results").values()

    with then_step("その @test が失敗し、理由と添付が残る"):
        assert result["status"] == "failed"
        assert "read_output: ファイルを読めません:" in result["statusDetails"]["trace"]
        assert "attachments" not in result


@allure.title(
    "attach_file は拡張子から型を決めて添付し、型の決まっていない拡張子ではその @test を失敗にする"
)
def test_attach_file_uses_content_type_table(tmp_path: Path) -> None:
    """`attach_file` で判定に使うファイルを添付する `@test` のテストです。`.png` が `image/png` で添付され、表に無い `.log` を渡した `@test` は理由を出して failed になることを確認します。"""
    with given_step("拡張子の違うファイルを attach_file で添付する @test がある"):
        test = _write_test(
            tmp_path / "suite",
            _case(
                "型がある",
                'explains "型のあるファイルのテストです。"',
                "printf 'png' > \"$BATS_TEST_TMPDIR/x.png\"",
                'attach_file "$BATS_TEST_TMPDIR/x.png"',
                'attach_file "$BATS_TEST_TMPDIR/no-such.png"',
            ),
            _case(
                "型が無い",
                'explains "型の無いファイルのテストです。"',
                'attach_file "$BATS_TEST_TMPDIR/x.log"',
            ),
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        _run(tmp_path, test, results=tmp_path / "results")
        results = _results(tmp_path / "results")

    with then_step("拡張子から決めた型で添付され、型の決まらない拡張子は失敗する"):
        assert results["型がある"]["status"] == "passed"
        assert _attachments(tmp_path / "results", results["型がある"]) == [
            ("x.png", "image/png", "png")
        ]
        assert results["型が無い"]["status"] == "failed"
        assert (
            "添付の型が決まっていない拡張子: .log" in results["型が無い"]["statusDetails"]["trace"]
        )


@allure.title("setup_file で run_attached を呼んでも、添付のファイルも結果の添付も作らない")
def test_setup_file_does_not_attach(tmp_path: Path) -> None:
    """`setup_file` の中で `run_attached` を呼ぶファイルのテストです。`@test` の結果に `attachments` が無く、結果のディレクトリに添付のファイルが書かれないことを確認します。"""
    with given_step("setup_file で run_attached を呼ぶファイルがある"):
        test = _write_test(
            tmp_path / "suite",
            _case("通る", 'explains "通るテストです。"'),
            prelude="setup_file() {\n    bats_load_library pecot-bats\n    run_attached echo hi\n}\n\n",
        )

    with when_step("run.sh で動かし、書かれた結果を読む"):
        done = _run(tmp_path, test, results=tmp_path / "results")
        [result] = _results(tmp_path / "results").values()

    with then_step("状態が passed になり、添付は作られない"):
        assert done.returncode == 0, done.stdout + done.stderr
        assert "attachments" not in result
        assert list((tmp_path / "results").glob("*-attachment*")) == []


@allure.title(
    "結果のディレクトリを渡さないと、外から添付の置き場所を渡しても添付のファイルを書かない"
)
def test_outside_lane_writes_no_attachments(tmp_path: Path) -> None:
    """`PECOT_REPORT_RESULTS` を渡さず、`PECOT_BATS_ATTACHMENTS` だけを渡して `run.sh` を実行するテストです。`run_attached` が `run` と同じ値を残して通り、渡した置き場所に何も書かれないことを確認します。"""
    with given_step("run_attached を呼ぶ @test と、空の添付の置き場所がある"):
        leak = tmp_path / "leak"
        leak.mkdir()
        test = _write_test(
            tmp_path / "suite",
            _case(
                "書かない",
                'explains "添付を書かないテストです。"',
                "run_attached bash -c 'echo out; exit 2'",
                'assert_equal "$status" 2',
                "assert_output out",
                "printf 'x' > \"$BATS_TEST_TMPDIR/a.md\"",
                'run read_output "$BATS_TEST_TMPDIR/a.md"',
                "assert_output x",
                'attach_file "$BATS_TEST_TMPDIR/a.log"',
            ),
        )

    with when_step("結果のディレクトリを渡さず、添付の置き場所だけを渡して run.sh を動かす"):
        done = _run(tmp_path, test, results=None, env={"PECOT_BATS_ATTACHMENTS": str(leak)})

    with then_step("終了コードが成功になり、置き場所は空のままになる"):
        assert done.returncode == 0, done.stdout + done.stderr
        assert list(leak.iterdir()) == []


@allure.title(
    "実際の Allure で結果を読み込むと、説明・状態・期待結果と実際の結果・添付がレポートに含まれる"
)
@pytest.mark.skipif(shutil.which("pnpm") is None, reason="pnpm が要る")
def test_real_allure_reads_the_results(tmp_path: Path) -> None:
    """bats のテストの結果を、実際の Allure 3 で `allure generate` して読み込んだ場合のテストです。2 つの `@test` の状態・説明・期待結果と実際の結果・ラベルと、`run_attached` の添付がレポートに含まれることを確認します。"""
    with given_step("run.sh が書いた Allure の結果がある"):
        test = _write_test(
            tmp_path / "suite",
            _case("通る", 'explains "通るテストです。"', "run_attached echo hi"),
            _case("等しくない", 'explains "失敗するテストです。"', 'assert_equal "a" "b"'),
        )
        _run(tmp_path, test, results=tmp_path / "results")
        report = tmp_path / "report"
    with when_step("実際の Allure でレポートを作る"):
        done = run_attached(
            [
                "pnpm",
                "exec",
                "allure",
                "generate",
                "--output",
                str(report),
                str(tmp_path / "results"),
            ],
            cwd=_REPO,
            capture_output=True,
            text=True,
        )
    with when_step("レポートが読んだテストの結果を集める"):
        assert done.returncode == 0, done.stdout + done.stderr
        read = [
            json.loads(read_output(path)) for path in (report / "data/test-results").glob("*.json")
        ]
        by_name = {r["name"]: r for r in read}

    with then_step("状態・説明・期待と実際・ラベルがレポートに含まれる"):
        assert sorted(by_name) == ["等しくない", "通る"]
        assert by_name["通る"]["status"] == "passed"
        assert by_name["通る"]["descriptionHtml"].strip() == "<p>通るテストです。</p>"
        error = by_name["等しくない"]["error"]
        assert (error["message"], error["expected"], error["actual"]) == (
            "values do not equal",
            "b",
            "a",
        )
        labels = {label["name"]: label["value"] for label in by_name["通る"]["labels"]}
        assert (labels["framework"], labels["parentSuite"]) == ("bats", "suite/sample.bats")

    with then_step("添付の名前・型と、レポートに写した中身が含まれる"):
        [step] = by_name["通る"]["steps"]
        link = step["link"]
        assert (step["type"], link["name"], link["contentType"]) == (
            "attachment",
            "echo hi（終了コード 0） stdout",
            "text/plain",
        )
        assert read_output(report / "data/attachments" / f"{link['id']}{link['ext']}") == "hi"


@allure.title(
    "実際の Allure で結果を読み込むと、Given・When・Then の step と状態がレポートに含まれる"
)
@pytest.mark.skipif(shutil.which("pnpm") is None, reason="pnpm が要る")
def test_real_allure_reads_the_steps(tmp_path: Path) -> None:
    """step の補助を呼ぶ `@test` の結果を、実際の Allure 3 で `allure generate` して読み込んだ場合のテストです。失敗した `@test` の step の名前と状態が、呼んだ順にレポートに含まれることを確認します。"""
    with given_step("run.sh が書いた、step を持つ Allure の結果がある"):
        test = _write_test(
            tmp_path / "suite",
            _case(
                "失敗", 'explains "失敗する場面のテストです。"', *_SCENARIO, 'assert_equal "a" "b"'
            ),
        )
        _run(tmp_path, test, results=tmp_path / "results")
        report = tmp_path / "report"
    with when_step("実際の Allure でレポートを作る"):
        done = run_attached(
            [
                "pnpm",
                "exec",
                "allure",
                "generate",
                "--output",
                str(report),
                str(tmp_path / "results"),
            ],
            cwd=_REPO,
            capture_output=True,
            text=True,
        )
    with when_step("レポートが読んだテストの結果を集める"):
        assert done.returncode == 0, done.stdout + done.stderr
        [read] = [
            json.loads(read_output(path)) for path in (report / "data/test-results").glob("*.json")
        ]

    with then_step("step の種類・名前・状態がレポートに含まれる"):
        assert [(s["type"], s["name"], s["status"]) for s in read["steps"]] == [
            ("step", "Given: 前提 1", "passed"),
            ("step", "Given: 前提 2", "passed"),
            ("step", "When: 操作", "passed"),
            ("step", "Then: 結果", "failed"),
        ]


@allure.title("テストレベルを指定すると、そのテストレベルのファイルの @test だけを実行する")
def test_test_level_selects_files(tmp_path: Path) -> None:
    """`PECOT_TEST_LEVEL` を指定して、テストレベルの違う 2 つのファイルを `run.sh` で実行するテストです。指定したテストレベルのファイルの結果だけが書かれ、ほかのテストレベルのファイルは実行されないことを確認します。"""
    with given_step("component のファイルと system のファイルを持つ project がある"):
        project = tmp_path / "plugins/p"
        _project(project, "component tests/unit/\nsystem tests/e2e/\n")
        unit = _write_test(
            project / "tests/unit", _case("部品", 'explains "部品のテストです。"', "run true")
        )
        e2e = _write_test(
            project / "tests/e2e", _case("全体", 'explains "全体のテストです。"', "run true")
        )

    with when_step("テストレベルに system を指定して run.sh で動かし、結果を読む"):
        done = _run(
            tmp_path, unit, e2e, results=tmp_path / "results", env={"PECOT_TEST_LEVEL": "system"}
        )
        results = _results(tmp_path / "results")

    with then_step("system のファイルの @test の結果だけが書かれる"):
        assert done.returncode == 0, done.stdout + done.stderr
        assert list(results) == ["全体"]
        assert _label(results["全体"], "layer") == ["system"]


@allure.title("指定したテストレベルのファイルが無いと、何も実行せずに成功で終わる")
def test_test_level_without_matching_files_runs_nothing(tmp_path: Path) -> None:
    """`PECOT_TEST_LEVEL` に、どのファイルにも当たらないテストレベルを指定して `run.sh` を実行するテストです。終了コード 0 で終わり、結果が 1 件も書かれないことを確認します。"""
    with given_step("component のファイルだけを持つ project がある"):
        project = tmp_path / "plugins/p"
        _project(project, "component tests/\n")
        unit = _write_test(
            project / "tests", _case("部品", 'explains "部品のテストです。"', "run true")
        )

    with when_step("テストレベルに system-integration を指定して run.sh で動かす"):
        done = _run(
            tmp_path,
            unit,
            results=tmp_path / "results",
            env={"PECOT_TEST_LEVEL": "system-integration"},
        )

    with then_step("終了コード 0 で終わり、結果のファイルが無い"):
        assert done.returncode == 0, done.stdout + done.stderr
        assert list((tmp_path / "results").glob("*-result.json")) == []
