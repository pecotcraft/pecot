#!/bin/bash
# SessionStart: セッション開始時の処理。
# - .gitignore の補完・Git同期・セッション名。
# startup|clear|resume|fork|compact のとき起動する。
# compact では .gitignore の補完だけが動く（git-sync は compact で抜け、セッション名は startup・resume・fork だけ）。
# 出力（素のテキスト）は、merge-hook-outputs.sh で JSON にする。
# 3 本に分けていた旧エントリは中身が同じだったため、1 本にまとめた。
# session-title は JSON を出す。
# そのため、素テキストを出す session-start-common とは別のスクリプトとして渡す。
# merge-hook-outputs.sh はスクリプトごとに出力を判定する。同じスクリプト内では入り込む。
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
INPUT=$(cat)
source "$SCRIPT_DIR/lib/core/project-root.sh" "$INPUT"

echo "$INPUT" | "$SCRIPT_DIR/lib/core/merge-hook-outputs.sh" "$SCRIPT_DIR/lib/session-start-common.sh" "$SCRIPT_DIR/lib/core/session-title.sh"
