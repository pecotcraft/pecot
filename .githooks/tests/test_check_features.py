"""check-features.mjs のテスト。

一時ディレクトリの pecot-workflow の `features/` に .feature を書き、hook を node で動かす。
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import allure
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import run_attached  # noqa: E402
from scenario import given_step, then_step, when_step  # noqa: E402

pytestmark = [allure.feature("GITHOOKS-HOOK-FEATURE_FILE"), pytest.mark.component_integration]

_HOOK = Path(__file__).resolve().parents[1] / "pre-commit" / "check-features.mjs"
_FEATURES = Path("plugins/pecot-workflow/features")
_SEE = '(see "書き方" in .claude/rules/test-features.md)'
_DOC = ('      """', "      依頼の文", '      """')
_WHEN = ("    When 利用者が次の依頼を送る", *_DOC)
_CLOUD = "    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる"
_LOCAL = "    Given 利用者が端末を開いている"
_THEN = "    Then 子のセッションが w-help スキルを呼び出す"
# _feature が書く pw-mcp-sample.feature の要件と、1 つ目と 2 つ目のシナリオの識別子
_RULE = ("  @PW-MCP-SAMPLE-001", "  Rule: 手順を案内する")
_ID = "  @PW-MCP-SAMPLE-001-001"
_ID_2 = "  @PW-MCP-SAMPLE-001-002"
_COMPLETE = (
    "@system @eval",
    "Feature: w-help",
    "",
    *_RULE,
    _ID,
    "  Scenario: 着手の方法を尋ねると、w-help が答える",
    _CLOUD,
    "    And 利用者が端末を開いている",
    *_WHEN,
    _THEN,
    "    And 答えにエラーが無い",
)


# check-features は、追加した識別子を main の履歴と比べる
def _create_main(root: Path) -> None:
    git = ["git", "-C", str(root), "-c", "user.name=t", "-c", "user.email=t@example.com"]
    subprocess.run([*git, "init", "-q"], check=True)
    subprocess.run([*git, "commit", "-q", "--allow-empty", "-m", "main"], check=True)
    subprocess.run([*git, "update-ref", "refs/remotes/origin/main", "HEAD"], check=True)


def _feature(tmp_path: Path, lines: tuple[str, ...], name: str = "pw-mcp-sample.feature") -> Path:
    if not (tmp_path / ".git").exists():
        _create_main(tmp_path)
    path = tmp_path / _FEATURES / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path


def _run(tmp_path: Path, *paths: Path) -> subprocess.CompletedProcess[str]:
    command = ["node", str(_HOOK), "--root", str(tmp_path), *map(str, paths)]
    return run_attached(command, capture_output=True, text=True, check=False)


def _scenario(name: str, *tags: str, identifier: str = _ID) -> tuple[str, ...]:
    return (identifier, *tags, f"  Scenario: {name}", _LOCAL, *_WHEN, "    Then 答えが届く")


@allure.title("{param_id}は、止めない")
@pytest.mark.parametrize(
    "lines",
    [
        _COMPLETE,
        (
            "@system @eval",
            "Feature: w-help",
            "  Background:",
            _CLOUD,
            *_RULE,
            _ID,
            "  Scenario: 着手の方法を尋ねる",
            *_WHEN,
            _THEN,
        ),
        (
            "@component-integration",
            "Feature: w-help",
            *_RULE,
            "    Background:",
            _LOCAL,
            _ID,
            "    Scenario: 着手の方法を尋ねる",
            *_WHEN,
            "      Then 答えが届く",
            _ID_2,
            "    Scenario: 作成の方法を尋ねる",
            *_WHEN,
            "      Then 答えが届く",
        ),
        (
            "Feature: w-help",
            *_RULE,
        ),
        (
            "@system",
            "Feature: w-help",
            *_RULE,
            _ID,
            "  Scenario: 依頼の後にコマンドを実行する",
            _LOCAL,
            *_WHEN,
            "    And 利用者が次のコマンドを実行する",
            *_DOC,
            "    But 利用者が次の依頼を送る",
            *_DOC,
            _THEN,
            "    But 答えにエラーが無い",
        ),
        (
            "@component",
            "Feature: w-help",
            *_RULE,
            _ID,
            "  Scenario Outline: <名前> を尋ねる",
            _LOCAL,
            *_WHEN,
            "    Then 子のセッションが <スキル> スキルを呼び出す",
            "    Examples:",
            "      | 名前 | スキル |",
            "      | 着手 | w-help |",
            "      | 作成 | w-help |",
        ),
        (
            "Feature: w-help",
            *_RULE,
            *_scenario("1 つ目", "  @component"),
            *_scenario("2 つ目", "  @component-integration", identifier=_ID_2),
        ),
        (
            "@system",
            "Feature: w-help",
            *_RULE,
            _ID,
            "  Scenario: コマンドの名前を含む文を書く",
            _LOCAL,
            "    When 利用者が次のコマンドを実行する",
            '      """',
            "      echo claude を起動する",
            '      """',
            "    Then 答えが届く",
        ),
        (
            "@system",
            "Feature: w-help",
            *_RULE,
            _ID,
            "  Scenario: プラグインを導入する",
            _LOCAL,
            "    When 利用者が次のコマンドを実行する",
            '      """',
            "      claude plugin marketplace add ./plugins",
            "      claude plugin install pecot-w@pecot",
            '      """',
            "    Then プラグインが一覧に出る",
        ),
        (
            "@system",
            "Feature: w-help",
            "  @eval",
            *_RULE,
            _ID,
            "  Scenario: 子のエージェントを起動する",
            _LOCAL,
            "    When 利用者が次のコマンドを実行する",
            '      """',
            "      cd work && claude -p 依頼",
            '      """',
            "    Then 答えが届く",
        ),
        ("Feature: project_list", "", "  一覧を取得するツールです。"),
        (
            "@system",
            "Feature: 注文",
            *_RULE,
            _ID,
            "  Scenario: 注文を取り消す",
            "    Given 購入者が本を注文している",
            "    When 購入者が注文を取り消す",
            "    And 購入者が注文の一覧を確認する",
            "    Then 本の注文が表示されない",
        ),
        (
            "@system",
            "Feature: 注文",
            *_RULE,
            _ID,
            "  Scenario: 商品を列挙する",
            "    Given 購入者が買い物をしている",
            "    * 買い物かごに卵が入っている",
            "    And 買い物かごに牛乳が入っている",
            "    * 買い物かごにパンが入っている",
            "    When 購入者が買い物かごを確認する",
            "    Then 卵が表示される",
            "    * 牛乳が表示される",
            "    But 水は表示されない",
        ),
        (
            "@system",
            "Feature: 注文",
            "  Background:",
            "    Given 購入者が買い物をしている",
            *_RULE,
            _ID,
            "  Scenario: 商品を列挙する",
            "    * 買い物かごに卵が入っている",
            "    When 購入者が買い物かごを確認する",
            "    Then 卵が表示される",
        ),
        (
            "@system",
            "Feature: ゲーム",
            *_RULE,
            _ID,
            "  Scenario: ゲームを始める",
            "    When 出題者がゲームを始める",
            "    Then 出題者が回答者の参加を待つ",
        ),
        (
            "@system",
            "Feature: ゲーム",
            *_RULE,
            _ID,
            "  Scenario: 1 人だけ生きている",
            "    Given 忍者が 1 人だけ生きている",
            "    Then その忍者が生き続ける",
        ),
    ],
    ids=[
        "Given・When・Then がそろい、And で続けた文書",
        "Given を Background に書いた文書",
        "Rule の中に Scenario が 2 つある文書",
        "Scenario の無い Rule だけの文書",
        "When の後の And・But にも doc string がある文書",
        "Examples が 2 行の Scenario Outline の文書",
        "Scenario ごとにテストレベルのタグを付けた文書",
        "doc string に claude の語だけを含む文書",
        "doc string が claude のエージェントを起動しないサブコマンドだけを打つ文書",
        "@eval の Scenario が子のエージェントを起動する文書",
        "説明文だけの文書",
        "When とその後の And に doc string が無い文書",
        "Given と Then の後に * と And・But を混ぜた文書",
        "Background の Given の後に * で始まる Scenario の文書",
        "Given が無い文書",
        "When が無い文書",
    ],
)
def test_passes_a_feature_in_format(tmp_path: Path, lines: tuple[str, ...]) -> None:
    """書式に合う `.feature` を hook に渡すテストです。終了コード 0 で終わり、何も出力しないことを確認します。渡すのは、Background・Rule・Scenario Outline・`@eval` などを含む形と、Scenario の無い Rule だけの形と、説明文だけの形です。When に doc string が無い形、`*` の step がある形、Given か When が無い形も渡します。"""
    with given_step("書式に合う .feature がある"):
        target = _feature(tmp_path, lines)
    with when_step("hook を動かす"):
        result = _run(tmp_path, target)
    with then_step("終了コード 0 で終わり、標準エラー出力に何も表示しない"):
        assert (result.returncode, result.stderr) == (0, "")


