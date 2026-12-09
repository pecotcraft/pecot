# .githooks/lib/mcp-publish-common.sh（3 プラグインの publish-mcp-dist.sh が共有する関数）の検証。
# 各関数を子 bash で source して呼び、終了コードと出力を固定する。npm はスタブ、git は使い捨てリポで確かめる。
# shellcheck disable=SC2016

LIB="$BATS_TEST_DIRNAME/../../lib/mcp-publish-common.sh"

setup_file() {
    unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY \
        GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_PREFIX GIT_COMMON_DIR GIT_NAMESPACE
    unset NX_DRY_RUN PECOT_RELEASE_TEST_NPM_CACHE
}

setup() {
    bats_load_library pecot-bats
}

# 子 bash で lib を source してコードを実行し、出力を添付する。終了コードは status、標準出力と標準エラーは output に入る。
run_lib() {
    run_attached bash -c "set -euo pipefail; . '$LIB'; $1"
}

# 直前の run の終了コードと出力を名前を付けて保存し、Then で load_run により取り出す。
save_run() {
    declare -gA SAVED_STATUS SAVED_OUTPUT
    SAVED_STATUS["$1"]="$status"
    SAVED_OUTPUT["$1"]="$output"
}
load_run() {
    status="${SAVED_STATUS[$1]}"
    output="${SAVED_OUTPUT[$1]}"
}

# 使い捨てリポ用の git の作者。
use_git_author() {
    export GIT_AUTHOR_NAME="mcp-publish-common test" GIT_AUTHOR_EMAIL="mcp-publish-common-test@example.invalid"
    export GIT_COMMITTER_NAME="$GIT_AUTHOR_NAME" GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"
}

@test "sanitize_env が GIT_DIR と FORCE_COLOR を捨てる" {
    explains "\`mcp_publish_sanitize_env\` のテストです。\`GIT_DIR\` と \`FORCE_COLOR\` を設定して呼ぶと、どちらも空になることを確認します。"
    given_step "GIT_DIR と FORCE_COLOR を設定してから関数を呼ぶ手順を用意する"
    local code='export GIT_DIR=/x FORCE_COLOR=1; mcp_publish_sanitize_env; echo "[${GIT_DIR:-}][${FORCE_COLOR:-}]"'
    when_step "子 bash で手順を実行する"
    run_lib "$code"
    then_step "どちらの変数も空になる"
    assert_output "[][]"
}

@test "defaults が dry-run なし・build ありの初期値を置き、NX_DRY_RUN で dry-run が決まる" {
    explains "\`mcp_publish_defaults\` のテストです。初期値が dry-run なし・build ありで、\`NX_DRY_RUN\` が 1 のときだけ dry-run になることを確認します。"
    given_step "初期値を表示する手順と、dry-run の指定を変えた 2 つの手順を用意する"
    local code_default='mcp_publish_defaults; echo "$DRY_RUN $SKIP_BUILD [$VERSION] [$OUT_DIR]"'
    local code_on='NX_DRY_RUN=1; mcp_publish_defaults; echo "$DRY_RUN"'
    local code_off='NX_DRY_RUN=false; mcp_publish_defaults; echo "$DRY_RUN"'
    when_step "3 つの手順を子 bash で順に実行する"
    run_lib "$code_default"
    save_run default
    run_lib "$code_on"
    save_run on
    run_lib "$code_off"
    save_run off
    then_step "初期値は dry-run なし・build ありで、dry-run は指定が 1 のときだけ有効になる"
    load_run default
    assert_output "false false [] []"
    load_run on
    assert_output "true"
    load_run off
    assert_output "false"
}

@test "共通の 4 引数を解釈し、共通でない引数は呼び出し側に回す" {
    explains "\`mcp_publish_parse_arg\` のテストです。共通の 4 引数を解釈して変数に入れ、共通でない引数は 1 を返して呼び出し側に回すことを確認します。"
    given_step "共通の 4 引数を渡す手順と、共通でない引数を 1 つ渡す手順を用意する"
    local code_common='mcp_publish_defaults; for a in --version=1.2.3 --out-dir=/x/y --dry-run --skip-build; do mcp_publish_parse_arg "$a"; done; echo "$VERSION $OUT_DIR $DRY_RUN $SKIP_BUILD"'
    local code_other='mcp_publish_defaults; if mcp_publish_parse_arg --audit-record=x; then echo consumed; else echo passthrough; fi'
    when_step "2 つの手順を子 bash で順に実行する"
    run_lib "$code_common"
    save_run common
    run_lib "$code_other"
    save_run other
    then_step "共通の 4 引数は変数に反映され、共通でない引数は呼び出し側に回る"
    load_run common
    assert_output "1.2.3 /x/y true true"
    load_run other
    assert_output "passthrough"
}

