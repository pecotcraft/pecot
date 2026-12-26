#!/usr/bin/env bash
# claude・uv・pre-commit・pnpm のテストダブル。名前・引数・作業ディレクトリ・CLAUDE_CODE_PLUGIN_DIRS を記録して、終了コード 0 で終了する
name="$(basename "$0")"
echo "$name $* [cwd=$PWD] [plugins=${CLAUDE_CODE_PLUGIN_DIRS:-}]" >> "$RECORD_CALL_LOG"
# install-git-hooks.sh は、uv tool dir --bin のディレクトリの pre-commit を実行する
[ "$name $1 $2" = "uv tool dir" ] && dirname "$0"
exit 0