_ONE_LEVEL = "scenario needs exactly 1 test level tag of @component, @component-integration, @system-integration, @system"


@allure.title("{param_id}を、場所と欠けた部分を添えて止める")
@pytest.mark.parametrize(
    ("lines", "expected"),
    [
        (("@system", "Feature: w-help"), ["2: found 0 scenarios; write a Scenario"]),
        (
            (
                "@system",
                "Feature: w-help",
                "",
                "  手順を案内するスキルです。",
                "",
                "  Background:",
                _LOCAL,
            ),
            ["2: found 0 scenarios; write a Scenario"],
        ),
        (("# 中身の無い文書",), ["1: no Feature"]),
        (
            (
                "@system",
                "Feature: w-help",
                *_RULE,
                _ID,
                "  Scenario: a",
                "    Given x",
                "  文法に合わない行",
            ),
            ["8: cannot parse:"],
        ),
        (
            ("@system", "Feature: w-help", *_RULE, _ID, "  Scenario: a", _LOCAL, *_WHEN),
            ["6: missing Then step"],
        ),
        (
            ("@system", "Feature: w-help", *_RULE, _ID, "  Scenario: a", _LOCAL),
            ["6: missing Then step"],
        ),
        (
            (
                "@system",
                "Feature: w-help",
                *_RULE,
                _ID,
                "  Scenario: a",
                "    Then 答えが届く",
                *_WHEN,
            ),
            ["6: steps out of order: Then, When; expected Given, When, Then"],
        ),
        (
            (
                "@system",
                "Feature: w-help",
                *_RULE,
                _ID,
                "  Scenario: a",
                _LOCAL,
                "    Then 答えが届く",
                *_WHEN,
            ),
            ["6: steps out of order: Given, Then, When; expected Given, When, Then"],
        ),
        (
            (*_COMPLETE, *_WHEN, "    Then 2 回目の答えが届く"),
            [
                "7: steps out of order: Given, When, Then, When, Then; expected Given, When, Then",
            ],
        ),
        (
            (
                "@system",
                "Feature: w-help",
                "  Background:",
                *_WHEN,
                *_RULE,
                _ID,
                "  Scenario: a",
                _LOCAL,
                "    Then 答えが届く",
            ),
            ["11: steps out of order: When, Given, Then; expected Given, When, Then"],
        ),
        (
            (
                "@system",
                "Feature: w-help",
                *_RULE,
                _ID,
                "  Scenario: a",
                "    * 利用者が端末を開いている",
                *_WHEN,
                "    Then 答えが届く",
            ),
            ["7: step '* 利用者が端末を開いている' has no Given, When or Then kind"],
        ),
        (
            (
                "@system",
                "Feature: w-help",
                *_RULE,
                _ID,
                "  Scenario: a",
                "    And 利用者が端末を開いている",
                _LOCAL,
                *_WHEN,
                "    Then 答えが届く",
            ),
            ["7: step 'And 利用者が端末を開いている' has no Given, When or Then kind"],
        ),
        (
            ("Feature: w-help", *_RULE, *_scenario("a")),
            [f"5: {_ONE_LEVEL}; found none"],
        ),
        (
            ("@component @system", "Feature: w-help", *_RULE, *_scenario("a")),
            [f"6: {_ONE_LEVEL}; found @component, @system"],
        ),
        (
            ("@component @eval", "Feature: w-help", *_RULE, *_scenario("a")),
            ["6: @eval is allowed only with @system"],
        ),
        (
            (
                "@system",
                "Feature: w-help",
                *_RULE,
                *_scenario("a"),
                *_scenario("a", identifier=_ID_2),
            ),
            ["14: scenario name 'a' is already used at line 6"],
        ),
        (
            (
                "@system",
                "Feature: w-help",
                *_RULE,
                _ID,
                "  Scenario Outline: 尋ねる",
                _LOCAL,
                *_WHEN,
                "    Then 子のセッションが <スキル> スキルを呼び出す",
                "    Examples:",
                "      | スキル |",
                "      | w-help |",
                "      | w-ready |",
            ),
            ["16: scenario name '尋ねる' is already used at line 15"],
        ),
        (
            (
                "@system",
                "Feature: w-help",
                *_RULE,
                _ID,
                "  Scenario: a",
                _CLOUD,
                *_WHEN,
                _THEN,
            ),
            [
                "7: step 'Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる' "
                "loads a child agent; tag the scenario @eval"
            ],
        ),
        (
            (
                "@system",
                "Feature: w-help",
                *_RULE,
                _ID,
                "  Scenario: a",
                _LOCAL,
                "    When 利用者が次のコマンドを実行する",
                '      """',
                "      cd work && claude -p 依頼",
                '      """',
                "    Then 答えが届く",
            ),
            [
                "8: When step 'When 利用者が次のコマンドを実行する' "
                "starts a child agent; tag the scenario @eval"
            ],
        ),
        (
            (
                "@system",
                "Feature: w-help",
                *_RULE,
                _ID,
                "  Scenario: a",
                _LOCAL,
                "    When 利用者が次のコマンドを実行する",
                '      """',
                "      copilot -p 依頼",
                '      """',
                "    Then 答えが届く",
            ),
            [
                "8: When step 'When 利用者が次のコマンドを実行する' "
                "starts a child agent; tag the scenario @eval"
            ],
        ),
        (
            (
                "@system",
                "Feature: w-help",
                *_RULE,
                *_scenario("a", identifier="  @PW-MCP-SAMPLE-001-998"),
                "  Scenario: b",
                _LOCAL,
                *_WHEN,
                "    Then 答えが届く",
                "  Scenario Outline: <名前> を尋ねる",
                _LOCAL,
                *_WHEN,
                "    Then 答えが届く",
                "    Examples:",
                "      | 名前 |",
                "      | 着手 |",
                "      | 作成 |",
            ),
            [
                "13: scenario has no id; add @PW-MCP-SAMPLE-001-999",
                "20: scenario has no id; add @PW-MCP-SAMPLE-001-1000",
            ],
        ),
        (
            (
                "@system",
                "Feature: w-help",
                *_RULE,
                *_scenario("a", identifier="  @PW-MCP-SAMPLE-001-7"),
                *_scenario("b", identifier="  @PW-MCP-SAMPLE-001-0007"),
                *_scenario("c", identifier="  @Pw-mcp-sample-001-007"),
            ),
            [
                "5: scenario id must be @PW-MCP-SAMPLE-001-<number>",
                "13: scenario id must be @PW-MCP-SAMPLE-001-<number>",
                "21: scenario id must be @PW-MCP-SAMPLE-001-<number>",
            ],
        ),
        (
            (
                "@system @PW-MCP-SAMPLE-001-002",
                "Feature: w-help",
                *_RULE,
                _ID,
                "  Scenario Outline: <名前> を尋ねる",
                _LOCAL,
                *_WHEN,
                "    Then 答えが届く",
                "    @PW-MCP-SAMPLE-001-003",
                "    Examples:",
                "      | 名前 |",
                "      | 着手 |",
            ),
            [
                "1: scenario id belongs on a Scenario",
                "13: scenario id belongs on a Scenario",
            ],
        ),
    ],
    ids=[
        "Scenario が無い文書",
        "説明文と Background だけの文書",
        "Feature が無い文書",
        "Gherkin として読めない文書",
        "Then が無い文書",
        "Given だけの文書",
        "Then・When の順に並べた文書",
        "Then の後に When がある文書",
        "When・Then の後に When・Then をまた並べた文書",
        "Background の When が Scenario の Given より前に並ぶ文書",
        "* で始まる文書",
        "And で始まる文書",
        "テストレベルのタグが無い文書",
        "テストレベルのタグが 2 つある文書",
        "@system の無い @eval の文書",
        "同じ名前の Scenario が 2 つある文書",
        "Examples の行で名前が重なる Scenario Outline の文書",
        "@eval の無い Scenario が、クラウドのスレッドで読み込む Given を持つ文書",
        "@eval の無い Scenario が、doc string で claude を起動する文書",
        "@eval の無い Scenario が、doc string で copilot を起動する文書",
        "識別子の無い Scenario と Scenario Outline が 1 つずつある文書",
        "番号の桁数か大文字・小文字が誤っている識別子が 3 つある文書",
        "Feature と Examples にシナリオの識別子がある文書",
    ],
)
def test_stops_a_feature_out_of_format(
    tmp_path: Path, lines: tuple[str, ...], expected: list[str]
) -> None:
    """書式に合わない `.feature` を hook に渡すテストです。終了コード 1 で終わり、ファイルと行・問題の内容・`.claude/rules/test-features.md` の節を、問題ごとに 1 行ずつ表示することを確認します。"""
    with given_step("書式に合わない .feature がある"):
        target = _feature(tmp_path, lines)
    with when_step("hook を動かす"):
        result = _run(tmp_path, target)
    with then_step("終了コード 1 で、問題ごとに場所と決まりの節を表示する"):
        assert result.returncode == 1
        errors = result.stderr.splitlines()
        assert len(errors) == len(expected), result.stderr
        for error, found in zip(errors, expected, strict=True):
            assert error.startswith(f"error: {target}:{found}"), error
            assert error.endswith(_SEE), error