@test "未対応の引数は、引数名と固有の引数を示して exit 1 になる" {
    explains "\`mcp_publish_unknown_arg\` のテストです。未対応の引数を渡すと exit 1 になり、引数名と使用可能な引数の一覧が文に出ることを確認します。"
    given_step "未対応の引数と固有の引数の一覧を渡す手順を用意する"
    local code='mcp_publish_unknown_arg --repo=o/n "|--audit-record=<path>"'
    when_step "子 bash で手順を実行する"
    run_lib "$code"
    then_step "終了コード 1 で、引数名と使用可能な引数の一覧を示す"
    assert_failure 1
    assert_output --partial "未対応の引数: --repo=o/n (使用可能: --version=<ver>|--out-dir=<dir>|--dry-run|--skip-build|--audit-record=<path>)"
}

@test "npm キャッシュの opt-in が無ければ通る" {
    explains "\`mcp_publish_check_npm_cache_opt_in\` のテストです。\`PECOT_RELEASE_TEST_NPM_CACHE\` を設定しない場合に通り、opt-in が空になることを確認します。"
    given_step "キャッシュの opt-in を設定しない状態で確認する手順を用意する"
    local code='DRY_RUN=false; mcp_publish_check_npm_cache_opt_in; echo "[$NPM_CACHE_OPT_IN]"'
    when_step "子 bash で手順を実行する"
    run_lib "$code"
    then_step "確認が通り、opt-in は空のままになる"
    assert_output "[]"
}

@test "npm キャッシュの opt-in が相対パスだと、変数名を示して exit 1 になる" {
    explains "\`mcp_publish_check_npm_cache_opt_in\` のテストです。\`PECOT_RELEASE_TEST_NPM_CACHE\` が相対パスの場合に、変数名を示して exit 1 になることを確認します。"
    given_step "dry-run でキャッシュの opt-in に相対パスを指定する手順を用意する"
    local code='DRY_RUN=true; mcp_publish_check_npm_cache_opt_in'
    when_step "相対パスの指定を付けて子 bash で手順を実行する"
    PECOT_RELEASE_TEST_NPM_CACHE=relative/path run_lib "$code"
    then_step "終了コード 1 で、絶対パスで指定するよう変数名を示す"
    assert_failure 1
    assert_output --partial "PECOT_RELEASE_TEST_NPM_CACHE は絶対パスで指定してください"
}

@test "実配布での npm キャッシュの opt-in は、検証用と示して exit 1 になる" {
    explains "\`mcp_publish_check_npm_cache_opt_in\` のテストです。dry-run でない実配布で opt-in を指定した場合に、検証用であると示して exit 1 になることを確認します。"
    given_step "dry-run でない実配布でキャッシュの opt-in に絶対パスを指定する手順を用意する"
    local code='DRY_RUN=false; mcp_publish_check_npm_cache_opt_in'
    when_step "絶対パスの指定を付けて子 bash で手順を実行する"
    PECOT_RELEASE_TEST_NPM_CACHE=/abs/cache run_lib "$code"
    then_step "終了コード 1 で、検証用の指定と示す"
    assert_failure 1
    assert_output --partial "検証用です"
}

@test "dry-run での絶対パスの npm キャッシュの opt-in は通る" {
    explains "\`mcp_publish_check_npm_cache_opt_in\` のテストです。dry-run で絶対パスの opt-in を指定した場合に通り、指定のパスが変数に入ることを確認します。"
    given_step "dry-run でキャッシュの opt-in に絶対パスを指定する手順を用意する"
    local code='DRY_RUN=true; mcp_publish_check_npm_cache_opt_in; echo "$NPM_CACHE_OPT_IN"'
    when_step "絶対パスの指定を付けて子 bash で手順を実行する"
    PECOT_RELEASE_TEST_NPM_CACHE=/abs/cache run_lib "$code"
    then_step "確認が通り、指定のパスが変数に反映される"
    assert_output "/abs/cache"
}

