#!/bin/bash
# hooks-config.json によるフックの有効・無効の判定。Usage: pecot_hook_enabled "<項目>" <既定値> || exit 0

_PECOT_CONFIG_DISPATCHER_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${_PECOT_CONFIG_DISPATCHER_DIR}/hook-message.sh"

# 対象のリポジトリと、その hooks-config.json を「key<TAB>value」の行にした内容。同じ添字が同じリポジトリを指す。
# 連想配列は bash 3.2（macOS 標準）に無いので使わない
_PECOT_HOOKS_ROOTS=()
_PECOT_HOOKS_CONFIGS=()

_pecot_hooks_config_load() {
    local root file lines
    while IFS= read -r root; do
        file="${PECOT_HOOKS_CONFIG_PATH:-${root:+${root}/.pecot/config/hooks-config.json}}"
        lines=""
        if [[ -f "$file" ]] && [[ -s "$file" ]] \
            && ! lines=$(jq -r 'if type == "object" then to_entries[] | [.key, (.value | if type == "string" then . else tojson end)] | @tsv else error("not an object") end' "$file" 2>/dev/null); then
            hook_message warning "failed to parse hooks-config.json; using the default values: $file" >&2
            lines=""
        fi
        _PECOT_HOOKS_ROOTS+=("$root")
        _PECOT_HOOKS_CONFIGS+=("$lines")
    done <<< "${PECOT_PROJECT_ROOTS-${CLAUDE_PROJECT_DIR:-}}"
}

# 対象のリポジトリのどれかで有効なら 0 を返す。有効なリポジトリは、1 行に 1 つずつ PECOT_HOOK_ENABLED_ROOTS へ入れる。
# 項目が無いか値が空なら既定値で判定する。対象のリポジトリが無いときも既定値で判定する
pecot_hook_enabled() {
    local hook_name="$1" default="$2" index key val value enabled=1
    PECOT_HOOK_ENABLED_ROOTS=""
    [[ ${#_PECOT_HOOKS_ROOTS[@]} -gt 0 ]] || _pecot_hooks_config_load
    for index in "${!_PECOT_HOOKS_ROOTS[@]}"; do
        value=""
        while IFS=$'\t' read -r key val; do
            if [[ "$key" == "$hook_name" ]]; then
                value="$val"
                break
            fi
        done <<< "${_PECOT_HOOKS_CONFIGS[index]}"
        if [[ "${value:-$default}" == "true" ]]; then
            enabled=0
            PECOT_HOOK_ENABLED_ROOTS+="${PECOT_HOOK_ENABLED_ROOTS:+$'\n'}${_PECOT_HOOKS_ROOTS[index]}"
        fi
    done
    return "$enabled"
}

# プラグイン内部リソースのルート。優先順位: 既設定の PLUGIN_HOOKS、CLAUDE_PLUGIN_ROOT/hooks、SCRIPT_DIR から逆算
if [ -z "${PLUGIN_HOOKS:-}" ]; then
    PLUGIN_HOOKS="${CLAUDE_PLUGIN_ROOT:+${CLAUDE_PLUGIN_ROOT}/hooks}"
fi
if [ -z "${PLUGIN_HOOKS:-}" ]; then
    PLUGIN_HOOKS="$(cd "${SCRIPT_DIR%/src/*}" && pwd)"
fi
