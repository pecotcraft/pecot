#!/bin/bash
# 計画のレビュー用の git clone を自動で許可する。
# HOOK_COMMAND が、対象のリポジトリの .pecot/work/<数字>/reviewer/<名前> に保存する単一の git clone なら、exit 10 と理由を返す。
# ほかは exit 0（判定なし）にする

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$SCRIPT_DIR/config-dispatcher.sh"
pecot_hook_enabled "reviewer-clone-allow" true || exit 0

CMD="${HOOK_COMMAND:-}"
if [ -z "$CMD" ]; then
    hook_message error "HOOK_COMMAND environment variable is required" >&2
    exit 2
fi

# 連結・展開・リダイレクト・パスの遡上を含むコマンドは対象外
case "$CMD" in
    *';'* | *'&'* | *'|'* | *'$'* | *'`'* | *'>'* | *'<'* | *'..'* | *$'\n'*) exit 0 ;;
esac

# --upload-pack や --template などで任意のコマンドを実行できるので、許可するオプションだけを列挙する
OPT_DEPTH='--depth(=[0-9]+|[[:space:]]+[0-9]+)'
OPT_BRANCH='--branch(=[A-Za-z0-9._/-]+|[[:space:]]+[A-Za-z0-9._/-]+)'
OPT_FILTER='--filter(=[A-Za-z0-9:._/-]+|[[:space:]]+[A-Za-z0-9:._/-]+)'
OPT_FLAG='--(single-branch|no-tags|quiet)'
OPT_ONE="(${OPT_DEPTH}|${OPT_BRANCH}|${OPT_FILTER}|${OPT_FLAG})"
OPT="(${OPT_ONE}[[:space:]]+)*"
URL='(https://[A-Za-z0-9._/:%-]+|git@[A-Za-z0-9._-]+:[A-Za-z0-9._/-]+)'
DEST_BODY='\.pecot/work/[0-9]+/reviewer/[A-Za-z0-9][A-Za-z0-9._-]*/?'

PREFIX_RE="^[[:space:]]*git[[:space:]]+clone[[:space:]]+${OPT}${URL}[[:space:]]+"
[[ "$CMD" =~ $PREFIX_RE ]] || exit 0
DEST="${CMD:${#BASH_REMATCH[0]}}"

# 相対パスは、コマンドを実行するディレクトリを起点にする
if [[ "$DEST" != /* ]]; then
    WORKING_DIR=$(cd "${PECOT_HOOK_CWD:-$PWD}" 2>/dev/null && pwd -P) || exit 0
    DEST="${WORKING_DIR}/${DEST#./}"
fi

# パスを正規表現に埋め込まないよう、対象のリポジトリのパスは文字列として比べる
while IFS= read -r root; do
    [ -n "$root" ] && [[ "$DEST" == "$root"/* ]] || continue
    if [[ "${DEST#"$root"/}" =~ ^${DEST_BODY}[[:space:]]*$ ]]; then
        hook_message note "reviewer-clone-allow: allowed automatically because this is a standard git clone into .pecot/work/<Issue number>/reviewer/"
        exit 10
    fi
done <<< "$PECOT_HOOK_ENABLED_ROOTS"

exit 0
