#!/usr/bin/env bash
# SessionStart hook: .pecotv があるリポジトリに .pecotv/.gitignore を作成し、Node.js のバージョンの案内を出力する。
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
"${SCRIPT_DIR}/src/core/project-roots.sh" | while IFS= read -r root; do
    [ -d "$root/.pecotv" ] || continue
    CLAUDE_PROJECT_DIR="$root" "${SCRIPT_DIR}/src/core/pecotv-gitignore-ensure.sh" </dev/null >/dev/null 2>&1 || true
done

# MCP のサーバが node の版で起動を拒むとき、Claude Code では failed と見えるだけなので、理由を systemMessage と additionalContext に出す。
# shellcheck source=src/core/node-runtime-notice.sh
source "${SCRIPT_DIR}/src/core/node-runtime-notice.sh"
MESSAGE="$(pecotv_node_runtime_message "$(cd "${SCRIPT_DIR}/.." && pwd)" || true)"
[ -n "$MESSAGE" ] || exit 0
NOTICE="pecotv: ${MESSAGE}"
if command -v jq >/dev/null 2>&1; then
    jq -n --arg notice "$NOTICE" \
        '{hookSpecificOutput: {hookEventName: "SessionStart", additionalContext: $notice}, systemMessage: $notice}'
else
    printf '%s\n' "$NOTICE"
fi
