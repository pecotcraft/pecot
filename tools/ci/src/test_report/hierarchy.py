"""テストの結果の階層（製品・「共通」か「機能別」・種類・機能と、その下の段）と重大度を決め、結果の写しにラベルを付ける。

規約は .claude/rules/test-report-labels.md の「機能の階層」と「重大度」。
テストの実行中には機能の識別子だけを記録し、generate.py がレポートを作成するときに、すべてのテストスイートのラベルを付ける。
"""

from __future__ import annotations

import json
import os
import re
import shutil
from collections.abc import Mapping
from functools import cache
from pathlib import Path
from typing import NamedTuple, cast

_REPO_ROOT = Path(__file__).resolve().parents[4]
_PROJECTS_FILE = ".githooks/src/requirement-projects.json"
_FEATURES = "features"
_RECORDS_TARGET = "eval-records"
_MINOR_PROJECTS = frozenset(
    {"ci", "docs-site", "githooks", "ja-writing", "living-docs", "scenario-runs"}
)
_RELEASE = "release"
# 識別子の 2 番目の語（適用する範囲）ごとの、種類の名前。語の一覧は requirement-projects.json の scopes。
# 製品の全体を表す ALL は種類ではないので、この表に追加しない
SCOPES = {
    "SKILL": "スキル",
    "MCP": "コネクタ",
    "WORKFLOW": "ワークフロー",
    "ACTION": "action",
    "HOOK": "フック",
    "COMMAND": "コマンド",
    "SCREEN": "画面",
    "FUNCTION": "Lambda",
    "LIBRARY": "ライブラリ",
}
_WHOLE_PRODUCT = "ALL"
_COMMON = "共通"
_BY_FEATURE = "機能別"
# project の名前と異なる名前で表示する製品
_PRODUCT_NAMES = {"dev-skills": "開発スキル"}
_CUSTOMER_TESTS = "カスタマーテスト"
_PROGRAMMER_TESTS = "プログラマーテスト"
_LEVELS = {
    "component": "コンポーネントテスト",
    "component-integration": "コンポーネント統合テスト",
    "system": "システムテスト",
    "system-integration": "システム統合テスト",
}
# allure-pytest が、テストレベルのマークの名前を tag に記録する。同じ値が layer にある
_LEVEL_MARKS = frozenset(level.replace("-", "_") for level in _LEVELS)
# 階層のラベル。この順に、allurerc.mjs の groupBy に指定する
HIERARCHY = ("epic", "section", "scope", "feature", "group", "story", "scenario", "level")
# グラフの集計だけに使用するラベル
_CHART_FEATURE = "chartFeature"
_CHART_STORY = "chartStory"
_ASSIGNED = frozenset({*HIERARCHY, _CHART_FEATURE, _CHART_STORY})
_FEATURE_ID = re.compile(r"(?P<product>[A-Z_]+)-(?P<scope>[A-Z]+)-[A-Z0-9_]+")
_SCENARIO_TAG = re.compile(
    rf"@(?P<requirement>(?P<feature>{_FEATURE_ID.pattern})-[0-9]{{3,}})-[0-9]{{3,}}"
)
# 前のコミットの結果に tag として記録されている、振る舞いの項目の ID（PW-ISSUE-CREATE-01 など）
_BEHAVIOR_ID = re.compile(r"[A-Z][0-9A-Z]*-[0-9A-Z-]*-[0-9]{2,}")


class Suite(NamedTuple):
    """1 つのテストスイート。"""

    project: str
    target: str

    @property
    def category(self) -> str:
        return category_of(self.target)


def category_of(target: str) -> str:
    """nx の target の名前から、テストの分類を返す。"""
    if target == _RECORDS_TARGET or target.startswith(f"test-{_FEATURES}"):
        return _FEATURES
    return target.removeprefix("test-")


def severity_of(project: str, category: str) -> str:
    """重大度の表を上から読み、最初に当てはまった段階を返す。"""
    if project in _MINOR_PROJECTS:
        return "minor"
    if category == _RELEASE:
        return "blocker"
    return "normal"


def _read(path: Path) -> dict[str, object]:
    return cast("dict[str, object]", json.loads(path.read_text(encoding="utf-8")))


