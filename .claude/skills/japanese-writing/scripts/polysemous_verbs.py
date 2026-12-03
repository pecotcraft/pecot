#!/usr/bin/env python3
# /// script
# requires-python = ">=3.10"
#
# dependencies = ["fugashi==1.5.2", "unidic-lite==1.0.8", "wn==1.1.1", "markdown-it-py==4.3.0"]
# ///
"""日本語の文書から、日本語 WordNet の語義が多い動詞を検出する。

使い方: uv run polysemous_verbs.py <文書のパス>... （`-` で標準入力）

終了コード: 0 検出なし、1 検出あり、2 異常（理由は標準エラー）
"""

from __future__ import annotations

import sys
import warnings
from dataclasses import dataclass, field
from pathlib import Path

THRESHOLD = 9
LEXICON = "omw-ja:1.4"
FORMAL_VERBS = frozenset({"為る", "成る", "有る", "居る", "出来る"})
SURU_VERBS = frozenset({"為る", "出来る"})
AUXILIARY_PARTICLES = frozenset({"て", "で"})
CODE_PLACEHOLDER = "〓"
QUOTES = {"「": "」", "『": "』"}
MAX_SYNONYMS = 6


class UsageError(Exception):
    pass


@dataclass
class Span:
    start: int
    end: int
    line: int
    col: int


@dataclass
class Segment:
    text: str = ""
    spans: list[Span] = field(default_factory=list)

    def add(self, text: str, line: int, col: int) -> None:
        start = len(self.text)
        self.text += text
        self.spans.append(Span(start, len(self.text), line, col))

    def locate(self, offset: int) -> tuple[int, int]:
        for span in self.spans:
            if span.start <= offset < span.end:
                return span.line, span.col + offset - span.start
        last = self.spans[-1]
        return last.line, last.col


@dataclass
class Occurrence:
    source: str
    line: int
    col: int
    surface: str
    text: str


@dataclass
class Finding:
    label: str
    keys: tuple[str, ...]
    synsets: list = field(default_factory=list)
    occurrences: list[Occurrence] = field(default_factory=list)


def blank_front_matter(text: str) -> str:
    lines = text.split("\n")
    if not lines or lines[0].strip() != "---":
        return text
    for end in range(1, len(lines)):
        if lines[end].strip() in ("---", "..."):
            return "\n".join([""] * (end + 1) + lines[end + 1 :])
    return text


def segments(text: str) -> list[Segment]:
    from markdown_it import MarkdownIt

    lines = text.split("\n")
    md = MarkdownIt("commonmark").enable(["table", "strikethrough"])
    result: list[Segment] = []
    block_line = 0
    for token in md.parse(text):
        if token.map is not None:
            block_line = token.map[0]
        if token.type != "inline" or not token.children:
            continue
        line = token.map[0] if token.map is not None else block_line
        cursor = 0
        segment = Segment()
        for child in token.children:
            if child.type in ("softbreak", "hardbreak"):
                line += 1
                cursor = 0
            elif child.type == "text" and child.content:
                source = lines[line] if line < len(lines) else ""
                found = source.find(child.content, cursor)
                col = found if found >= 0 else 0
                cursor = col + len(child.content) if found >= 0 else cursor
                segment.add(child.content, line + 1, col + 1)
            elif child.type == "code_inline":
                segment.add(CODE_PLACEHOLDER, line + 1, cursor + 1)
        if segment.text.strip():
            result.append(segment)
    return result


def quoted(text: str) -> list[bool]:
    flags = []
    closers: list[str] = []
    for char in text:
        if closers and char == closers[-1]:
            closers.pop()
            flags.append(True)
            continue
        if char in QUOTES:
            closers.append(QUOTES[char])
        flags.append(bool(closers))
    return flags


def strip_note(lemma: str) -> str:
    return lemma.split("-", 1)[0]


def verb_keys(words: list, index: int) -> tuple[str, tuple[str, ...]] | None:
    word = words[index]
    feature = word.feature
    if feature.pos1 != "動詞":
        return None
    previous = words[index - 1] if index > 0 else None
    lemma = feature.lemma or word.surface
    if previous is not None and feature.pos2 == "非自立可能":
        after_te = previous.feature.pos2 == "接続助詞" and previous.surface in AUXILIARY_PARTICLES
        if after_te or previous.feature.pos1 == "動詞":
            return None
    if lemma in SURU_VERBS and previous is not None:
        noun = previous.feature
        if noun.pos1 == "名詞" and (noun.pos3 or "").startswith("サ変"):
            stems = {strip_note(noun.lemma or previous.surface), noun.orthBase or previous.surface}
            keys = tuple(sorted(f"{stem}+する" for stem in stems if stem))
            return f"{strip_note(noun.lemma or previous.surface)}する", keys
    if lemma in FORMAL_VERBS:
        return None
    forms = {strip_note(lemma), feature.orthBase or word.surface}
    return strip_note(lemma), tuple(sorted(form for form in forms if form))


