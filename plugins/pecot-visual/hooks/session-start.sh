#!/usr/bin/env bash
# SessionStart hook: .pecotv があるリポに限り .gitignore を書き、案内を JSON 1 個の additionalContext にまとめて出す。
# どの処理も冪等で index を変えないので、lock は張らない。処理を足すときは直列化の要否を見直す。
set -euo pipefail

PROJECT_DIR="${CLAUDE_PROJECT_DIR:-$(pwd)}"
# 末尾スラッシュを除去
PROJECT_DIR="${PROJECT_DIR%/}"
PECOTV_DIR="${PROJECT_DIR}/.pecotv"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -d "$PECOTV_DIR" ]; then
    CLAUDE_PROJECT_DIR="$PROJECT_DIR" "${SCRIPT_DIR}/lib/core/pecotv-gitignore-ensure.sh" || true
fi

# dispatcher は ${CLAUDE_PROJECT_DIR} で hooks-config.json を探すので、source の前に export する。
export CLAUDE_PROJECT_DIR="$PROJECT_DIR"
source "${SCRIPT_DIR}/lib/core/config-dispatcher.sh"

# MCP のサーバが node の版で起動を拒むとき、Claude Code では failed と見えるだけなので、理由を systemMessage と additionalContext に出す。
NODE_RUNTIME_MESSAGE=""
if pecotv_hook_enabled "node-runtime-notice" true; then
    # shellcheck source=lib/core/node-runtime-notice.sh
    source "${SCRIPT_DIR}/lib/core/node-runtime-notice.sh"
    NODE_RUNTIME_MESSAGE="$(pecotv_node_runtime_message "$(cd "${SCRIPT_DIR}/.." && pwd)" || true)"
fi
_HOOK_BODY_FILE="$(mktemp)"
exec 4>&1 >"$_HOOK_BODY_FILE"
_emit_session_start() {
    exec 1>&4
    local body notice context
    body="$(cat "$_HOOK_BODY_FILE")"
    rm -f "$_HOOK_BODY_FILE"
    notice=""
    [ -z "$NODE_RUNTIME_MESSAGE" ] || notice="pecotv: ${NODE_RUNTIME_MESSAGE}"
    context="$body"
    if [ -n "$notice" ]; then
        if [ -n "$body" ]; then context="${notice}"$'\n'"${body}"; else context="$notice"; fi
    fi
    [ -n "$context" ] || return 0
    if command -v jq >/dev/null 2>&1; then
        jq -n --arg notice "$notice" --arg ctx "$context" '
            {hookSpecificOutput: {hookEventName: "SessionStart", additionalContext: $ctx}}
            | if $notice != "" then .systemMessage = $notice else . end'
    else
        printf '%s\n' "$context"
    fi
}
trap _emit_session_start EXIT

# ensure の後に置く（ブランチを跨いだ直後に .gitignore が消えていても、判定が index だけで決まる）。
# source すると notice の `exit 0` で後ろの plugin-update-notice が飛ぶので、子プロセスで呼ぶ。
"${SCRIPT_DIR}/lib/session-start/gitignore-track-notice.sh" || true

"${SCRIPT_DIR}/lib/session-start/plugin-update-notice.sh" || true
