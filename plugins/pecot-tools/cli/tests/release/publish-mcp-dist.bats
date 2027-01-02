#!/usr/bin/env bats
# publish-mcp-dist.sh（pecot-tools MCP サーバの tgz 化と Release への添付）の検証 (#1056)。git・npm・pnpm・gh はテストダブルに替える。
# 前提は build 済みの cli/dist。dry-run とサーバの起動は setup_file で 1 回だけ行い、@test はその出力を確かめる。

# bats file_tags=feature:CI-WORKFLOW-RELEASE,component-integration

bats_require_minimum_version 1.5.0

RELEASE_DIR="$(cd "$BATS_TEST_DIRNAME/../../bin" && pwd -P)"
REPO_ROOT="$(cd "$RELEASE_DIR/../../../.." && pwd -P)"
TOOLS_ROOT="$REPO_ROOT/plugins/pecot-tools"
PUBLISH="$RELEASE_DIR/publish-mcp-dist.sh"
. "$REPO_ROOT/tools/ci/tests/audit-record-helper.bash"
. "$REPO_ROOT/tools/ci/tests/mcp-publish-doubles.bash"
FAKE_AWS_DIR="$TOOLS_ROOT/cli/tests/_fixtures/fake-aws"
# 定義書（interface/generated.json）のツール名を、名前の順に並べて出す。
generated_tool_names() {
    node -e "
const fs = require('node:fs')
const names = JSON.parse(fs.readFileSync(process.argv[1], 'utf8')).entries.map((entry) => entry.surfaces.mcp.tool).sort()
process.stdout.write(names.join(','))
" "$TOOLS_ROOT/interface/generated.json"
}

# setup_file が作り、@test が読むもの。@test はここへ書き込まない。
SF="$BATS_FILE_TMPDIR"
DIST="$SF/dist"
SMOKE_MJS="$SF/smoke.mjs"

setup_file() {
    # git hook 経由で GIT_DIR 等が export されていると、リポ本体の index を書き換えるので捨てる。
    unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY \
        GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_PREFIX GIT_COMMON_DIR GIT_NAMESPACE
    # 継承した NX_DRY_RUN は、--dry-run を渡さない検証の結果を変える。
    unset NX_DRY_RUN PECOT_RELEASE_TEST_NPM_CACHE

    # build 済み dist の存在を先に確かめる（無いと publish が途中で落ち、原因が分からない出力になる）。
    if [ ! -d "$TOOLS_ROOT/cli/dist" ]; then
        echo "ERROR: $TOOLS_ROOT/cli/dist がありません。build 済みの dist が前提です。" >&2
        echo "  bash plugins/pecot-tools/cli/bin/run-tests.sh --scope=release" >&2
        return 1
    fi

    PLUGIN_VERSION="$(node -e "process.stdout.write(require('$TOOLS_ROOT/.claude-plugin/plugin.json').version)")"
    export PLUGIN_VERSION

    use_mcp_publish_doubles "$SF/doubles" "$TOOLS_ROOT/cli"
    respond_mcp_publish_git "$REPO_ROOT" https://github.com/acme-labs/example-repo.git "" "" plugins/pecot-tools

    # dry-run は、脆弱性の確認を省略した記録で続行する。
    export PECOT_AUDIT_RECORD="$SF/audit-skipped.json"
    write_skipped_audit_record_to "$PECOT_AUDIT_RECORD" "$(git -C "$REPO_ROOT" rev-parse HEAD)"
    write_smoke_mjs
    run_dry_runs
    run_smokes
}

setup() {
    bats_load_library pecot-bats
    T="$BATS_TEST_TMPDIR"
}

