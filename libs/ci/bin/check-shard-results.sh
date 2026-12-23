#!/usr/bin/env bash
# 分けて実行したテストスイートの結果の artifact が、分けた数だけあるかを確かめ、標準出力に `complete=true|false` を出す。
# 欠けた結果を、テストスイートの全部の結果としてまとめないために使う。足りないときも終了コードは 0 で、足りない名前を標準エラーに警告として出す。
# 引数: <slug> <分けた数>。env: GH_TOKEN・GITHUB_REPOSITORY・GITHUB_RUN_ID。
# SHARD_RESULTS_NAMES_FILE があれば、gh api の代わりにそのファイル（artifact の名前を 1 行に 1 つ）を読む。

set -euo pipefail

if [ $# -ne 2 ] || ! [[ $2 =~ ^[1-9][0-9]*$ ]]; then
    echo "usage: check-shard-results.sh <slug> <shards>" >&2
    exit 2
fi
slug=$1
shards=$2

if [ -n "${SHARD_RESULTS_NAMES_FILE:-}" ]; then
    names=$(cat "$SHARD_RESULTS_NAMES_FILE")
else
    names=$(gh api --paginate "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/artifacts?per_page=100" --jq '.artifacts[].name')
fi

missing=()
for ((i = 1; i <= shards; i++)); do
    name="allure-results-$slug-${i}of$shards"
    grep -qxF -- "$name" <<< "$names" || missing+=("$name")
done

if [ ${#missing[@]} -eq 0 ]; then
    echo "complete=true"
else
    echo "::warning::結果の artifact が足りないので、まとめません: ${missing[*]}" >&2
    echo "complete=false"
fi
