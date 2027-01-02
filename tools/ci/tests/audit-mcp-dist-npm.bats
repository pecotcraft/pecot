# audit-mcp-dist.sh と npm の実物のやり取りの検証。監査先はローカルのモックで、2 ツリーとも fixture を渡す。
# npm をテストダブルに替えた検証は audit-mcp-dist.bats にある。

# bats file_tags=feature:CI-WORKFLOW-RELEASE,system-integration

bats_require_minimum_version 1.5.0

load audit-mcp-dist-helper

# 常時閉塞アドレス。解放したエフェメラルポートは、並行する別プロセスが取ると接続拒否にならない。
CLOSED_REGISTRY="http://127.0.0.1:1"

setup_file() {
    bats_load_library pecot-bats
    prepare_audit_file
    REPO_HEAD="$(git -C "$REPO_ROOT" rev-parse HEAD)"
    export REPO_HEAD

    # npm audit の bulk advisory だけを模す。argv[2] は応答 JSON か blackhole（応答しない）、argv[3] は到達の記録。
    export MOCK="$BATS_FILE_TMPDIR/mock-registry.mjs"
    cat > "$MOCK" << 'MOCK_EOF'
import http from 'node:http'
import { readFileSync, appendFileSync } from 'node:fs'

const mode = process.argv[2]
const countFile = process.argv[3]
const body = mode === 'blackhole' ? null : readFileSync(mode, 'utf8')

const server = http.createServer((req, res) => {
  req.on('data', () => {})
  req.on('end', () => {
    if (req.url !== '/-/npm/v1/security/advisories/bulk') {
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end('{}')
      return
    }
    appendFileSync(countFile, `${req.method} ${req.url}\n`)
    // blackhole は接続を保持したまま応答しない（待ち上限の検証用）。
    if (body === null) return
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(body)
  })
})
server.listen(0, '127.0.0.1', () => {
  console.log(server.address().port)
})
MOCK_EOF
}

teardown_file() {
    assert_real_record_untouched
}

setup() {
    bats_load_library pecot-bats
    T="$BATS_TEST_TMPDIR"
    export PECOT_AUDIT_RECORD="$T/audit-record.json"
    # npm audit の cacache のキーに severity が入らないので、共有キャッシュでは合否がマシンの状態に左右される。
    export npm_config_cache="$T/npm-cache"
    MOCK_PID=""
}

teardown() {
    stop_mock
}

# モックを起こし、MOCK_PORT・MOCK_COUNT・MOCK_PID を置く。fd 3 を閉じないと bats が終わらない。
start_mock() {
    local mode="$1" name="$2"
    MOCK_COUNT="$T/$name.count"
    : > "$MOCK_COUNT"
    local portfile="$T/$name.port"
    : > "$portfile"
    node "$MOCK" "$mode" "$MOCK_COUNT" > "$portfile" 2> "$T/$name.log" 3>&- &
    MOCK_PID=$!
    local i=0
    while [ ! -s "$portfile" ]; do
        i=$((i + 1))
        [ "$i" -le 200 ] || fail "モックレジストリが起動しません ($name)"
        sleep 0.05
    done
    MOCK_PORT="$(tr -d '\n' < "$portfile")"
}

stop_mock() {
    [ -n "${MOCK_PID:-}" ] || return 0
    kill "$MOCK_PID" > /dev/null 2>&1 || true
    wait "$MOCK_PID" > /dev/null 2>&1 || true
    MOCK_PID=""
}

# モックへの到達の記録を読んで添付し、到達の回数を mock_count に置く。
read_mock_requests() {
    local log
    log="$(read_output "$MOCK_COUNT")"
    mock_count="$(printf '%s' "$log" | grep -c '' || true)"
}

