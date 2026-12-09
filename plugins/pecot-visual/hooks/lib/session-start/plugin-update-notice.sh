#!/bin/bash
# 導入したプラグインが marketplace の clone の最新版より古いとき、更新の案内を 1 行 stdout に出す。読み取りだけで、ファイルを変えない。
# 対象は Claude Code の <plugins ルート>/cache/<mp>/<name>/<ver> の導入だけ。plugins ルートは CLAUDE_PLUGIN_ROOT の 3 階層上の cache の親。
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "${SCRIPT_DIR%/*}/core/config-dispatcher.sh"
source "${SCRIPT_DIR%/*}/core/hook-message.sh"
pecotv_hook_enabled "plugin-update-notice" true || exit 0
command -v jq >/dev/null 2>&1 || exit 0
ROOT="${CLAUDE_PLUGIN_ROOT:-}"; ROOT="${ROOT%/}"; [ -n "$ROOT" ] || exit 0
# dev 環境・直パスの導入は、更新の導線が無いので対象外。
case "$ROOT" in
*/cache/*/*/*) ;;
*) exit 0 ;;
esac
ver_dir="$ROOT"; name_dir="${ver_dir%/*}"; mp_dir="${name_dir%/*}"; cache_dir="${mp_dir%/*}"
plugins_dir="${cache_dir%/*}"
[ "${cache_dir##*/}" = "cache" ] && [ -f "${plugins_dir}/known_marketplaces.json" ] || exit 0
mp="${mp_dir##*/}"; name="${name_dir##*/}"
mp_clone=$(jq -r --arg mp "$mp" '.[$mp].installLocation // empty' "${plugins_dir}/known_marketplaces.json" 2>/dev/null)
[ -d "$mp_clone" ] || mp_clone="${plugins_dir}/marketplaces/${mp}"
update_hint="\`claude plugin update ${name}@${mp}\` (add -s project for a project-scope install)"
installed=$(jq -r '.version // empty' "${ROOT}/.claude-plugin/plugin.json" 2>/dev/null)
# dir 名とプラグイン名は一致しない（pecot-w → plugins/pecot-workflow）ので、marketplace.json の文字列の source から引く。
src=$(jq -r --arg n "$name" '.plugins[]|select(.name==$n)|.source|strings' "${mp_clone}/.claude-plugin/marketplace.json" 2>/dev/null | head -1)
[ -n "$src" ] || exit 0
latest=$(jq -r '.version // empty' "${mp_clone}/${src#./}/.claude-plugin/plugin.json" 2>/dev/null)
[ -n "$installed" ] && [ -n "$latest" ] || exit 0
# installed が古いときだけ通知する（clone を pull する前の逆向きを案内しない）。
# sort -V が使えない環境では head -1 が installed と一致せず、通知しない側に倒れる。
if [ "$installed" != "$latest" ] \
    && [ "$(printf '%s\n%s\n' "$installed" "$latest" | sort -V 2>/dev/null | head -1)" = "$installed" ]; then
    hook_message note "plugin update available: ${name} ${latest} (installed: ${installed}). Update: ${update_hint}"
fi
exit 0
