#!/usr/bin/env bash
# git のテストダブル。リポジトリのルートのパスだけに応答する
if [ "$*" != "rev-parse --show-toplevel" ]; then
  echo "git のテストダブルに応答が無い: $*" >&2
  exit 99
fi
cd "$(dirname "$0")/../repository" && pwd
