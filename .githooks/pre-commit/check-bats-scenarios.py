#!/usr/bin/env python3
"""bats の @test の本体が、Given・When・Then の step をこの順に 1 つ以上ずつ持つかを確かめる。

決まりは .claude/rules/test-conventions.md の「シナリオの書式」。引数のファイルのうち、SCENARIO_PROJECTS の project のものだけを読む。
"""

from __future__ import annotations

import json
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path

# 書式を求める project の名前（project.json の name）。書き直しの済んだ project を足す。
SCENARIO_PROJECTS: frozenset[str] = frozenset()

CONVENTION = '(see "シナリオの書式" in .claude/rules/test-conventions.md)'
HELPERS = {"given_step": "Given", "when_step": "When", "then_step": "Then"}
ORDER = ["Given", "When", "Then"]
# 補助を呼ばない、bats・bats-assert・pecot-bats の関数。assert_*・refute_*・bats_* も同じ扱いにする。
LIBRARY = frozenset(
    {
        "run",
        "skip",
        "load",
        "fail",
        "explains",
        "severity",
        "run_attached",
        "read_output",
        "attach_file",
    }
)
LIBRARY_PREFIXES = ("assert_", "refute_", "bats_")

# @test と読む形は、check-bats-explains.py と同じく bats-preprocess に合わせる。
_TEST = re.compile(r"^(?P<indent>[ \t]*)@test[ \t]+(?P<title>.*[^ \t])[ \t]+\{(?P<rest>.*)$")
_TEST_COMMENT = re.compile(
    r"^(?P<indent>[ \t]*)(?P<title>[^ \t()]+)[ \t]*\(?\)?[ \t]+\{[ \t]+#[ \t]*@test[ \t]*$"
)
_DYNAMIC = re.compile(r"^\s*bats_test_function\b.*?\s--\s+(?P<function>[A-Za-z_][\w-]*)")
_FUNCTION = re.compile(
    r"^(?P<indent>[ \t]*)(?:function[ \t]+(?P<a>[A-Za-z_][\w-]*)[ \t]*(?:\([ \t]*\))?"
    r"|(?P<b>[A-Za-z_][\w-]*)[ \t]*\([ \t]*\))[ \t]*\{[ \t]*(?:#.*)?$"
)
_HEREDOC = re.compile(
    r"(?<!<)<<(?!<)(?P<dash>-?)[ \t]*(?:'(?P<s>[^']+)'|\"(?P<d>[^\"]+)\"|\\?(?P<w>[A-Za-z_]\w*))"
)
_FIRST_WORD = re.compile(r"^[ \t]*(?P<word>[A-Za-z_][\w-]*)(?=[ \t;]|$)")


def project_of(path: Path) -> str | None:
    for directory in path.resolve().parents:
        manifest = directory / "project.json"
        if manifest.is_file():
            name = json.loads(manifest.read_text(encoding="utf-8")).get("name")
            return name if isinstance(name, str) else None
    return None


def _title(raw: str) -> str:
    if len(raw) >= 2 and raw[0] == raw[-1] and raw[0] in "\"'":
        return raw[1:-1]
    return raw


def _code_lines(lines: list[str], start: int) -> list[int]:
    """start 行から後の、heredoc の中身を除いた行の番号（0 始まり）。"""
    found: list[int] = []
    closing: list[tuple[str, bool]] = []
    for index in range(start, len(lines)):
        line = lines[index]
        if closing:
            delimiter, dash = closing[0]
            if (line.lstrip("\t") if dash else line) == delimiter:
                closing.pop(0)
            continue
        found.append(index)
        for match in _HEREDOC.finditer(line):
            delimiter = match.group("s") or match.group("d") or match.group("w")
            closing.append((delimiter, match.group("dash") == "-"))
    return found


def _body(lines: list[str], opening: int, indent: str) -> list[int]:
    """opening 行の { から、同じ字下げの } の行の前までの、heredoc を除いた行の番号。"""
    body: list[int] = []
    for index in _code_lines(lines, opening + 1):
        if lines[index].rstrip() == f"{indent}}}":
            return body
        body.append(index)
    return body


@dataclass
class _Walker:
    lines: list[str]
    functions: dict[str, tuple[int, str]]
    reading: set[str] = field(default_factory=set[str])
    unreadable: list[str] = field(default_factory=list[str])

    def kinds(self, indices: list[int]) -> list[str]:
        found: list[str] = []
        for index in indices:
            match = _FIRST_WORD.match(self.lines[index])
            if match is not None:
                found.extend(self.called(match.group("word")))
        return found

    def called(self, name: str) -> list[str]:
        if name in HELPERS:
            return [HELPERS[name]]
        definition = self.functions.get(name)
        if definition is None:
            # 名前に _ を持つものを関数とみなす。ほかは、普通のコマンドと区別できない。
            if "_" in name and name not in LIBRARY and not name.startswith(LIBRARY_PREFIXES):
                if name not in self.unreadable:
                    self.unreadable.append(name)
            return []
        # 再帰の呼び出しは読み直さない。
        if name in self.reading:
            return []
        self.reading.add(name)
        try:
            return self.kinds(_body(self.lines, *definition))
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
    lines = path.read_text(encoding="utf-8").splitlines()
    code = _code_lines(lines, 0)
    functions: dict[str, tuple[int, str]] = {}
    for index in code:
        match = _FUNCTION.match(lines[index])
        if match is not None:
            functions.setdefault(
                match.group("a") or match.group("b"), (index, match.group("indent"))
            )
    found: list[str] = []
    for index in code:
        line = lines[index]
        walker = _Walker(lines, functions)
        test = _TEST.match(line) or _TEST_COMMENT.match(line)
        if test is not None:
            title = _title(test.group("title"))
            rest = (test.groupdict().get("rest") or "").rstrip()
            # 1 行で閉じた @test は、@test の行の残りを ; で区切って読む。
            body = [] if rest.endswith("}") else _body(lines, index, test.group("indent"))
            words = [m.group("word") for part in rest.split(";") if (m := _FIRST_WORD.match(part))]
            kinds = [kind for word in words for kind in walker.called(word)] + walker.kinds(body)
        else:
            dynamic = _DYNAMIC.match(line)
            if dynamic is None:
                continue
            title = dynamic.group("function")
            kinds = walker.called(title)
            if title not in functions and title not in walker.unreadable:
                walker.unreadable.append(title)
        problem = _problem(kinds, walker.unreadable)
        if problem is not None:
            found.append(f"error: {path}:{index + 1}: {title}: {problem} {CONVENTION}")
    return found


def main(arguments: list[str]) -> int:
    found = [line for argument in arguments for line in problems(Path(argument))]
    for line in found:
        print(line, file=sys.stderr)
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
