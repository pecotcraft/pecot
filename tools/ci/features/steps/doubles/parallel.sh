#!/usr/bin/env bash
# GNU parallel のテストダブル。bats が渡すコマンドを、標準入力のファイルごとに 1 つずつ順に実行する。{} はファイル、{#} は番号に置き換える。
set -uo pipefail

while [ "$#" -gt 0 ] && [ "$1" != -- ]; do shift; done
shift
template="$*"
number=0
status=0
while IFS= read -r file; do
    number=$((number + 1))
    command="${template//'{#}'/$number}"
    printf -v quoted '%q' "$file"
    bash -c "${command//'{}'/$quoted}" < /dev/null || status=1
done
exit "$status"
