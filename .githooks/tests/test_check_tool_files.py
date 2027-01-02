"""check-tool-files.mjs のテスト (#1611)。

一時の git のリポにツールの定義とテストを追跡し、hook を実行する。
"""

from __future__ import annotations

import subprocess
from pathlib import Path

import allure
import pytest
from attach import run_attached
from scenario import given_step, then_step, when_step

pytestmark = [allure.feature("GITHOOKS-HOOK-REPOSITORY_LAYOUT"), pytest.mark.component_integration]

_RULE = ".claude/rules/repo-root-layout.md"
_TOOLS = "plugins/p/cli/src/mcp/tools"
_TEST = "plugins/p/cli/src/mcp/tests/server.test.ts"
_MULTIPLE = "1 つのファイルに定義できるツールは 1 つです"
_COUNT = "ツールの件数は、定義から計算してください"


def _tool(name: str) -> str:
    return f"export const {name} = {{ name: '{name}', config: {{}}, handler: run }}\n"


# ツールの定義が 3 つあるプラグイン
_PLUGIN = {f"{_TOOLS}/{name}.ts": _tool(name) for name in ("a_get", "a_list", "a_put")}


def _track(repo: Path, git, files: dict[str, str]) -> None:
    for rel, content in files.items():
        path = repo / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
    git(repo, "add", "-A")


def _run(script_dir: Path, repo: Path) -> subprocess.CompletedProcess[str]:
    return run_attached(
        [str(script_dir / "check-tool-files.mjs")],
        cwd=repo,
        capture_output=True,
        text=True,
        check=False,
    )


@allure.title("{param_id}の定義が 1 つのファイルに 2 つあると、パスと名前を出力して失敗で終わる")
@pytest.mark.parametrize(
    "source",
    [
        _tool("a_get") + _tool("b_get"),
        "defineTool({ name: 'a_get', input: {}, output: {} })\n"
        "defineTool({ name: 'b_get', input: {}, output: {} })\n",
        "const a = { name: 'a_get', order: 1, create: make }\n"
        "const b = { name: 'b_get', order: 2, create: make }\n",
        "const a = { toolName: 'a_get', service: 's3' }\n"
        "const b = { toolName: 'b_get', service: 's3' }\n",
        "export const a = fileTool('a_get', {})\nexport const b = fileTool('b_get', {})\n",
    ],
    ids=[
        "config と handler があるオブジェクト",
        "input と output があるオブジェクト",
        "order と create があるオブジェクト",
        "toolName があるオブジェクト",
        "名前の末尾が Tool の関数",
    ],
)
def test_multiple_definitions_block(script_dir: Path, git_repo, git, source: str) -> None:
    """ツールの定義の形ごとに、1 つのファイルに 2 つのツールを定義した場合のテストです。終了コード 1 で終わり、ファイルのパスと 2 つのツールの名前を出力することを確認します。"""
    with given_step("1 つのファイルに 2 つのツールを定義したリポがある"):
        repo = git_repo()
        _track(repo, git, {f"{_TOOLS}/a-get.ts": source})
    with when_step("check-tool-files.mjs を実行する"):
        result = _run(script_dir, repo)
    with then_step("終了コード 1 で終わり、パスと 2 つの名前と、決まりの場所を出力する"):
        assert result.returncode == 1, result.stderr
        assert _MULTIPLE in result.stderr
        assert f"  - {_TOOLS}/a-get.ts: a_get, b_get\n" in result.stderr
        assert _RULE in result.stderr


@allure.title("{param_id}は、2 つ以上のツールの定義に数えない")
@pytest.mark.parametrize(
    ("path", "source"),
    [
        (
            f"{_TOOLS}/a-get.ts",
            "const inputs = [{ name: 's3_uri', kind: 'path' }, { name: 'max_items', kind: 'number' }]\n"
            + _tool("a_get"),
        ),
        (
            f"{_TOOLS}/a-get.ts",
            "const entry = { toolName: 'a_get' }\n"
            "export const tool = { name: 'a_get', order: 1, create: make }\n",
        ),
        (
            f"{_TOOLS}/_shared.ts",
            "const a = { name: 'string', input: 1, output: 2 }\n"
            "const b = { name: 'number', input: 1, output: 2 }\n",
        ),
        (_TEST, _tool("fake_one") + _tool("fake_two")),
        ("plugins/p/features/steps/fake.ts", _tool("fake_one") + _tool("fake_two")),
        (f"{_TOOLS}/a-get.test.ts", _tool("fake_one") + _tool("fake_two")),
    ],
    ids=[
        "ツールの入力の定義",
        "同じ名前の 2 つの定義",
        "名前に _ が無いオブジェクト",
        "tests のテストダブル",
        "features のテストダブル",
        "test.ts のテストダブル",
    ],
)
def test_other_objects_pass(script_dir: Path, git_repo, git, path: str, source: str) -> None:
    """ツールの定義に似たオブジェクトと、テストの中のツールの定義を追跡した場合のテストです。1 つのファイルに複数あっても、終了コード 0 で終わることを確認します。"""
    with given_step(
        "ツールの定義に似たオブジェクトか、テストダブルのツールを複数記載したリポがある"
    ):
        repo = git_repo()
        _track(repo, git, {path: source})
    with when_step("check-tool-files.mjs を実行する"):
        result = _run(script_dir, repo)
    with then_step("終了コード 0 で終わり、何も出力しない"):
        assert (result.returncode, result.stdout + result.stderr) == (0, "")


