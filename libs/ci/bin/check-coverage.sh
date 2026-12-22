#!/usr/bin/env bash
# テストレベルごとの実行が残した vitest の blob を、設定ごとに合わせて、カバレッジの閾値を判定する（使い方: check-coverage.sh）。
# blob は <project>/test-results/<target>/blob/<project からの設定のパスの / を __ にした名前>/ にある。
# 残すのは libs/interface-spec/src/vitest/test-level.ts の blobReporter。blob が 1 つも無ければ、何も判定せずに成功で終わる。
set -euo pipefail

ROOT="$(cd -P "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd -P)"
cd "$ROOT"
# 設定が、テストレベルを選ばない実行として閾値を持つようにする。
unset PECOT_TEST_LEVEL NX_TASK_TARGET_PROJECT NX_TASK_TARGET_TARGET

failed=()
count=0
shopt -s nullglob
for directory in plugins/*/test-results/*/blob/*/ libs/*/test-results/*/blob/*/ .githooks/test-results/*/blob/*/; do
    directory="${directory%/}"
    project="${directory%%/test-results/*}"
    name="$(basename "$directory")"
    config="$project/${name//__//}"
    target="$(basename "$(dirname "$(dirname "$directory")")")"
    label="$(basename "$project"):$target（$config）"
    count=$((count + 1))
    echo "==> カバレッジ: $label"
    if [ ! -f "$config" ]; then
        echo "ERROR: blob の名前から求めた設定がありません: $config" >&2
        failed+=("$label")
        continue
    fi
    ls "$directory"
    rc=0
    (cd "$(dirname "$config")" && node "$ROOT/node_modules/vitest/vitest.mjs" run --config "$(basename "$config")" \
        --merge-reports="$ROOT/$directory" --coverage --reporter=dot) || rc=$?
    [ "$rc" -eq 0 ] || failed+=("$label")
done

if [ "$count" -eq 0 ]; then
    echo "カバレッジを判定する blob はありません。"
    exit 0
fi
if [ "${#failed[@]}" -gt 0 ]; then
    echo "FAILED: カバレッジの判定が失敗しました:" >&2
    printf '  %s\n' "${failed[@]}" >&2
    exit 1
fi
echo "カバレッジの判定: $count 件が成功しました。"
