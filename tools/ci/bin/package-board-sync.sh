#!/usr/bin/env bash
# ボードを同期する Lambda のデプロイパッケージを作成する。handler.mjs と AWS SDK を、esbuild で handler.js にまとめる。
# 同じソースからは同じ内容の zip を作成する。内容が同じなら、CloudFormation は関数を更新しない。
#   package-board-sync.sh <出力する zip の絶対パス>
set -euo pipefail

OUT="$1"
CI_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# ソースマップの相対パスを同じにするため、tools/ci からの深さを固定する。
mkdir -p "$CI_DIR/build"
WORK="$(mktemp -d "$CI_DIR/build/XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

cd "$CI_DIR"
bash bin/run-pnpm.sh exec esbuild src/board-sync/handler.mjs \
    --bundle --minify --sourcemap --platform=node --target=node24 \
    --outfile="$WORK/handler.js"
# Lambda の実行ユーザーが読み取れる権限にする。
chmod 644 "$WORK/handler.js" "$WORK/handler.js.map"
# zip に保存する更新日時を固定する。
TZ=UTC touch -t 198001010000 "$WORK/handler.js" "$WORK/handler.js.map"
rm -f "$OUT"
TZ=UTC zip -q -X -j "$OUT" "$WORK/handler.js" "$WORK/handler.js.map"
