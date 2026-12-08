#!/usr/bin/env python3
"""pytest の test_* 関数の本体が、Given・When・Then の step をこの順に 1 つ以上ずつ持つかを確かめる。

決まりは .claude/rules/test-conventions.md の「シナリオの書式」。引数のファイルのうち、SCENARIO_PROJECTS の project のものだけを読む。
"""

from __future__ import annotations

import ast
import builtins
import json
import sys
from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import Path

# 書式を求める project の名前（project.json の name）。書き直しの済んだ project を足す。
SCENARIO_PROJECTS: frozenset[str] = frozenset()

CONVENTION = '(see "シナリオの書式" in .claude/rules/test-conventions.md)'
HELPERS = {"given_step": "Given", "when_step": "When", "then_step": "Then"}
ORDER = ["Given", "When", "Then"]
BUILTINS = frozenset(dir(builtins))

FunctionNode = ast.FunctionDef | ast.AsyncFunctionDef
Definition = FunctionNode | ast.Lambda | ast.ClassDef


def project_of(path: Path) -> str | None:
    for directory in path.resolve().parents:
        manifest = directory / "project.json"
        if manifest.is_file():
            name = json.loads(manifest.read_text(encoding="utf-8")).get("name")
            return name if isinstance(name, str) else None
    return None


def _tests(tree: ast.Module) -> Iterator[FunctionNode]:
    for node in tree.body:
        if isinstance(node, FunctionNode) and node.name.startswith("test_"):
            yield node
        elif isinstance(node, ast.ClassDef) and node.name.startswith("Test"):
            for member in node.body:
                if isinstance(member, FunctionNode) and member.name.startswith("test_"):
                    yield member


def _helper_kind(expression: ast.expr) -> str | None:
    if not isinstance(expression, ast.Call):
        return None
    callee = expression.func
    name = (
        callee.id
        if isinstance(callee, ast.Name)
        else callee.attr
        if isinstance(callee, ast.Attribute)
        else None
    )
    return HELPERS.get(name) if name is not None else None


@dataclass
class _Walker:
    functions: dict[str, FunctionNode]
    reading: set[str] = field(default_factory=set[str])
    unreadable: list[str] = field(default_factory=list[str])

    def kinds(self, node: ast.AST) -> list[str]:
        if isinstance(node, ast.With | ast.AsyncWith):
            found = [
                kind for item in node.items if (kind := _helper_kind(item.context_expr)) is not None
            ]
            if found:
                return found
        # 中の定義は、その場では動かない。
        if isinstance(node, Definition):
            return []
        found = [kind for child in ast.iter_child_nodes(node) for kind in self.kinds(child)]
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
            found.extend(self._called(node.func.id))
        return found

    def _called(self, name: str) -> list[str]:
        function = self.functions.get(name)
        if function is None:
            # 組み込み関数と、慣習で大文字から始まるクラスは、補助を呼ばないとみなす。
            if name not in BUILTINS and name not in HELPERS and not name[:1].isupper():
                if name not in self.unreadable:
                    self.unreadable.append(name)
            return []
        # 再帰の呼び出しは読み直さない。
        if name in self.reading:
            return []
        self.reading.add(name)
        try:
            return [kind for statement in function.body for kind in self.kinds(statement)]
        finally:
            self.reading.discard(name)


def _joined(names: list[str]) -> str:
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} and {names[-1]}"


def _problem(kinds: list[str], unreadable: list[str]) -> str | None:
    collapsed = [kind for index, kind in enumerate(kinds) if index == 0 or kinds[index - 1] != kind]
    if collapsed == ORDER:
        return None
    missing = [kind for kind in ORDER if kind not in collapsed]
    if not missing:
        return f"steps out of order: {', '.join(collapsed)}; expected {', '.join(ORDER)}"
    problem = f"missing {_joined(missing)} step{'s' if len(missing) > 1 else ''}"
    if unreadable:
        noun = "function" if len(unreadable) == 1 else "functions"
        quoted = ", ".join(f"'{name}'" for name in unreadable)
        problem += f"; cannot read {noun} {quoted} in this file"
    return problem


def problems(path: Path) -> list[str]:
    if project_of(path) not in SCENARIO_PROJECTS:
        return []
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    functions = {node.name: node for node in tree.body if isinstance(node, FunctionNode)}
    found: list[str] = []
    for test in _tests(tree):
        walker = _Walker(functions, reading={test.name})
        kinds = [kind for statement in test.body for kind in walker.kinds(statement)]
        problem = _problem(kinds, walker.unreadable)
        if problem is not None:
            found.append(f"error: {path}:{test.lineno}: {test.name}: {problem} {CONVENTION}")
    return found


def main(arguments: list[str]) -> int:
    found = [line for argument in arguments for line in problems(Path(argument))]
    for line in found:
        print(line, file=sys.stderr)
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