def _command_feature(command: str) -> tuple[str, ...]:
    return (
        "@system",
        "Feature: w-help",
        *_RULE,
        _ID,
        "  Scenario: a",
        _LOCAL,
        "    When 利用者が次のコマンドを実行する",
        '      """',
        f"      {command}",
        '      """',
        "    Then 答えが届く",
    )


@allure.title("When の doc string の「{command}」を、子のエージェントの起動と{judged}")
@pytest.mark.parametrize(
    ("command", "judged", "starts"),
    [
        ('pnpm exec claude -p "依頼"', "判定する", True),
        ('npx claude -p "依頼"', "判定する", True),
        ('env FOO=1 claude -p "依頼"', "判定する", True),
        ('timeout 600 claude -p "依頼"', "判定する", True),
        ('out=$(claude -p "依頼")', "判定する", True),
        ("bash -c 'claude -p 依頼'", "判定する", True),
        ('/usr/local/bin/claude -p "依頼"', "判定する", True),
        ("claude-foo run", "判定しない", False),
        ("cat claude.txt", "判定しない", False),
        ("grep claude run.log", "判定しない", False),
    ],
)
def test_detects_a_child_agent_in_a_command(
    tmp_path: Path, command: str, judged: str, starts: bool
) -> None:
    """When の doc string のコマンドから、子のエージェントの起動を見分けるテストです。前置き（pnpm exec・env・timeout など）・コマンド置換・パスを付けた claude を起動と判定し、claude を含む別の語は起動と判定しないことを確認します。"""
    with given_step("@eval の無い Scenario の When に、コマンドが 1 行ある"):
        target = _feature(tmp_path, _command_feature(command))
    with when_step("hook を動かす"):
        result = _run(tmp_path, target)
    with then_step(f"子のエージェントの起動と{judged}"):
        assert ("starts a child agent" in result.stderr) is starts, result.stderr
        assert result.returncode == (1 if starts else 0), result.stderr


