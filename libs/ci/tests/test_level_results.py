"""level_results.py（tests の job の結果の確かめ・写し・まとめ）のテスト。一時のディレクトリに結果のファイルを置いて実行する。"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import allure
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from attach import run_attached  # noqa: E402
from scenario import given_step, then_step, when_step  # noqa: E402

_SCRIPT = Path(__file__).resolve().parents[1] / "src/test_report/level_results.py"
_P = "plugins/p/test-results/test-cli/allure-results"
_Q = ".githooks/test-results/test-checks/allure-results"
_LANES = [
    {"project": "p", "target": "test-cli", "results": _P, "levels": ["component", "system"]},
    {"project": "githooks", "target": "test-checks", "results": _Q, "levels": ["component"]},
    {"project": "x", "target": "test-bash", "excluded": "対象外"},
]


def _write_lanes(root: Path) -> Path:
    path = root / "report-lanes.json"
    path.write_text(json.dumps(_LANES), encoding="utf-8")
    return path


def _result(root: Path, results: str, name: str, layer: str | None) -> None:
    labels = [] if layer is None else [{"name": "layer", "value": layer}]
    (root / results).mkdir(parents=True, exist_ok=True)
    (root / results / f"{name}-result.json").write_text(
        json.dumps({"labels": labels}), encoding="utf-8"
    )


def _run(root: Path, *args: str, env: dict[str, str] | None = None):
    command = [
        sys.executable,
        str(_SCRIPT),
        "--report-lanes",
        str(_write_lanes(root)),
        "--root",
        str(root),
        *args,
    ]
    return run_attached(command, capture_output=True, text=True, check=False, env=env)


def _files(root: Path) -> list[str]:
    return sorted(str(path.relative_to(root)) for path in root.rglob("*") if path.is_file())


@allure.title("job のテストレベルの結果だけがあると、確かめは成功で終わる")
def test_check_passes_when_every_result_has_the_job_level(tmp_path: Path) -> None:
    """`level_results.py check` のテストです。job のテストスイートの結果が、すべて job のテストレベルのテストである場合に、終了コード 0 で終わることを確認します。"""
    with given_step("component の結果だけを持つ 2 つのテストスイートがある"):
        _result(tmp_path, _P, "1", "component")
        _result(tmp_path, _Q, "1", "component")
    with when_step("component の job として結果を確かめる"):
        result = _run(
            tmp_path, "check", "--level", "component", "--lanes", "p:test-cli,githooks:test-checks"
        )
    with then_step("終了コード 0 で終わり、エラーを出力しない"):
        assert result.returncode == 0, result.stdout + result.stderr
        assert "::error::" not in result.stdout


@allure.title("{case}と、確かめは失敗し、{message}と出力する")
@pytest.mark.parametrize(
    ("case", "layers", "message"),
    [
        (
            "表に無いテストレベルの結果がある",
            ["component", "component-integration"],
            "levels に component-integration を追加してください",
        ),
        (
            "表にあるほかのテストレベルの結果がある",
            ["component", "system"],
            "PECOT_TEST_LEVEL でテストを選んでいません",
        ),
        (
            "テストレベルの無い結果がある",
            ["component", None],
            "PECOT_TEST_LEVEL でテストを選んでいません",
        ),
        ("表のテストレベルの結果が 1 件も無い", [], "component のテストの結果が 1 件もありません"),
    ],
)
def test_check_fails_on_results_outside_the_job_level(
    tmp_path: Path, case: str, layers: list[str | None], message: str
) -> None:
    """`level_results.py check` のテストです。job のテストレベルと違う結果がある場合と、表のテストレベルの結果が存在しない場合に、テストスイートの名前と理由を `::error::` で出力し、終了コード 1 で終わることを確認します。"""
    with given_step("job のテストレベルと合わない結果を持つテストスイートがある"):
        for index, layer in enumerate(layers):
            _result(tmp_path, _P, str(index), layer)
    with when_step("component の job として結果を確かめる"):
        result = _run(tmp_path, "check", "--level", "component", "--lanes", "p:test-cli")
    with then_step("終了コード 1 で終わり、テストスイートの名前と理由を出力する"):
        assert result.returncode == 1, result.stdout + result.stderr
        assert "::error::p:test-cli: " in result.stdout
        assert message in result.stdout


@allure.title("表に無いテストスイートを渡すと、確かめは失敗する")
def test_check_fails_on_unknown_lane(tmp_path: Path) -> None:
    """`level_results.py check` のテストです。`report-lanes.json` に結果の場所を持たないテストスイートを渡した場合に、表に存在しないことを出力し、終了コード 1 で終わることを確認します。"""
    with given_step("結果の場所を持たないテストスイートの名前がある"):
        lane = "x:test-bash"
    with when_step("そのテストスイートの結果を確かめる"):
        result = _run(tmp_path, "check", "--level", "component", "--lanes", lane)
    with then_step("終了コード 1 で終わり、表に無いことを出力する"):
        assert result.returncode == 1
        assert f"::error::{lane}: report-lanes.json に無いテストスイートです" in result.stdout


@allure.title("結果のあるテストスイートの名前だけを、index に出力する")
def test_index_lists_lanes_with_results(tmp_path: Path) -> None:
    """`level_results.py index` のテストです。結果のファイルを持つテストスイートの名前だけを、`lanes` の配列に出力することを確認します。"""
    with given_step("結果を持つテストスイートと、結果の無いテストスイートがある"):
        _result(tmp_path, _Q, "1", "component")
        (tmp_path / _P).mkdir(parents=True)
    with when_step("index を出力する"):
        result = _run(tmp_path, "index")
    with then_step("結果を持つテストスイートの名前だけを出力する"):
        assert result.returncode == 0, result.stderr
        assert json.loads(result.stdout) == {"lanes": ["githooks:test-checks"]}


@allure.title("job のテストスイートの結果と blob を、リポのルートからのパスのまま写す")
def test_stage_keeps_repo_relative_paths(tmp_path: Path) -> None:
    """`level_results.py stage` のテストです。job のテストスイートの結果とカバレッジの blob を、リポのルートからのパスのまま写し、ほかのテストスイートの結果を写さず、job の印のファイルを書くことを確認します。"""
    with given_step("2 つのテストスイートの結果と、blob と、前の実行の残りがある"):
        root, out = tmp_path / "repo", tmp_path / "out"
        root.mkdir()
        _result(root, _P, "1", "component")
        _result(root, _Q, "1", "component")
        blob = "plugins/p/test-results/test-cli/blob/cli__vitest.config.ts/component.json"
        (root / blob).parent.mkdir(parents=True)
        (root / blob).write_text("{}", encoding="utf-8")
        (out / "results").mkdir(parents=True)
        (out / "results" / "old.json").write_text("{}", encoding="utf-8")
    with when_step("1 つのテストスイートの job として結果を写す"):
        result = _run(
            root, "stage", "--name", "component", "--lanes", "p:test-cli", "--out", str(out)
        )
    with then_step("そのテストスイートの結果・blob・job の印だけがある"):
        assert result.returncode == 0, result.stderr
        assert _files(out) == [
            f"blobs/{blob}",
            "results/level-results.json",
            f"results/{_P}/1-result.json",
        ]
        job = json.loads((out / "results/level-results.json").read_text(encoding="utf-8"))
        assert job == {"name": "component", "lanes": ["p:test-cli"]}


@allure.title("結果の無いテストスイートの job でも、job の印を書く")
def test_stage_writes_job_file_without_results(tmp_path: Path) -> None:
    """`level_results.py stage` のテストです。結果のディレクトリが存在しないテストスイートの job でも、成功で終わり、job の印のファイルだけを書くことを確認します。"""
    with given_step("結果のディレクトリを持たないリポと、job の名前がある"):
        root, out = tmp_path / "repo", tmp_path / "out"
        root.mkdir()
    with when_step("結果を写す"):
        result = _run(root, "stage", "--name", "system", "--lanes", "p:test-cli", "--out", str(out))
    with then_step("成功で終わり、job の印だけがある"):
        assert result.returncode == 0, result.stderr
        assert _files(out) == ["results/level-results.json"]


def _artifact(source: Path, slug: str, results: str | None, name: str) -> None:
    tree = source / f"level-results-{slug}"
    tree.mkdir(parents=True)
    (tree / "level-results.json").write_text("{}", encoding="utf-8")
    if results is not None:
        _result(tree, results, name, "component")


_JOBS = [{"name": "component", "slug": "component"}, {"name": "system / p", "slug": "system-p"}]


@allure.title("すべての job の artifact があると、結果を 1 つの木に合わせ、index を書く")
def test_merge_combines_job_artifacts(tmp_path: Path) -> None:
    """`level_results.py merge` のテストです。同じテストスイートの結果を持つ 2 つの job の artifact を、1 つの木に合わせ、job の印を含めず、結果のあるテストスイートの名前を index に書くことを確認します。"""
    with given_step("同じテストスイートの結果を持つ 2 つの job の artifact がある"):
        source, out = tmp_path / "source", tmp_path / "out"
        _artifact(source, "component", _P, "1")
        _artifact(source, "system-p", _P, "2")
    with when_step("job の一覧を渡して、結果を合わせる"):
        env = {"JOBS_JSON": json.dumps(_JOBS), "PATH": "/usr/bin:/bin"}
        result = _run(
            tmp_path,
            "merge",
            "--jobs-env",
            "JOBS_JSON",
            "--from",
            str(source),
            "--out",
            str(out),
            env=env,
        )
    with then_step("2 つの job の結果が 1 つの木にあり、index にテストスイートの名前がある"):
        assert result.returncode == 0, result.stdout + result.stderr
        assert _files(out) == [
            "allure-results-index/allure-results-index.json",
            f"allure-results/{_P}/1-result.json",
            f"allure-results/{_P}/2-result.json",
        ]
        index = json.loads(
            (out / "allure-results-index/allure-results-index.json").read_text(encoding="utf-8")
        )
        assert index == {"lanes": ["p:test-cli"]}


@allure.title("artifact の欠けた job があると、結果を合わせずに失敗する")
def test_merge_fails_when_a_job_artifact_is_missing(tmp_path: Path) -> None:
    """`level_results.py merge` のテストです。job の一覧にある job の artifact が存在しない場合に、job の名前を警告に出力し、何も書かずに終了コード 1 で終わることを確認します。"""
    with given_step("2 つの job のうち、1 つの job の artifact だけがある"):
        source, out = tmp_path / "source", tmp_path / "out"
        _artifact(source, "component", _P, "1")
    with when_step("job の一覧を渡して、結果を合わせる"):
        env = {"JOBS_JSON": json.dumps(_JOBS), "PATH": "/usr/bin:/bin"}
        result = _run(
            tmp_path,
            "merge",
            "--jobs-env",
            "JOBS_JSON",
            "--from",
            str(source),
            "--out",
            str(out),
            env=env,
        )
    with then_step("終了コード 1 で終わり、欠けた job の名前を出力し、何も書かない"):
        assert result.returncode == 1
        assert (
            "::warning::system / p の結果の artifact が無いので、allure-results を作成しません"
            in result.stdout
        )
        assert not out.exists()
