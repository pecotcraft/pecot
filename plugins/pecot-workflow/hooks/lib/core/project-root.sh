#!/bin/bash
# hooks の基準（CLAUDE_PROJECT_DIR）を、hook 入力の cwd の git toplevel に揃える。
# Bash ツールで別の worktree に cd した後も、CLI と同じ `.pecot/state` を読むため。
# エントリは関数呼び出しを書けない（check-entry-point-logic.sh）ため、source 時に解決まで行う。Usage: source "$SCRIPT_DIR/lib/core/project-root.sh" "$INPUT"

_PECOT_PROJECT_ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${_PECOT_PROJECT_ROOT_DIR}/hook-input.sh"

_pecot_git_toplevel() {
    local dir="$1"
    [ -n "$dir" ] && [ -d "$dir" ] || return 1
    env -u GIT_DIR -u GIT_WORK_TREE -u GIT_INDEX_FILE -u GIT_OBJECT_DIRECTORY \
        -u GIT_ALTERNATE_OBJECT_DIRECTORIES \
        git -C "$dir" rev-parse --show-toplevel 2>/dev/null
}

# 解決順は PECOT_HOOK_CWD → CLAUDE_PROJECT_DIR → pwd。どれも git 外なら CLAUDE_PROJECT_DIR を変えない。
pecot_export_project_root() {
    local candidate toplevel
    for candidate in "${PECOT_HOOK_CWD:-}" "${CLAUDE_PROJECT_DIR:-}" "$PWD"; do
        toplevel=$(_pecot_git_toplevel "$candidate") || continue
        if [ -n "$toplevel" ]; then
            export CLAUDE_PROJECT_DIR="$toplevel"
            return 0
        fi
    done
    return 0
}

pecot_hook_input_load "${1:-}"
pecot_export_project_root
