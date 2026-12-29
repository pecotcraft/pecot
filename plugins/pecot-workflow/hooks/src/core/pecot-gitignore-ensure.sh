#!/usr/bin/env bash
# .pecot/.gitignore を作成する。git が追跡しているファイルは、無関係のブランチに差が出るので書き換えない。
# 使い方: pecot-gitignore-ensure.sh [--print]。--print は、書かずに定義を標準出力に出力する
set -euo pipefail

_print_definition() {
    cat <<'GITIGNORE_EOF'
# pecot の設定だけを追跡し、生成物は管理外にする許可の一覧。
*
!/config/
/config/*
!/config/hooks-config.json
!/config/projects/
/config/projects/*
!/config/projects/*.json
GITIGNORE_EOF
}

if [[ "${1:-}" == "--print" ]]; then
    _print_definition
    exit 0
fi

[[ -z "${CLAUDE_PROJECT_DIR:-}" ]] && exit 0

PECOT_DIR="${CLAUDE_PROJECT_DIR}/.pecot"
TARGET="${PECOT_DIR}/.gitignore"

if [[ -f "$TARGET" ]] && command -v git >/dev/null 2>&1 \
    && git -C "$CLAUDE_PROJECT_DIR" ls-files --error-unmatch -- .pecot/.gitignore >/dev/null 2>&1; then
    exit 0
fi

mkdir -p "$PECOT_DIR"

# 並行発火でも空ファイルが生じないよう、一時ファイルへ書いて mv（同一 filesystem でアトミック）。
_TMP=$(mktemp "${PECOT_DIR}/.gitignore.XXXXXX")
trap 'rm -f "$_TMP"' EXIT

_print_definition > "$_TMP"
mv -f "$_TMP" "$TARGET"
