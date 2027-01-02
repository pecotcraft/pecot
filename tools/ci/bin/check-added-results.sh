#!/usr/bin/env bash
# 追加したシステム統合テストのうち、パスした件数が、指定した件数より少なければ失敗する。
# bats の --filter は、一致するテストが無くても成功する。skipped のテストは、パスしたと数えない。
# 使い方: check-added-results.sh <project>:<target> <件数>
set -euo pipefail

lane="$1"
expected="$2"
results=$(jq -r --arg lane "$lane" '.[] | select("\(.project):\(.target)" == $lane) | .results // empty' tools/ci/src/test_report/report-lanes.json)
if [ -z "$results" ]; then
    echo "::error::$lane: report-lanes.json に結果のディレクトリがありません。"
    exit 1
fi
passed=0
if compgen -G "$results/*-result.json" > /dev/null; then
    # 1 つの Scenario Outline と it.for は複数の結果を出力する。Scenario の testCaseId は、行によらず識別子で決まる。
    passed=$(jq -s '[.[] | select(.status == "passed") | .testCaseId // .fullName] | unique | length' "$results"/*-result.json)
fi
echo "$lane: 追加したシステム統合テスト ${expected} 件、パスしたテスト ${passed} 件"
if [ "$passed" -lt "$expected" ]; then
    echo "::error::$lane: 追加したシステム統合テスト ${expected} 件のうち、パスしたものは ${passed} 件です。"
    exit 1
fi
