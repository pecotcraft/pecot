#!/usr/bin/env bash
# ボードを同期する Lambda のデプロイパッケージを作成する。
#   package-board-sync.sh <出力する zip の絶対パス>
set -euo pipefail

OUT="$1"
CI_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
(cd "$CI_DIR/src/board-sync" && zip -q -j "$OUT" handler.mjs)
