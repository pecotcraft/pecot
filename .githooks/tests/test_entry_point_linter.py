"""check-entry-point-logic.sh のユニットテスト（test_entry_point_linter.bats 移植）。"""

from __future__ import annotations

from pathlib import Path

import allure
import pytest
from scenario import given_step, then_step, when_step

pytestmark = [allure.feature("GITHOOKS-HOOK-REPOSITORY_LAYOUT"), pytest.mark.component_integration]


@allure.title("正常なエントリポイントを渡すと、PASS を出力して成功で終わる")
def test_valid_entry_point_passes(script_dir: Path, tmp_path: Path, run_script) -> None:
    """`check-entry-point-logic.sh` に、`lib/` のスクリプトを呼ぶだけのエントリポイントを渡した場合のテストです。終了コード 0 で終わり、`PASS` を出力することを確認します。"""
    with given_step("lib/ のスクリプトを呼ぶだけのエントリポイントがある"):
        test_file = tmp_path / "good-entry.sh"
        test_file.write_text(
            "#!/bin/bash\n"
            "# Good entry point\n"
            'SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"\n'
            'LIB="$SCRIPT_DIR/src"\n'
            'source "$LIB/core/config.sh"\n'
            "INPUT=$(cat)\n"
            '"$LIB/core/handler.sh"\n'
            "exit 0\n"
        )
    with when_step("check-entry-point-logic.sh を実行する"):
        result = run_script(script_dir / "check-entry-point-logic.sh", str(test_file))
    with then_step("終了コード 0 で終わり、PASS を出力する"):
        assert result.returncode == 0
        assert "PASS" in (result.stdout + result.stderr)


@allure.title("エントリポイントに if 文のロジックがあると、違反の案内を出力して失敗で終わる")
def test_logic_violation_shows_guidance(script_dir: Path, tmp_path: Path, run_script) -> None:
    """エントリポイントに `if` 文のロジックがある場合のテストです。終了コード 1 で終わり、`VIOLATION` と、ルールと修正方法の案内を出力することを確認します。"""
    with given_step("if 文のロジックを含むエントリポイントがある"):
        test_file = tmp_path / "bad-entry.sh"
        test_file.write_text(
            '#!/bin/bash\nif [ -f /tmp/test ]; then\n    echo "logic in entry point"\nfi\n'
        )
    with when_step("check-entry-point-logic.sh を実行する"):
        result = run_script(script_dir / "check-entry-point-logic.sh", str(test_file))
    with then_step("終了コード 1 で終わり、違反と、ルールと修正方法の案内を出力する"):
        assert result.returncode == 1
        out = result.stdout + result.stderr
        assert "VIOLATION" in out
        assert "ルール:" in out
        assert "修正方法:" in out
        assert "lib/ 配下のスクリプトに移動してください" in out
