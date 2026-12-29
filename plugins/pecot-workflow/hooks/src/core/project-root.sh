#!/bin/bash
# hook 入力の cwd から、対象の Git リポジトリを決める。1 つに決まれば CLAUDE_PROJECT_DIR も、そのリポジトリのルートにする。
# エントリは関数呼び出しを書けない（check-entry-point-logic.sh）ため、source 時に解決まで行う。Usage: source "$SCRIPT_DIR/src/core/project-root.sh" "$INPUT"

_PECOT_PROJECT_ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${_PECOT_PROJECT_ROOT_DIR}/hook-input.sh"

_pecot_git_toplevel() {
    local dir="$1"
    [ -n "$dir" ] && [ -d "$dir" ] || return 1
    env -u GIT_DIR -u GIT_WORK_TREE -u GIT_INDEX_FILE -u GIT_OBJECT_DIRECTORY \
        -u GIT_ALTERNATE_OBJECT_DIRECTORIES \
        git -C "$dir" rev-parse --show-toplevel 2>/dev/null
}

# 直下の Git リポジトリのルートを、名前の順に 1 行ずつ出力する。条件は cli/src/mcp/session-directory.ts の repositoryCandidates と同じ
_pecot_child_repositories() {
    local child toplevel
    for child in "${1%/}"/*/; do
        child="${child%/}"
        [ -e "${child}/.git" ] && [ ! -L "$child" ] || continue
        toplevel=$(_pecot_git_toplevel "$child") || continue
        [ "$toplevel" = "$(cd "$child" && pwd -P)" ] && printf '%s\n' "$toplevel"
    done
}

# 対象のリポジトリを、1 行に 1 つずつ PECOT_PROJECT_ROOTS に export する。対象が無ければ空にする
pecot_export_project_root() {
    local candidate toplevel
    for candidate in "${PECOT_HOOK_CWD:-}" "${CLAUDE_PROJECT_DIR:-}" "$PWD"; do
        toplevel=$(_pecot_git_toplevel "$candidate") || continue
        if [ -n "$toplevel" ]; then
            export CLAUDE_PROJECT_DIR="$toplevel" PECOT_PROJECT_ROOTS="$toplevel"
            return 0
        fi
    done
    for candidate in "${CLAUDE_PROJECT_DIR:-}" "${PECOT_HOOK_CWD:-}" "$PWD"; do
        [ -z "$candidate" ] || break
    done
    PECOT_PROJECT_ROOTS=$(_pecot_child_repositories "$candidate")
    export PECOT_PROJECT_ROOTS
}

pecot_hook_input_load "${1:-}"
pecot_export_project_root
