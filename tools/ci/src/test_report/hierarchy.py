"""テストの結果の階層（project・テストの分類・ファイル・見出し）と重大度を決め、結果の写しにラベルを付ける。

決まりは .claude/rules/test-report-labels.md の「機能の階層」と「重大度」。
テストの実行中には付けず、generate.py がレポートを作成するときに、すべてのテストスイートに同じ決まりで付ける。
"""

from __future__ import annotations

import json
import os
import re
import shutil
from collections.abc import Mapping
from functools import cached_property
from pathlib import Path
from typing import cast

_FEATURES = "features"
_RECORDS_TARGET = "eval-records"
_MINOR_PROJECTS = frozenset(
    {"ci", "docs-site", "githooks", "ja-writing", "living-docs", "scenario-runs"}
)
_RELEASE = "release"
_NX_RELEASE = "nx-release"
# グラフの集計だけに使用するラベル。feature と story は、別の project に同じ値があるので、グラフでは合算される
_CHART_FEATURE = "chartFeature"
_CHART_STORY = "chartStory"
_ASSIGNED = frozenset({"epic", "category", "feature", "story", _CHART_FEATURE, _CHART_STORY})
# 前のコミットの結果に tag として記録されている、振る舞いの項目の ID（PW-ISSUE-CREATE-01 など）
_BEHAVIOR_ID = re.compile(r"[A-Z][0-9A-Z]*-[0-9A-Z-]*-[0-9]{2,}")
# project のディレクトリの下の package.json と pyproject.toml を探すときに、読まないディレクトリ
_SKIPPED_DIRECTORIES = frozenset({"node_modules", ".venv", "test-results", "dist"})


def category_of(target: str) -> str:
    """nx の target の名前から、テストの分類を返す。"""
    if target == _RECORDS_TARGET or target.startswith(f"test-{_FEATURES}"):
        return _FEATURES
    return target.removeprefix("test-")


def severity_of(project: str, category: str) -> str:
    """重大度の表を上から読み、最初に当てはまった段階を返す。"""
    if project in _MINOR_PROJECTS:
        return "minor"
    if project == _NX_RELEASE or category == _RELEASE:
        return "blocker"
    return "normal"


def _package_name(manifest: Path) -> str | None:
    try:
        data = cast("object", json.loads(manifest.read_text(encoding="utf-8")))
    except (OSError, ValueError):
        return None
    name = cast("dict[str, object]", data).get("name") if isinstance(data, dict) else None
    return name if isinstance(name, str) else None


class Suite:
    """1 つのテストスイート。directory は project のディレクトリ。"""

    def __init__(self, root: Path, directory: Path, project: str, target: str) -> None:
        self.root = root
        self.directory = directory
        self.project = project
        self.category = category_of(target)

    def _directories_with(self, name: str) -> list[Path]:
        found: list[Path] = []
        for current, directories, files in os.walk(self.directory):
            directories[:] = sorted(set(directories) - _SKIPPED_DIRECTORIES)
            if name in files:
                found.append(Path(current))
        return found

    @cached_property
    def packages(self) -> dict[str, Path]:
        """package.json の name から、そのディレクトリを引く表。"""
        names = {
            path: _package_name(path / "package.json")
            for path in self._directories_with("package.json")
        }
        return {name: path for path, name in names.items() if name is not None}

    @cached_property
    def pytest_roots(self) -> list[Path]:
        """pytest の titlePath の基準になるディレクトリの候補。"""
        return [self.root, *self._directories_with("pyproject.toml")]

    def relative(self, file: Path) -> str:
        """画面に表示するファイルのパス。project の外のファイルは、リポのルートからのパスにする。"""
        base = self.directory if file.is_relative_to(self.directory) else self.root
        return file.relative_to(base).as_posix() if file.is_relative_to(base) else file.as_posix()


def _labels(result: Mapping[str, object]) -> list[dict[str, object]]:
    raw = result.get("labels")
    entries = cast("list[object]", raw) if isinstance(raw, list) else []
    return [cast("dict[str, object]", entry) for entry in entries if isinstance(entry, dict)]


def _value(labels: list[dict[str, object]], name: str) -> str:
    values = (label.get("value") for label in labels if label.get("name") == name)
    return next((value for value in values if isinstance(value, str)), "")


