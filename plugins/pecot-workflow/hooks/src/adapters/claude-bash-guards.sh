#!/bin/bash
# Bash のコマンドの判定をまとめる。gh の検査で止めなければ、レビュー用の clone の自動許可を判定する（deny を allow より優先する）。
# 入力は、エントリの project-root.sh が export した PECOT_HOOK_*。結果は permissionDecision で返し、常に exit 0 にする

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "${SCRIPT_DIR%/*}/core/config-dispatcher.sh"
pecot_hook_enabled "claude-bash-guards" true || exit 0
export PECOT_PROJECT_ROOTS="$PECOT_HOOK_ENABLED_ROOTS"

output_decision_json() {
    jq -n --arg decision "$1" --arg reason "$2" '{"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": $decision, "permissionDecisionReason": $reason}}'
}

# 大きすぎるコマンドは export されず空になり、判定せずに通す
[ -n "${PECOT_HOOK_COMMAND:-}" ] || exit 0

CORE_DIR="${PLUGIN_HOOKS}/src/core"
if [ ! -d "$CORE_DIR" ]; then
    hook_message error "core script directory not found: $CORE_DIR" >&2
    exit 0
fi

export HOOK_COMMAND="$PECOT_HOOK_COMMAND"

OUTPUT=$("$CORE_DIR/gh-command-check.sh" 2>/dev/null)
if [ "$?" -eq 1 ]; then
    output_decision_json deny "$OUTPUT"
    exit 0
fi

OUTPUT=$("$CORE_DIR/reviewer-clone-allow.sh" 2>/dev/null)
if [ "$?" -eq 10 ]; then
    output_decision_json allow "$OUTPUT"
fi

exit 0
