# npm の永続キャッシュ opt-in（PECOT_RELEASE_TEST_NPM_CACHE）の検証 (#352)。
# publish が npm に渡す --cache と --prefer-offline を、npm のスタブで記録して確かめる。git と npm pack はテストダブルに替える。cli/dist の build が前提。
# @test は並べて動く。各 @test が要る env を自分で置き、スタブのログは @test ごとの一時ディレクトリに置く。

# bats file_tags=feature:CI-WORKFLOW-RELEASE,component-integration

SCRIPT_DIR="$BATS_TEST_DIRNAME"
RELEASE_DIR="$(cd "$SCRIPT_DIR/../../bin" && pwd)"
REPO_ROOT="$(cd "$RELEASE_DIR/../../../.." && pwd -P)"
WORKFLOW_ROOT="$REPO_ROOT/plugins/pecot-workflow"
PUBLISH="$RELEASE_DIR/publish-mcp-dist.sh"
. "$REPO_ROOT/tools/ci/tests/audit-record-helper.bash"
. "$REPO_ROOT/tools/ci/tests/mcp-publish-doubles.bash"

setup_file() {
    # git hook から起動されたときの GIT_DIR 等で、被テストスクリプトの `git -C` が呼び出し元リポを巻き込まないよう捨てる。
    unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY \
        GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_PREFIX GIT_COMMON_DIR GIT_NAMESPACE
    # 呼び出し元の npm 設定に結果を左右させない。
    unset npm_config_cache npm_config_prefer_offline npm_config_offline \
        NPM_CONFIG_CACHE NPM_CONFIG_PREFER_OFFLINE NPM_CONFIG_OFFLINE PECOT_RELEASE_TEST_NPM_CACHE
    unset NX_DRY_RUN

    if [ ! -d "$WORKFLOW_ROOT/cli/dist" ]; then
        echo "ERROR: $WORKFLOW_ROOT/cli/dist がありません。build 済みの dist が前提です。" >&2
        echo "  bash plugins/pecot-workflow/cli/bin/run-tests.sh --scope=release" >&2
        return 1
    fi

    # npm スタブ。呼び出しごとに「<サブコマンド> cache=<> prefer_offline=<> offline=<> cwd=<>」を記録する。
    # 値は CLI フラグから取り、無ければ unset と書く。pack は npm のテストダブルへそのまま渡す。
    use_mcp_publish_doubles "$BATS_FILE_TMPDIR/doubles" "$REPO_ROOT/libs/workflow-core"
    respond_mcp_publish_git "$REPO_ROOT" https://github.com/acme-labs/example-repo.git "" "" plugins/pecot-workflow libs/workflow-core
    export NPM_DOUBLE="$BATS_FILE_TMPDIR/doubles/bin/npm"
    mkdir -p "$BATS_FILE_TMPDIR/bin"
    cat > "$BATS_FILE_TMPDIR/bin/npm" << 'STUB_NPM'
#!/bin/bash
cache=unset
prefer_offline=unset
offline=unset
for arg in "$@"; do
    case "$arg" in
        --cache=*) cache="${arg#--cache=}" ;;
        --prefer-offline) prefer_offline=true ;;
        --prefer-offline=*) prefer_offline="${arg#--prefer-offline=}" ;;
        --offline) offline=true ;;
        --offline=*) offline="${arg#--offline=}" ;;
    esac
done
printf '%s cache=%s prefer_offline=%s offline=%s cwd=%s\n' \
    "$1" "$cache" "$prefer_offline" "$offline" "$(basename "$PWD")" >> "$NPM_STUB_LOG"
case "$1" in
    install)
        printf '{"name":"stub","lockfileVersion":3,"requires":true,"packages":{"":{"name":"stub"}}}\n' > package-lock.json
        ;;
    pack)
        exec "$NPM_DOUBLE" "$@"
        ;;
esac
exit 0
STUB_NPM
    # gh は呼ばれてはいけない。呼ばれたら記録する。
    cat > "$BATS_FILE_TMPDIR/bin/gh" << 'STUB_GH'
#!/bin/bash
printf '%s\n' "$*" >> "$GH_STUB_LOG"
exit 0
STUB_GH
    chmod +x "$BATS_FILE_TMPDIR/bin/npm" "$BATS_FILE_TMPDIR/bin/gh"
}

setup() {
    bats_load_library pecot-bats
    TMP="$BATS_TEST_TMPDIR"
    STUB_BIN="$BATS_FILE_TMPDIR/bin"
    PERSISTENT="$TMP/persistent-npm-cache"
    export NPM_STUB_LOG="$TMP/npm-calls.log"
    export GH_STUB_LOG="$TMP/gh-calls.log"
    : > "$GH_STUB_LOG"
    # 確認を省略した記録を渡し、dry-run を依存の照合なしで続行させる。
    export PECOT_AUDIT_RECORD="$TMP/audit-record.json"
    write_skipped_audit_record_to "$PECOT_AUDIT_RECORD" "$(git -C "$REPO_ROOT" rev-parse HEAD)"
}