@test "out-dir にリポ配下・中身のあるディレクトリ・ファイル・親の不在を指定すると拒否し、symlink の親は実体のパスで通す" {
    explains "\`mcp_publish_validate_out_dir\` のテストです。リポ配下・中身のあるディレクトリ・ファイル・親の不在は拒否し、空の指定・symlink の親・空のディレクトリは通すことを確認します。"
    local tmp="$BATS_TEST_TMPDIR" fake_repo
    given_step "リポに見立てたディレクトリと、中身のある・ファイル・symlink などの指定先を用意する"
    mkdir -p "$tmp/repo/inner" "$tmp/outside-full" "$tmp/real-parent" "$tmp/empty-dir"
    touch "$tmp/outside-full/keep" "$tmp/a-file"
    ln -s "$tmp/real-parent" "$tmp/link-parent"
    fake_repo="$(cd "$tmp/repo" && pwd -P)"
    ln -s "$fake_repo/inner" "$tmp/link-into-repo"

    check_out_dir() {
        run_lib "REPO_ROOT='$fake_repo'; OUT_DIR='$1'; mcp_publish_validate_out_dir; echo \"\$OUT_DIR\""
    }
    when_step "9 通りの指定先を順に検証して、結果を保存する"
    check_out_dir ""
    save_run unset
    check_out_dir "$fake_repo/inner"
    save_run inside_repo
    check_out_dir "$fake_repo"
    save_run repo_root
    check_out_dir "$tmp/outside-full"
    save_run full_dir
    check_out_dir "$tmp/a-file"
    save_run a_file
    check_out_dir "$tmp/no-such-parent/child"
    save_run no_parent
    check_out_dir "$tmp/link-parent/new-dist"
    save_run link_parent
    check_out_dir "$tmp/empty-dir"
    save_run empty_dir
    check_out_dir "$tmp/link-into-repo"
    save_run link_into_repo
    then_step "リポ配下・中身のあるディレクトリ・ファイル・親の不在は拒否し、ほかは実体のパスで通す"
    load_run unset
    assert_success
    assert_output ""
    load_run inside_repo
    assert_failure 1
    assert_output --partial "リポジトリ ($fake_repo) の外を指定してください"
    load_run repo_root
    assert_failure 1
    load_run full_dir
    assert_failure 1
    assert_output --partial "不在か空のディレクトリのみ"
    load_run a_file
    assert_failure 1
    assert_output --partial "ディレクトリではありません"
    load_run no_parent
    assert_failure 1
    assert_output --partial "親ディレクトリがありません"
    load_run link_parent
    assert_success
    assert_output "$(cd "$tmp/real-parent" && pwd -P)/new-dist"
    load_run empty_dir
    assert_success
    assert_output "$(cd "$tmp/empty-dir" && pwd -P)"
    load_run link_into_repo
    assert_failure 1
}

@test "リリースの HEAD の確認が、タグと対象パスの差分に応じて、終える・続ける・止まる" {
    explains "\`mcp_publish_require_release_head\` のテストです。タグが無い場合は終了し、タグと差分の有無に応じて続行または停止することを確認します。"
    given_step "1 件コミットのある使い捨ての git リポを用意する"
    use_git_author
    local repo="$BATS_TEST_TMPDIR/git-repo"
    mkdir -p "$repo/plugins/p"
    git init --quiet --initial-branch=main "$repo"
    echo a > "$repo/plugins/p/f"
    git -C "$repo" add -A > /dev/null 2>&1
    git -C "$repo" commit --quiet -m init > /dev/null 2>&1

    head_check() {
        run_lib "REPO_ROOT='$repo'; DRY_RUN=$1; mcp_publish_require_release_head p-v1 p plugins/p; echo continued"
    }
    when_step "タグと差分の状態を変えながら、リリースの HEAD の確認を 6 回実行して結果を保存する"
    head_check false
    save_run no_tag
    head_check true
    save_run no_tag_dry_run
    git -C "$repo" tag p-v1
    head_check false
    save_run tagged
    echo b >> "$repo/plugins/p/f"
    head_check false
    save_run dirty
    head_check true
    save_run dirty_dry_run
    git -C "$repo" checkout --quiet -- plugins/p/f
    echo c > "$repo/unrelated"
    head_check false
    save_run unrelated_change
    then_step "タグが無ければ終えて、タグがあれば続け、対象パスに差分があると止まる"
    load_run no_tag
    assert_success
    assert_output --partial "スキップ: HEAD に p-v1 が無いため p のリリースではありません"
    refute_output --partial "continued"
    load_run no_tag_dry_run
    assert_success
    assert_output --partial "continued"
    load_run tagged
    assert_success
    assert_output --partial "continued"
    load_run dirty
    assert_failure 1
    assert_output --partial "plugins/p に未コミットの変更があります"
    load_run dirty_dry_run
    assert_success
    assert_output --partial "continued"
    load_run unrelated_change
    assert_success
    assert_output --partial "continued"
}

