#!/usr/bin/env python3
"""pytest の test_* 関数の本体が、Given・When・Then の step をこの順に 1 つ以上ずつ持つかを確かめる。

決まりは .claude/rules/test-conventions.md の「シナリオの書式」。引数のファイルのうち、SCENARIO_PROJECTS の project のものだけを読む。
"""

from __future__ import annotations

import ast
import builtins
import sys
from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "lib"))
from scenario_steps import CONVENTION, HELPERS, problem, project_of  # noqa: E402

# 書式を求める project の名前（project.json の name）。書き直しの済んだ project を足す。
SCENARIO_PROJECTS: frozenset[str] = frozenset({"interface-spec"})

BUILTINS = frozenset(dir(builtins))

FunctionNode = ast.FunctionDef | ast.AsyncFunctionDef
Definition = FunctionNode | ast.Lambda | ast.ClassDef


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


def problems(path: Path) -> list[str]:
    if project_of(path) not in SCENARIO_PROJECTS:
        return []
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    functions = {node.name: node for node in tree.body if isinstance(node, FunctionNode)}
    found: list[str] = []
    for test in _tests(tree):
        # 本体の中で定義した関数も、呼び出した位置で数える。
        inner = {
            node.name: node
            for node in ast.walk(test)
            if isinstance(node, FunctionNode) and node is not test
        }
        walker = _Walker(functions | inner, reading={test.name})
        kinds = [kind for statement in test.body for kind in walker.kinds(statement)]
        found_problem = problem(kinds, walker.unreadable)
        if found_problem is not None:
            found.append(f"error: {path}:{test.lineno}: {test.name}: {found_problem} {CONVENTION}")
    return found


def main(arguments: list[str]) -> int:
    found = [line for argument in arguments for line in problems(Path(argument))]
    for line in found:
        print(line, file=sys.stderr)
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
