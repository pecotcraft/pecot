#!/usr/bin/env bash
# .pecotv/.gitignore を作成する。`--print` は、書かずに定義を標準出力に出す。
# 内容は、MCP サーバの cli/src/infra/_shared/draft-ignore.ts と同じにする。draft-ignore.test.ts が一致を確認する。
# git が追跡しているファイルは変更しない（利用者のブランチに差分を含めないため）。
set -euo pipefail

_print_definition() {
    cat <<'GITIGNORE_EOF'
# pecotv の生成物を管理外にする許可の一覧。追跡する設定は無い。
*
GITIGNORE_EOF
}

if [[ "${1:-}" == "--print" ]]; then
    _print_definition
    exit 0
fi

[[ -z "${CLAUDE_PROJECT_DIR:-}" ]] && exit 0

PECOTV_DIR="${CLAUDE_PROJECT_DIR}/.pecotv"
TARGET="${PECOTV_DIR}/.gitignore"

if [[ -f "$TARGET" ]] && command -v git >/dev/null 2>&1 \
    && env -u GIT_DIR -u GIT_WORK_TREE -u GIT_INDEX_FILE -u GIT_OBJECT_DIRECTORY -u GIT_ALTERNATE_OBJECT_DIRECTORIES \
        git -C "$CLAUDE_PROJECT_DIR" ls-files --error-unmatch -- .pecotv/.gitignore >/dev/null 2>&1; then
    exit 0
fi

mkdir -p "$PECOTV_DIR"

# 一時ファイルへ書き出してから、mv でアトミックに差し替える。
# 複数のフックが並行して実行されても、空ファイルは生じない（同一 filesystem で mv がアトミック）。
_TMP=$(mktemp "${PECOTV_DIR}/.gitignore.XXXXXX")
trap 'rm -f "$_TMP"' EXIT

_print_definition > "$_TMP"
mv -f "$_TMP" "$TARGET"
