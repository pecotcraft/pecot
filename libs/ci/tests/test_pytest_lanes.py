"""pytest で動かす project（githooks・ci）のテストスイートの振り分けを確かめる。

tests/ の全テストが、ちょうど 1 本のテストスイートの command に載っていることを見る。
載っていないテストは CI で動かず、2 本に載るテストは二重に動く。
各テストスイートは inputs を明示する。書かないと targetDefaults の `default`（project 全体）が当たり、
project のどの変更でもテストスイートが動く。
"""

from __future__ import annotations

import json
import shlex
from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

_REPO_ROOT = Path(__file__).resolve().parents[3]
_PROJECT_DIRS = (".githooks", "libs/ci")
_PROJECTS = {
    directory: json.loads((_REPO_ROOT / directory / "project.json").read_text(encoding="utf-8"))
    for directory in _PROJECT_DIRS
}
_LANES = {
    f"{directory}:{name}": target
    for directory, project in _PROJECTS.items()
    for name, target in project["targets"].items()
    if name.startswith("test-") and target["executor"] != "nx:noop"
}


def _directory(lane_name: str) -> str:
    return lane_name.split(":")[0]


def _target(lane_name: str) -> str:
    return lane_name.split(":")[1]


def _command_words(lane: dict) -> list[str]:
    return [word for word in shlex.split(lane["options"]["command"]) if word.endswith(".py")]


def _command_tests(lane: dict) -> list[str]:
    """テストスイートの command に載るテストのファイル名。"""
    return [Path(word).name for word in _command_words(lane)]


# 新しいテストのファイルは test-checks の glob で拾い、テストスイートへの未登録を見る確認を動かす。
_GLOB_LANE = "test-checks"
_TEST_GLOB = "{projectRoot}/tests/test_*.py"
_BROAD_INPUTS = {
    "default",
    "production",
    "{projectRoot}/**/*",
    "{projectRoot}/tests/**/*",
    "{projectRoot}/tests/*",
}


@allure.title("{directory} の test の起点の target は、すべてのテストスイートをまとめて実行する")
@pytest.mark.parametrize("directory", _PROJECT_DIRS)
def test_test_entry_bundles_exactly_the_lanes(directory: str) -> None:
    """`project.json` の `test` の target のテストです。executor が `nx:noop` で、`dependsOn` が `test-` で始まるテストスイートの集合と一致することを確認します。"""
    with given_step("project.json に test の target がある"):
        project = _PROJECTS[directory]

    with when_step("test の target を読む"):
        entry = project["targets"]["test"]

    with then_step("executor が nx:noop で、全テストスイートを依存に持つ"):
        assert entry["executor"] == "nx:noop"
        assert {f"{directory}:{name}" for name in entry["dependsOn"]} == {
            name for name in _LANES if _directory(name) == directory
        }


@allure.title("{directory} の tests の各テストのファイルは、ちょうど 1 つのテストスイートに載る")
@pytest.mark.parametrize("directory", _PROJECT_DIRS)
def test_every_test_file_is_in_exactly_one_lane(directory: str) -> None:
    """project の `tests` にあるすべての `test_*.py` と、テストスイートの command に載るファイルのテストです。載っていないファイルも二重に載っているファイルも存在せず、2 つの一覧が一致することを確認します。"""
    with given_step("tests/ のテストのファイルと、各テストスイートの command がある"):
        tests_dir = _REPO_ROOT / directory / "tests"
        lanes = [lane for name, lane in _LANES.items() if _directory(name) == directory]

    with when_step("tests/ のファイルと、テストスイートの command に載るテストを集める"):
        on_disk = {path.name for path in tests_dir.glob("test_*.py")}
        listed = [name for lane in lanes for name in _command_tests(lane)]

    with then_step("すべてのテストがちょうど 1 つのテストスイートに載る"):
        assert sorted(listed) == sorted(on_disk), (
            f"載っていない: {sorted(on_disk - set(listed))}、"
            f"二重に載っている: {sorted({n for n in listed if listed.count(n) > 1})}"
        )


