#!/usr/bin/env bash
# リリースの前に、main のシステム統合テスト（system-integration.yml）の最新の実行が成功し、リリースする commit を含むことを確かめる。
# 最新の実行は、完了した実行から取り消された実行を除いた、run_number が最大のものにする。確かめられないときも失敗にする。
# 使い方: GH_TOKEN=... GITHUB_REPOSITORY=<owner>/<repo> check-main-system-integration.sh <sha>
set -euo pipefail

if [ "$#" -ne 1 ]; then
    echo "使い方: check-main-system-integration.sh <sha>" >&2
    exit 2
fi
sha="$1"

if ! runs=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/system-integration.yml/runs?branch=main&event=push&per_page=100"); then
    echo "::error::main のシステム統合テストの実行の一覧を取得できませんでした。"
    exit 1
fi
latest=$(jq -r '
    [.workflow_runs[] | select(.status == "completed" and .conclusion != "cancelled")]
    | max_by(.run_number) // empty
    | "\(.conclusion) \(.head_sha) \(.html_url)"' <<< "$runs")
if [ -z "$latest" ]; then
    echo "::error::$sha のシステム統合テストが終了していません。main の実行に、完了したものがありません。"
    exit 1
fi
read -r conclusion head_sha url <<< "$latest"
if [ "$conclusion" != "success" ]; then
    echo "::error::main のシステム統合テストの最新の実行が成功していません（$conclusion）: $url"
    exit 1
fi
if ! git merge-base --is-ancestor "$sha" "$head_sha"; then
    echo "::error::$sha のシステム統合テストが終了していません。完了した最新の実行は $head_sha です: $url"
    exit 1
fi
echo "main のシステム統合テストは成功しています: $url"
