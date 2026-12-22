"""CI の tests の job の一覧を、変更が届いたテストスイートの一覧と report-lanes.json の levels から作る。

job は、テストレベルと project の組ごとに 1 つ。コンポーネントテストは、すべての project で 1 つにする。
テスト環境・AWS の鍵を読むテストスイート（report-lanes.json の secrets）は、自分だけの job にする。
標準入力に list-test-lanes.sh の lanes（JSON）を渡すと、GITHUB_OUTPUT の形で 6 行を出力する。
`jobs`・`jobs_count` はすべての job、`test_jobs`・`test_count` は鍵を読まない job、`system_jobs`・`system_count` は鍵を読む job。
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import cast

from lanes import DEFAULT_LANES, SECRETS, TEST_LEVELS, levels_of, matrix, slug_of

# 自分の job を持つ project。ほかの project は OTHERS の job にまとめる。
GROUPS = ("pecot-workflow", "pecot-visual", "githooks", "ci")
OTHERS = "others"
# すべての project で 1 つの job にするテストレベル。
SINGLE_JOB_LEVEL = "component"


def group_of(project: str) -> str:
    return project if project in GROUPS else OTHERS


def home_level(levels: list[str]) -> str:
    """表に無いテストレベルのテストも実行する job のテストレベル。表のいちばん下の段で、表が空なら component。"""
    return levels[0] if levels else TEST_LEVELS[0]


def run_levels(levels: list[str], level: str) -> list[str]:
    """level の job が、テストスイートに PECOT_TEST_LEVEL で渡すテストレベル。

    home_level の job は、表に無いテストレベルも渡す。表に書き足す前のテストが、どの job でも実行されないことを防ぐ。
    その結果は level_results.py が見つけて、job を失敗させる。
    """
    if level != home_level(levels):
        return [level]
    return [level, *(other for other in TEST_LEVELS if other != level and other not in levels)]


def jobs_of(affected: list[str], report_lanes: object) -> list[dict[str, object]]:
    matrix(report_lanes)
    table: dict[str, dict[str, object]] = {}
    for index, entry in enumerate(cast("list[dict[str, object]]", report_lanes), start=1):
        if "results" in entry:
            table[f"{entry['project']}:{entry['target']}"] = {
                "project": entry["project"],
                "levels": levels_of(entry, index),
                "secrets": entry.get("secrets"),
            }
    unknown = sorted(set(affected) - set(table))
    if unknown:
        raise ValueError(f"report-lanes.json に無いテストスイートです: {', '.join(unknown)}")
    jobs: dict[tuple[int, str, str], dict[str, object]] = {}
    for lane in sorted(affected):
        entry = table[lane]
        levels = cast("list[str]", entry["levels"])
        # 鍵を読むテストスイートは、鍵をほかのテストに渡さないように、自分だけの job にする。
        secrets = cast("str | None", entry["secrets"]) or ""
        for level in sorted({*levels, home_level(levels)}, key=TEST_LEVELS.index):
            group = "" if level == SINGLE_JOB_LEVEL else group_of(cast("str", entry["project"]))
            name = " / ".join(part for part in (level, group, secrets) if part)
            job = jobs.setdefault(
                (TEST_LEVELS.index(level), group, secrets),
                {
                    "name": name,
                    "slug": slug_of(name.replace(" / ", "-")),
                    "level": level,
                    "lane": [],
                    "lanes": [],
                    **{secret: secret == secrets for secret in SECRETS},
                },
            )
            cast("list[str]", job["lane"]).append(f"{lane}@{'+'.join(run_levels(levels, level))}")
            cast("list[str]", job["lanes"]).append(lane)
    return [
        {
            **job,
            "lane": ",".join(cast("list[str]", job["lane"])),
            "lanes": ",".join(cast("list[str]", job["lanes"])),
        }
        for _, job in sorted(jobs.items())
    ]


def outputs(jobs: list[dict[str, object]]) -> list[str]:
    def line(name: str, value: object) -> str:
        return f"{name}={json.dumps(value, ensure_ascii=False, separators=(',', ':'))}"

    system = [job for job in jobs if any(job[secret] for secret in SECRETS)]
    tests = [job for job in jobs if job not in system]
    return [
        line("jobs", jobs),
        line("jobs_count", len(jobs)),
        line("test_jobs", tests),
        line("test_count", len(tests)),
        line("system_jobs", system),
        line("system_count", len(system)),
    ]


def main(argv: list[str]) -> int:
    path = Path(argv[1]) if len(argv) > 1 else DEFAULT_LANES
    try:
        affected = json.load(sys.stdin)
        if not isinstance(affected, list):
            raise ValueError("標準入力が、テストスイートの配列ではありません")
        names = [cast("dict[str, str]", item)["lane"] for item in cast("list[object]", affected)]
        jobs = jobs_of(names, json.loads(path.read_text(encoding="utf-8")))
    except (OSError, ValueError, KeyError, TypeError) as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 1
    print("\n".join(outputs(jobs)))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
