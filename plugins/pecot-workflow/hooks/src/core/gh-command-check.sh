#!/bin/bash
# gh pr create・gh issue create（別名の new を含む）と gh stack（view を除く）を検出する。--help・-h が付いた呼び出しは止めない。
# 入力は環境変数 HOOK_COMMAND。exit 0 = 許可、exit 1 + stdout = 止める理由、exit 2 + stderr = 内部エラー

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "${SCRIPT_DIR}/config-dispatcher.sh"
source "${SCRIPT_DIR}/mcp-guidance.sh"

if [ -z "$HOOK_COMMAND" ]; then
  hook_message error "HOOK_COMMAND environment variable is required" >&2
  exit 2
fi

[[ "$HOOK_COMMAND" == *gh* ]] || exit 0
FOUND=$(printf '%s\n' "$HOOK_COMMAND" | LC_ALL=C awk -f "${SCRIPT_DIR}/gh-command-check.awk")

if grep -qx pr <<< "$FOUND" && pecot_hook_enabled "gh-pr-create-check" true; then
  hook_message error "$(mcp_guidance_gh_pr_create)"
  exit 1
fi

if grep -qx issue <<< "$FOUND" && pecot_hook_enabled "gh-issue-create-check" true; then
  hook_message error "$(mcp_guidance_gh_issue_create)"
  exit 1
fi

if grep -qx stack <<< "$FOUND" && pecot_hook_enabled "gh-stack-check" true; then
  hook_message error "$(mcp_guidance_gh_stack)"
  exit 1
fi

exit 0
