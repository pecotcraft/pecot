"""テストレポートを作成する run が main で実行するテストスイートの一覧を、JSON で出力する。引数は dev か release。"""

from __future__ import annotations

import importlib.util
import json
import sys
import tempfile
from collections.abc import Mapping
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "libs/ci/src/test_report"))

import dev_sources  # noqa: E402

HEAD, PREVIOUS = "a" * 40, "b" * 40
SUITE = "pecot-workflow:test-features-github"
REPORT_LANES = json.loads((ROOT / dev_sources.REPORT_LANES).read_text(encoding="utf-8"))


def dev_lanes() -> list[str]:
    """SUITE の結果だけが無い、前の開発版の run を持つ GitHub の代わりを渡して resolve を実行する。"""
    carried = {
        job["lane"]: {"commit": PREVIOUS, "run_id": 1}
        for job in dev_sources.report_matrix(REPORT_LANES)
        if job["lane"] != SUITE
    }

    def api(path: str, params: Mapping[str, str]) -> object:
        if params.get("event") == "workflow_run":
            return {"workflow_runs": []}
        if path.endswith("/test-report.yml/runs"):
            run = {
                "id": 1,
                "path": dev_sources.REPORT_PATH,
                "event": "push",
                "conclusion": "success",
                "head_sha": params["head_sha"],
                "head_repository": {"full_name": "o/r"},
            }
            return {"workflow_runs": [run] if params["head_sha"] == PREVIOUS else []}
        if path.endswith("/artifacts"):
            names = [dev_sources.LANE_LATEST, dev_sources.LANE_LATEST_INDEX]
            return {"artifacts": [{"name": name, "expired": False} for name in names]}
        return {"workflow_runs": []}

    def download(run_id: int, artifact: str, dest: Path) -> None:
        index = {"commit": PREVIOUS, "lanes": carried}
        (dest / "lane-latest-index.json").write_text(json.dumps(index), encoding="utf-8")

    with tempfile.TemporaryDirectory() as work:
        report = dev_sources.resolve(
            HEAD,
            [HEAD, PREVIOUS],
            REPORT_LANES,
            dev_sources.GitHub("o/r", api, download, Path(work)),
            list_lanes=lambda commit: [],
            is_ancestor=lambda old, new: True,
        )
    return [job["lane"] for job in report.jobs]


def release_lanes() -> list[str]:
    path = ROOT / "libs/ci/src/pages_site/release_sources.py"
    spec = importlib.util.spec_from_file_location("release_sources", path)
    if spec is None or spec.loader is None:
        raise ImportError(f"{path} を読めません")
    release_sources = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = release_sources
    spec.loader.exec_module(release_sources)
    unit = release_sources.Unit("pecot-workflow", "plugins/pecot-workflow", "v{version}")
    report = release_sources.report_release(
        ["v1.0.0"],
        [unit],
        commit_of=lambda tag: HEAD,
        is_ancestor=lambda old, new: True,
        read_lanes=lambda commit: REPORT_LANES,
        main="main",
    )
    return [job["lane"] for job in report.jobs]


side = sys.argv[1]
print(json.dumps(dev_lanes() if side == "dev" else release_lanes()))
