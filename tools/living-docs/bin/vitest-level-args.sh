#!/usr/bin/env bash
set -euo pipefail

# PECOT_TEST_LEVELS の範囲のテストを選択する、vitest の引数を出力する。範囲の指定が無ければ、何も出力しない。
# PECOT_ADDED_TESTS（<リポのルートからのパス>:<行> の配列の JSON）があれば、そのテストだけを選択する。
# preParse は、タグで除外するファイルを読み込まないために指定する。
if [ -n "${PECOT_ADDED_TESTS:-}" ] && [ "${PECOT_TEST_LEVELS:-}" != only-system-integration ]; then
    echo "ERROR: PECOT_ADDED_TESTS は、PECOT_TEST_LEVELS=only-system-integration と一緒に指定します" >&2
    exit 2
fi

root="$(cd -P "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd -P)"
added_files() {
    [ -n "${PECOT_ADDED_TESTS:-}" ] || return 0
    # shellcheck disable=SC2016  # node へ渡す JS 本文
    ROOT="$root" node -e 'for (const test of JSON.parse(process.env.PECOT_ADDED_TESTS)) process.stdout.write(` ${process.env.ROOT}/${test}`)'
}

case "${PECOT_TEST_LEVELS:-}" in
    "") ;;
    exclude-system-integration) echo '--tags-filter=!system-integration' ;;
    only-system-integration)
        files=$(added_files)
        echo "--tags-filter=system-integration --experimental.preParse$files"
        ;;
    *)
        echo "ERROR: PECOT_TEST_LEVELS に指定できない値です: $PECOT_TEST_LEVELS" >&2
        echo "指定できる値: exclude-system-integration, only-system-integration" >&2
        exit 2
        ;;
esac
