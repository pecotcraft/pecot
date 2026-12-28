#!/bin/bash
# SessionStart: .pecot/.gitignore の補完と git pull。素のテキストの出力は、merge-hook-outputs.sh が JSON にする
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
INPUT=$(cat)
source "$SCRIPT_DIR/src/core/project-root.sh" "$INPUT"

echo "$INPUT" | "$SCRIPT_DIR/src/core/merge-hook-outputs.sh" "$SCRIPT_DIR/src/session-start-common.sh"