# 失敗の補足に使う。$TMP 配下のログの末尾 N 行を 1 行にまとめて返す。
log_tail() {
    tail -"$2" "$TMP/$1" | tr '\n' ' '
}

# npm スタブと gh スタブの記録を読んで添付し、中身を npm_log・gh_log に置く。
read_stub_logs() {
    npm_log="$(read_output "$NPM_STUB_LOG")"
    gh_log="$(read_output "$GH_STUB_LOG")"
}

# 記録から 1 フィールドを取り出す（複数行なら 1 行目）。
log_field() {
    local field="$1"
    head -n 1 <<< "$npm_log" | tr ' ' '\n' | sed -n "s/^${field}=//p"
}

# 記録の行数。
npm_call_count() {
    printf '%s' "$npm_log" | grep -c '' || true
}

gh_call_count() {
    printf '%s' "$gh_log" | grep -c '' || true
}

run_publish() {
    local label="$1"
    shift
    export NPM_STUB_LOG="$TMP/npm-calls-$label.log"
    : > "$NPM_STUB_LOG"
    PUBLISH_RC=0
    PATH="$STUB_BIN:$PATH" bash "$PUBLISH" "$@" > "$TMP/publish-$label-stdout.txt" 2> "$TMP/publish-$label-stderr.txt" || PUBLISH_RC=$?
    attach_file "$TMP/publish-$label-stdout.txt"
    attach_file "$TMP/publish-$label-stderr.txt"
    read_stub_logs
}

@test "opt-in を設定せずに publish の dry-run を動かすと、使い捨てのキャッシュで依存を解決する" {
    explains '`PECOT_RELEASE_TEST_NPM_CACHE` を設定せずに `publish-mcp-dist.sh --dry-run` を動かすテストです。成功し、`npm install` が 1 回だけ呼ばれ、永続キャッシュを使わず `--prefer-offline` も渡さないことを確認します。'
    given_step "PECOT_RELEASE_TEST_NPM_CACHE が設定されていない"
    unset PECOT_RELEASE_TEST_NPM_CACHE
    when_step "publish の dry-run を動かす"
    run_publish unset --dry-run --skip-build --out-dir="$TMP/dist-unset"
    then_step "成功し、npm install を 1 回だけ、永続キャッシュでないキャッシュで prefer-offline なしに呼ぶ"
    assert_equal "$PUBLISH_RC" "0"
    assert_equal "$(grep -c '^install ' <<< "$npm_log")" "1"
    assert_not_equal "$(log_field cache)" "$PERSISTENT"
    assert_not_equal "$(log_field cache)" "unset"
    assert_equal "$(log_field prefer_offline)" "unset"
}

@test "opt-in を設定して publish の dry-run を動かすと、指定ディレクトリを npm cache にして prefer-offline で解決する" {
    explains '`PECOT_RELEASE_TEST_NPM_CACHE` に絶対パスを設定して `publish-mcp-dist.sh --dry-run` を動かすテストです。成功し、npm の cache が指定したディレクトリになり、`--prefer-offline` が渡されることを確認します。'
    given_step "PECOT_RELEASE_TEST_NPM_CACHE に絶対パスが設定されている"
    export PECOT_RELEASE_TEST_NPM_CACHE="$PERSISTENT"
    when_step "publish の dry-run を動かす"
    run_publish optin --dry-run --skip-build --out-dir="$TMP/dist-optin"
    then_step "成功し、指定したディレクトリを npm cache にして prefer-offline を渡す"
    assert_equal "$PUBLISH_RC" "0"
    assert_equal "$(log_field cache)" "$PERSISTENT"
    assert_equal "$(log_field prefer_offline)" "true"
}

@test "opt-in を設定して publish の dry-run を繰り返すと、同じディレクトリを使い、終了時に永続キャッシュを消さない" {
    explains '`PECOT_RELEASE_TEST_NPM_CACHE` を設定して `publish-mcp-dist.sh --dry-run` を続けて動かすテストです。2 回目も同じディレクトリを npm cache にし、永続キャッシュに置いたファイルが終了後も残ることを確認します。'
    given_step "PECOT_RELEASE_TEST_NPM_CACHE に絶対パスが設定され、1 回目の dry-run の後に永続キャッシュへ目印のファイルがある"
    export PECOT_RELEASE_TEST_NPM_CACHE="$PERSISTENT"
    run_publish optin2 --dry-run --skip-build --out-dir="$TMP/dist-optin2"
    local first_rc="$PUBLISH_RC" first_cache
    first_cache="$(log_field cache)"
    mkdir -p "$PERSISTENT" && : > "$PERSISTENT/marker"
    when_step "2 回目の publish の dry-run を動かす"
    run_publish optin3 --dry-run --skip-build --out-dir="$TMP/dist-optin3"
    then_step "2 回とも成功して同じディレクトリを npm cache にし、目印のファイルが残る"
    assert_equal "$first_rc" "0"
    assert_equal "$first_cache" "$PERSISTENT"
    assert_equal "$PUBLISH_RC" "0"
    # 2 回目の実行も、永続キャッシュの残る同じディレクトリを npm cache にする。
    assert_equal "$(log_field cache)" "$PERSISTENT"
    [ -f "$PERSISTENT/marker" ] || fail "永続キャッシュが消えた"
}