@cache
def products() -> dict[str, str]:
    """識別子の 1 番目の語から、製品の名前を引く表。"""
    listed = _read(_REPO_ROOT / _PROJECTS_FILE)
    codes = cast("dict[str, str]", listed["products"])
    directories = [*codes, *cast("list[str]", listed["projects"])]
    names = {
        directory: str(_read(_REPO_ROOT / directory / "project.json")["name"])
        for directory in directories
    }
    return {
        codes.get(directory, name.upper().replace("-", "_")): _PRODUCT_NAMES.get(name, name)
        for directory, name in names.items()
    }


def _labels(result: Mapping[str, object]) -> list[dict[str, object]]:
    raw = result.get("labels")
    entries = cast("list[object]", raw) if isinstance(raw, list) else []
    return [cast("dict[str, object]", entry) for entry in entries if isinstance(entry, dict)]


def _values(labels: list[dict[str, object]], name: str) -> list[str]:
    values = (label.get("value") for label in labels if label.get("name") == name)
    return [value for value in values if isinstance(value, str)]


def _value(labels: list[dict[str, object]], name: str) -> str:
    return next(iter(_values(labels, name)), "")


def _is_behavior_tag(label: Mapping[str, object]) -> bool:
    value = label.get("value")
    is_id = isinstance(value, str) and _BEHAVIOR_ID.fullmatch(value) is not None
    return label.get("name") == "tag" and is_id


def _is_level_tag(label: Mapping[str, object]) -> bool:
    return label.get("name") == "tag" and label.get("value") in _LEVEL_MARKS


def _below_feature(labels: list[dict[str, object]]) -> tuple[str, dict[str, str]]:
    """機能の識別子と、機能の下の段のラベル。"""
    tags = (_SCENARIO_TAG.fullmatch(tag) for tag in _values(labels, "tag"))
    scenario = next((found for found in tags if found), None)
    if scenario:
        identifier = scenario[0].removeprefix("@")
        below = {"group": _CUSTOMER_TESTS, "story": scenario["requirement"], "scenario": identifier}
        return scenario["feature"], below
    level = _LEVELS.get(_value(labels, "layer"), "")
    return _value(labels, "feature"), {"group": _PROGRAMMER_TESTS, "level": level}


def _below_product(scope: str) -> dict[str, str]:
    """識別子の 2 番目の語から決める、製品の下の段のラベル。一覧に無い語では、空にする。"""
    if scope == _WHOLE_PRODUCT:
        return {"section": _COMMON}
    name = SCOPES.get(scope)
    return {"section": _BY_FEATURE, "scope": name} if name else {}


def _place(labels: list[dict[str, object]]) -> dict[str, str]:
    """階層のラベル。製品・適用する範囲・機能のどれかが決まらない結果では、空にする。"""
    feature, below = _below_feature(labels)
    found = _FEATURE_ID.fullmatch(feature)
    product = products().get(found["product"]) if found else None
    section = _below_product(found["scope"]) if found else {}
    if product is None or not section:
        return {}
    placed = {"epic": product, **section, "feature": feature, **below}
    chart = f"{product}: {feature}"
    story = below.get("story")
    return {
        **placed,
        _CHART_FEATURE: chart,
        _CHART_STORY: f"{product}: {story}" if story else "",
    }


def relabel(result: Mapping[str, object], suite: Suite) -> dict[str, object]:
    """階層と重大度のラベルを付けた、結果の写しを返す。"""
    labels = [label for label in _labels(result) if not _is_level_tag(label)]
    # 階層を実行中に付けていた前のコミットの結果には、epic と、前の規約で決めた重大度と、振る舞いの項目の ID がある。
    # その重大度は、テストのコードに指定した重大度と区別できないので、今の規約で決め直す
    is_old = any(label.get("name") == "epic" for label in labels)
    if is_old:
        labels = [label for label in labels if not _is_behavior_tag(label)]
    dropped = _ASSIGNED | {"severity"} if is_old else _ASSIGNED
    assigned = _place(labels)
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


def copy_results(source: Path, output: Path, suite: Suite) -> list[str]:
    """source の結果と添付を output に写し、結果に階層と重大度のラベルを付ける。source は変更しない。

    製品・適用する範囲・機能のどれかが決まらない結果の fullName を返す。
    """
    output.mkdir(parents=True)
    unplaced: list[str] = []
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
            if not _value(_labels(labelled), "epic"):
                unplaced.append(str(labelled.get("fullName", file.name)))
            # UTF-8 に変換できない文字を含む結果があるので、json.dumps の既定のエスケープで保存する
            (output / file.name).write_text(json.dumps(labelled), encoding="utf-8")
        else:
            _copy(file, output / file.name)
    return unplaced