# node smoke.mjs <command> [args...]: MCP サーバに initialize / tools/list（と SMOKE_TOOL_CALLS）を送り、要約を 1 行 JSON で返す。
write_smoke_mjs() {
    cat > "$SMOKE_MJS" << 'SMOKE'
// command はそのまま実行する。起動そのものに失敗したときだけ `FAIL: <理由>` を返す。
import { spawn } from 'node:child_process'

const command = process.argv.slice(2)
const TIMEOUT_MS = 120_000
const CALLS = process.env['SMOKE_TOOL_CALLS'] === undefined
  ? []
  : JSON.parse(process.env['SMOKE_TOOL_CALLS'])
const CALL_ID_BASE = 100
const requests = [
  { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'release-smoke', version: '0' } } },
  { jsonrpc: '2.0', method: 'notifications/initialized' },
  { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
  ...CALLS.map((call, index) => ({ jsonrpc: '2.0', id: CALL_ID_BASE + index, method: 'tools/call', params: call }))
]
const expected = requests.filter((message) => message.id !== undefined).map((message) => message.id)

const child = spawn(command[0], command.slice(1), { stdio: ['pipe', 'pipe', 'pipe'] })
const seen = new Map()
let stderr = ''
let buffer = ''
child.stderr.setEncoding('utf8')
child.stderr.on('data', (chunk) => { stderr += chunk })
child.stdout.setEncoding('utf8')

const pending = () => expected.filter((id) => !seen.has(id)).join(',')

const settled = new Promise((resolve) => {
  const finish = (result) => { clearTimeout(timer); resolve(result) }
  const timer = setTimeout(() => finish({ ok: false, reason: `timeout (未応答 id: ${pending()})` }), TIMEOUT_MS)
  child.stdout.on('data', (chunk) => {
    buffer += chunk
    let index
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index).trim()
      buffer = buffer.slice(index + 1)
      if (line === '') continue
      let message
      try { message = JSON.parse(line) } catch { return finish({ ok: false, reason: `stdout が JSON-RPC でない: ${line.slice(0, 200)}` }) }
      if (message.id !== undefined) seen.set(message.id, message)
      if (expected.every((id) => seen.has(id))) finish({ ok: true })
    }
  })
  child.on('error', (error) => finish({ ok: false, reason: `起動失敗: ${error.message}` }))
  child.on('exit', (code) => finish({ ok: false, reason: `応答前に終了 (code=${code}, 未応答 id: ${pending()})` }))
})

for (const message of requests) child.stdin.write(`${JSON.stringify(message)}\n`)

const result = await settled
child.kill('SIGKILL')

if (!result.ok) {
  process.stdout.write(`FAIL: ${result.reason} :: ${stderr.slice(-400).replaceAll('\n', ' ')}`)
  process.exit(1)
}

const listed = seen.get(2)
if (listed?.error !== undefined) {
  process.stdout.write(JSON.stringify({ error: String(listed.error.message ?? '') }))
  process.exit(0)
}
const tools = listed?.result?.tools ?? []
const calls = CALLS.map((_, index) => {
  const response = seen.get(CALL_ID_BASE + index)
  const structured = response?.result?.structuredContent ?? {}
  return { isError: response === undefined ? null : response.result?.isError ?? false, kind: structured.kind ?? null }
})
process.stdout.write(JSON.stringify({
  sortedToolNames: tools.map((tool) => tool.name).sort().join(','),
  calls
}))
SMOKE
}

# dry-run で配布ツリーを作り、続けて NX_DRY_RUN だけを渡した dry-run を行う。配布ツリーを作れなければ 1 で終わる。
run_dry_runs() {
    local rc=0
    if ! bash "$PUBLISH" --dry-run --skip-build --out-dir="$DIST" > "$SF/dryrun.txt" 2>&1; then
        echo "dry-run が失敗しました" >&2
        cat "$SF/dryrun.txt" >&2
        return 1
    fi
    NX_DRY_RUN=1 bash "$PUBLISH" --skip-build --out-dir="$SF/dist-nx-dry-run" > "$SF/nxdryrun.txt" 2>&1 || rc=$?
    echo "$rc" > "$SF/nxdryrun.rc"
}