@allure.title("テストに `{line}` があると、行の番号と式を出力して失敗で終わる")
@pytest.mark.parametrize(
    ("path", "line", "shown"),
    [
        (_TEST, "expect(tools).toHaveLength(2)", None),
        (_TEST, "expect(tools.length).toBe(3)", None),
        (_TEST, "expect(result.tools.length).toEqual(3)", None),
        (_TEST, "expect(new Set(toolNames).size).toStrictEqual(3)", None),
        (_TEST, "expect(await listTools()).toHaveLength(3)", None),
        (_TEST, "expect(tools.map(tool => tool.name)).toHaveLength(3)", None),
        (_TEST, "expect(Object.keys(tools)).not.toHaveLength(3)", None),
        (_TEST, "expect(TOOL_CASES.length).toBeGreaterThanOrEqual(3)", None),
        (_TEST, "assert.equal(tools.length, 3)", None),
        (_TEST, "assert.strictEqual(3, tools.length)", None),
        (_TEST, "assert.ok(tools.length === 3)", "tools.length === 3"),
        (_TEST, "assert.ok(tools.length >= 3)", "tools.length >= 3"),
        (_TEST, "const TOOL_COUNT = 3", "TOOL_COUNT = 3"),
        ("plugins/p/cli/tests/a.bats", "EXPECTED_TOOL_COUNT=3", None),
        ("plugins/p/cli/tests/a.bats", '[ "$tool_count" -eq 3 ]', 'tool_count" -eq 3'),
        ("plugins/p/cli/tests/a.bats", 'assert_equal "$(toolCount)" 3', 'toolCount)" 3'),
        ("plugins/p/cli/tests/test_a.py", "assert len(tools) == 3", "len(tools) == 3"),
    ],
)
def test_count_comparison_blocks(
    script_dir: Path, git_repo, git, path: str, line: str, shown: str | None
) -> None:
    """ツールの件数と数値の比較の形ごとに、比較をテストに記載した場合のテストです。終了コード 1 で終わり、テストのパス・行の番号・比較の式を出力することを確認します。"""
    with given_step("ツールの件数と数値の比較を記載したテストがある"):
        repo = git_repo()
        _track(repo, git, {**_PLUGIN, path: f"\n{line}\n"})
    with when_step("check-tool-files.mjs を実行する"):
        result = _run(script_dir, repo)
    with then_step("終了コード 1 で終わり、行の番号と比較の式と、決まりの場所を出力する"):
        assert result.returncode == 1, result.stderr
        assert _COUNT in result.stderr
        assert f"  - {path}:2: {shown or line}\n" in result.stderr
        assert _RULE in result.stderr


@allure.title("テストに `{line}` があっても、成功で終わる")
@pytest.mark.parametrize(
    ("path", "line"),
    [
        (_TEST, "expect(tools).toHaveLength(0)"),
        (_TEST, "expect(tools).not.toHaveLength(0)"),
        (_TEST, "assert.ok(tools.length > 0)"),
        (_TEST, "expect(toolCalls).toHaveLength(3)"),
        (_TEST, "expect(names.size).toBe(tools.length)"),
        (_TEST, "expect(tools.indexOf('a_put')).toBe(2)"),
        (_TEST, "assert.ok(toolName.length <= 64)"),
        ("plugins/p/cli/tests/a.bats", '[ "$tool_count" -gt 0 ]'),
        ("plugins/p/cli/tests/a.bats", '[ "$tool_count" -eq "$expected" ]'),
    ],
)
def test_other_comparisons_pass(script_dir: Path, git_repo, git, path: str, line: str) -> None:
    """0 との比較・定義から計算した件数との比較・ツールの件数でない値の比較を、テストに記載した場合のテストです。終了コード 0 で終わることを確認します。"""
    with given_step("ツールの件数と 1 以上の数値を比較しないテストがある"):
        repo = git_repo()
        _track(repo, git, {**_PLUGIN, path: f"{line}\n"})
    with when_step("check-tool-files.mjs を実行する"):
        result = _run(script_dir, repo)
    with then_step("終了コード 0 で終わり、何も出力しない"):
        assert (result.returncode, result.stdout + result.stderr) == (0, "")


