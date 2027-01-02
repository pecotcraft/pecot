#!/usr/bin/env bash
set -euo pipefail

# PECOT_TEST_LEVELS の範囲のテストを選択する、vitest の引数を出力する。範囲の指定が無ければ、何も出力しない。
# preParse は、タグで除外するファイルを読み込まないために指定する。
case "${PECOT_TEST_LEVELS:-}" in
    "") ;;
    exclude-system-integration) echo '--tags-filter=!system-integration' ;;
    only-system-integration) echo '--tags-filter=system-integration --experimental.preParse' ;;
    *)
        echo "ERROR: PECOT_TEST_LEVELS に指定できない値です: $PECOT_TEST_LEVELS" >&2
        echo "指定できる値: exclude-system-integration, only-system-integration" >&2
        exit 2
        ;;
esac