@test "配布ツリーと永続層に脆弱性が無いと、監査を通して指紋と HEAD を監査記録に残す" {
    explains "カナリアの advisory だけを返す監査先で、配布ツリーと永続層を監査するテストです。終了コード 0 で要約行と pass が出て、監査記録に 2 つの指紋と HEAD と監査先が入ることを確認します。"
    given_step "カナリアの advisory だけを返す監査先がある"
    start_mock "$RESPONSES/canary-only.json" case1
    local registry="http://127.0.0.1:$MOCK_PORT" runtime_fp
    when_step "配布ツリーと永続層を監査する"
    run_audit --dist="$(new_dist case1)" --runtime-dist="$(new_runtime_dist case1)" --exceptions="$EXC_EMPTY" \
        --plans-dir="$PLANS_PECOTV" --registry="$registry"
    then_step "終了コード 0 で、要約行と pass を出し、監査記録に 2 つの指紋と HEAD と監査先を残す"
    assert_success
    assert_output --partial "配布ツリー: 1 パッケージ"
    assert_output --partial "high 0"
    assert_output --partial "永続層: 3 パッケージ"
    assert_output --partial "例外 0 件"
    assert_output --partial "registry $registry"
    assert_output --partial "指紋 "
    assert_stderr --partial "配布ツリー: 1 パッケージ"
    assert_output --partial "監査 pass（high 以上なし）"
    read_fixture_fp
    assert_output --partial "指紋 $fixture_fp"
    # 記録は publish が読む。指紋が dist-fingerprint.mjs の値と一致し、監査時の HEAD が入ることを固定する。
    assert_equal "$(record_field dist.fingerprint)" "$fixture_fp"
    assert_equal "$(record_field head)" "$REPO_HEAD"
    assert_equal "$(record_field registry)" "$registry"
    assert_equal "$(record_field dist.vulnerabilities.high)" "0"
    assert_equal "$(record_field dist.total)" "1"
    run_attached --separate-stderr node "$FINGERPRINT" "$FIXTURE_RUNTIME/package-lock.fixture.json"
    assert_success
    runtime_fp="$output"
    assert_equal "$(record_field runtime.fingerprint)" "$runtime_fp"
    assert_not_equal "$runtime_fp" "$fixture_fp"
    assert_equal "$(record_field runtime.vulnerabilities.high)" "0"
    assert_equal "$(record_field runtime.total)" "3"
}

@test "監査先に接続できないと、監査未実施として中止する" {
    explains "接続を拒否する監査先で監査するテストです。終了コード 1 で、監査未実施として中止することを確認します。"
    given_step "接続を拒否する監査先がある"
    when_step "配布ツリーと永続層を監査する"
    run_audit --dist="$(new_dist added)" --runtime-dist="$(new_runtime_dist added)" --exceptions="$EXC_EMPTY" \
        --plans-dir="$PLANS_PECOTV" --registry="$CLOSED_REGISTRY"
    then_step "終了コード 1 で、監査未実施として中止する"
    assert_failure 1
    assert_stderr --partial "監査未実施のため中止"
}

@test "監査先が応答しないと、--timeout の秒数で打ち切って監査未実施として中止する" {
    explains "接続を受けて応答を返さない監査先に、\`--timeout=3\` を付けて監査するテストです。6 秒以内に終了コード 1 で打ち切り、待ち上限の秒数を示して中止することを確認します。"
    given_step "接続を受けて応答を返さない監査先がある"
    start_mock blackhole case4
    local start=$SECONDS elapsed
    when_step "--timeout=3 を付けて監査する"
    run_audit --dist="$(new_dist case4)" --runtime-dist="$(new_runtime_dist case4)" --exceptions="$EXC_EMPTY" \
        --plans-dir="$PLANS_PECOTV" --registry="http://127.0.0.1:$MOCK_PORT" --timeout=3
    elapsed=$((SECONDS - start))
    then_step "6 秒以内に終了コード 1 で打ち切り、待ち上限の秒数を示して監査未実施として中止する"
    assert_failure 1
    assert_stderr --partial "監査未実施のため中止"
    assert_stderr --partial "3 秒以内に応答なし"
    [ "$elapsed" -le 6 ] || fail "--timeout=3 が働いていない (${elapsed}s)"
    # 最初の npm 呼び出しはカナリア監査。そこで無応答になるので bulk への到達は 1 件。
    read_mock_requests
    assert_equal "$mock_count" "1"
}

@test "npm_config_registry と --registry の両方があると、--registry の監査先へ問い合わせる" {
    explains "\`npm_config_registry\` に接続を拒否する先を置き、\`--registry\` にモックを渡すテストです。env や \`~/.npmrc\` の監査先が優先されず、モックへ 3 回問い合わせて監査を通すことを確認します。"
    given_step "npm_config_registry に接続を拒否する先を置き、--registry にモックの監査先を渡す状態がある"
    start_mock "$RESPONSES/canary-only.json" case5
    when_step "両方がある状態で監査する"
    run_attached --separate-stderr env npm_config_registry="$CLOSED_REGISTRY" \
        bash "$AUDIT" --plugin=pecot-visual --dist="$(new_dist case5)" --runtime-dist="$(new_runtime_dist case5)" \
        --exceptions="$EXC_EMPTY" --plans-dir="$PLANS_PECOTV" --registry="http://127.0.0.1:$MOCK_PORT"
    then_step "--registry のモックへ 3 回問い合わせて、監査を通す"
    assert_success
    # カナリア監査と 2 ツリーの監査で bulk へ 3 回投げる。
    read_mock_requests
    assert_equal "$mock_count" "3"
    assert_output --partial "registry http://127.0.0.1:$MOCK_PORT"
}