@allure.title("複数のファイルを渡すと、書式に合わないファイルだけを表示して止める")
def test_reports_only_the_files_out_of_format(tmp_path: Path) -> None:
    """書式に合う `.feature` と合わない `.feature` を 1 回の hook の実行に渡すテストです。終了コード 1 で終わり、合わないファイルの問題だけを表示することを確認します。"""
    with given_step("書式に合うファイルと、テストレベルのタグを持たないファイルがある"):
        good = _feature(tmp_path, _COMPLETE)
        rule = ("  @PW-MCP-BAD-001", "  Rule: 手順を案内する")
        bad_lines = ("Feature: w-help", *rule, *_scenario("a", identifier="  @PW-MCP-BAD-001-001"))
        bad = _feature(tmp_path, bad_lines, "pw-mcp-bad.feature")
    with when_step("2 つのファイルを hook に渡す"):
        result = _run(tmp_path, good, bad)
    with then_step("終了コード 1 で、テストレベルのタグが無いファイルだけを表示する"):
        assert result.returncode == 1
        assert result.stderr == f"error: {bad}:5: {_ONE_LEVEL}; found none {_SEE}\n"


_RELEASE = "tools/ci/features/ci-workflow-release.feature"
_RULE_ID = "@CI-WORKFLOW-RELEASE-001"
_FORM = f"requirement id must be {_RULE_ID[:-3]}<number>"
_SCENARIO_FORM = f"scenario id must be {_RULE_ID}-<number>"


