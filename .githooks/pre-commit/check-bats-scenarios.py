#!/usr/bin/env python3
"""bats の @test の本体が、Given・When・Then の step をこの順に 1 つ以上ずつ持つかを確かめる。

決まりは .claude/rules/test-conventions.md の「シナリオの書式」。引数のファイルのうち、SCENARIO_PROJECTS の project のものだけを読む。
"""

from __future__ import annotations

import re
import sys
from bisect import bisect_right
from dataclasses import dataclass, field
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "lib"))
from scenario_steps import CONVENTION, HELPERS, problem, project_of  # noqa: E402

# 書式を求める project の名前（project.json の name）。書き直しの済んだ project を足す。
SCENARIO_PROJECTS: frozenset[str] = frozenset({"pecot-tools", "pecot-visual", "pecot-workflow"})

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


def _title(raw: str) -> str:
    if len(raw) >= 2 and raw[0] == raw[-1] and raw[0] in "\"'":
        return raw[1:-1]
    return raw


# 語の先頭の # だけをコメントとする（bash のマニュアルの Comments）。直前に来うる文字の一覧。
_WORD_BREAK = frozenset(" \t;&|()<>")


@dataclass
class _Frame:
    """読んでいる位置の状態。code は引用符の外、substitution は `$(…)`、parameter は `${…}` の中。"""

    kind: str
    depth: int = 0


def _scan(line: str, stack: list[_Frame]) -> list[tuple[str, bool]]:
    """1 行を読み、行末の引用符と `$(…)` の状態に stack を進める。始まった heredoc の区切りを返す。"""
    found: list[tuple[str, bool]] = []
    index = 0
    while index < len(line):
        frame = stack[-1]
        char = line[index]
        if frame.kind == "single":
            if char == "'":
                stack.pop()
            index += 1
            continue
        if frame.kind in ("double", "ansi"):
            closing = '"' if frame.kind == "double" else "'"
            if char == "\\":
                index += 2
                continue
            if char == closing:
                stack.pop()
            elif frame.kind == "double" and line.startswith(("$(", "${"), index):
                stack.append(_Frame("substitution" if line[index + 1] == "(" else "parameter"))
                index += 2
                continue
            index += 1
            continue
        if char == "\\":
            index += 2
            continue
        if char == "'":
            stack.append(_Frame("single"))
        elif line.startswith("$'", index):
            stack.append(_Frame("ansi"))
            index += 2
            continue
        elif char == '"':
            stack.append(_Frame("double"))
        elif line.startswith(("$(", "${"), index):
            stack.append(_Frame("substitution" if line[index + 1] == "(" else "parameter"))
            index += 2
            continue
        elif frame.kind == "parameter":
            if char == "{":
                frame.depth += 1
            elif char == "}":
                if frame.depth == 0:
                    stack.pop()
                else:
                    frame.depth -= 1
        elif char == "#" and (index == 0 or line[index - 1] in _WORD_BREAK):
            break
        elif char == "(" and frame.kind == "substitution":
            frame.depth += 1
        elif char == ")" and frame.kind == "substitution":
            if frame.depth == 0:
                stack.pop()
            else:
                frame.depth -= 1
        elif char == "<":
            heredoc = _HEREDOC.match(line, index)
            if heredoc is not None:
                delimiter = heredoc.group("s") or heredoc.group("d") or heredoc.group("w")
                found.append((delimiter, heredoc.group("dash") == "-"))
                index = heredoc.end()
                continue
        index += 1
    return found


def _code_lines(lines: list[str]) -> tuple[list[int], int | None]:
    """heredoc の中身と、引用符・`$(…)`・`${…}` の中で始まる行を除いた行の番号（0 始まり）。

    ファイルの終わりまで閉じないものがあれば、それが始まった行の番号も返す。
    """
    found: list[int] = []
    closing: list[tuple[str, bool]] = []
    stack = [_Frame("code")]
    opened: int | None = None
    for index, line in enumerate(lines):
        if closing:
            delimiter, dash = closing[0]
            if (line.lstrip("\t") if dash else line) == delimiter:
                closing.pop(0)
                opened = None if len(stack) == 1 else opened
            continue
        if len(stack) == 1:
            found.append(index)
            opened = None
        heredocs = _scan(line, stack)
        closing.extend(heredocs)
        if opened is None and (heredocs or len(stack) > 1):
            opened = index
    return found, opened


def _body(lines: list[str], code: list[int], opening: int, indent: str) -> list[int]:
    """opening 行の { から、同じ字下げの } の行の前までの、code にある行の番号。"""
    body: list[int] = []
    for index in code[bisect_right(code, opening) :]:
        if lines[index].rstrip() == f"{indent}}}":
            return body
        body.append(index)
    return body


@dataclass
class _Walker:
    lines: list[str]
    code: list[int]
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
            return self.kinds(_body(self.lines, self.code, *definition))
        finally:
            self.reading.discard(name)


def problems(path: Path) -> list[str]:
    if project_of(path) not in SCENARIO_PROJECTS:
        return []
    lines = path.read_text(encoding="utf-8").splitlines()
    code, unclosed = _code_lines(lines)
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
        walker = _Walker(lines, code, functions)
        test = _TEST.match(line) or _TEST_COMMENT.match(line)
        if test is not None:
            title = _title(test.group("title"))
            rest = (test.groupdict().get("rest") or "").rstrip()
            # 1 行で閉じた @test は、@test の行の残りを ; で区切って読む。
            body = [] if rest.endswith("}") else _body(lines, code, index, test.group("indent"))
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
        found_problem = problem(kinds, walker.unreadable)
        if found_problem is not None:
            found.append(f"error: {path}:{index + 1}: {title}: {found_problem} {CONVENTION}")
    if unclosed is not None:
        found.append(
            f"error: {path}:{unclosed + 1}: a quote, $(...), ${{...}} or heredoc is not closed "
            "by the end of the file; tests after this line are not checked"
        )
    return found


def main(arguments: list[str]) -> int:
    found = [line for argument in arguments for line in problems(Path(argument))]
    for line in found:
        print(line, file=sys.stderr)
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
