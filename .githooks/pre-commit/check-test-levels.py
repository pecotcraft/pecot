#!/usr/bin/env python3
"""テストのファイルごとに、タグでテストレベルが 1 つに決まることと、システム統合テストを target の設定に記載したことを確かめる。

規約は .claude/rules/test-levels.md の「テストレベルのタグ」。
"""

from __future__ import annotations

import ast
import json
import re
import subprocess
import sys
from collections.abc import Callable, Iterator
from pathlib import Path, PurePosixPath
from typing import NamedTuple

CONVENTION = ".claude/rules/test-levels.md"
TEST_LEVELS = ("component", "component-integration", "system", "system-integration")
NAMES = ", ".join(TEST_LEVELS)
SYSTEM_INTEGRATION = "system-integration"
DECLARATION = "metadata.systemIntegrationTests"
SINGLE_TEST = "test level is specified for a single test; specify it for the whole file"

# node:test で実行するテストは、Allure の結果を作成しない
UNREPORTED = re.compile(r"^import .* from (['\"])node:test\1", re.MULTILINE)
# vitest がタグを読み取る正規表現と同じ形。文字列の中のタグも読み取る
MODULE_TAG = re.compile(r"(?://|\*)\s*@module-tag\s+([\w\-/]+)\b")
VITEST_OPTION = re.compile(r"\btags\s*:\s*(\[[^\]]*\]|'[^']*'|\"[^\"]*\")")
LEVEL_LITERAL = re.compile(rf"(['\"])(?:{'|'.join(TEST_LEVELS)})\1")
BATS_TAGS = re.compile(r"# bats (file|test)_tags=(.*)")
BATS_FUNCTION = re.compile(r"\s*bats_test_function\s(.*)")
BATS_FUNCTION_TAGS = re.compile(r"(?:^|\s)--tags[\s=]([^\s]+)")


class Tags(NamedTuple):
    """ファイルのテストレベルのタグと、タグの書き方の違反（行の番号と理由）。"""

    levels: list[str]
    problems: list[tuple[int, str]]


def read_vitest(text: str) -> Tags:
    options = (m for m in VITEST_OPTION.finditer(text) if LEVEL_LITERAL.search(m[1]))
    problems = [(text.count("\n", 0, m.start()) + 1, SINGLE_TEST) for m in options]
    return Tags(MODULE_TAG.findall(text), problems)


def read_bats(text: str) -> Tags:
    file_tags: list[tuple[int, list[str]]] = []
    functions: list[tuple[int, str]] = []
    problems: list[tuple[int, str]] = []
    for number, line in enumerate(text.splitlines(), start=1):
        if tags := BATS_TAGS.fullmatch(line):
            # 「feature:」のように区分のあるタグは、テストレベルではない
            values = [tag.strip() for tag in tags[2].split(",") if ":" not in tag]
            if tags[1] == "file":
                file_tags.append((number, values))
            elif set(values) & set(TEST_LEVELS):
                problems.append((number, SINGLE_TEST))
        elif function := BATS_FUNCTION.fullmatch(line):
            functions.append((number, function[1]))
    problems.extend(
        (number, "write all tags in one 'file_tags' line; bats uses only the last one")
        for number, _ in file_tags[1:]
    )
    levels = [value for _, values in file_tags for value in values if value]
    expected = ",".join(levels)
    problems.extend(
        (
            number,
            f"bats_test_function needs '--tags {expected}'; bats does not apply file_tags to it",
        )
        for number, options in functions
        if BATS_FUNCTION_TAGS.findall(options.split(" -- ")[0]) != [expected]
    )
    return Tags(levels, problems)


def _marks(tree: ast.AST) -> Iterator[tuple[int, str]]:
    """テストレベルのマーク（pytest.mark.<テストレベル>）の、行の番号とテストレベル。"""
    for node in ast.walk(tree):
        match node:
            case ast.Attribute(value=ast.Attribute(value=ast.Name(id="pytest"), attr="mark")):
                level = node.attr.replace("_", "-")
                if level in TEST_LEVELS:
                    yield node.lineno, level
            case _:
                pass


def read_pytest(text: str) -> Tags:
    levels: list[str] = []
    problems: list[tuple[int, str]] = []
    for statement in ast.parse(text).body:
        match statement:
            case ast.Assign(targets=[ast.Name(id="pytestmark")]):
                levels.extend(level for _, level in _marks(statement))
            case _:
                problems.extend((line, SINGLE_TEST) for line, _ in _marks(statement))
    return Tags(levels, problems)


def reader_of(path: str) -> Callable[[str], Tags] | None:
    name = PurePosixPath(path).name
    if name.endswith((".test.ts", ".test.mjs")):
        return read_vitest
    if name.endswith(".bats"):
        return read_bats
    return read_pytest if name.startswith("test_") and name.endswith(".py") else None


def level_problem(levels: list[str]) -> str | None:
    if not levels:
        return f"test level is not specified; use one of {NAMES}"
    unknown = next((level for level in levels if level not in TEST_LEVELS), None)
    if unknown is not None:
        return f"test level '{unknown}' is not one of {NAMES}"
    if len(levels) > 1:
        return f"{len(levels)} test levels are specified: {', '.join(levels)}"
    return None


def declared_tests(text: str) -> list[str]:
    targets = json.loads(text).get("targets", {}).values()
    return [
        path
        for target in targets
        for path in target.get("metadata", {}).get("systemIntegrationTests", [])
    ]


def problems() -> list[str]:
    tracked = subprocess.run(
        ["git", "ls-files", "-z"], capture_output=True, check=True, text=True
    ).stdout.split("\0")
    found: list[str] = []
    system_integration: set[str] = set()
    declarations: dict[str, list[str]] = {}
    for path in tracked:
        file = Path(path)
        if not path or not file.is_file():
            continue
        if file.name == "project.json":
            declarations[path] = declared_tests(file.read_text(encoding="utf-8"))
        reader = reader_of(path)
        if reader is None:
            continue
        text = file.read_text(encoding="utf-8")
        if UNREPORTED.search(text):
            continue
        tags = reader(text)
        problem = level_problem(tags.levels)
        found.extend([] if problem is None else [f"{path}: {problem}"])
        found.extend(f"{path}:{line}: {reason}" for line, reason in tags.problems)
        if tags.levels == [SYSTEM_INTEGRATION]:
            system_integration.add(path)
    declared = {path for paths in declarations.values() for path in paths}
    found.extend(
        f"{path}: system integration test is not listed in {DECLARATION} of any target"
        for path in sorted(system_integration - declared)
    )
    found.extend(
        f"{project}: '{path}' in {DECLARATION} is not a system integration test"
        for project, paths in declarations.items()
        for path in paths
        if path not in system_integration
    )
    return found


def main() -> int:
    found = problems()
    for line in found:
        print(f"error: {line}", file=sys.stderr)
    if found:
        print(f"note: see {CONVENTION} for how to specify the test level", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