@test "make_dist が、out-dir を空にして DIST にし、指定が無ければ終了時に消し、終了コードを保つ" {
    explains "\`mcp_publish_make_dist\` のテストです。\`--out-dir\` は空にして残し、指定が無ければ一時ディレクトリを終了時に削除し、元の終了コードを保つことを確認します。"
    local tmp="$BATS_TEST_TMPDIR" auto_dist
    given_step "出力先を指定する手順と、指定しない手順と、終了コード 7 で終える手順を用意する"
    local code_out="OUT_DIR='$tmp/dist-out'; mkdir -p \"\$OUT_DIR\"; echo old > \"\$OUT_DIR/old\"; mcp_publish_make_dist; echo \"\$DIST \$(ls -A \"\$DIST\" | wc -l | tr -d ' ')\""
    local code_auto="OUT_DIR=''; mcp_publish_make_dist; echo \"\$DIST\" > '$tmp/auto-dist-path'"
    local code_exit="OUT_DIR=''; mcp_publish_make_dist; exit 7"
    when_step "3 つの手順を子 bash で順に実行する"
    run_lib "$code_out"
    save_run with_out_dir
    run_lib "$code_auto"
    save_run auto
    run_lib "$code_exit"
    save_run exit_code
    then_step "指定の出力先は空にして残し、指定が無ければ終了時に消し、元の終了コードを保つ"
    load_run with_out_dir
    assert_success
    assert_output "$tmp/dist-out 0"
    assert [ -d "$tmp/dist-out" ]
    load_run auto
    assert_success
    auto_dist="$(read_output "$tmp/auto-dist-path")"
    assert [ ! -e "$auto_dist" ]
    load_run exit_code
    assert_failure 7
}

@test "write_shrinkwrap が shrinkwrap を作り、npm にタイムアウト・再試行・キャッシュの引数を渡す" {
    explains "\`mcp_publish_write_shrinkwrap\` のテストです。npm をスタブにして、shrinkwrap が作られ、opt-in の有無でキャッシュに関する引数が変わることを確認します。"
    local tmp="$BATS_TEST_TMPDIR" npm_args
    given_step "引数を記録して package-lock.json を作る npm のスタブと、出力先を用意する"
    mkdir -p "$tmp/bin" "$tmp/sw-dist"
    cat > "$tmp/bin/npm" << 'STUB_NPM'
#!/bin/bash
printf '%s\n' "$*" > "$NPM_STUB_LOG"
echo '{"lockfileVersion":3}' > package-lock.json
STUB_NPM
    chmod +x "$tmp/bin/npm"
    when_step "キャッシュの opt-in が無い場合と、ある場合で shrinkwrap の作成を順に実行する"
    export NPM_STUB_LOG="$tmp/npm.log"
    PATH="$tmp/bin:$PATH" run_lib "NPM_CACHE_OPT_IN=''; mcp_publish_write_shrinkwrap '$tmp/sw-dist'"
    save_run first
    rm -f "$tmp/sw-dist/npm-shrinkwrap.json"
    export NPM_STUB_LOG="$tmp/npm-2.log"
    PATH="$tmp/bin:$PATH" run_lib "NPM_CACHE_OPT_IN='$tmp/persist-cache'; mcp_publish_write_shrinkwrap '$tmp/sw-dist'"
    then_step "shrinkwrap が作られ、npm にタイムアウトと再試行を渡し、opt-in があるときだけキャッシュの引数を渡す"
    load_run first
    assert_success
    assert [ -f "$tmp/sw-dist/npm-shrinkwrap.json" ]
    assert [ ! -f "$tmp/sw-dist/package-lock.json" ]
    npm_args="$(read_output "$tmp/npm.log")"
    assert_regex "$npm_args" "--fetch-timeout=30000 --fetch-retries=1"
    assert_regex "$npm_args" "install --package-lock-only --ignore-scripts"
    refute_regex "$npm_args" "--prefer-offline"
    npm_args="$(read_output "$tmp/npm-2.log")"
    assert_regex "$npm_args" "--cache=$tmp/persist-cache --prefer-offline"
}