@allure.title("{path} に「{line}」があると、行の番号と件数を出力して失敗で終わる")
@pytest.mark.parametrize(
    ("path", "line", "shown"),
    [
        (_TEST, "it('3 個のツールを返す', run)", "3 個のツール"),
        (_TEST, "await explains('3 件のツールを確認します。')", "3 件のツール"),
        (_TEST, "// 3 ツールの一覧", "3 ツール"),
        (_TEST, "thenStep('ツールが 3 件ある', check)", "ツールが 3 件"),
        (_TEST, "// ツール 3 種類", "ツール 3 種類"),
        (_TEST, "// 3 つのツール", "3 つのツール"),
        (_TEST, "// lists 3 tools", "3 tools"),
        ("plugins/p/features/a.feature", "Then 3 個のツールが表示される", "3 個のツール"),
        ("plugins/p/cli/tests/a.bats", '@test "3 個のツールを返す" { run true; }', "3 個のツール"),
        ("plugins/p/cli/tests/test_a.py", '"""3 個のツールのテストです。"""', "3 個のツール"),
    ],
)
def test_total_in_text_blocks(
    script_dir: Path, git_repo, git, path: str, line: str, shown: str
) -> None:
    """ツールの総数の書き方ごとに、総数をテストの名前・説明・step・コメントに記載した場合のテストです。終了コード 1 で終わり、テストのパス・行の番号・総数の記載を出力することを確認します。"""
    with given_step("ツールの定義が 3 つあるプラグインのテストに、総数の 3 を記載している"):
        repo = git_repo()
        _track(repo, git, {**_PLUGIN, path: f"\n{line}\n"})
    with when_step("check-tool-files.mjs を実行する"):
        result = _run(script_dir, repo)
    with then_step("終了コード 1 で終わり、行の番号と総数の記載を出力する"):
        assert result.returncode == 1, result.stderr
        assert _COUNT in result.stderr
        assert f"  - {path}:2: {shown}\n" in result.stderr


@allure.title("テストのコメントに「{text}」があっても、成功で終わる")
@pytest.mark.parametrize("text", ["読み取り専用の 2 個のツール", "13 個のツール", "v1.3 tools"])
def test_partial_count_in_text_passes(script_dir: Path, git_repo, git, text: str) -> None:
    """プラグインのツールの総数と異なる数値を、テストのコメントに記載した場合のテストです。一部のツールの件数は対象外のため、終了コード 0 で終わることを確認します。"""
    with given_step("ツールの定義が 3 つあるプラグインのテストに、3 と異なる件数を記載している"):
        repo = git_repo()
        _track(repo, git, {**_PLUGIN, _TEST: f"// {text}\n"})
    with when_step("check-tool-files.mjs を実行する"):
        result = _run(script_dir, repo)
    with then_step("終了コード 0 で終わり、何も出力しない"):
        assert (result.returncode, result.stdout + result.stderr) == (0, "")


@allure.title("総数は、テストと同じプラグインの定義だけから計算する")
def test_total_is_counted_per_plugin(script_dir: Path, git_repo, git) -> None:
    """ツールの定義が 3 つあるプラグインと、1 つだけのプラグインがある場合のテストです。定義が 1 つだけのプラグインのテストに 3 個と記載しても、終了コード 0 で終わることを確認します。"""
    with given_step("別のプラグインのツールの総数を記載したテストがある"):
        repo = git_repo()
        other = {
            "plugins/q/cli/src/mcp/tools/q-get.ts": _tool("q_get"),
            "plugins/q/cli/src/mcp/tests/server.test.ts": "// 3 個のツール\n",
        }
        _track(repo, git, {**_PLUGIN, **other})
    with when_step("check-tool-files.mjs を実行する"):
        result = _run(script_dir, repo)
    with then_step("終了コード 0 で終わり、何も出力しない"):
        assert (result.returncode, result.stdout + result.stderr) == (0, "")


@allure.title("作業ツリーから削除した追跡中のファイルがあっても、残りのファイルを検査する")
def test_deleted_file_is_skipped(script_dir: Path, git_repo, git) -> None:
    """追跡しているファイルを、`git rm` を使わずに作業ツリーから削除した場合のテストです。削除したファイルを読まずに、残りのファイルの違反を出力することを確認します。"""
    with given_step("削除したファイルと、2 つのツールを定義したファイルを追跡したリポがある"):
        repo = git_repo()
        path = f"{_TOOLS}/b-get.ts"
        _track(repo, git, {**_PLUGIN, path: _tool("b_get") + _tool("b_put")})
        (repo / _TOOLS / "a_get.ts").unlink()
    with when_step("check-tool-files.mjs を実行する"):
        result = _run(script_dir, repo)
    with then_step("終了コード 1 で終わり、残りのファイルの違反を出力する"):
        assert result.returncode == 1
        assert f"  - {path}: b_get, b_put\n" in result.stderr
