# publish-mcp-dist.sh のテストが使用する、git・npm・pnpm・gh のテストダブル。応答は libs/repo/ci/features/steps/doubles/ のファイルが返す。

MCP_PUBLISH_DOUBLES_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../features/steps/doubles" && pwd -P)"

# 4 つのコマンドのテストダブルを作業ディレクトリに配置し、PATH の先頭に追加する。
# npm install は、package.json のディレクトリから依存を探して写す。gh と pnpm は、呼び出しを記録する。
use_mcp_publish_doubles() { # <作業ディレクトリ> <依存がある package.json のディレクトリ>
    local bin="$1/bin"
    export GIT_DOUBLE="$1/git" GH_TEST_DOUBLE_DIR="$1/gh" RECORD_CALL_LOG="$1/pnpm-calls.log"
    export NPM_TEST_DOUBLE_DIR="$1/npm" NPM_TEST_DOUBLE_INSTALL="$2" NPM_TEST_DOUBLE_PACK=create
    mkdir -p "$bin" "$GIT_DOUBLE" "$GH_TEST_DOUBLE_DIR/assets" "$NPM_TEST_DOUBLE_DIR"
    : > "$GH_TEST_DOUBLE_DIR/calls.log"
    ln -s "$MCP_PUBLISH_DOUBLES_DIR/git.mjs" "$bin/git"
    ln -s "$MCP_PUBLISH_DOUBLES_DIR/npm.mjs" "$bin/npm"
    ln -s "$MCP_PUBLISH_DOUBLES_DIR/record-call.sh" "$bin/pnpm"
    ln -s "$MCP_PUBLISH_DOUBLES_DIR/gh-release.sh" "$bin/gh"
    export PATH="$bin:$PATH"
}

# git の応答を、リポジトリの状態に合わせて書き直す。呼び出しの記録は $GIT_DOUBLE/calls.log に残る。
respond_mcp_publish_git() { # <リポジトリ> <origin の URL> <HEAD のタグ> <git status の出力> <git status の対象のパス…>
    node "$MCP_PUBLISH_DOUBLES_DIR/publish-git.ts" "$GIT_DOUBLE/responses.json" "$@"
}
