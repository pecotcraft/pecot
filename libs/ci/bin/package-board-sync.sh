#!/usr/bin/env bash
# ボードを同期する Lambda のデプロイパッケージを作成する。handler.mjs と AWS SDK を、esbuild で handler.js にまとめる。
#   package-board-sync.sh <出力する zip の絶対パス>
set -euo pipefail

OUT="$1"
CI_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

cd "$CI_DIR"
bash bin/run-pnpm.sh exec esbuild src/board-sync/handler.mjs \
    --bundle --minify --sourcemap --platform=node --target=node24 \
    --log-level=warning --outfile="$WORK/handler.js"
# Lambda の実行ユーザーが読み取れる権限にする。
chmod 644 "$WORK/handler.js" "$WORK/handler.js.map"
zip -q -j "$OUT" "$WORK/handler.js" "$WORK/handler.js.map"