# 配布ツリーの MCP サーバを起動し、tools/list と、awscli のテストダブルを使用する tools/call を送る。
run_smokes() {
    node "$SMOKE_MJS" node "$DIST/cli/dist/main.js" > "$SF/smoke-default.json" 2> "$SF/smoke-default-stderr.txt" &
    SMOKE_TOOL_CALLS='[{"name":"aws_s3_ls","arguments":{}},{"name":"aws_athena_start_query_execution","arguments":{"query_string":"DROP TABLE orders"}}]' \
        PATH="$FAKE_AWS_DIR:$PATH" FAKE_AWS_FIXTURE_DIR="$FAKE_AWS_DIR/fixtures" \
        node "$SMOKE_MJS" node "$DIST/cli/dist/main.js" > "$SF/smoke-calls.json" 2> "$SF/smoke-calls-stderr.txt" &
    wait
}

# 終了コードのファイルを読んで添付し、値を返す。
read_rc() {
    local value
    value="$(read_output "$1")" || return 1
    printf '%s' "$value"
}

# gh の呼び出しの記録を読んで添付し、行数を gh_count に置く。
read_gh_log() {
    local gh_log
    gh_log="$(read_output "$SF/doubles/gh/calls.log")"
    gh_count="$(printf '%s' "$gh_log" | grep -c '' || true)"
}

# 配布ツリーの package.json から 1 項目を取り出す。
read_manifest() {
    node -e "
const m = require('$DIST/package.json')
const q = process.argv[1]
if (q === 'version') process.stdout.write(m.version)
else if (q === 'name') process.stdout.write(m.name)
else if (q === 'bin') process.stdout.write(JSON.stringify(m.bin))
else if (q === 'license') process.stdout.write(m.license)
else if (q === 'repository') process.stdout.write(JSON.stringify(m.repository))
else if (q === 'engines') process.stdout.write(Object.keys(m.engines).sort().join(','))
else if (q === 'hasDevEngines') process.stdout.write(String('devEngines' in m))
else if (q === 'deps') process.stdout.write(Object.keys(m.dependencies).sort().join(','))
else if (q === 'hasScripts') process.stdout.write(String('scripts' in m))
" "$1"
}

# smoke 結果（1 行 JSON）から 1 項目を取り出す。無ければ空文字。
smoke_value() {
    node -e "
const fs = require('node:fs')
let value
try { value = JSON.parse(fs.readFileSync(process.argv[1], 'utf8')) }
catch { process.stdout.write('PARSE_ERROR'); process.exit(0) }
value = value[process.argv[2]]
process.stdout.write(value === undefined ? '' : String(value))
" "$1" "$2"
}

# smoke 結果の calls[$2] の $3（isError か kind）を取り出す。
call_value() {
    node -e "
const fs = require('node:fs')
let value
try { value = JSON.parse(fs.readFileSync(process.argv[1], 'utf8')) }
catch { process.stdout.write('PARSE_ERROR'); process.exit(0) }
const call = (value.calls ?? [])[Number(process.argv[2])]
const field = call === undefined ? undefined : call[process.argv[3]]
process.stdout.write(field === undefined || field === null ? '' : String(field))
" "$1" "$2" "$3"
}

# smoke（$1 = 結果）が MCP サーバとして起動しなかったか、tools/list がエラーを返したら、理由を添えてテストを落とす。
smoke_must_answer() {
    local head result error stderr_tail
    attach_file "$1"
    head="$(head -c 5 "$1" 2> /dev/null)"
    result="$(cat "$1" 2> /dev/null)"
    stderr_tail="$(tail -n 3 "${1%.json}-stderr.txt" | tr '\n' ' ')"
    case "$head" in
        FAIL:) fail "配布ツリーが MCP サーバとして起動しない: $result" ;;
        '') fail "smoke が何も出力しなかった: $stderr_tail" ;;
    esac
    error="$(smoke_value "$1" error)"
    [ -z "$error" ] || fail "tools/list がエラーを返した (error.message: $error)"
}

