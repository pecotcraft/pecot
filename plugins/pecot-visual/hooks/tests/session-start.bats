# session-start.sh のコンポーネント統合テスト。.pecotv が無いリポでは何も作らず、あるリポでは .gitignore を定義に書き直すことと、
# Node.js のバージョンの案内を確かめる。

# bats file_tags=feature:PV-HOOK-SESSION_START,component-integration

bats_require_minimum_version 1.5.0

unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY \
    GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_PREFIX GIT_COMMON_DIR GIT_NAMESPACE

HOOK="$BATS_TEST_DIRNAME/../session-start.sh"
ENSURE="$BATS_TEST_DIRNAME/../src/core/pecotv-gitignore-ensure.sh"
NODE_OLD_MESSAGE="pecotv: Node.js 0.0.0 は起動しません。"

setup_file() {
    bats_load_library pecot-bats
    command -v jq >/dev/null 2>&1 || fail "jq が無いためフックの JSON を読めない"
}

setup() {
    bats_load_library pecot-bats
}

# 親リポの GIT_DIR などが漏れると、一時リポの操作が親リポへ向く。
# そのためテストの git（_git）もフックの起動（_run_hook）も GIT_* を外して行う。
_GIT_ISOLATE=(env -u GIT_DIR -u GIT_WORK_TREE -u GIT_INDEX_FILE \
    -u GIT_OBJECT_DIRECTORY -u GIT_ALTERNATE_OBJECT_DIRECTORIES)
_git() {
    "${_GIT_ISOLATE[@]}" git "$@"
}
# フックを GIT_* 隔離下で起動する。VAR=val を引数前置きで渡せる（例: _run_hook CLAUDE_PROJECT_DIR=...）。
_run_hook() {
    "${_GIT_ISOLATE[@]}" "$@" bash "$HOOK" </dev/null
}

# node を PATH 先頭のスタブで差し替える。checkNodeRuntime の判定そのものは cli 側のテストが担う。
# STUB_BLOCK は起動を拒む版の案内を出し、STUB_OK は何も出さない。
make_node_stubs() {
    STUB_BLOCK="$BATS_TEST_TMPDIR/stub-block"
    STUB_OK="$BATS_TEST_TMPDIR/stub-ok"
    mkdir -p "$STUB_BLOCK" "$STUB_OK"
    printf '#!/bin/sh\n' > "$STUB_BLOCK/node"
    printf 'printf "%%s" "Node.js 0.0.0 は起動しません。"\n' >> "$STUB_BLOCK/node"
    printf '#!/bin/sh\nexit 0\n' > "$STUB_OK/node"
    chmod +x "$STUB_BLOCK/node" "$STUB_OK/node"
}

@test ".pecotv が無いリポでは、何も作らずに 0 で終わる" {
    explains "\`.pecotv\` が無い git リポで \`session-start.sh\` を起動するテストです。終了コード 0 で終わり、\`.pecotv\` が作成されないことを確認します。"
    local proj="$BATS_TEST_TMPDIR/p"
    given_step ".pecotv を持たない git リポを用意する"
    mkdir -p "$proj"
    _git -C "$proj" init -q
    when_step "session-start.sh を動かす"
    run_attached --separate-stderr _run_hook CLAUDE_PROJECT_DIR="$proj"
    then_step "終了コード 0 で、.pecotv を作らない"
    assert_success
    assert [ ! -e "$proj/.pecotv" ]
}

@test "追跡していない .gitignore が定義と違うと、定義の内容へ書き直す" {
    explains "追跡していない \`.pecotv/.gitignore\` に別の内容が入ったリポのテストです。終了コード 0 で終わり、中身が \`pecotv-gitignore-ensure.sh --print\` の定義に書き直されることを確認します。"
    local proj="$BATS_TEST_TMPDIR/p" definition
    definition="$(bash "$ENSURE" --print)"
    given_step "追跡していない .pecotv/.gitignore に別の内容を書いた git リポを用意する"
    mkdir -p "$proj/.pecotv"
    _git -C "$proj" init -q
    echo "汚染" > "$proj/.pecotv/.gitignore"
    when_step "session-start.sh を動かす"
    run_attached --separate-stderr _run_hook CLAUDE_PROJECT_DIR="$proj"
    then_step "終了コード 0 で、中身を pecotv-gitignore-ensure.sh --print の定義に書き直す"
    assert_success
    local written
    written="$(read_output "$proj/.pecotv/.gitignore")"
    assert_equal "$written" "$definition"
}

@test "古い node では、systemMessage と additionalContext に起動しない旨を案内する" {
    explains "起動しない版の案内を返す \`node\` のスタブで起動するテストです。終了コード 0 で、\`systemMessage\` と \`hookSpecificOutput.additionalContext\` に同じ案内が入ることを確認します。"
    local proj="$BATS_TEST_TMPDIR/p"
    given_step "起動しない版の案内を返す node のスタブと、空のプロジェクトがある"
    mkdir -p "$proj"
    make_node_stubs
    when_step "スタブの node を PATH に置いて session-start.sh を動かす"
    run_attached --separate-stderr _run_hook CLAUDE_PROJECT_DIR="$proj" PATH="$STUB_BLOCK:$PATH"
    then_step "終了コード 0 で、systemMessage と hookSpecificOutput.additionalContext に同じ案内を入れる"
    assert_success
    assert_equal "$(jq -r '.systemMessage' <<< "$output")" "$NODE_OLD_MESSAGE"
    assert_equal "$(jq -r '.hookSpecificOutput.hookEventName' <<< "$output")" "SessionStart"
    assert_equal "$(jq -r '.hookSpecificOutput.additionalContext' <<< "$output")" "$NODE_OLD_MESSAGE"
}

@test "許可する版の node では、何も出さずに 0 で終わる" {
    explains "何も出力しない \`node\` のスタブで起動するテストです。許可する版の場合に、終了コード 0 で標準出力が空であることを確認します。"
    local proj="$BATS_TEST_TMPDIR/p"
    given_step "何も出力しない node のスタブと、空のプロジェクトがある"
    mkdir -p "$proj"
    make_node_stubs
    when_step "スタブの node を PATH に置いて session-start.sh を動かす"
    run_attached --separate-stderr _run_hook CLAUDE_PROJECT_DIR="$proj" PATH="$STUB_OK:$PATH"
    then_step "終了コード 0 で、何も出さない"
    assert_success
    refute_output
}
