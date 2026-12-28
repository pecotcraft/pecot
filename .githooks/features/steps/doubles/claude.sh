#!/usr/bin/env bash
# claude のテストダブル。引数を claude-calls.log に記録し、claude-failures.txt にある対象の検証だけを失敗させる
directory="$(dirname "$0")/.."
echo "$*" >> "$directory/claude-calls.log"
target="${*: -1}"
echo "$target の検証の結果"
! grep -qxF -- "$target" "$directory/claude-failures.txt"