# --out-dir のガードで止まることを確かめる。
reject_out_dir() {
    run_attached bash "$PUBLISH" --dry-run --skip-build --out-dir="$1"
    assert_failure
}

# --- 1. dry-run で配布ツリーを構築する ---

@test "NX_DRY_RUN=1 だけを渡しても、dry-run として gh を呼ばずに終わる" {
    explains '`--dry-run` を付けずに環境変数 `NX_DRY_RUN=1` だけで publish を動かすテストです。nx が引数を渡さない本番の起動でも、正常終了して dry-run と表示し、`gh` を呼ばないことを確認します。'
    given_step "build 済みの cli/dist を持つリポジトリ本体がある"
    when_step "--dry-run を付けず、NX_DRY_RUN=1 だけ渡して publish を動かす"
    run read_output "$SF/nxdryrun.txt"
    then_step "正常終了し、dry-run と表示して、gh を呼ばない"
    assert_equal "$(read_rc "$SF/nxdryrun.rc")" 0
    assert_success
    assert_output --partial "dry-run=true"
    assert_output --partial "dry-run のため gh は実行しません"
    read_gh_log
    assert_equal "$gh_count" 0
}

@test "未対応の引数の --dryRun=true と廃止した --repo を渡すと、非ゼロで終了する（--dryRun=true を拒否する）" {
    explains 'nx の `forwardAllArgs` が注入する `--dryRun=true` を渡して publish を動かすテストです。未対応の引数として、非ゼロで終了することを確認します。'
    given_step "publish-mcp-dist.sh がある"
    when_step "--dryRun=true を付けて publish-mcp-dist.sh を動かす"
    run_attached bash "$PUBLISH" --dryRun=true --skip-build --out-dir="$T/dist-badflag"
    then_step "非ゼロで終了する"
    assert_failure
}

@test "未対応の引数の --dryRun=true と廃止した --repo を渡すと、非ゼロで終了する（--repo を拒否する）" {
    explains '廃止した配布先の上書き `--repo` を渡して publish を動かすテストです。未対応の引数として、非ゼロで終了することを確認します。'
    given_step "publish-mcp-dist.sh がある"
    when_step "--repo を付けて publish-mcp-dist.sh を動かす"
    run_attached bash "$PUBLISH" --dry-run --skip-build --repo=acme-labs/example-repo --out-dir="$T/dist-repoflag"
    then_step "非ゼロで終了する"
    assert_failure
}

