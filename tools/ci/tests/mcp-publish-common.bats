# tools/ci/src/mcp-publish-common.sh（3 プラグインの publish-mcp-dist.sh が共有する関数）の検証。
# 手順は mcp-publish-common-steps.sh に書き、子 bash で呼んで終了コードと出力を固定する。npm と git はテストダブルに替える。

# bats file_tags=feature:CI-WORKFLOW-RELEASE,component-integration

CALL="$BATS_TEST_DIRNAME/call-bash-function.sh"
STEPS="$BATS_TEST_DIRNAME/mcp-publish-common-steps.sh"
. "$BATS_TEST_DIRNAME/mcp-publish-doubles.bash"

setup_file() {
    unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY \
        GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_PREFIX GIT_COMMON_DIR GIT_NAMESPACE
    unset NX_DRY_RUN PECOT_RELEASE_TEST_NPM_CACHE
}

setup() {
    bats_load_library pecot-bats
}

# 子 bash で手順のファイルを読んで <関数> <引数…> を呼び、出力を添付する。終了コードは status、標準出力と標準エラーは output に入る。
run_lib() {
    run_attached bash "$CALL" "$STEPS" "$@"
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

# リポの HEAD のタグと git status の出力を決める。
respond_git() { # <リポ> <HEAD のタグ> <git status の出力>
    respond_mcp_publish_git "$1" https://github.com/acme-labs/example-repo.git "$2" "$3" plugins/p
}

@test "sanitize_env が GIT_DIR と FORCE_COLOR を捨てる" {
    explains "\`mcp_publish_sanitize_env\` のテストです。\`GIT_DIR\` と \`FORCE_COLOR\` を設定して呼ぶと、どちらも空になることを確認します。"
    given_step "GIT_DIR と FORCE_COLOR が設定されている"
    export GIT_DIR=/x FORCE_COLOR=1
    when_step "子 bash で関数を実行し、2 つの変数を表示する"
    run_lib step_sanitize_env
    then_step "どちらの変数も空になる"
    assert_output "[][]"
}

@test "defaults が dry-run なし・build ありの初期値を置き、NX_DRY_RUN で dry-run が決まる" {
    explains "\`mcp_publish_defaults\` のテストです。初期値が dry-run なし・build ありで、\`NX_DRY_RUN\` が 1 のときだけ dry-run になることを確認します。"
    given_step "NX_DRY_RUN に指定する 2 つの値（1 と false）がある"
    local nx_dry_run_on=1 nx_dry_run_off=false
    when_step "初期値の表示と、2 つの値を指定した実行を子 bash で順に行う"
    run_lib step_defaults
    save_run default
    run_lib step_defaults_dry_run "$nx_dry_run_on"
    save_run on
    run_lib step_defaults_dry_run "$nx_dry_run_off"
    save_run off
    then_step "初期値は dry-run なし・build ありで、dry-run は指定が 1 のときだけ有効になる"
    load_run default
    assert_output "false false [] []"
    load_run on
    assert_output "true"
    load_run off
    assert_output "false"
}

@test "共通の 5 引数を解釈し、共通でない引数は呼び出し側に回す" {
    explains "\`mcp_publish_parse_arg\` のテストです。共通の 5 引数を解釈して変数に入れ、共通でない引数は 1 を返して呼び出し側に回すことを確認します。"
    given_step "共通の 5 引数と、共通でない引数が 1 つある"
    local common_args=(--version=1.2.3 --out-dir=/x/y --dry-run --skip-build --audit-record=/r.json) other_arg=--repo=o/n
    when_step "それぞれの引数を子 bash で順に解釈する"
    run_lib step_parse_args "${common_args[@]}"
    save_run common
    run_lib step_parse_arg_passthrough "$other_arg"
    save_run other
    then_step "共通の 5 引数は変数に反映され、共通でない引数は呼び出し側に回る"
    load_run common
    assert_output "1.2.3 /x/y true true /r.json"
    load_run other
    assert_output "passthrough"
}

@test "未対応の引数は、引数名と固有の引数を示して exit 1 になる" {
    explains "\`mcp_publish_unknown_arg\` のテストです。未対応の引数を渡すと exit 1 になり、引数名と使用可能な引数の一覧が文に出ることを確認します。"
    given_step "未対応の引数と、固有の引数の一覧がある"
    local unknown_arg=--repo=o/n own_args="|--own=<path>"
    when_step "子 bash で、2 つを渡して関数を実行する"
    run_lib mcp_publish_unknown_arg "$unknown_arg" "$own_args"
    then_step "終了コード 1 で、引数名と使用可能な引数の一覧を示す"
    assert_failure 1
    assert_output --partial "未対応の引数: --repo=o/n (使用可能: --version=<ver>|--out-dir=<dir>|--dry-run|--skip-build|--audit-record=<path>|--own=<path>)"
}

@test "npm キャッシュの opt-in が無ければ通る" {
    explains "\`mcp_publish_check_npm_cache_opt_in\` のテストです。\`PECOT_RELEASE_TEST_NPM_CACHE\` を設定しない場合に通り、opt-in が空になることを確認します。"
    given_step "dry-run でない実配布で、キャッシュの opt-in が設定されていない"
    unset PECOT_RELEASE_TEST_NPM_CACHE
    when_step "子 bash で確認の関数を実行する"
    run_lib step_npm_cache_opt_in false
    then_step "確認が通り、opt-in は空のままになる"
    assert_output "[]"
}

@test "npm キャッシュの opt-in が相対パスだと、変数名を示して exit 1 になる" {
    explains "\`mcp_publish_check_npm_cache_opt_in\` のテストです。\`PECOT_RELEASE_TEST_NPM_CACHE\` が相対パスの場合に、変数名を示して exit 1 になることを確認します。"
    given_step "キャッシュの opt-in に相対パスが設定されている"
    export PECOT_RELEASE_TEST_NPM_CACHE=relative/path
    when_step "dry-run で、子 bash で確認の関数を実行する"
    run_lib step_npm_cache_opt_in true
    then_step "終了コード 1 で、絶対パスで指定するよう変数名を示す"
    assert_failure 1
    assert_output --partial "PECOT_RELEASE_TEST_NPM_CACHE は絶対パスで指定してください"
}

@test "実配布での npm キャッシュの opt-in は、検証用と示して exit 1 になる" {
    explains "\`mcp_publish_check_npm_cache_opt_in\` のテストです。dry-run でない実配布で opt-in を指定した場合に、検証用であると示して exit 1 になることを確認します。"
    given_step "キャッシュの opt-in に絶対パスが設定されている"
    export PECOT_RELEASE_TEST_NPM_CACHE=/abs/cache
    when_step "dry-run でない実配布で、子 bash で確認の関数を実行する"
    run_lib step_npm_cache_opt_in false
    then_step "終了コード 1 で、検証用の指定と示す"
    assert_failure 1
    assert_output --partial "検証用です"
}

@test "dry-run での絶対パスの npm キャッシュの opt-in は通る" {
    explains "\`mcp_publish_check_npm_cache_opt_in\` のテストです。dry-run で絶対パスの opt-in を指定した場合に通り、指定のパスが変数に入ることを確認します。"
    given_step "キャッシュの opt-in に絶対パスが設定されている"
    export PECOT_RELEASE_TEST_NPM_CACHE=/abs/cache
    when_step "dry-run で、子 bash で確認の関数を実行する"
    run_lib step_npm_cache_opt_in true
    then_step "確認が通り、指定のパスが変数に反映される"
    assert_output "[/abs/cache]"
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
        run_lib step_validate_out_dir "$fake_repo" "$1"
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
    explains "\`mcp_publish_require_release_head\` のテストです。タグが無い場合は終了し、タグと対象のパスの差分の有無に応じて、続行または停止することを確認します。"
    given_step "タグと差分の状態を決められる git のテストダブルがある"
    local repo="$BATS_TEST_TMPDIR/git-repo" git_calls
    use_mcp_publish_doubles "$BATS_TEST_TMPDIR/doubles" "$repo"
    respond_git "$repo" "" ""

    head_check() {
        run_lib step_require_release_head "$repo" "$1"
    }
    when_step "タグと差分の状態を変えながら、リリースの HEAD の確認を 5 回実行して結果を保存する"
    head_check false
    save_run no_tag
    head_check true
    save_run no_tag_dry_run
    respond_git "$repo" p-v1 ""
    head_check false
    save_run tagged
    respond_git "$repo" p-v1 " M plugins/p/f"
    head_check false
    save_run dirty
    head_check true
    save_run dirty_dry_run
    then_step "タグが無ければ終えて、タグがあれば続け、対象のパスに差分があると止まる。git status には、対象のパスだけを渡す"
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
    git_calls="$(read_output "$GIT_DOUBLE/calls.log")"
    assert_equal "$(grep ' status ' <<< "$git_calls" | sort -u)" "-C $repo status --porcelain -- plugins/p"
}

@test "make_dist が、out-dir を空にして DIST にし、指定が無ければ終了時に消し、終了コードを保つ" {
    explains "\`mcp_publish_make_dist\` のテストです。\`--out-dir\` は空にして残し、指定が無ければ一時ディレクトリを終了時に削除し、元の終了コードを保つことを確認します。"
    local tmp="$BATS_TEST_TMPDIR" auto_dist
    given_step "古いファイルの入った出力先と、一時ディレクトリのパスを書き出すファイルのパスがある"
    mkdir -p "$tmp/dist-out"
    echo old > "$tmp/dist-out/old"
    local auto_dist_path="$tmp/auto-dist-path"
    when_step "出力先の指定あり・指定なし・終了コード 7 で終える 3 通りを子 bash で順に実行する"
    run_lib step_make_dist_out_dir "$tmp/dist-out"
    save_run with_out_dir
    run_lib step_make_dist_auto "$auto_dist_path"
    save_run auto
    run_lib step_make_dist_exit 7
    save_run exit_code
    then_step "指定の出力先は空にして残し、指定が無ければ終了時に消し、元の終了コードを保つ"
    load_run with_out_dir
    assert_success
    assert_output "$tmp/dist-out 0"
    assert [ -d "$tmp/dist-out" ]
    load_run auto
    assert_success
    auto_dist="$(read_output "$auto_dist_path")"
    assert [ ! -e "$auto_dist" ]
    load_run exit_code
    assert_failure 7
}

@test "依存を同梱するとき、npm にタイムアウト・再試行・キャッシュの引数を渡し、解決の後に bundleDependencies を足して lockfile を消す" {
    explains "\`mcp_publish_bundle_dependencies\` のテストです。npm をテストダブルにして、依存を install する引数が opt-in の有無で変わることを確認します。install の後の \`package.json\` に \`bundleDependencies\` があり、\`package-lock.json\` が削除されることも確認します。"
    local tmp="$BATS_TEST_TMPDIR" npm_args
    given_step "引数を記録して package-lock.json を作る npm のテストダブルと、2 回分の出力先を用意する"
    mkdir -p "$tmp/bin" "$tmp/dist" "$tmp/dist-2"
    cat > "$tmp/bin/npm" << 'STUB_NPM'
#!/bin/bash
printf '%s\n' "$*" > "$NPM_STUB_LOG"
cat package.json >> "$NPM_STUB_LOG"
echo '{"lockfileVersion":3,"packages":{"":{"name":"x","version":"1.0.0"}}}' > package-lock.json
STUB_NPM
    chmod +x "$tmp/bin/npm"
    echo '{"name":"x","version":"1.0.0"}' | tee "$tmp/dist/package.json" > "$tmp/dist-2/package.json"
    when_step "キャッシュの opt-in が無い場合と、ある場合で、依存の同梱を順に実行する"
    export NPM_STUB_LOG="$tmp/npm.log"
    PATH="$tmp/bin:$PATH" run_lib step_bundle_dependencies "" "$tmp/dist"
    save_run first
    export NPM_STUB_LOG="$tmp/npm-2.log"
    PATH="$tmp/bin:$PATH" run_lib step_bundle_dependencies "$tmp/persist-cache" "$tmp/dist-2"
    then_step "npm にタイムアウトと再試行を渡し、opt-in があるときだけキャッシュの引数を渡す。install の後に bundleDependencies を足し、lockfile を残さない"
    load_run first
    assert_success
    assert_output --partial "==> 配布ツリーの指紋: "
    assert [ ! -f "$tmp/dist/package-lock.json" ]
    npm_args="$(read_output "$tmp/npm.log")"
    assert_regex "$npm_args" "--fetch-timeout=30000 --fetch-retries=1"
    assert_regex "$npm_args" "install --omit=dev --ignore-scripts"
    refute_regex "$npm_args" "--prefer-offline"
    refute_regex "$npm_args" "bundleDependencies"
    assert_equal "$(node -p "require('$tmp/dist/package.json').bundleDependencies")" "true"
    npm_args="$(read_output "$tmp/npm-2.log")"
    assert_regex "$npm_args" "--cache=$tmp/persist-cache --prefer-offline"
}

@test "OS か CPU を限定する依存があると、依存を同梱せず、exit 1 で終了する" {
    explains "\`mcp_publish_bundle_dependencies\` のテストです。解決した依存に \`os\` か \`cpu\` を限定するパッケージがある場合に、パッケージの名前を表示して終了コード 1 で終了することを確認します。"
    local tmp="$BATS_TEST_TMPDIR"
    given_step "配布ツリーの package.json の依存が、os を限定している"
    mkdir -p "$tmp/dist" "$tmp/source/node_modules/native-only"
    echo '{"name":"native-only","version":"1.0.0","os":["linux"]}' > "$tmp/source/node_modules/native-only/package.json"
    echo '{"name":"x","version":"1.0.0","bundleDependencies":true,"dependencies":{"native-only":"1.0.0"}}' > "$tmp/dist/package.json"
    use_mcp_publish_doubles "$tmp/doubles" "$tmp/source"
    when_step "依存の同梱を実行する"
    run_lib step_bundle_dependencies "" "$tmp/dist"
    then_step "終了コード 1 で、限定する依存の名前を表示する"
    assert_failure 1
    assert_output --partial "ERROR: OS か CPU を限定する依存は同梱できません"
    assert_output --partial "node_modules/native-only"
}

@test "監査記録の状態に応じて、続ける・dry-run だけ続ける・止まる" {
    explains "\`mcp_publish_read_audit_record\` のテストです。記録が無い場合と、確認を省略した記録の本実行は終了コード 1 になり、確認を省略した記録の dry-run と、HEAD が一致する記録は続行することを確認します。"
    local tmp="$BATS_TEST_TMPDIR" head
    given_step "HEAD の commit を返す git のテストダブルと、確認を省略した記録・HEAD が一致する記録がある"
    use_mcp_publish_doubles "$tmp/doubles" "$tmp/repo"
    respond_git "$tmp/repo" "" ""
    head="$(git -C "$tmp/repo" rev-parse HEAD)"
    mkdir -p "$tmp/repo/tools/ci"
    cp -a "$BATS_TEST_DIRNAME/../bin" "$tmp/repo/tools/ci/bin"
    cp -a "$BATS_TEST_DIRNAME/../src" "$tmp/repo/tools/ci/src"
    echo '{"skipped":true,"head":"'"$head"'"}' > "$tmp/skipped.json"
    echo '{"head":"'"$head"'","dist":{"fingerprint":"abc","vulnerabilities":{"critical":0,"high":0}}}' > "$tmp/ok.json"
    when_step "記録ごとに、本実行と dry-run で記録を読む"
    run_lib step_read_audit_record "$tmp/repo" false "$tmp/missing.json"
    save_run missing
    run_lib step_read_audit_record "$tmp/repo" false "$tmp/skipped.json"
    save_run skipped
    run_lib step_read_audit_record "$tmp/repo" true "$tmp/skipped.json"
    save_run skipped_dry
    run_lib step_read_audit_record "$tmp/repo" false "$tmp/ok.json"
    save_run ok
    then_step "記録が無い場合と省略の本実行は止まり、省略の dry-run と一致する記録は続行する"
    load_run missing
    assert_failure 1
    assert_output --partial "ERROR: 監査記録がありません"
    load_run skipped
    assert_failure 1
    load_run skipped_dry
    assert_success
    assert_output --partial "true  "
    load_run ok
    assert_success
    assert_output --partial "false abc $head"
}
