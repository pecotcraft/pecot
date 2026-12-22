#!/usr/bin/env bash
# 引数のパス（cwd からのテストのファイルか、`/` で終わるディレクトリ）のテストレベルが、PECOT_TEST_LEVEL（`,` 区切り）に含まれるかを終了コードで返す。
# 0: 含まれるか、PECOT_TEST_LEVEL が無い。1: 含まれない。テストレベルは project の test-levels.txt で決まる（.claude/rules/test-levels.md）。
# 使い方: level-selected.sh <パス>
set -euo pipefail

if [ "$#" -ne 1 ]; then
    echo "usage: $(basename "$0") <パス>" >&2
    exit 2
fi
[ -n "${PECOT_TEST_LEVEL:-}" ] || exit 0

ROOT="$(cd -P "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd -P)"
# shellcheck source=../src/test_report/allure-result.sh
. "$ROOT/libs/ci/src/test_report/allure-result.sh"

path="$1"
suffix=""
[[ $path != */ ]] || suffix="/"
rel="$(realpath -m --relative-to="$ROOT" "$path")$suffix"
[[ ",$PECOT_TEST_LEVEL," == *",$(allure_result_layer "$rel" "$ROOT"),"* ]]