# 配布ツリーの cli/dist の JS が読む bare import を走査し、宣言の無い名前と検出数を 1 行 JSON で返す。
scan_bare_imports() {
    node -e "
const fs = require('node:fs'), path = require('node:path')
const [dist] = process.argv.slice(1)
const walk = (dir) => fs.readdirSync(dir).flatMap((entry) => {
  const child = path.join(dir, entry)
  return fs.statSync(child).isDirectory() ? walk(child) : [child]
})
const declared = new Set(Object.keys(JSON.parse(fs.readFileSync(path.join(dist, 'package.json'), 'utf8')).dependencies))
const packageOf = (specifier) => {
  const parts = specifier.split('/')
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}
const missing = new Set()
let matchCount = 0
for (const file of walk(path.join(dist, 'cli/dist'))) {
  if (!file.endsWith('.js')) continue
  const source = fs.readFileSync(file, 'utf8')
  for (const match of source.matchAll(/(?:from|import)\s*\(?\s*(['\"])([^'\"]+)\1/g)) {
    matchCount++
    const specifier = match[2]
    if (specifier.startsWith('.') || specifier.startsWith('node:')) continue
    const name = packageOf(specifier)
    if (!declared.has(name)) missing.add(name)
  }
}
process.stdout.write(JSON.stringify({ missing: [...missing].sort(), matchCount }))
" "$DIST"
}

# --- 2. 配布ツリーの中身 ---

@test "生成する package.json が、公開名・プラグイン版・bin・license・repository を持ち、engines を node だけにする" {
    explains 'dry-run で作った配布ツリーの `package.json` のテストです。公開名・プラグイン版・起動ファイル・公開リポを持ち、`engines` が node だけで、`devEngines` と `scripts` を持たないことを確認します。'
    given_step "build 済みの cli/dist を持つリポジトリ本体がある"
    when_step "--dry-run で配布ツリーを構築する"
    attach_file "$DIST/package.json"
    then_step "公開名・版・bin・license・repository を持ち、engines が node だけで、devEngines と scripts が無い"
    assert_equal "$(read_manifest name)" "@pecot/tools-mcp"
    assert_equal "$(read_manifest version)" "$PLUGIN_VERSION"
    assert_equal "$(read_manifest bin)" '{"pecot-tools-mcp":"cli/dist/main.js"}'
    assert_equal "$(read_manifest license)" "MIT"
    assert_equal "$(read_manifest repository)" '{"type":"git","url":"git+https://github.com/pecotcraft/pecot.git","directory":"plugins/pecot-tools"}'
    assert_equal "$(read_manifest engines)" "node"
    # devEngines に pnpm を写すと、npm が EBADDEVENGINES で止まり、npx 自身が起動しない。
    assert_equal "$(read_manifest hasDevEngines)" "false"
    assert_equal "$(read_manifest hasScripts)" "false"
}

@test "配布 package.json の依存が、cli/package.json の dependencies と一致し、commander を含まない" {
    explains '配布ツリーの `package.json` の依存のテストです。`cli/package.json` の `dependencies` と同じ名前の集合で、引数の解釈に使う `commander` を含まないことを確認します。'
    given_step "build 済みの cli/dist を持つリポジトリ本体がある"
    local deps cli_deps
    when_step "--dry-run で配布ツリーを構築する"
    attach_file "$DIST/package.json"
    deps="$(read_manifest deps)"
    cli_deps="$(node -e "process.stdout.write(Object.keys(require('$TOOLS_ROOT/cli/package.json').dependencies).sort().join(','))")"
    then_step "依存が cli/package.json の dependencies と一致し、commander を含まない"
    assert_equal "$deps" "$cli_deps"
    # サーバは引数を読まないので、引数の解釈の commander は配布物に要らない。
    if printf ',%s,' "$deps" | grep -qF ',commander,'; then
        fail "commander がある"
    fi
}

@test "cli/dist の bare import が、すべて配布 package.json で宣言されている" {
    explains '配布ツリーの `cli/dist` の JS が読む bare import のテストです。npm の hoisting を当てにせず解決できるよう、すべてが配布 `package.json` で宣言され、走査が 1 件以上を検出することを確認します。'
    given_step "build 済みの cli/dist を持つリポジトリ本体がある"
    local scan
    when_step "--dry-run で配布ツリーを構築する"
    attach_file "$DIST/package.json"
    scan="$(scan_bare_imports)"
    then_step "走査が 1 件以上を検出し、bare import がすべて配布 package.json で宣言されている"
    assert_equal "$(node -e "process.stdout.write(JSON.parse(process.argv[1]).missing.join(','))" "$scan")" ""
    # 走査 0 件での無条件 pass を防ぐ。
    local matched
    matched="$(node -e "process.stdout.write(String(JSON.parse(process.argv[1]).matchCount))" "$scan")"
    [ "$matched" -ge 1 ] || fail "走査が 0 件になった。正規表現が無効化されている疑い (matchCount=$matched)"
}

@test "依存を node_modules に同梱して lockfile を残さず、plugin.json が実版を持つ" {
    explains '配布ツリーの依存と `.claude-plugin/plugin.json` のテストです。`package.json` が `bundleDependencies` を宣言して依存を `node_modules` に持ち、`plugin.json` がプラグインの実版を持つことを確認します。'
    given_step "build 済みの cli/dist を持つリポジトリ本体がある"
    when_step "--dry-run で配布ツリーを構築する"
    attach_file "$DIST/package.json"
    attach_file "$DIST/.claude-plugin/plugin.json"
    then_step "依存を node_modules に持ち、lockfile を残さず、plugin.json がプラグインの実版を持つ"
    assert_equal "$(node -e "process.stdout.write(String(require('$DIST/package.json').bundleDependencies))" 2> /dev/null)" "true"
    assert [ -f "$DIST/node_modules/zod/package.json" ]
    assert [ ! -e "$DIST/npm-shrinkwrap.json" ]
    assert [ ! -e "$DIST/package-lock.json" ]
    assert_equal "$(node -e "process.stdout.write(require('$DIST/.claude-plugin/plugin.json').version)" 2> /dev/null)" "$PLUGIN_VERSION"
}

@test "配布ツリーが、MCP サーバの起動に要る cli/dist のファイルとルートの LICENSE を持ち、.gitignore・ソースマップ・証明書を含まない" {
    explains '配布ツリーのファイルの構成のテストです。起動に要る `cli/dist` の 4 つのファイルとルートと同じ `LICENSE` を持ち、`.gitignore` とソースマップと証明書を含まないことを確認します。'
    given_step "build 済みの cli/dist を持つリポジトリ本体がある"
    local entry
    when_step "--dry-run で配布ツリーを構築する"
    find "$DIST" -path "$DIST/node_modules" -prune -o -print | sed "s|^$DIST/||" | LC_ALL=C sort > "$T/dist-files.txt"
    attach_file "$T/dist-files.txt"
    then_step "起動に要る 4 つのファイルとルートと同じ LICENSE を持ち、.gitignore・ソースマップ・証明書を含まない"
    for entry in main.js package.json infra/sso/login-registry.js mcp/tools/aws-sso-login.js; do
        [ -f "$DIST/cli/dist/$entry" ] || fail "cli/dist/$entry が配布ツリーに無い"
    done
    assert_equal "$(grep -c '\.gitignore$' "$T/dist-files.txt" || true)" 0
    # ソースマップは npm の配布物に入れない（spec 018 US4）。
    assert_equal "$(grep -c '\.map$' "$T/dist-files.txt" || true)" 0
    # MIT は許諾表示の同梱を条件にする。
    cmp -s "$REPO_ROOT/LICENSE" "$DIST/LICENSE" || fail "LICENSE が無いか、ルートの LICENSE と違う"
    assert_equal "$(grep -ci 'cert' "$T/dist-files.txt" || true)" 0
}

# --- 3. README ---

@test "README がドキュメントサイトのプラグインのページを指し、git の URL とプレースホルダを残さない" {
    explains '配布ツリーの `README.md` のテストです。ドキュメントサイトのプラグインのページへのリンクを持ち、git の URL と未置換のプレースホルダが無いことを確認します。'
    given_step "build 済みの cli/dist を持つリポジトリ本体がある"
    local readme
    when_step "--dry-run で配布ツリーを構築する"
    readme="$(read_output "$DIST/README.md")"
    then_step "ドキュメントサイトのページへのリンクを持ち、git の URL と未置換のプレースホルダが無い"
    assert_equal "$(grep -c 'git+' <<< "$readme" || true)" 0
    assert_equal "$(grep -cE '__[A-Za-z0-9_]+__' <<< "$readme" || true)" 0
    assert_equal "$(grep -cF 'https://pecotcraft.github.io/pecot/reference/tools/pecot-tools.html' <<< "$readme" || true)" 1
}

# --- 4. 配布物の起動 smoke ---

@test "配布ツリーの MCP サーバを起動すると、tools/list が定義書と同じツール名を返す" {
    explains '配布ツリーの `cli/dist/main.js` を起動するテストです。同梱した依存だけで MCP サーバとして応答し、`tools/list` が定義書（`interface/generated.json`）と同じツール名を返すことを確認します。'
    given_step "dry-run で作成した配布ツリーがある"
    local out="$SF/smoke-default.json"
    when_step "配布ツリーの MCP サーバを起動し、tools/list を呼び出す"
    smoke_must_answer "$out"
    then_step "MCP サーバとして応答し、定義書と同じツール名を返す"
    assert_equal "$(smoke_value "$out" sortedToolNames)" "$(generated_tool_names)"
}

@test "配布ツリーへの tools/call で、読み取りは成功し、DROP TABLE は not-allowed で拒否される" {
    explains 'awscli のテストダブルを置いて、配布ツリーの MCP サーバへ `tools/call` を送るテストです。`cli/dist` の外を読まずに、`aws_s3_ls` が成功し、Athena の `DROP TABLE` が `not-allowed` で拒否されることを確認します。'
    given_step "awscli のテストダブルと、dry-run で作成した配布ツリーがある"
    local out="$SF/smoke-calls.json"
    when_step "aws_s3_ls と DROP TABLE の Athena 照会を tools/call で送る"
    smoke_must_answer "$out"
    then_step "aws_s3_ls は成功し、DROP TABLE は not-allowed で拒否される"
    assert_equal "$(call_value "$out" 0 isError)" "false"
    assert_equal "$(call_value "$out" 1 isError)" "true"
    assert_equal "$(call_value "$out" 1 kind)" "not-allowed"
}

# --- 5. --out-dir ガード ---

@test "--out-dir が消してはいけない場所を指すと、消さずに拒否する" {
    explains 'publish が最初に消す `--out-dir` へ、リポジトリの配下・ルート・空でないディレクトリ・ファイル・親の無いパスを渡すテストです。どれも非ゼロで終了し、空でないディレクトリの中身を消さないことを確認します。'
    given_step "空でないディレクトリ・リポジトリへの symlink・ファイルがある"
    mkdir -p "$T/nonempty/keep"
    # symlink を経由してリポジトリ配下を指す場合も、正規化して同じ扱いにする。
    ln -s "$REPO_ROOT" "$T/repo-link"
    touch "$T/plain-file"
    when_step "消してはいけない場所を順に --out-dir に渡して publish を動かす"
    reject_out_dir "$REPO_ROOT/plugins/pecot-tools/cli/bin"
    reject_out_dir "$REPO_ROOT"
    reject_out_dir "/"
    reject_out_dir "$T/nonempty"
    reject_out_dir "$T/repo-link/plugins"
    reject_out_dir "$T/plain-file"
    reject_out_dir "$T/does-not-exist/child"
    then_step "どれも非ゼロで終了し、空でないディレクトリの中身を消さない"
    assert_equal "$(ls -A "$T/nonempty" | wc -l | tr -d ' ')" 1
}

@test "symlink 経由で起動しても、--out-dir のガードがリポジトリ配下を拒否する" {
    explains 'リポジトリ本体を指す symlink を経由して publish を起動し、`--out-dir` にリポジトリ配下を渡すテストです。起動のパスが symlink でも、リポジトリの外を求める理由で拒否することを確認します。'
    given_step "リポジトリ本体を指す symlink がある"
    local out="$REPO_ROOT/plugins/pecot-tools/cli/bin/.f02-outdir-check-$$"
    ln -s "$REPO_ROOT" "$T/repo-link"
    when_step "symlink 経由で publish を起動し、--out-dir にリポジトリ配下を渡す"
    run_attached bash "$T/repo-link/plugins/pecot-tools/cli/bin/publish-mcp-dist.sh" --dry-run --skip-build --out-dir="$out"
    then_step "リポジトリの外を求める理由を出し、非ゼロで終了する"
    assert_failure
    assert_output --partial "の外を指定してください: $out"
}
