#!/bin/bash
# セッションの開始の処理。.pecot があるリポジトリの .pecot/.gitignore を補い、その後に git-sync を実行する
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "${SCRIPT_DIR}/core/config-dispatcher.sh"
pecot_hook_enabled "session-start-common" true || exit 0
export PECOT_PROJECT_ROOTS="$PECOT_HOOK_ENABLED_ROOTS"

# 同時に起動したほかのプロセスが実行中なら終了する。標準の macOS に flock は無いので、無ければロックを掛けない。
# mkdir などのロックは、フックが SIGKILL されると残り、以後の実行を止めるので使わない
if command -v flock >/dev/null 2>&1; then
    _LOCK_ID="$(printf '%s' "$PECOT_PROJECT_ROOTS" | cksum | cut -d' ' -f1)"
    exec 9>"${TMPDIR:-/tmp}/.session-start-common-${_LOCK_ID}.lock"
    flock -n 9 || exit 0
fi

while IFS= read -r root; do
    if [ -n "$root" ] && [ -d "${root%/}/.pecot" ]; then
        CLAUDE_PROJECT_DIR="$root" "${SCRIPT_DIR}/core/pecot-gitignore-ensure.sh" || true
    fi
done <<< "$PECOT_PROJECT_ROOTS"

"$SCRIPT_DIR/session-start/git-sync.sh"
