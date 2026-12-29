#!/bin/bash
# hook 入力の JSON を 1 回の jq で読み、PECOT_HOOK_* に export する。無い項目と型が違う項目は空文字にする。
# source されるため、このファイル自体は何も実行しない

# 上限を超えて export しなかったコマンドを、stdin の JSON から読み直す
pecot_hook_command_reload() {
    [ "${PECOT_HOOK_COMMAND_OVERSIZE:-}" = "1" ] || return 0
    PECOT_HOOK_COMMAND=$(jq -r '
        (.tool_input | if type == "object" then .command else "" end)
        | if type == "string" then . else "" end' 2>/dev/null) || PECOT_HOOK_COMMAND=""
}

# 環境変数 1 個が 128KiB を超えると、以後の execve がすべて失敗する。この値を超えるコマンドは export しない
PECOT_HOOK_COMMAND_MAX_BYTES=60000
export PECOT_HOOK_COMMAND_MAX_BYTES

pecot_hook_input_load() {
    local input="${1:-}" parsed="" size=0
    PECOT_HOOK_EVENT="" PECOT_HOOK_TOOL_NAME="" PECOT_HOOK_COMMAND="" PECOT_HOOK_CWD=""
    PECOT_HOOK_SKILL_NAME="" PECOT_HOOK_SOURCE="" PECOT_HOOK_SCRATCHPAD_DIR=""
    if [ -n "$input" ]; then
        parsed=$(printf '%s' "$input" | jq -r '
            def s: if type == "string" then . else "" end;
            (.tool_input | if type == "object" then . else {} end) as $ti
            | [ (.hook_event_name | s), (.tool_name | s), ($ti.command | s), (.cwd | s),
                ($ti.skill | s), (.source | s), (.scratchpad_dir | s) ]
            | @sh' 2>/dev/null) || parsed=""
    fi
    if [ -n "$parsed" ]; then
        eval "set -- $parsed"
        PECOT_HOOK_EVENT="$1" PECOT_HOOK_TOOL_NAME="$2" PECOT_HOOK_COMMAND="$3" PECOT_HOOK_CWD="$4"
        PECOT_HOOK_SKILL_NAME="$5" PECOT_HOOK_SOURCE="$6" PECOT_HOOK_SCRATCHPAD_DIR="$7"
    fi
    PECOT_HOOK_COMMAND_OVERSIZE=""
    # バイト数で測る（日本語は 1 文字 3 バイト）
    local LC_ALL=C
    size=${#PECOT_HOOK_COMMAND}
    if [ "$size" -gt "$PECOT_HOOK_COMMAND_MAX_BYTES" ]; then
        PECOT_HOOK_COMMAND_OVERSIZE=1
        export -n PECOT_HOOK_COMMAND
    else
        export PECOT_HOOK_COMMAND
    fi
    export PECOT_HOOK_COMMAND_OVERSIZE
    export PECOT_HOOK_EVENT PECOT_HOOK_TOOL_NAME PECOT_HOOK_CWD
    export PECOT_HOOK_SKILL_NAME PECOT_HOOK_SOURCE PECOT_HOOK_SCRATCHPAD_DIR
}