@test "opt-in に相対パスを設定して publish を動かすと、npm を呼ばずに拒否する" {
    explains '`PECOT_RELEASE_TEST_NPM_CACHE` に絶対パス以外を設定して `publish-mcp-dist.sh --dry-run` を動かすテストです。npm が cd 後の cwd で別の場所を使うのを防ぐため、非ゼロで終了し、npm を呼ばないことを確認します。'
    given_step "PECOT_RELEASE_TEST_NPM_CACHE に相対パスを渡す"
    local cache="relative/cache"
    when_step "publish の dry-run を動かす"
    PECOT_RELEASE_TEST_NPM_CACHE="$cache" run_publish relative --dry-run --skip-build --out-dir="$TMP/dist-relative"
    then_step "非ゼロで終了し、npm を呼ばない"
    assert_not_equal "$PUBLISH_RC" "0"
    assert_equal "$(npm_call_count)" "0"
}

@test "opt-in を設定して dry-run でない publish を動かすと、依存の解決の前に拒否し、理由に変数名を出す" {
    explains '`PECOT_RELEASE_TEST_NPM_CACHE` を設定したまま、dry-run でない実配布の `publish-mcp-dist.sh` を動かすテストです。非ゼロで終了し、理由に変数名が出て、npm と gh が呼ばれずに止まることを確認します。'
    given_step "PECOT_RELEASE_TEST_NPM_CACHE に絶対パスが設定されている"
    export PECOT_RELEASE_TEST_NPM_CACHE="$PERSISTENT"
    when_step "dry-run でない publish を動かす"
    # 拒否が働かなかった場合に本物の GitHub へ触れないよう、gh は PATH 先頭のスタブにしてある。
    run_publish real --skip-build
    then_step "非ゼロで終了し、理由に変数名を出し、npm と gh を呼ばない"
    assert_not_equal "$PUBLISH_RC" "0"
    if ! grep -q 'PECOT_RELEASE_TEST_NPM_CACHE' "$TMP/publish-real-stderr.txt"; then
        local tail_text
        tail_text="$(log_tail publish-real-stderr.txt 3)"
        fail "変数名が出ない。stderr の末尾は次のとおり。${tail_text}"
    fi
    assert_equal "$(npm_call_count)" "0"
    assert_equal "$(gh_call_count)" "0"
}

@test "opt-in に相対パスを設定して dry-run でない publish を動かすと、拒否する" {
    explains '`PECOT_RELEASE_TEST_NPM_CACHE` に絶対パス以外を設定し、dry-run でない実配布の `publish-mcp-dist.sh` を動かすテストです。絶対パスの確認で先に止まり、非ゼロで終了することを確認します。'
    given_step "PECOT_RELEASE_TEST_NPM_CACHE に相対パスを渡す"
    local cache="relative/cache"
    when_step "dry-run でない publish を動かす"
    PECOT_RELEASE_TEST_NPM_CACHE="$cache" run_publish realrelative --skip-build
    then_step "非ゼロで終了する"
    assert_not_equal "$PUBLISH_RC" "0"
}

@test "opt-in を設定して NX_DRY_RUN で publish を動かすと、dry-run として拒否せず、gh を呼ばない" {
    explains '`PECOT_RELEASE_TEST_NPM_CACHE` を設定し、`NX_DRY_RUN` で `publish-mcp-dist.sh` を動かすテストです。dry-run として扱われて成功し、gh が呼ばれないことを確認します。'
    given_step "PECOT_RELEASE_TEST_NPM_CACHE に絶対パスが設定されている"
    export PECOT_RELEASE_TEST_NPM_CACHE="$PERSISTENT"
    when_step "NX_DRY_RUN を付けて publish を動かす"
    NX_DRY_RUN=1 run_publish nxdry --skip-build --out-dir="$TMP/dist-nxdry"
    then_step "成功し、gh を呼ばない"
    assert_equal "$PUBLISH_RC" "0"
    assert_equal "$(gh_call_count)" "0"
}