def _vitest_file(suite: Suite, full_name: str, recorded: str) -> str:
    # fullName は「<package の名前>:<package からのパス>#<見出しと題>」。parentSuite の基準は実行の環境で変わるので、fullName を優先する
    package, _, rest = full_name.partition(":")
    directory = suite.packages.get(package)
    if directory is None:
        return recorded
    return suite.relative(directory / rest.partition("#")[0])


def _pytest_file(suite: Suite, title_path: object) -> str:
    parts = (
        [part for part in cast("list[object]", title_path) if isinstance(part, str)]
        if isinstance(title_path, list)
        else []
    )
    end = next((index for index, part in enumerate(parts) if part.endswith(".py")), None)
    if end is None:
        return ""
    path = Path(*parts[: end + 1])
    base = next((root for root in suite.pytest_roots if (root / path).is_file()), suite.root)
    return suite.relative(base / path)


def _is_behavior_tag(label: Mapping[str, object]) -> bool:
    value = label.get("value")
    is_id = isinstance(value, str) and _BEHAVIOR_ID.fullmatch(value) is not None
    return label.get("name") == "tag" and is_id


def _place(
    suite: Suite, result: Mapping[str, object], labels: list[dict[str, object]]
) -> tuple[str, str]:
    """結果のファイルと見出し。分類が features なら、記録済みの機能の名前と Rule の文にする。"""
    if suite.category == _FEATURES:
        return _value(labels, "feature"), _value(labels, "story")
    recorded = _value(labels, "parentSuite")
    framework = _value(labels, "framework")
    if framework == "pytest":
        return _pytest_file(suite, result.get("titlePath")), _value(labels, "subSuite")
    if framework == "bats":
        return suite.relative(suite.root / recorded) if recorded else "", ""
    full_name = result.get("fullName")
    file = _vitest_file(suite, full_name if isinstance(full_name, str) else "", recorded)
    headings = (_value(labels, "suite"), _value(labels, "subSuite"))
    return file, " > ".join(heading for heading in headings if heading)


def relabel(result: Mapping[str, object], suite: Suite) -> dict[str, object]:
    """階層と重大度のラベルを付けた、結果の写しを返す。"""
    labels = _labels(result)
    # 階層を実行中に付けていた前のコミットの結果には、epic と、前の決まりで決めた重大度と、振る舞いの項目の ID がある。
    # その重大度は、テストのコードに指定した重大度と区別できないので、今の決まりで決め直す
    is_old = any(label.get("name") == "epic" for label in labels)
    if is_old:
        labels = [label for label in labels if not _is_behavior_tag(label)]
    dropped = _ASSIGNED | {"severity"} if is_old else _ASSIGNED
    feature, story = _place(suite, result, labels)
    assigned = {
        "epic": suite.project,
        "category": suite.category,
        "feature": feature,
        "story": story,
        _CHART_FEATURE: f"{suite.project}: {feature}" if feature else "",
        _CHART_STORY: f"{suite.project}: {feature}: {story}" if story else "",
    }
    kept = [label for label in labels if label.get("name") not in dropped]
    if not _value(kept, "severity"):
        assigned["severity"] = severity_of(suite.project, suite.category)
    added = [{"name": name, "value": value} for name, value in assigned.items() if value]
    return {**result, "labels": [*kept, *added]}


def _copy(source: Path, destination: Path) -> None:
    # 添付は多いので、同じファイルシステムのファイルは、写さずにハードリンクを作成する
    try:
        os.link(source, destination)
    except OSError:
        shutil.copyfile(source, destination)


def copy_results(source: Path, output: Path, suite: Suite) -> None:
    """source の結果と添付を output に写し、結果に階層と重大度のラベルを付ける。source は変更しない。"""
    output.mkdir(parents=True)
    for file in sorted(source.iterdir()):
        if not file.is_file():
            continue
        result: object = None
        if file.name.endswith("-result.json"):
            try:
                result = cast("object", json.loads(file.read_text(encoding="utf-8")))
            except (OSError, ValueError):
                result = None
        if isinstance(result, dict):
            labelled = relabel(cast("dict[str, object]", result), suite)
            # UTF-8 に変換できない文字を含む結果があるので、json.dumps の既定のエスケープで保存する
            (output / file.name).write_text(json.dumps(labelled), encoding="utf-8")
        else:
            _copy(file, output / file.name)
