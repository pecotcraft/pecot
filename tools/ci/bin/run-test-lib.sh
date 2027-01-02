#!/usr/bin/env bash
set -euo pipefail

# ci:test-lib のランナー。引数の pytest のファイルと、tests/ の vitest のファイルを実行する。
# 片方が失敗しても、もう片方を実行する。

if [ "$#" -eq 0 ]; then
    echo "usage: $(basename "$0") <pytest のファイル>..." >&2
    exit 2
fi

BIN_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$BIN_DIR/.." && pwd)"
results="${NX_TASK_TARGET_TARGET:+$PROJECT_DIR/test-results/$NX_TASK_TARGET_TARGET/allure-results}"

status=0
if [ "${PECOT_TEST_LEVELS:-}" = only-system-integration ]; then
    # pytest のテストは、システム統合テストを持たない
    if [ -n "$results" ]; then rm -rf "$results"; fi
else
    bash "$BIN_DIR/run-pytest.sh" "$@" || status=$?
fi

level_args="$(bash "$PROJECT_DIR/../living-docs/bin/vitest-level-args.sh")"

# vitest は、pytest が残した結果のディレクトリに追記する
# shellcheck disable=SC2086
bash "$BIN_DIR/run-pnpm.sh" --dir "$PROJECT_DIR" exec vitest run $level_args || status=$?

if [ -n "$results" ]; then
    bash "$PROJECT_DIR/src/test_report/step-gate.sh" "$results" || status=$?
fi
exit "$status"