def _rule(tag: str, scenario_tag: str) -> tuple[str, ...]:
    return (
        "@component",
        "Feature: リリース",
        tag,
        "  Rule: 版を更新する",
        *_scenario("a", identifier=scenario_tag),
    )


@allure.title("開発ツールの .feature に{param_id}と、その行を表示して止める")
@pytest.mark.parametrize(
    ("path", "lines", "line", "problem"),
    [
        pytest.param(
            _RELEASE, _rule(f"{_RULE_ID[:-3]}01", ""), 3, _FORM, id="番号が 2 桁の要件がある"
        ),
        pytest.param(
            _RELEASE, _rule(_RULE_ID.lower(), ""), 3, _FORM, id="小文字の識別子の要件がある"
        ),
        pytest.param(
            _RELEASE, _rule("@req-release-001", ""), 3, _FORM, id="変更前の形の要件がある"
        ),
        pytest.param(
            _RELEASE,
            _rule(_RULE_ID, f"{_RULE_ID}-1"),
            5,
            _SCENARIO_FORM,
            id="番号が 1 桁のシナリオがある",
        ),
        pytest.param(
            _RELEASE,
            _rule(_RULE_ID, "@scenario-release-001"),
            5,
            _SCENARIO_FORM,
            id="変更前の形のシナリオがある",
        ),
        pytest.param(
            _RELEASE,
            _rule(f"{_RULE_ID}-001", ""),
            3,
            "scenario id belongs on a Scenario",
            id="シナリオの識別子を付与した要件がある",
        ),
        pytest.param(
            _RELEASE,
            _rule(_RULE_ID, f"{_RULE_ID}-001 {_RULE_ID}"),
            5,
            "requirement id belongs on a Rule",
            id="要件の識別子を付与したシナリオがある",
        ),
        pytest.param(
            _RELEASE,
            _rule(f"{_RULE_ID} @CI-WORKFLOW-RELEASE-002", ""),
            4,
            "requirement id must be 1 per Rule",
            id="識別子が 2 つの要件がある",
        ),
        pytest.param(
            _RELEASE,
            (*_rule(_RULE_ID, f"{_RULE_ID}-001"), *_scenario("b", identifier=f"{_RULE_ID}-001")),
            6,
            f"scenario id '{_RULE_ID}-001' is also used at line 14",
            id="識別子の重なるシナリオがある",
        ),
        pytest.param(
            "tools/new-tool/features/new.feature",
            _rule("@req-new-001", "@scenario-new-001"),
            1,
            "project 'tools/new-tool' is not in the list of requirement ids; "
            "add it to .githooks/src/requirement-projects.json",
            id="一覧に無い project の .feature がある",
        ),
        pytest.param(
            "libs/new-library/features/new.feature",
            _rule("@PW-MCP-NEW-001", ""),
            1,
            "libs/ must have no .feature; "
            "move it to features/ of the product that uses the library",
            id="一覧に無いライブラリの .feature がある",
        ),
        pytest.param(
            ".claude/skills/features/release.feature",
            _rule("@DEV_SKILLS-SKILL-RELEASE-001", ""),
            1,
            ".feature name must be dev-skills-<scope>-<function>.feature",
            id="名前に project の名前の無い開発スキルの .feature がある",
        ),
    ],
)
def test_stops_a_development_tool_identifier_out_of_format(
    tmp_path: Path, path: str, lines: tuple[str, ...], line: int, problem: str
) -> None:
    """開発ツールの `.feature` の要件とシナリオに、決まりと異なる識別子を付与するテストです。終了コード 1 で終わり、識別子の行と、正しい形か場所を表示することを確認します。"""
    with given_step("開発ツールの .feature に、決まりと異なる識別子がある"):
        target = tmp_path / path
        target.parent.mkdir(parents=True)
        target.write_text("\n".join(lines) + "\n", "utf-8")
        subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    with when_step("hook を動かす"):
        result = _run(tmp_path, target)
    with then_step("終了コード 1 で、行と理由を表示する"):
        assert result.returncode == 1
        assert f"error: {target}:{line}: {problem} {_SEE}" in result.stderr


