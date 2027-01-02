#!/bin/bash
# 対象のリポジトリのブランチを git pull で最新にする。既定値は無効

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "${SCRIPT_DIR%/*}/core/config-dispatcher.sh"
pecot_hook_enabled "git-sync" false || exit 0

[ "${PECOT_HOOK_SOURCE:-}" = "compact" ] && exit 0

# 認証の入力を待ってセッションの開始を止めないように、HTTPS・SSH・Git Credential Manager の入力を無効にする。
# 空文字の GIT_ASKPASS は core.askPass も無効にする。
# WSL は、WSLENV に名前がある環境変数だけを、Windows 版の Git Credential Manager に渡す
export GIT_TERMINAL_PROMPT=0 GIT_ASKPASS='' GCM_INTERACTIVE=false
export GIT_SSH_COMMAND="${GIT_SSH_COMMAND:-ssh} -o BatchMode=yes"
export WSLENV="${WSLENV:+$WSLENV:}GCM_INTERACTIVE"

sync_repository() {
    local root="$1" branch output
    # worktree の .git はファイル
    if [ ! -e "$root/.git" ]; then
        hook_message warning "repository root not found: $root" >&2
        return 0
    fi
    git -C "$root" diff --quiet 2>/dev/null && git -C "$root" diff --staged --quiet 2>/dev/null || return 0
    branch=$(git -C "$root" branch --show-current 2>/dev/null)

    if output=$(cd "$root" && git pull 2>&1 </dev/null); then
        hook_message note "synced the branch with the remote (branch: $branch): $root"
    else
        printf '%s\n' "$output" >&2
    fi
}

while IFS= read -r root; do
    [ -n "$root" ] && sync_repository "$root"
done <<< "$PECOT_HOOK_ENABLED_ROOTS"
exit 0
