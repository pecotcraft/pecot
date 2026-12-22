"""tests の job が残した Allure の結果を、job のテストレベルと report-lanes.json の levels に照らして確かめる。

check: job のテストスイートの結果が、すべて job のテストレベルのテストで、表のテストレベルの結果が 1 件以上あることを確かめる。
stage: job のテストスイートの結果を <out>/results に、カバレッジの blob を <out>/blobs に、リポのルートからのパスのまま写す。
merge: job ごとの artifact（level-results-<slug>）を、1 つの木 <out>/allure-results に合わせる。
結果のあるテストスイートの名前は、<out>/allure-results-index/allure-results-index.json（`{"lanes": [...]}`）に書く。
artifact の欠けた job があれば、何も書かずに失敗する。
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
from collections import Counter
from pathlib import Path
from typing import cast

from lanes import DEFAULT_LANES, TEST_LEVELS, levels_of, matrix

NO_LAYER = "（テストレベルなし）"
# stage が結果の木のルートに書く、job の印。merge が、artifact の欠けた job を見分ける。
JOB_FILE = "level-results.json"
# libs/interface-spec/src/vitest/test-level.ts の blobReporter が blob を残す場所。
BLOB_GLOBS = (
    "plugins/*/test-results/*/blob",
    "libs/*/test-results/*/blob",
    ".githooks/test-results/*/blob",
)
RESULTS_TREE = "allure-results"
INDEX_TREE = "allure-results-index"


def _table(report_lanes: object) -> dict[str, tuple[str, list[str]]]:
    matrix(report_lanes)
    return {
        f"{entry['project']}:{entry['target']}": (
            cast("str", entry["results"]),
            levels_of(entry, index),
        )
        for index, entry in enumerate(cast("list[dict[str, object]]", report_lanes), start=1)
        if "results" in entry
    }


def layers_of(results: Path) -> Counter[str]:
    """結果のディレクトリの `*-result.json` を、layer のラベルの値ごとに数える。"""
    counts: Counter[str] = Counter()
    for file in sorted(results.glob("*-result.json")):
        data = cast("object", json.loads(file.read_text(encoding="utf-8")))
        found = cast("dict[str, object]", data).get("labels") if isinstance(data, dict) else None
        labels = cast("list[dict[str, object]]", found or [])
        layers = [label.get("value") for label in labels if label.get("name") == "layer"]
        counts[layers[0] if layers and isinstance(layers[0], str) else NO_LAYER] += 1
    return counts


def check(level: str, lanes: list[str], report_lanes: object, root: Path) -> list[str]:
    """外れの文を返す。空なら、job の結果は job のテストレベルと表に合っている。"""
    table = _table(report_lanes)
    errors: list[str] = []
    for lane in lanes:
        if lane not in table:
            errors.append(f"{lane}: report-lanes.json に無いテストスイートです")
            continue
        results, levels = table[lane]
        counts = layers_of(root / results)
        for layer, count in sorted(counts.items()):
            if layer == level:
                continue
            if layer in TEST_LEVELS and layer not in levels:
                errors.append(
                    f"{lane}: report-lanes.json の levels に無い {layer} のテストが {count} 件あります。levels に {layer} を追加してください"
                )
            else:
                errors.append(
                    f"{lane}: {level} の job が、{layer} のテストを {count} 件実行しました。テストの実行が PECOT_TEST_LEVEL でテストを選んでいません"
                )
        if level in levels and counts[level] == 0:
            errors.append(
                f"{lane}: {level} のテストの結果が 1 件もありません（{results}）。テストが無ければ、report-lanes.json の levels から {level} を削除してください"
            )
    return errors


def index(report_lanes: object, root: Path) -> list[str]:
    return sorted(
        lane
        for lane, (results, _) in _table(report_lanes).items()
        if any((root / results).glob("*-result.json"))
    )


def stage(name: str, lanes: list[str], report_lanes: object, root: Path, out: Path) -> None:
    table = _table(report_lanes)
    shutil.rmtree(out, ignore_errors=True)
    results_out = out / "results"
    results_out.mkdir(parents=True)
    for lane in lanes:
        if lane not in table:
            raise ValueError(f"{lane}: report-lanes.json に無いテストスイートです")
        results = table[lane][0]
        if (root / results).is_dir():
            shutil.copytree(root / results, results_out / results, symlinks=True)
    text = json.dumps({"name": name, "lanes": lanes}, ensure_ascii=False) + "\n"
    (results_out / JOB_FILE).write_text(text, encoding="utf-8")
    for pattern in BLOB_GLOBS:
        for blob in sorted(root.glob(pattern)):
            shutil.copytree(blob, out / "blobs" / blob.relative_to(root))


def merge(jobs: object, report_lanes: object, source: Path, out: Path) -> list[str]:
    """artifact の欠けた job の名前を返す。空なら、木と index を書いた。"""
    if not isinstance(jobs, list):
        raise ValueError("job の一覧が配列ではありません")
    trees: list[Path] = []
    missing: list[str] = []
    for item in cast("list[object]", jobs):
        job = cast("dict[str, object]", item) if isinstance(item, dict) else {}
        name, slug = job.get("name"), job.get("slug")
        if not isinstance(name, str) or not isinstance(slug, str):
            raise ValueError("job の一覧の要素に name と slug の文字列が要ります")
        tree = source / f"level-results-{slug}"
        if (tree / JOB_FILE).is_file():
            trees.append(tree)
        else:
            missing.append(name)
    if missing:
        return missing
    shutil.rmtree(out, ignore_errors=True)
    merged = out / RESULTS_TREE
    merged.mkdir(parents=True)

    # artifact から来た木なので、リンクは辿らずに外す。
    def skipped(directory: str, names: list[str]) -> list[str]:
        return [name for name in names if name == JOB_FILE or (Path(directory) / name).is_symlink()]

    for tree in trees:
        shutil.copytree(tree, merged, symlinks=True, ignore=skipped, dirs_exist_ok=True)
    (out / INDEX_TREE).mkdir()
    text = json.dumps({"lanes": index(report_lanes, merged)}, ensure_ascii=False) + "\n"
    (out / INDEX_TREE / f"{INDEX_TREE}.json").write_text(text, encoding="utf-8")
    return []


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--report-lanes", type=Path, default=DEFAULT_LANES)
    parser.add_argument("--root", type=Path, default=Path.cwd())
    commands = parser.add_subparsers(dest="command", required=True)
    p_check = commands.add_parser("check", help="job の結果のテストレベルを確かめる")
    p_check.add_argument("--level", required=True, choices=TEST_LEVELS)
    p_check.add_argument("--lanes", required=True, help="`,` で区切ったテストスイートの名前")
    commands.add_parser("index", help="結果のあるテストスイートの名前を出す")
    p_stage = commands.add_parser("stage", help="job の結果と blob を、artifact に上げる場所へ写す")
    p_stage.add_argument("--name", required=True, help="job の名前")
    p_stage.add_argument("--lanes", required=True, help="`,` で区切ったテストスイートの名前")
    p_stage.add_argument("--out", required=True, type=Path)
    p_merge = commands.add_parser("merge", help="job ごとの結果を 1 つの木に合わせる")
    p_merge.add_argument(
        "--jobs-env",
        required=True,
        help="job の一覧（lanes の job の jobs の JSON）を持つ環境変数の名前",
    )
    p_merge.add_argument("--from", dest="source", required=True, type=Path)
    p_merge.add_argument("--out", required=True, type=Path)
    args = parser.parse_args(argv[1:])
    try:
        report_lanes = json.loads(args.report_lanes.read_text(encoding="utf-8"))
        if args.command == "index":
            print(json.dumps({"lanes": index(report_lanes, args.root)}, ensure_ascii=False))
            return 0
        if args.command == "stage":
            stage(
                args.name,
                [lane for lane in args.lanes.split(",") if lane],
                report_lanes,
                args.root,
                args.out,
            )
            return 0
        if args.command == "merge":
            missing = merge(
                json.loads(os.environ.get(args.jobs_env, "")), report_lanes, args.source, args.out
            )
            for name in missing:
                print(
                    f"::warning::{name} の結果の artifact が無いので、allure-results を作成しません"
                )
            return 1 if missing else 0
        errors = check(
            args.level, [lane for lane in args.lanes.split(",") if lane], report_lanes, args.root
        )
    except (OSError, ValueError) as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 1
    for error in errors:
        print(f"::error::{error}")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
