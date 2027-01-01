"""dev_sources.py の fetch が結果を重ねる処理を、ディレクトリを渡して実行する。引数は <土台> <重ねる結果> <今の Scenario のキーと Rule の文の JSON>。"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[5] / "libs/repo/ci/src/test_report"))

import dev_sources  # noqa: E402

base, over, scenarios = (Path(argument) for argument in sys.argv[1:4])
if any(over.iterdir()):
    dev_sources.overlay_results(over, base)
dev_sources.apply_scenarios(base, json.loads(scenarios.read_text(encoding="utf-8")))
