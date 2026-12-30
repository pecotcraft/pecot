#!/usr/bin/env bash
# 標準入力のフックの入力から、対象の Git リポジトリのルートを決め、1 行に 1 つずつ出力する。
# pecot-workflow の hooks/src/core/project-root.sh と同じ順序にしている。
set -euo pipefail

# hook の外から引き継いだ GIT_DIR などが、別のリポジトリを指していても影響を受けない
_git_toplevel() {
    [ -n "$1" ] && [ -d "$1" ] || return 1
    env -u GIT_DIR -u GIT_WORK_TREE -u GIT_INDEX_FILE -u GIT_OBJECT_DIRECTORY \
        -u GIT_ALTERNATE_OBJECT_DIRECTORIES git -C "$1" rev-parse --show-toplevel 2>/dev/null
}

CWD=$(jq -r '.cwd // ""' 2>/dev/null) || CWD=""

for directory in "$CWD" "${CLAUDE_PROJECT_DIR:-}"; do
    if _git_toplevel "$directory"; then exit 0; fi
done

[ -n "${CLAUDE_PROJECT_DIR:-}" ] || exit 0
for child in "${CLAUDE_PROJECT_DIR%/}"/*/; do
    child="${child%/}"
    [ -e "$child/.git" ] && [ ! -L "$child" ] || continue
    _git_toplevel "$child" || true
done
