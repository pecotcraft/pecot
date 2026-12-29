#!/bin/bash
# Bash のコマンドに `/tmp/<X>` のパスがあれば、`.pecot/work/` への保存を additionalContext で案内する。コマンドは止めない。

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "${SCRIPT_DIR%/*}/core/config-dispatcher.sh"
pecot_hook_enabled "tmp-path-warner" true || exit 0

[ "${PECOT_HOOK_TOOL_NAME:-}" = "Bash" ] || exit 0

source "${SCRIPT_DIR%/*}/core/hook-input.sh"
pecot_hook_command_reload
COMMAND="${PECOT_HOOK_COMMAND:-}"
[ -z "$COMMAND" ] && exit 0

# Claude Code の一時フォルダ（/tmp/claude-<uid>/）の下は、Claude Code が指定した保存先なので案内しない
SCRATCHPAD_ROOT=""
if [[ "${PECOT_HOOK_SCRATCHPAD_DIR:-}" =~ ^/tmp/claude-[^/]+/ ]]; then
    SCRATCHPAD_ROOT="${BASH_REMATCH[0]}"
fi

# `/tmp/<X>` のパスは、行頭・空白・引用符・`=` の後にあるものだけにする（`/tmpfs/…` や `/data/tmp/…` を除く）
FOUND=false
while IFS= read -r path; do
    path="/tmp/${path#*/tmp/}"
    [ -n "$SCRATCHPAD_ROOT" ] && [[ "$path" == "$SCRATCHPAD_ROOT"* ]] && continue
    FOUND=true
    break
done < <(grep -oE '(^|[[:space:]"'"'"'=])/tmp/[A-Za-z0-9._-][^[:space:]"'"'"']*' <<< "$COMMAND")
[ "$FOUND" = true ] || exit 0

# 調査のコマンドは案内しない。前置きのコマンドは、次の語で判定する
read -r FIRST_TOKEN SECOND_TOKEN _ <<< "$COMMAND"
case "$FIRST_TOKEN" in
    sudo|env|time|nice|nohup) FIRST_TOKEN="$SECOND_TOKEN" ;;
esac
case "$FIRST_TOKEN" in
    find|ls|du|df|stat|file|readlink|realpath) exit 0 ;;
esac

MESSAGE=$(hook_message warning 'the Bash command contains `/tmp/<X>`.
Work products of an agent or session are not visible to the user, so use `.pecot/work/<task ID>/<X>` instead.
- Example: `/tmp/release-smoke` -> `.pecot/work/655/release-smoke`
- System inspection (`find /tmp`, `ls /tmp`, etc.) and `/tmpfs` paths can be ignored
- A `/tmp/<path>` the user explicitly specified can be ignored.')

jq -n --arg msg "$MESSAGE" '{
  "hookSpecificOutput": {
    "hookEventName": "PreToolUse",
    "additionalContext": $msg
  }
}'