@allure.title("{lane_name} の command は、各テストを project の tests からのパスで指定する")
@pytest.mark.parametrize("lane_name", sorted(_LANES))
def test_command_names_the_full_path_of_each_test(lane_name: str) -> None:
    """テストスイートの command に書かれたテストのパスのテストです。すべてのパスが `<project>/tests/<ファイル名>` の形で、実際にファイルが存在することを確認します。"""
    with given_step(f"{lane_name} のテストスイートがある"):
        lane = _LANES[lane_name]

    with when_step("テストスイートの command に書かれたテストのパスを読む"):
        words = _command_words(lane)

    with then_step("すべてのパスが project の tests からのパスで、実在するファイルを指す"):
        for word in words:
            assert word == f"{_directory(lane_name)}/tests/{Path(word).name}", (
                f"{lane_name}: {word}"
            )
            assert (_REPO_ROOT / word).is_file(), f"{lane_name}: {word} が無い"


@allure.title("{lane_name} は、広い入力を使わず、必要な入力だけを宣言する")
@pytest.mark.parametrize("lane_name", sorted(_LANES))
def test_lane_declares_narrow_inputs(lane_name: str) -> None:
    """テストスイートの `inputs` のテストです。`default` などの広い入力を含まず、`test_*.py` の glob は `test-checks` だけが持ち、ほかのテストスイートは自分のテストのファイルを入力に挙げていることを確認します。"""
    with given_step(f"{lane_name} のテストスイートがある"):
        lane = _LANES[lane_name]

    with when_step("テストスイートの inputs を読む"):
        inputs = lane["inputs"]

    with then_step("広い入力が無く、重複せず、テストごとの入力がある"):
        assert not _BROAD_INPUTS & {i for i in inputs if isinstance(i, str)}
        assert (_TEST_GLOB in inputs) == (_target(lane_name) == _GLOB_LANE)
        assert len(inputs) == len({json.dumps(i, sort_keys=True) for i in inputs}), "重複した入力"
        if _target(lane_name) != _GLOB_LANE:
            for name in _command_tests(_LANES[lane_name]):
                assert f"{{projectRoot}}/tests/{name}" in inputs, (
                    f"{lane_name} の inputs に {name} が無い"
                )


@allure.title("{lane_name} は、共通の install の target を待つ")
@pytest.mark.parametrize("lane_name", sorted(_LANES))
def test_lane_waits_for_the_shared_install(lane_name: str) -> None:
    """テストスイートの `dependsOn` のテストです。`pecot` の project の `install` の target が含まれていることを確認します。"""
    with given_step(f"{lane_name} のテストスイートがある"):
        lane = _LANES[lane_name]

    with when_step("テストスイートの dependsOn を読む"):
        depends_on = lane["dependsOn"]

    with then_step("共有の install の target を待つ"):
        assert {"projects": ["pecot"], "target": "install"} in depends_on


@allure.title("githooks の test-checks のテストスイートは、text-rules の build を待つ")
def test_checks_lane_waits_for_the_text_rules_build() -> None:
    """githooks の `test-checks` の `dependsOn` のテストです。`test_check_text.py` が使う `libs/text-rules/dist` を作るため、`text-rules` の `build` の target が含まれていることを確認します。"""
    with given_step("githooks の test-checks のテストスイートがある"):
        lane = _LANES[".githooks:test-checks"]

    with when_step("テストスイートの dependsOn を読む"):
        depends_on = lane["dependsOn"]

    with then_step("text-rules の build の target を待つ"):
        assert {"projects": ["text-rules"], "target": "build"} in depends_on


@allure.title("{lane_name} は、共通の入力を使う")
@pytest.mark.parametrize("lane_name", sorted(_LANES))
def test_lane_uses_the_shared_inputs(lane_name: str) -> None:
    """テストスイートの `inputs` のテストです。`githooksTestGlobals` を含み、`githooksGraphInputs` は `test-nx-cache` など 3 つのテストスイートだけが含むことを確認します。"""
    with given_step(f"{lane_name} のテストスイートがある"):
        lane = _LANES[lane_name]

    with when_step("テストスイートの inputs を読む"):
        inputs = lane["inputs"]

    with then_step("共通の入力を使う"):
        assert "githooksTestGlobals" in inputs
        assert ("githooksGraphInputs" in inputs) == (
            _target(lane_name) in {"test-nx-cache", "test-nx-affected", "test-checks"}
        )