def load_wordnet():
    import wn

    try:
        return wn.Wordnet(LEXICON)
    except wn.Error:
        pass
    try:
        wn.download(LEXICON, progress_handler=None)
        return wn.Wordnet(LEXICON)
    except Exception as error:
        raise UsageError(f"日本語 WordNet（{LEXICON}）を取得できませんでした: {error}") from error


def read_source(path: str) -> str:
    if path == "-":
        return sys.stdin.read()
    file = Path(path)
    if not file.is_file():
        raise UsageError(f"ファイルがありません: {path}")
    return file.read_text(encoding="utf-8")


def display(lemma: str) -> str:
    return lemma.replace("+", "")


class Detector:
    def __init__(self) -> None:
        import fugashi

        self.tagger = fugashi.Tagger()
        self.wordnet = load_wordnet()
        self.cache: dict[str, list] = {}

    def synsets(self, form: str) -> list:
        if form not in self.cache:
            self.cache[form] = self.wordnet.synsets(form, pos="v")
        return self.cache[form]

    def union(self, keys: tuple[str, ...]) -> list:
        seen: dict[str, object] = {}
        for key in keys:
            for synset in self.synsets(key):
                seen.setdefault(synset.id, synset)
        return list(seen.values())

    def scan(self, source: str, text: str, findings: dict[str, Finding]) -> None:
        lines = text.split("\n")
        for segment in segments(blank_front_matter(text)):
            words = list(self.tagger(segment.text))
            in_quote = quoted(segment.text)
            offset = 0
            for index, word in enumerate(words):
                offset += len(word.white_space)
                start = offset
                offset += len(word.surface)
                result = None if in_quote[start] else verb_keys(words, index)
                if result is None:
                    continue
                label, keys = result
                synsets = self.union(keys)
                if len(synsets) < THRESHOLD:
                    continue
                surface = word.surface
                if label.endswith("する") and index > 0 and words[index - 1].feature.pos1 == "名詞":
                    surface = words[index - 1].surface + surface
                    start -= len(words[index - 1].surface) + len(word.white_space)
                line, col = segment.locate(start)
                finding = findings.setdefault(label, Finding(label, keys, synsets))
                finding.occurrences.append(
                    Occurrence(source, line, col, surface, lines[line - 1].strip())
                )

    def synonyms(self, synset, exclude: tuple[str, ...]) -> list[str]:
        result = []
        for lemma in synset.lemmas():
            if lemma in exclude:
                continue
            result.append((len(self.synsets(lemma)), display(lemma)))
        result.sort()
        return [f"{name}({count})" for count, name in result[:MAX_SYNONYMS]]

    def report(self, findings: dict[str, Finding]) -> str:
        total = sum(len(finding.occurrences) for finding in findings.values())
        out = [
            f"語義が {THRESHOLD} 以上の動詞: {len(findings)} 語（{total} か所）",
            "",
        ]
        ordered = sorted(findings.values(), key=lambda finding: -len(finding.synsets))
        for finding in ordered:
            out.append(f"## {display(finding.label)}（語義 {len(finding.synsets)}）")
            out.append("")
            out.append("語義（定義 ／ 同義語(語義の数)）:")
            for number, synset in enumerate(finding.synsets, 1):
                definition = (synset.definition() or "").strip() or "（定義なし）"
                synonyms = "・".join(self.synonyms(synset, finding.keys)) or "なし"
                out.append(f"  {number}. {definition} ／ {synonyms}")
            out.append("")
            out.append("出現:")
            for occurrence in finding.occurrences:
                out.append(
                    f"  - {occurrence.source}:{occurrence.line}:{occurrence.col}"
                    f" {occurrence.surface} ｜ {occurrence.text}"
                )
            out.append("")
        return "\n".join(out)


def main(argv: list[str]) -> int:
    warnings.filterwarnings("ignore")
    if not argv:
        print("使い方: polysemous_verbs.py <文書のパス>... （- で標準入力）", file=sys.stderr)
        return 2
    try:
        sources = [(path, read_source(path)) for path in argv]
        detector = Detector()
        findings: dict[str, Finding] = {}
        for path, text in sources:
            detector.scan(path, text, findings)
        report = detector.report(findings) if findings else None
    except UsageError as error:
        print(error, file=sys.stderr)
        return 2
    except Exception as error:
        # 捕捉しない例外の終了コード 1 は「検出あり」と区別できないため、2 にそろえる
        print(f"想定外のエラー: {type(error).__name__}: {error}", file=sys.stderr)
        return 2
    if report is None:
        print(f"語義が {THRESHOLD} 以上の動詞はありません。")
        return 0
    print(report)
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