@allure.title("main を取得していないリポジトリで、開発ツールの .feature に{param_id}")
@pytest.mark.parametrize(
    ("added", "code"),
    [
        pytest.param((), 0, id="追加した識別子が無ければ、正常に終了する"),
        pytest.param(
            _scenario("b", identifier=f"{_RULE_ID}-002"),
            1,
            id="追加した識別子があれば、main を取得するコマンドを表示して止める",
        ),
    ],
)
def test_checks_only_added_identifiers_without_main(
    tmp_path: Path, added: tuple[str, ...], code: int
) -> None:
    """`origin/main` の無いリポジトリで、commit 済みの `.feature` を確認するテストです。追加した識別子があるときだけ、終了コード 1 で終わることを確認します。"""
    with given_step("commit 済みの .feature があり、origin/main が無い"):
        target = tmp_path / _RELEASE
        target.parent.mkdir(parents=True)
        lines = _rule(_RULE_ID, f"{_RULE_ID}-001")
        target.write_text("\n".join(lines) + "\n", "utf-8")
        git = ["git", "-C", str(tmp_path), "-c", "user.name=t", "-c", "user.email=t@example.com"]
        subprocess.run([*git, "init", "-q"], check=True)
        subprocess.run([*git, "add", "."], check=True)
        subprocess.run([*git, "commit", "-q", "-m", "first"], check=True)
        target.write_text("\n".join((*lines, *added)) + "\n", "utf-8")
    with when_step("hook を動かす"):
        result = _run(tmp_path, target)
    with then_step("追加した識別子があるときだけ、終了コード 1 で終わる"):
        assert result.returncode == code, result.stderr
        command = "git fetch origin +refs/heads/main:refs/remotes/origin/main"
        assert (command in result.stderr) == (code == 1)
