# audit-mcp-dist.sh の検証 (#1050 / #1071)。npm と git はテストダブルに替え、2 ツリーとも fixture を渡す。
# npm の実物とのやり取りは、audit-mcp-dist-npm.bats と features/ の ci-all-information-security.feature が確かめる。

# bats file_tags=feature:CI-WORKFLOW-RELEASE,component-integration

bats_require_minimum_version 1.5.0

load audit-mcp-dist-helper

REGISTRY_URL="http://registry.example.test"
REPO_HEAD="0123456789abcdef0123456789abcdef01234567"

setup_file() {
    bats_load_library pecot-bats
    prepare_audit_file
}

teardown_file() {
    assert_real_record_untouched
}

setup() {
    bats_load_library pecot-bats
    T="$BATS_TEST_TMPDIR"
    export PECOT_AUDIT_RECORD="$T/audit-record.json"
    export NPM_TEST_DOUBLE_DIR="$T/npm-double"
    make_doubles "$T/doubles"
    export PATH="$T/doubles:$PATH"
}

# npm と git のテストダブルを $1 に置く。npm は audit の呼び出しを audit-calls.log に記録する。
make_doubles() {
    mkdir -p "$1" "$NPM_TEST_DOUBLE_DIR"
    : > "$NPM_TEST_DOUBLE_DIR/audit-calls.log"
    cat > "$1/npm" << NPM_EOF
#!/bin/sh
[ "\$1" != audit ] || printf '%s\n' "\$*" >> "$NPM_TEST_DOUBLE_DIR/audit-calls.log"
exec node "$REPO_ROOT/tools/ci/features/steps/doubles/npm.mjs" "\$@"
NPM_EOF
    cat > "$1/git" << GIT_EOF
#!/bin/sh
[ "\$1" = "-C" ] && shift 2
case "\$*" in
    "rev-parse HEAD") echo "$REPO_HEAD" ;;
    "show HEAD:pnpm-workspace.yaml") cat "$REPO_ROOT/pnpm-workspace.yaml" ;;
    *) echo "git のテストダブルに応答が無い: \$*" >&2; exit 99 ;;
esac
GIT_EOF
    chmod +x "$1/npm" "$1/git"
}

# npm audit が、$1 の応答のファイルにある advisory を返すようにする。
answer_audit() {
    : > "$NPM_TEST_DOUBLE_DIR/audit-calls.log"
    printf '{"advisories":%s}\n' "$(cat "$1")" > "$NPM_TEST_DOUBLE_DIR/audit.json"
}

# npm audit が、接続のエラーで失敗するようにする。
refuse_audit() {
    printf '{"failure":"request to %s failed, reason: connect ECONNREFUSED"}\n' "$REGISTRY_URL" > "$NPM_TEST_DOUBLE_DIR/audit.json"
}

# npm audit の呼び出しの記録を読んで添付し、回数を audit_count に置く。
read_audit_calls() {
    local log
    log="$(read_output "$NPM_TEST_DOUBLE_DIR/audit-calls.log")"
    audit_count="$(printf '%s' "$log" | grep -c '' || true)"
}

# 有効な記録を事前に置く。中止したときに記録が消えることの検証に使う。
place_stale_record() {
    cat > "$PECOT_AUDIT_RECORD" << 'STALE_EOF'
{
  "head": "0000000000000000000000000000000000000000",
  "registry": "https://registry.npmjs.org/",
  "createdAt": "2026-01-01T00:00:00.000Z",
  "dist": {
    "fingerprint": "0000000000000000000000000000000000000000000000000000000000000000",
    "total": 1,
    "vulnerabilities": { "critical": 0, "high": 0, "moderate": 0, "low": 0, "info": 0 },
    "excepted": []
  },
  "runtime": {
    "fingerprint": "1111111111111111111111111111111111111111111111111111111111111111",
    "total": 3,
    "vulnerabilities": { "critical": 0, "high": 0, "moderate": 0, "low": 0, "info": 0 },
    "excepted": []
  }
}
STALE_EOF
}

# write_exceptions <出力> <advisory,package>...
write_exceptions() {
    local out="$1"
    shift
    node - "$out" "$@" << 'WRITE_EXCEPTIONS_JS'
const fs = require("node:fs")
const [out, ...pairs] = process.argv.slice(2)
const exceptions = []
for (const pair of pairs) {
  const [advisory, pkg] = pair.split(",")
  exceptions.push({ advisory, package: pkg, reason: "テスト用", added: "2026-09-07", reevaluate: "テスト用" })
}
fs.writeFileSync(out, JSON.stringify({ exceptions }, null, 2) + "\n")
WRITE_EXCEPTIONS_JS
}

# 形の違う例外リストで、監査未実施として中止することを見る。
check_bad_exceptions() {
    local name="$1" file="$2" registry="$3"
    run_audit --dist="$(new_dist "$name")" --runtime-dist="$(new_runtime_dist "$name")" \
        --plans-dir="$PLANS_PECOTV" --registry="$registry" --exceptions="$file"
    assert_failure 1
    assert_stderr --partial "監査未実施のため中止"
}

# ルート "" の version / ルートの dependencies 宣言 / 依存の version などを 1 箇所だけ差し替える。
mutate_shrinkwrap() {
    node -e '
const fs = require("node:fs")
const [src, out, kind] = process.argv.slice(1)
const sw = JSON.parse(fs.readFileSync(src, "utf8"))
if (kind === "root-version") {
  sw.version = "9.9.9"
  sw.packages[""].version = "9.9.9"
} else if (kind === "root-deps") {
  sw.packages[""].dependencies = { lodash: "^4.17.15" }
} else if (kind === "dep-version") {
  sw.packages["node_modules/lodash"].version = "4.17.21"
} else if (kind === "no-packages") {
  delete sw.packages
} else if (kind === "empty-packages") {
  sw.packages = {}
} else if (kind === "reordered") {
  const flip = (o) => Object.fromEntries(Object.keys(o).reverse().map((k) => [k, o[k]]))
  sw.packages = flip(sw.packages)
  sw.packages["node_modules/lodash"] = flip(sw.packages["node_modules/lodash"])
}
fs.writeFileSync(out, JSON.stringify(sw, null, 2) + "\n")
' "$FIXTURE/package-lock.fixture.json" "$1" "$2"
}

runtime_manifest_field() {
    node -e '
const fs = require("node:fs")
const [file, query] = process.argv.slice(1)
const manifest = JSON.parse(fs.readFileSync(file, "utf8"))
const deps = manifest.dependencies || {}
if (query === "name") process.stdout.write(String(manifest.name))
else if (query === "workspace") process.stdout.write(Object.values(deps).filter((r) => /^(workspace|link|file|portal):/.test(r)).join(","))
else if (query === "overrides") process.stdout.write(JSON.stringify(manifest.overrides))
else process.stdout.write(deps[query] === undefined ? "__MISSING__" : String(deps[query]))
' "$T/runtime-manifest.json" "$1" 2> /dev/null || echo "__INVALID_JSON__"
}

write_audit_fixture() {
    node - "$1" "$2" << 'AUDIT_FIXTURE_JS'
const fs = require("node:fs")
const [out, kind] = process.argv.slice(2)
const adv = (id, name, severity) => ({
  source: id, name, dependency: name, title: `${name} advisory`,
  url: `https://github.com/advisories/GHSA-${id}`, severity, range: "*"
})
const trees = {
  // leaf の advisory 1 件が mid へ伝播する（via の文字列要素は経由を表す辺）。
  chain: {
    leaf: { name: "leaf", severity: "high", via: [adv("aaaa-aaaa-aaaa", "leaf", "high")], effects: ["mid"] },
    mid: { name: "mid", severity: "high", via: ["leaf"], effects: [] }
  },
  // 相互参照。訪問中集合で止めないと無限再帰になる。
  cycle: {
    a: { name: "a", severity: "high", via: ["b"], effects: ["b"] },
    b: { name: "b", severity: "high", via: ["a", adv("bbbb-bbbb-bbbb", "b", "high")], effects: ["a"] }
  },
  // cycle のキー順だけを逆にしたもの。列挙順で判定が揺れる退行を検知する (#1071 F-01)。
  cycleRev: {
    b: { name: "b", severity: "high", via: ["a", adv("bbbb-bbbb-bbbb", "b", "high")], effects: ["a"] },
    a: { name: "a", severity: "high", via: ["b"], effects: ["b"] }
  },
  // via の参照先が vulnerabilities に無い（npm が破棄した等）。npm 報告の severity へ倒す。
  orphan: {
    lonely: { name: "lonely", severity: "moderate", via: ["ghost"], effects: [] }
  },
  // 例外対象の advisory と報告に無い文字列参照を併せ持つ。fallback で severity が戻る (#1071 F-02 / F-12)。
  orphanMix: {
    pkg: { name: "pkg", severity: "high", via: [adv("aaaa-aaaa-aaaa", "pkg", "high"), "ghost"], effects: [] }
  },
  // 同一 advisory id が異なる 2 パッケージへ跨るケース (#1071 F-03)。
  dualpkg: {
    pkg1: { name: "pkg1", severity: "high", via: [adv("aaaa-aaaa-aaaa", "pkg1", "high")], effects: [] },
    pkg2: { name: "pkg2", severity: "high", via: [adv("aaaa-aaaa-aaaa", "pkg2", "high")], effects: [] }
  }
}
fs.writeFileSync(out, JSON.stringify({
  metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 }, dependencies: { total: 42 } },
  vulnerabilities: trees[kind]
}, null, 2) + "\n")
AUDIT_FIXTURE_JS
}

# stdout は 10 行で、順に status、message、total、critical、high、moderate、low、info、例外件数、blocking 件数。$3 は 0 始まり。
# stdout を監査結果と例外リストの組ごとのファイルに書いて添付し、$3 の行を summary_value に置く。
summary_field() {
    local audit="${1##*/}" exceptions="${2##*/}" out summary
    out="$T/summary-${audit%.json}-${exceptions%.json}.txt"
    node "$SUMMARY_JS" --audit="$1" --exceptions="$2" --label=テスト --fingerprint=ffff \
        --out="$T/unit-summary.json" > "$out"
    summary="$(read_output "$out")"
    summary_value="$(sed -n "$(($3 + 1))p" <<< "$summary")"
}

# release-groups.mjs だけを出力 $2 に差し替え、ほかの呼び出しは実 node へ exec する node のテストダブルを $1 に置く。
make_fake_node() {
    local dir="$1" groups_output="$2" real_node
    real_node="$(command -v node)"
    mkdir -p "$dir"
    cat > "$dir/node" << FAKE_NODE_EOF
#!/bin/bash
case "\${1:-}" in
    *release-groups.mjs)
        printf '%s' '$groups_output'
        exit 0
        ;;
esac
exec "$real_node" "\$@"
FAKE_NODE_EOF
    chmod +x "$dir/node"
}

@test "配布ツリーと永続層に脆弱性が無いと、監査を通して指紋と HEAD を監査記録に残す" {
    explains "カナリアの advisory だけを返す監査先で、配布ツリーと永続層を監査するテストです。終了コード 0 で要約行と pass が出て、監査記録に 2 つの指紋と HEAD と監査先が入ることを確認します。"
    given_step "カナリアの advisory だけを返す監査先がある"
    answer_audit "$RESPONSES/canary-only.json"
    local registry="$REGISTRY_URL" runtime_fp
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

@test "監査を中止すると、事前にあった監査記録を消す" {
    explains "事前に監査記録を置いてから、接続を拒否する監査先で監査するテストです。終了コード 1 で中止し、事前に置いた監査記録が消えることを確認します。"
    given_step "接続を拒否する監査先と、事前に置いた監査記録がある"
    refuse_audit
    place_stale_record
    when_step "その監査先を渡して配布ツリーと永続層を監査する"
    run_audit --dist="$(new_dist case3)" --runtime-dist="$(new_runtime_dist case3)" --exceptions="$EXC_EMPTY" \
        --plans-dir="$PLANS_PECOTV" --registry="$REGISTRY_URL"
    then_step "終了コード 1 で中止し、監査記録を消す"
    assert_failure 1
    # 記録が残ると publish が「監査を通った」と読む。
    refute [ -f "$PECOT_AUDIT_RECORD" ]
}

@test "pecot-visual の version plan が無いと、監査せずにスキップし、skipped の記録を残す" {
    explains "pecot だけの version plan を渡し、HEAD のリリースタグを空にして監査するテストです。監査先へ問い合わせずにスキップし、HEAD を持つ \`skipped: true\` の記録を残すことを確認します。"
    given_step "pecot だけの version plan と、空の HEAD のリリースタグがある"
    answer_audit "$RESPONSES/canary-only.json"
    when_step "監査する"
    run_attached --separate-stderr env PECOT_AUDIT_HEAD_TAGS="" bash "$AUDIT" --plugin=pecot-visual --dist="$(new_dist case6)" \
        --runtime-dist="$(new_runtime_dist case6)" --exceptions="$EXC_EMPTY" \
        --plans-dir="$PLANS_PECOT_ONLY" --registry="$REGISTRY_URL"
    then_step "監査先へ問い合わせずにスキップし、HEAD を持つ skipped: true の記録を残す"
    assert_success
    assert_output --partial "スキップ: pecot-visual の version plan が無いため"
    read_audit_calls
    assert_equal "$audit_count" "0"
    # publish はこの記録を読んで「監査していないリリース」と判定する。
    assert_equal "$(record_field skipped)" "true"
    assert_equal "$(record_field head)" "$REPO_HEAD"
    assert_equal "$(record_field dist.fingerprint)" "__MISSING__"
}

@test "--dev を付けると、version plan の探索先が無くても開発版として監査する" {
    explains "存在しない version plan の探索先と \`--dev\` を渡すテストです。開発版として監査して pass を出し、\`skipped\` を持たない記録を残すことを確認します。"
    given_step "存在しない version plan の探索先と、moderate の advisory を返す監査先がある"
    answer_audit "$RESPONSES/moderate.json"
    when_step "--dev を付けて監査する"
    run_audit --dist="$(new_dist case6b)" --runtime-dist="$(new_runtime_dist case6b)" --exceptions="$EXC_EMPTY" \
        --plans-dir="$T/no-such-plans" --dev --registry="$REGISTRY_URL"
    then_step "開発版として監査して pass を出し、skipped を持たない記録を残す"
    assert_success
    assert_output --partial "開発版: version plan とリリースタグを見ずに監査する"
    assert_output --partial "監査 pass（high 以上なし）"
    assert_equal "$(record_field skipped)" "__MISSING__"
}

@test "--dev を付けると、high を警告にとどめて続行し、件数を監査記録に残す（永続層の high は、永続層の警告と件数を残す）" {
    explains "\`--dev\` を付けて、永続層に high の advisory を返す監査先で監査するテストです。終了コード 0 で永続層の警告を出し、high の件数を記録に残すことを確認します。"
    given_step "永続層に high の advisory を返す監査先と、存在しない version plan の探索先がある"
    answer_audit "$RESPONSES/image-size-high.json"
    when_step "--dev を付けて監査する"
    run_audit --dist="$(new_dist case6c)" --runtime-dist="$(new_runtime_dist case6c)" --exceptions="$EXC_EMPTY" \
        --plans-dir="$T/no-such-plans" --dev --registry="$REGISTRY_URL"
    then_step "終了コード 0 で、永続層の high を警告にとどめて続行し、件数を監査記録に残す"
    assert_success
    assert_stderr --partial "WARNING: 永続層: high 以上の脆弱なパッケージ 1 件"
    assert_stderr --partial "image-size (high)"
    assert_stderr --partial "https://github.com/advisories/GHSA-w3rx-r6r6-pgpr"
    assert_output --partial "開発版: high 以上 1 件を警告して続行"
    assert_equal "$(record_field runtime.vulnerabilities.high)" "1"
}

@test "--dev を付けても、カナリアを検出できないと監査未実施として中止する" {
    explains "\`--dev\` を付けて、advisory を 1 件も返さない監査先で監査するテストです。開発版でも終了コード 1 で監査未実施として中止し、記録を残さないことを確認します。"
    given_step "advisory を 1 件も返さない監査先がある"
    answer_audit "$RESPONSES/no-advisory.json"
    when_step "--dev を付けて監査する"
    run_audit --dist="$(new_dist case6d)" --runtime-dist="$(new_runtime_dist case6d)" --exceptions="$EXC_EMPTY" \
        --plans-dir="$T/no-such-plans" --dev --registry="$REGISTRY_URL"
    then_step "終了コード 1 で、監査未実施として中止し、記録を残さない"
    assert_failure 1
    assert_stderr --partial "監査未実施のため中止"
    assert_equal "$(record_field head)" "__ABSENT__"
}

@test "critical の advisory だけでも、パッケージと advisory を示して中止する" {
    explains "配布ツリーに critical の advisory だけを返す監査先で監査する、判定の境界の上側のテストです。終了コード 1 で、severity の \`critical\` と advisory の title を示して中止することを確認します。"
    given_step "配布ツリーに critical の advisory だけを返す監査先がある"
    answer_audit "$RESPONSES/critical.json"
    when_step "配布ツリーと永続層を監査する"
    run_audit --dist="$(new_dist case8)" --runtime-dist="$(new_runtime_dist case8)" --exceptions="$EXC_EMPTY" \
        --plans-dir="$PLANS_PECOTV" --registry="$REGISTRY_URL"
    then_step "終了コード 1 で、severity の critical と advisory の title を示して中止する"
    assert_failure 1
    assert_stderr --partial "high 以上の脆弱なパッケージ 1 件"
    assert_stderr --partial "lodash (critical)"
    assert_stderr --partial "Command Injection in lodash"
}

@test "pecot-visual か text-rules の宣言を解釈できない version plan があると、問い合わせずに中止する（pecot-visual の引用値は、plan のパスを示す）" {
    explains "pecot-visual の bump を引用値で書いた version plan を渡すテストです。スキップに倒さず、plan のパスを示して監査未実施として中止し、監査先へ問い合わせないことを確認します。"
    given_step "pecot-visual の bump を引用値で書いた version plan がある"
    answer_audit "$RESPONSES/canary-only.json"
    when_step "その plan の探索先を渡して監査する"
    run_audit --dist="$(new_dist case10)" --runtime-dist="$(new_runtime_dist case10)" --exceptions="$EXC_EMPTY" \
        --plans-dir="$PLANS_PECOTV_QUOTED" --registry="$REGISTRY_URL"
    then_step "終了コード 1 で、plan のパスを示して監査未実施として中止し、監査先へ問い合わせない"
    assert_failure 1
    assert_stderr --partial "監査未実施のため中止"
    assert_stderr --partial "998-quoted.md"
    read_audit_calls
    assert_equal "$audit_count" "0"
}

@test "pecot-visual か text-rules の宣言を解釈できない version plan があると、問い合わせずに中止する（text-rules の引用値でも plan のパスを示す）" {
    explains "text-rules の bump を引用値で書いた version plan を渡すテストです。text-rules の bump は pecot-visual のリリースになるので、plan のパスを示して監査未実施として中止し、監査先へ問い合わせないことを確認します。"
    given_step "text-rules の bump を引用値で書いた version plan がある"
    # updateDependents: always により、text-rules の bump は pecot-visual のリリースになる。
    answer_audit "$RESPONSES/canary-only.json"
    when_step "その plan の探索先を渡して監査する"
    run_audit --dist="$(new_dist case10b)" --runtime-dist="$(new_runtime_dist case10b)" --exceptions="$EXC_EMPTY" \
        --plans-dir="$PLANS_TEXT_RULES_QUOTED" --registry="$REGISTRY_URL"
    then_step "終了コード 1 で、plan のパスを示して監査未実施として中止し、監査先へ問い合わせない"
    assert_failure 1
    assert_stderr --partial "監査未実施のため中止"
    assert_stderr --partial "996-quoted.md"
    read_audit_calls
    assert_equal "$audit_count" "0"
}

@test "version plan のキーを引用符で囲んでも、宣言として読んで監査する" {
    explains "text-rules と pecot-visual のキーを引用符で囲んだ version plan を渡すテストです。どちらもスキップせずに監査し、監査先へ 3 回問い合わせて pass することを確認します。"
    given_step "text-rules と pecot-visual のキーを引用符で囲んだ version plan がある"
    local plans case_id
    when_step "それぞれの plan を渡して監査する"
    then_step "どちらもスキップせずに監査し、監査先へ 3 回問い合わせて pass する"
    for plans in "$PLANS_TEXT_RULES_QUOTED_KEY" "$PLANS_PECOTV_QUOTED_KEY"; do
        case_id="case-${plans##*/}"
        answer_audit "$RESPONSES/canary-only.json"
        run_audit --dist="$(new_dist "$case_id")" --runtime-dist="$(new_runtime_dist "$case_id")" --exceptions="$EXC_EMPTY" \
            --plans-dir="$plans" --registry="$REGISTRY_URL"
        assert_success
        assert_output --partial "監査 pass（high 以上なし）"
        read_audit_calls
        assert_equal "$audit_count" "3"
    done
}

@test "version plan の探索先が存在しないと、中止する" {
    explains "存在しないディレクトリを \`--plans-dir\` に渡すテストです。終了コード 1 で、探索先が無いことを理由に示して中止することを確認します。"
    given_step "存在しないディレクトリがある"
    when_step "そのディレクトリを --plans-dir に渡して監査する"
    run_audit --dist="$(new_dist case11)" --runtime-dist="$(new_runtime_dist case11)" --exceptions="$EXC_EMPTY" \
        --plans-dir="$T/plans-missing" --registry="$REGISTRY_URL"
    then_step "終了コード 1 で、探索先が無いことを理由に示して中止する"
    assert_failure 1
    assert_stderr --partial "version plan の探索先がありません"
}

@test "--timeout=0 を渡すと、正の整数を求めて中止する" {
    explains "待ち上限の無効化にあたる \`--timeout=0\` を渡すテストです。coreutils の \`timeout\` が上限なしと扱う値を受け付けず、終了コード 1 で正の整数を求めることを確認します。"
    given_step "待ち上限を無効にする値がある"
    when_step "--timeout=0 を渡して監査する"
    run_audit --dist="$(new_dist case12)" --runtime-dist="$(new_runtime_dist case12)" --exceptions="$EXC_EMPTY" \
        --plans-dir="$PLANS_PECOTV" --registry="$REGISTRY_URL" --timeout=0
    then_step "終了コード 1 で、正の整数を求めて中止する"
    assert_failure 1
    assert_stderr --partial "正の整数"
}

@test "dist-manifest.mjs を直接起動すると、import 経由と同じ依存を持つ配布 package.json を出力する（text-rules の依存は、範囲まで含む）" {
    explains "\`dist-manifest.mjs\` を直接起動して、出力の JSON を publish が使う import 経由の結果と比べるテストです。依存が一致し、text-rules の依存を範囲ごと含むことを確認します。"
    given_step "配布 package.json を作る plugin のルートと repo のルートがある"
    when_step "dist-manifest.mjs を直接起動する"
    run_attached --separate-stderr node "$MANIFEST_JS" "$PECOTV_PLUGIN_ROOT" 0.0.0-test "$REPO_ROOT"
    assert_success
    printf '%s\n' "$output" > "$T/manifest.json"

    local version direct_deps import_deps gap
    version="$(node -e 'const fs=require("node:fs");process.stdout.write(String(JSON.parse(fs.readFileSync(process.argv[1],"utf8")).version))' \
        "$T/manifest.json" 2> /dev/null || echo "__INVALID_JSON__")"
    then_step "版が指定どおりで、依存が import 経由と一致し、text-rules の依存を範囲ごと含む"
    assert_equal "$version" "0.0.0-test"

    direct_deps="$(node -e 'const fs=require("node:fs");const d=JSON.parse(fs.readFileSync(process.argv[1],"utf8")).dependencies||{};process.stdout.write(Object.keys(d).sort().join(","))' \
        "$T/manifest.json" 2> /dev/null || echo "__INVALID_JSON__")"
    cat > "$T/manifest-import.mjs" << 'IMPORT_EOF'
import { pathToFileURL } from 'node:url'
const [modPath, pecotvRoot, repoRoot] = process.argv.slice(2)
const { buildDistManifest } = await import(pathToFileURL(modPath).href)
const deps = buildDistManifest(pecotvRoot, '0.0.0-test', repoRoot).dependencies
process.stdout.write(Object.keys(deps).sort().join(','))
IMPORT_EOF
    run_attached --separate-stderr node "$T/manifest-import.mjs" "$MANIFEST_JS" "$PECOTV_PLUGIN_ROOT" "$REPO_ROOT"
    assert_success
    import_deps="$output"
    assert_equal "$direct_deps" "$import_deps"
    # 同梱する text-rules の依存は、名前を列挙せず libs/text-rules/package.json の宣言と範囲まで比べる。
    gap="$(node -e '
const fs = require("node:fs")
const textRules = JSON.parse(fs.readFileSync(process.argv[1], "utf8")).dependencies
const out = JSON.parse(fs.readFileSync(process.argv[2], "utf8")).dependencies
const gap = Object.entries(textRules).filter(([name, range]) => out[name] !== range).map(([name]) => name)
process.stdout.write(Object.keys(textRules).length === 0 ? "TEXT_RULES_HAS_NO_DEPENDENCIES" : gap.sort().join(","))
' "$REPO_ROOT/libs/text-rules/package.json" "$T/manifest.json" 2> /dev/null || echo "__INVALID_JSON__")"
    assert_equal "$gap" ""
    [ -n "$import_deps" ] || fail "dependencies が空（比較が無意味になっている）"
}

@test "dist-manifest.mjs を直接起動すると、import 経由と同じ依存を持つ配布 package.json を出力する（引数が足りないと、usage を出す）" {
    explains "引数を渡さずに \`dist-manifest.mjs\` を起動するテストです。終了コード 1 で終わり、usage に \`<repo-root>\` が出力されることを確認します。"
    given_step "引数を 1 つも用意しない"
    when_step "引数を渡さずに dist-manifest.mjs を起動する"
    run_attached --separate-stderr node "$MANIFEST_JS"
    then_step "終了コード 1 で終わり、usage を stderr に出す"
    assert_failure 1
    assert_stderr --partial "usage: dist-manifest.mjs"
    assert_stderr --partial "<repo-root>"
}

@test "version plan が無くても HEAD に同じ版のリリースタグがあると、再監査する（同じ版のタグは、plan 無しでも監査して記録を残す）" {
    explains "publish が指紋の不一致で止まった後に、release commit で記録を作り直す場面のテストです。HEAD に同じ版のタグがあれば、plan 無しでも監査して記録を残すことを確認します。"
    given_step "pecot だけの version plan と、HEAD に同じ版のリリースタグがある"
    # タグは worktree 間で共有されるので作らず、PECOT_AUDIT_HEAD_TAGS で差し替える。
    answer_audit "$RESPONSES/canary-only.json"
    when_step "監査する"
    run_attached --separate-stderr env PECOT_AUDIT_HEAD_TAGS="pecot-visual-v$PLUGIN_VERSION" bash "$AUDIT" --plugin=pecot-visual \
        --dist="$(new_dist case14)" --runtime-dist="$(new_runtime_dist case14)" --exceptions="$EXC_EMPTY" \
        --plans-dir="$PLANS_PECOT_ONLY" --registry="$REGISTRY_URL"
    then_step "終了コード 0 で、再監査して pass を出し、監査先へ 3 回問い合わせ、配布ツリーの指紋を記録に残す"
    assert_success
    assert_output --partial "再監査: HEAD に pecot-visual-v$PLUGIN_VERSION"
    assert_output --partial "監査 pass（high 以上なし）"
    read_audit_calls
    assert_equal "$audit_count" "3"
    assert_equal "$(record_field skipped)" "__MISSING__"
    read_fixture_fp
    assert_equal "$(record_field dist.fingerprint)" "$fixture_fp"
}

@test "version plan が無くても HEAD に同じ版のリリースタグがあると、再監査する（別版のタグだけなら、スキップする）" {
    explains "publish が指紋の不一致で止まった後に、release commit で記録を作り直す場面のテストです。HEAD に別の版のタグしか無ければ、監査せずにスキップすることを確認します。"
    given_step "pecot だけの version plan と、無関係なタグだけを持つ HEAD がある"
    # 無関係なタグしか無ければスキップする（タグ判定が総当たりでないこと）。
    answer_audit "$RESPONSES/canary-only.json"
    when_step "監査する"
    run_attached --separate-stderr env PECOT_AUDIT_HEAD_TAGS="$(printf 'pecot-workflow-v1.0.0\npecot-visual-v0.0.0-other')" bash "$AUDIT" --plugin=pecot-visual \
        --dist="$(new_dist case14b)" --runtime-dist="$(new_runtime_dist case14b)" --exceptions="$EXC_EMPTY" \
        --plans-dir="$PLANS_PECOT_ONLY" --registry="$REGISTRY_URL"
    then_step "終了コード 0 で、スキップする"
    assert_success
    assert_output --partial "スキップ: pecot-visual の version plan が無いため"
}

@test "依存先の text-rules の version plan だけでも監査し、無関係な group だけの plan ではスキップする（text-rules だけなら 3 回問い合わせる）" {
    explains "text-rules だけの version plan を渡すテストです。スキップせずに監査先へ 3 回問い合わせて監査し、\`skipped\` を持たない記録を残すことを確認します。"
    given_step "text-rules だけの version plan と、空の HEAD のリリースタグがある"
    answer_audit "$RESPONSES/canary-only.json"
    when_step "監査する"
    run_attached --separate-stderr env PECOT_AUDIT_HEAD_TAGS="" bash "$AUDIT" --plugin=pecot-visual \
        --dist="$(new_dist case14c)" --runtime-dist="$(new_runtime_dist case14c)" --exceptions="$EXC_EMPTY" \
        --plans-dir="$PLANS_TEXT_RULES" --registry="$REGISTRY_URL"
    then_step "終了コード 0 で、スキップせずに監査して pass を出し、監査先へ 3 回問い合わせる"
    assert_success
    assert_output --partial "監査 pass（high 以上なし）"
    refute_output --partial "スキップ"
    read_audit_calls
    assert_equal "$audit_count" "3"
    assert_equal "$(record_field skipped)" "__MISSING__"
}

@test "依存先の text-rules の version plan だけでも監査し、無関係な group だけの plan ではスキップする（pecot-workflow だけなら skipped と記す）" {
    explains "pecot-workflow だけの version plan を渡すテストです。監査先へ問い合わせずにスキップし、\`skipped: true\` の記録を残すことを確認します。"
    given_step "pecot-workflow だけの version plan と、空の HEAD のリリースタグがある"
    answer_audit "$RESPONSES/canary-only.json"
    when_step "監査する"
    run_attached --separate-stderr env PECOT_AUDIT_HEAD_TAGS="" bash "$AUDIT" --plugin=pecot-visual \
        --dist="$(new_dist case14d)" --runtime-dist="$(new_runtime_dist case14d)" --exceptions="$EXC_EMPTY" \
        --plans-dir="$PLANS_WORKFLOW_ONLY" --registry="$REGISTRY_URL"
    then_step "終了コード 0 で、スキップして監査先へ問い合わせず、skipped: true の記録を残す"
    assert_success
    assert_output --partial "スキップ: pecot-visual の version plan が無いため"
    read_audit_calls
    assert_equal "$audit_count" "0"
    # 記録は添付してから読む。
    cp "$PECOT_AUDIT_RECORD" "$T/audit-record-case14d.json"
    attach_file "$T/audit-record-case14d.json"
    assert_equal "$(record_field skipped)" "true"
}

# workspace 依存を 2 つ持つ fixture のリポジトリを $groups_repo に作る。別の workspace 依存が増えても、列挙し直さずに追従することを見る。
make_groups_repo() {
    local lib
    groups_repo="$T/groups-repo"
    mkdir -p "$groups_repo/plugins/pecot-visual" "$groups_repo/libs/alpha" "$groups_repo/libs/beta" "$groups_repo/libs/gamma"
    cat > "$groups_repo/plugins/pecot-visual/package.json" << 'JSON_EOF'
{ "name": "fixture", "dependencies": { "@fx/alpha-pkg": "workspace:*", "left-pad": "1.0.0" }, "devDependencies": { "@fx/beta-pkg": "workspace:^" } }
JSON_EOF
    printf 'packages:\n  - libs/alpha\n  - libs/beta\n  - libs/gamma\n' > "$groups_repo/pnpm-workspace.yaml"
    for lib in alpha beta gamma; do
        printf '{ "name": "@fx/%s-pkg" }\n' "$lib" > "$groups_repo/libs/$lib/package.json"
        printf '{ "name": "%s-project" }\n' "$lib" > "$groups_repo/libs/$lib/project.json"
    done
    cat > "$groups_repo/nx.json" << 'JSON_EOF'
{ "release": { "groups": {
  "pecot-visual": { "projects": ["pecot-visual"] },
  "alpha-group": { "projects": ["alpha-project"] },
  "beta-group": { "projects": ["beta-project"] },
  "gamma-group": { "projects": ["gamma-project"] }
} } }
JSON_EOF
}

@test "release-groups.mjs は、workspace: 依存のある group だけを対象にし、引けない group があると中止する（実リポでは 2 つの group を列挙する）" {
    explains "\`release-groups.mjs\` を実リポジトリに対して動かすテストです。workspace の依存先の group だけを列挙することを確認します。"
    given_step "実リポジトリのルートがある"
    when_step "release-groups.mjs を実リポジトリに対して動かす"
    run_attached --separate-stderr node "$RELEASE_DIR/release-groups.mjs" "$REPO_ROOT" pecot-visual
    then_step "終了コード 0 で、依存先の group だけを列挙する"
    assert_success
    assert_equal "$(paste -sd ',' - <<< "$output")" "pecot-visual,text-rules"
}

@test "release-groups.mjs は、workspace: 依存のある group だけを対象にし、引けない group があると中止する（依存が増えても追従する）" {
    explains "workspace の依存を 2 つ持つ fixture に対して \`release-groups.mjs\` を動かすテストです。列挙し直さなくても、依存先の group だけを列挙することを確認します。"
    given_step "workspace の依存を 2 つ持つ fixture のリポジトリがある"
    make_groups_repo
    when_step "release-groups.mjs を fixture に対して動かす"
    run_attached --separate-stderr node "$RELEASE_DIR/release-groups.mjs" "$groups_repo" pecot-visual
    then_step "終了コード 0 で、依存先の group だけを列挙する"
    assert_success
    assert_equal "$(paste -sd ',' - <<< "$output")" "pecot-visual,alpha-group,beta-group"
}

@test "release-groups.mjs は、workspace: 依存のある group だけを対象にし、引けない group があると中止する（該当が無ければ終了コード 1 で止まる）" {
    explains "依存先を含む group が \`nx.json\` に無い fixture に対して \`release-groups.mjs\` を動かすテストです。終了コード 1 で止まり、引けない project の名前が出ることを確認します。"
    given_step "依存先を含む group が nx.json に無い fixture のリポジトリがある"
    make_groups_repo
    cat > "$groups_repo/nx.json" << 'JSON_EOF'
{ "release": { "groups": { "pecot-visual": { "projects": ["pecot-visual"] } } } }
JSON_EOF
    when_step "release-groups.mjs を fixture に対して動かす"
    run_attached --separate-stderr node "$RELEASE_DIR/release-groups.mjs" "$groups_repo" pecot-visual
    then_step "終了コード 1 で止まり、引けない project の名前を出す"
    assert_failure 1
    assert_stderr --partial "alpha-project"
}

@test "dist-fingerprint.mjs は、ルートの version とキー順を除いた依存ツリーから指紋を求める（ルートの version とキー順だけが違うと、同じ指紋になる）" {
    explains "\`dist-fingerprint.mjs\` に、ルートの version を変えた shrinkwrap と、キーの順を入れ替えた shrinkwrap を渡すテストです。監査と publish で同じ値になるよう、元の shrinkwrap と同じ指紋を返すことを確認します。"
    given_step "ルートの version を変えた shrinkwrap と、キーの順を入れ替えた shrinkwrap がある"
    read_fixture_fp
    assert_regex "$fixture_fp" '^[0-9a-f]{64}$'
    mutate_shrinkwrap "$T/sw-root-version.json" root-version
    mutate_shrinkwrap "$T/sw-reordered.json" reordered
    when_step "2 つの shrinkwrap の指紋を求める"
    run_attached --separate-stderr node "$FINGERPRINT" "$T/sw-root-version.json"
    local version_status="$status" version_fp="$output"
    run_attached --separate-stderr node "$FINGERPRINT" "$T/sw-reordered.json"
    local reordered_status="$status" reordered_fp="$output"
    then_step "どちらも元の shrinkwrap と同じ指紋を返す"
    assert_equal "$version_status" "0"
    assert_equal "$version_fp" "$fixture_fp"
    assert_equal "$reordered_status" "0"
    assert_equal "$reordered_fp" "$fixture_fp"
}

@test "dist-fingerprint.mjs は、ルートの version とキー順を除いた依存ツリーから指紋を求める（依存が変わると、別の指紋になる）" {
    explains "\`dist-fingerprint.mjs\` に、ルートの依存の宣言を変えた shrinkwrap と、依存の version を変えた shrinkwrap を渡すテストです。どちらも元の shrinkwrap と別の指紋を返すことを確認します。"
    given_step "ルートの依存の宣言を変えた shrinkwrap と、依存の version を変えた shrinkwrap がある"
    read_fixture_fp
    assert_regex "$fixture_fp" '^[0-9a-f]{64}$'
    mutate_shrinkwrap "$T/sw-root-deps.json" root-deps
    mutate_shrinkwrap "$T/sw-dep-version.json" dep-version
    when_step "2 つの shrinkwrap の指紋を求める"
    run_attached --separate-stderr node "$FINGERPRINT" "$T/sw-root-deps.json"
    local deps_status="$status" deps_fp="$output"
    run_attached --separate-stderr node "$FINGERPRINT" "$T/sw-dep-version.json"
    local dep_status="$status" dep_fp="$output"
    then_step "どちらも元の shrinkwrap と別の指紋を返す"
    assert_equal "$deps_status" "0"
    assert_not_equal "$deps_fp" "$fixture_fp"
    assert_equal "$dep_status" "0"
    assert_not_equal "$dep_fp" "$fixture_fp"
}

@test "dist-fingerprint.mjs は、ルートの version とキー順を除いた依存ツリーから指紋を求める（依存解決に失敗した shrinkwrap は、指紋にせず中止する）" {
    explains "\`dist-fingerprint.mjs\` に、packages の無い shrinkwrap と、ルートの項目が無い shrinkwrap を渡すテストです。有効な指紋として扱わず、終了コード 1 で理由を示して中止することを確認します。"
    given_step "packages を持たない shrinkwrap と、ルートの項目を持たない shrinkwrap を用意する"
    mutate_shrinkwrap "$T/sw-no-packages.json" no-packages
    mutate_shrinkwrap "$T/sw-empty-packages.json" empty-packages
    when_step "2 つの shrinkwrap の指紋を求める"
    run_attached --separate-stderr node "$FINGERPRINT" "$T/sw-no-packages.json"
    local no_status="$status" no_stderr="$stderr"
    run_attached --separate-stderr node "$FINGERPRINT" "$T/sw-empty-packages.json"
    local empty_status="$status" empty_stderr="$stderr"
    then_step "どちらも終了コード 1 で、packages の欠けとルートの欠けを示して中止する"
    assert_equal "$no_status" "1"
    assert_regex "$no_stderr" "packages がありません"
    assert_equal "$empty_status" "1"
    assert_regex "$empty_stderr" 'ルート "" がありません'
}

@test "dist-fingerprint.mjs は、ルートの version とキー順を除いた依存ツリーから指紋を求める（引数が無いと、usage を出して中止する）" {
    explains "\`dist-fingerprint.mjs\` を引数なしで起動するテストです。終了コード 1 で usage を出すことを確認します。"
    given_step "shrinkwrap を渡さない"
    when_step "dist-fingerprint.mjs を引数なしで起動する"
    run_attached --separate-stderr node "$FINGERPRINT"
    then_step "終了コード 1 で usage を出して中止する"
    assert_failure 1
    assert_stderr --partial "usage: dist-fingerprint.mjs"
}

@test "例外リストが空だと、永続層の high で中止し、監査記録を残さない" {
    explains "永続層に high の advisory を返す監査先で、空の例外リストを渡すテストです。例外の仕組みが常に判定を免れさせず、終了コード 1 で永続層の high を示して中止することを確認します。"
    given_step "永続層に high の advisory を返す監査先と、空の例外リストがある"
    answer_audit "$RESPONSES/image-size-high.json"
    when_step "空の例外リストを指定して監査する"
    run_audit --dist="$(new_dist case17)" --runtime-dist="$(new_runtime_dist case17)" \
        --plans-dir="$PLANS_PECOTV" --registry="$REGISTRY_URL" --exceptions="$EXC_EMPTY"
    then_step "終了コード 1 で永続層の high を示して中止し、監査記録を残さない"
    assert_failure 1
    assert_stderr --partial "永続層: high 以上の脆弱なパッケージ 1 件"
    assert_stderr --partial "image-size (high)"
    assert_stderr --partial "https://github.com/advisories/GHSA-w3rx-r6r6-pgpr"
    assert_stderr --partial "配布ツリー: 1 パッケージ"
    refute [ -f "$PECOT_AUDIT_RECORD" ]
}

@test "例外リストが 1 件不足していると、残る advisory で中止する" {
    explains "永続層の advisory 2 件のうち 1 件だけを例外リストに載せるテストです。終了コード 1 で、適用した例外の件数を要約行に出し、残る advisory で中止することを確認します。"
    given_step "永続層の advisory 2 件のうち 1 件だけを載せた例外リストと、その advisory を返す監査先がある"
    local exceptions="$T/exceptions-image-size-one.json"
    write_exceptions "$exceptions" "GHSA-w3rx-r6r6-pgpr,image-size"
    answer_audit "$RESPONSES/image-size-high.json"
    when_step "例外リストを指定して監査する"
    run_audit --dist="$(new_dist case18)" --runtime-dist="$(new_runtime_dist case18)" \
        --plans-dir="$PLANS_PECOTV" --registry="$REGISTRY_URL" --exceptions="$exceptions"
    then_step "終了コード 1 で、例外 1 件を要約行に出し、残る advisory で中止する"
    assert_failure 1
    assert_stderr --partial "例外 1 件"
    assert_stderr --partial "永続層: high 以上の脆弱なパッケージ 1 件"
}

@test "advisory の id は一致するが package が違う例外は、陳腐化として監査未実施で中止する" {
    explains "実在する advisory の id を、別の package の名前で例外リストに載せるテストです。例外なしに倒さず、終了コード 1 でツリーと id を示して監査未実施として中止し、記録を残さないことを確認します。"
    given_step "advisory の id は実在し、package の名前が違う例外リストと、その advisory を返す監査先がある"
    local exceptions="$T/exceptions-wrong-package.json"
    write_exceptions "$exceptions" "GHSA-w3rx-r6r6-pgpr,lodash"
    answer_audit "$RESPONSES/image-size-high.json"
    when_step "例外リストを指定して監査する"
    run_audit --dist="$(new_dist case19)" --runtime-dist="$(new_runtime_dist case19)" \
        --plans-dir="$PLANS_PECOTV" --registry="$REGISTRY_URL" --exceptions="$exceptions"
    then_step "終了コード 1 でツリーと id を示して監査未実施として中止し、記録を残さない"
    assert_failure 1
    assert_stderr --partial "監査未実施のため中止"
    assert_stderr --partial "永続層"
    assert_stderr --partial "GHSA-w3rx-r6r6-pgpr"
    refute [ -f "$PECOT_AUDIT_RECORD" ]
}

@test "配布ツリーの high も、例外リストの同じ規則で免除する" {
    explains "配布ツリーの lodash の advisory を例外リストで免除するテストです。終了コード 0 で、配布ツリー側でも免除した advisory を列挙し、high が 0 件の要約行と記録になることを確認します。"
    given_step "配布ツリーの lodash の advisory を免除する例外リストと、その advisory を返す監査先がある"
    local exceptions="$T/exceptions-lodash.json"
    write_exceptions "$exceptions" "GHSA-p6mc-m468-83gw,lodash"
    answer_audit "$RESPONSES/high.json"
    when_step "例外リストを指定して監査する"
    run_audit --dist="$(new_dist case20)" --runtime-dist="$(new_runtime_dist case20)" \
        --plans-dir="$PLANS_PECOTV" --registry="$REGISTRY_URL" --exceptions="$exceptions"
    then_step "終了コード 0 で、免除した advisory を列挙し、high 0 件の要約行と記録を残す"
    assert_success
    assert_output --partial "配布ツリーの例外適用: GHSA-p6mc-m468-83gw lodash (high)"
    assert_output --partial "配布ツリー: 1 パッケージ / critical 0 / high 0"
    assert_output --partial "監査 pass（high 以上なし）"
    assert_equal "$(record_field dist.excepted.length)" "1"
}

@test "形の違う例外リストや存在しない例外リストを渡すと、監査未実施として中止する（形の違う例外リストは、監査未実施として中止する）" {
    explains "破損した JSON や必須の項目が欠けた例外リストを渡すテストです。判定を緩める記載を例外なしに倒さず、どれも終了コード 1 で監査未実施として中止することを確認します。"
    given_step "破損した JSON や必須の項目を欠いた例外リスト 7 種類と、監査先を用意する"
    local bad="$T/bad-exceptions"
    mkdir -p "$bad"
    printf 'not json\n' > "$bad/broken.json"
    printf '{"exceptions": {}}\n' > "$bad/not-array.json"
    write_exceptions "$bad/bad-id.json" "CVE-2024-0001,image-size"
    write_exceptions "$bad/duplicate.json" "GHSA-w3rx-r6r6-pgpr,image-size" "GHSA-w3rx-r6r6-pgpr,image-size"
    cat > "$bad/empty-reason.json" << 'JSON_EOF'
{ "exceptions": [{ "advisory": "GHSA-w3rx-r6r6-pgpr", "package": "image-size", "reason": "" }] }
JSON_EOF
    # added / reevaluate も reason と同じく必須（非空文字列）(#1071 F-18)。
    cat > "$bad/empty-added.json" << 'JSON_EOF'
{ "exceptions": [{ "advisory": "GHSA-w3rx-r6r6-pgpr", "package": "image-size", "reason": "テスト用", "added": "", "reevaluate": "テスト用" }] }
JSON_EOF
    cat > "$bad/missing-reevaluate.json" << 'JSON_EOF'
{ "exceptions": [{ "advisory": "GHSA-w3rx-r6r6-pgpr", "package": "image-size", "reason": "テスト用", "added": "2026-09-07" }] }
JSON_EOF
    answer_audit "$RESPONSES/image-size-high.json"
    local registry="$REGISTRY_URL" kind
    when_step "7 種類の例外リストのそれぞれで監査する"
    then_step "どれも終了コード 1 で監査未実施として中止する"
    for kind in broken not-array bad-id duplicate empty-reason empty-added missing-reevaluate; do
        check_bad_exceptions "case21-$kind" "$bad/$kind.json" "$registry"
    done
}

@test "形の違う例外リストや存在しない例外リストを渡すと、監査未実施として中止する（存在しない例外リストは、監査未実施として中止する）" {
    explains "存在しない例外リストのパスを明示して渡すテストです。既定のパスの不在だけが例外なしであり、明示した例外リストの不在は終了コード 1 で中止することを確認します。"
    given_step "存在しない例外リストのパスがある"
    when_step "存在しない例外リストを指定して監査する"
    run_audit --dist="$(new_dist case21h)" --runtime-dist="$(new_runtime_dist case21h)" \
        --plans-dir="$PLANS_PECOTV" --registry="$REGISTRY_URL" --exceptions="$T/exceptions-missing.json"
    then_step "終了コード 1 で、指定された例外リストが無いと示して中止する"
    assert_failure 1
    assert_stderr --partial "指定された例外リストがありません"
}

@test "--dist と --runtime-dist の片方だけを渡すと、両方の指定を求めて中止する（--dist だけを渡す）" {
    explains "\`--dist\` だけを渡すテストです。\`--runtime-dist\` が npm のレジストリで解決されないよう、引数を読んだ時点で終了コード 1 を返すことを確認します。"
    given_step "配布ツリーだけがあり、永続層の指定が無い"
    when_step "--dist だけを渡して監査する"
    run_audit --dist="$(new_dist case22a)" --plans-dir="$PLANS_PECOTV" \
        --registry="$REGISTRY_URL" --exceptions="$EXC_EMPTY"
    then_step "終了コード 1 で、両方の指定を求めて中止する"
    assert_failure 1
    assert_stderr --partial "両方指定するか両方省略"
}

@test "--dist と --runtime-dist の片方だけを渡すと、両方の指定を求めて中止する（--runtime-dist だけを渡す）" {
    explains "\`--runtime-dist\` だけを渡すテストです。\`--dist\` が npm のレジストリで解決されないよう、引数を読んだ時点で終了コード 1 を返すことを確認します。"
    given_step "永続層だけがあり、配布ツリーの指定が無い"
    when_step "--runtime-dist だけを渡して監査する"
    run_audit --runtime-dist="$(new_runtime_dist case22b)" --plans-dir="$PLANS_PECOTV" \
        --registry="$REGISTRY_URL" --exceptions="$EXC_EMPTY"
    then_step "終了コード 1 で、両方の指定を求めて中止する"
    assert_failure 1
    assert_stderr --partial "両方指定するか両方省略"
}

@test "永続層に lockfile が無いと、永続層で止まった旨を示して監査未実施として中止する" {
    explains "\`package-lock.json\` の無い永続層を渡すテストです。2 つのツリーを同じ関数で監査するので、中止の文言に永続層の名前が入り、記録を残さないことを確認します。"
    given_step "package-lock.json の無い永続層と、監査先がある"
    local runtime="$T/runtime-case23-nolock"
    mkdir -p "$runtime"
    cp "$FIXTURE_RUNTIME/package.fixture.json" "$runtime/package.json"
    answer_audit "$RESPONSES/canary-only.json"
    when_step "lockfile の無い永続層を指定して監査する"
    run_audit --dist="$(new_dist case23)" --runtime-dist="$runtime" \
        --plans-dir="$PLANS_PECOTV" --registry="$REGISTRY_URL" --exceptions="$EXC_EMPTY"
    then_step "終了コード 1 で、永続層で止まった旨を示して中止し、記録を残さない"
    assert_failure 1
    assert_stderr --partial "監査未実施のため中止: 永続層:"
    refute [ -f "$PECOT_AUDIT_RECORD" ]
}

@test "runtime-manifest.mjs を直接起動すると、中核パッケージの版を固定した永続層の package.json を出力する" {
    explains "\`runtime-manifest.mjs\` を直接起動して、出力の JSON を見るテストです。\`@slidev/cli\` の版で中核パッケージを固定し、overrides と catalog の範囲を写し、ローカル参照を含まないことを確認します。"
    given_step "プラグインのルートがある"
    when_step "runtime-manifest.mjs をプラグインのルートを渡して起動する"
    run_attached --separate-stderr node "$RUNTIME_MANIFEST_JS" "$PECOTV_PLUGIN_ROOT"
    then_step "中核パッケージを固定し、overrides と catalog の範囲を写した package.json を出力する"
    assert_success
    printf '%s\n' "$output" > "$T/runtime-manifest.json"

    assert_equal "$(runtime_manifest_field name)" "pecotv-runtime"
    local core_pin overrides catalog_vite
    core_pin="$(node -e 'const fs=require("node:fs");process.stdout.write(String(JSON.parse(fs.readFileSync(process.argv[1],"utf8")).dependencies["@slidev/cli"]))' \
        "$PECOTV_PLUGIN_ROOT/assets/slidev/runtime/package.json")"
    assert_equal "$(runtime_manifest_field @slidev/cli)" "$core_pin"
    assert_equal "$(runtime_manifest_field @slidev/client)" "$core_pin"
    assert_equal "$(runtime_manifest_field @slidev/parser)" "$core_pin"
    assert_not_equal "$(runtime_manifest_field dom-to-pptx)" "__MISSING__"
    assert_equal "$(runtime_manifest_field workspace)" ""
    assert_equal "$(runtime_manifest_field playwright)" "__MISSING__"

    overrides="$(node -e 'const fs=require("node:fs");process.stdout.write(JSON.stringify(JSON.parse(fs.readFileSync(process.argv[1],"utf8")).overrides))' \
        "$PECOTV_PLUGIN_ROOT/assets/slidev/runtime/package.json")"
    assert_equal "$(runtime_manifest_field overrides)" "$overrides"

    # vite は catalog: で参照される。直接起動の出力では catalog の範囲に解決され、catalog: が残らない。
    catalog_vite="$(cd "$REPO_ROOT" && node -e '
const { parse } = require("yaml")
const w = parse(require("node:fs").readFileSync("pnpm-workspace.yaml", "utf8"))
process.stdout.write(String((w.catalog ?? w.catalogs?.default ?? {}).vite))')"
    assert_equal "$(runtime_manifest_field vite)" "$catalog_vite"
    refute grep -qF 'catalog:' "$T/runtime-manifest.json"
}

@test "runtime-manifest.mjs を直接起動すると、中核パッケージの版を固定した永続層の package.json を出力する（引数が無いと、usage を出して中止する）" {
    explains "\`runtime-manifest.mjs\` を引数なしで起動するテストです。終了コード 1 で usage を出すことを確認します。"
    given_step "プラグインのルートを渡さない"
    when_step "runtime-manifest.mjs を引数なしで起動する"
    run_attached --separate-stderr node "$RUNTIME_MANIFEST_JS"
    then_step "終了コード 1 で usage を出して中止する"
    assert_failure 1
    assert_stderr --partial "usage: runtime-manifest.mjs"
}

@test "audit-summary.mjs は、via の伝播・循環・例外の適用を、キーの並びによらず数える（via の伝播・循環・参照先の欠けを、high と例外の件数に数える）" {
    explains "\`audit-summary.mjs\` に、via の連鎖・循環・参照先の欠けを持つ合成の監査結果を渡すテストです。high の件数と、例外で免除した件数が期待どおりになることを確認します。"
    given_step "via の連鎖・循環・参照先の欠けを持つ監査結果と、免除する例外リストがある"
    local kind
    for kind in chain cycle orphan; do
        write_audit_fixture "$T/unit-$kind.json" "$kind"
    done
    write_exceptions "$T/exceptions-leaf.json" "GHSA-aaaa-aaaa-aaaa,leaf"
    write_exceptions "$T/exceptions-unused.json" "GHSA-zzzz-zzzz-zzzz,nothing"
    when_step "監査結果と例外リストの組ごとに要約を求める"
    local -a got=()
    summary_field "$T/unit-chain.json" "$EXC_EMPTY" 4; got+=("$summary_value")
    summary_field "$T/unit-chain.json" "$EXC_EMPTY" 9; got+=("$summary_value")
    summary_field "$T/unit-chain.json" "$T/exceptions-leaf.json" 4; got+=("$summary_value")
    summary_field "$T/unit-chain.json" "$T/exceptions-leaf.json" 8; got+=("$summary_value")
    summary_field "$T/unit-chain.json" "$EXC_EMPTY" 2; got+=("$summary_value")
    summary_field "$T/unit-cycle.json" "$EXC_EMPTY" 4; got+=("$summary_value")
    summary_field "$T/unit-orphan.json" "$EXC_EMPTY" 5; got+=("$summary_value")
    summary_field "$T/unit-chain.json" "$T/exceptions-unused.json" 8; got+=("$summary_value")
    summary_field "$T/unit-chain.json" "$T/exceptions-unused.json" 4; got+=("$summary_value")
    then_step "high と免除の件数を、via の伝播と循環と参照先の欠けに従って数える"
    assert_equal "${got[0]}" "2"
    assert_equal "${got[1]}" "2"
    assert_equal "${got[2]}" "0"
    assert_equal "${got[3]}" "1"
    assert_equal "${got[4]}" "42"
    assert_equal "${got[5]}" "2"
    assert_equal "${got[6]}" "1"
    assert_equal "${got[7]}" "0"
    assert_equal "${got[8]}" "2"
}

@test "audit-summary.mjs は、via の伝播・循環・例外の適用を、キーの並びによらず数える（循環の high も同じ件数に数える）" {
    explains "\`audit-summary.mjs\` に、キーの並びだけが違う 2 つの循環の監査結果を渡すテストです。修正前は列挙順に判定が依存して high が 1 件へ減っていたため、どちらも同じ件数になることを確認します。"
    given_step "キーの並びだけが違う 2 つの循環の監査結果がある"
    write_audit_fixture "$T/unit-cycle.json" cycle
    write_audit_fixture "$T/unit-cycleRev.json" cycleRev
    when_step "2 つの監査結果の要約を求める"
    local -a got=()
    summary_field "$T/unit-cycle.json" "$EXC_EMPTY" 4; got+=("$summary_value")
    summary_field "$T/unit-cycleRev.json" "$EXC_EMPTY" 4; got+=("$summary_value")
    summary_field "$T/unit-cycle.json" "$EXC_EMPTY" 9; got+=("$summary_value")
    summary_field "$T/unit-cycleRev.json" "$EXC_EMPTY" 9; got+=("$summary_value")
    then_step "どちらも high を 2 件に数え、ブロック対象の件数も同じにする"
    # 修正前は Object.keys の列挙順に判定が依存し、high 件数が 2 件から 1 件へ減っていた (#1071 F-01)。
    assert_equal "${got[0]}" "2"
    assert_equal "${got[1]}" "2"
    assert_equal "${got[3]}" "${got[2]}"
}

@test "audit-summary.mjs は、via の伝播・循環・例外の適用を、キーの並びによらず数える（同じ advisory の 2 パッケージへ、例外を独立に適用する）" {
    explains "\`audit-summary.mjs\` に、同じ advisory の id を 2 つのパッケージが持つ監査結果と、その両方を免除する例外リストを渡すテストです。重複エラーにならず、両方へ独立に適用されることを確認します。"
    given_step "同じ advisory の id を 2 つのパッケージが持つ監査結果と、両方を免除する例外リストがある"
    write_audit_fixture "$T/unit-dualpkg.json" dualpkg
    write_exceptions "$T/exceptions-dualpkg.json" "GHSA-aaaa-aaaa-aaaa,pkg1" "GHSA-aaaa-aaaa-aaaa,pkg2"
    when_step "監査結果と例外リストの要約を求める"
    local -a got=()
    summary_field "$T/unit-dualpkg.json" "$T/exceptions-dualpkg.json" 4; got+=("$summary_value")
    summary_field "$T/unit-dualpkg.json" "$T/exceptions-dualpkg.json" 8; got+=("$summary_value")
    then_step "重複エラーにせず、high を 0 件、免除を 2 件に数える"
    # 同一 advisory id が 2 パッケージへ跨る例外は、重複エラーにならず両方へ独立に適用される (#1071 F-03)。
    assert_equal "${got[0]}" "0"
    assert_equal "${got[1]}" "2"
}

@test "audit-summary.mjs は、via の伝播・循環・例外の適用を、キーの並びによらず数える（一度も一致しない例外を、例外未適用として残す）" {
    explains "\`audit-summary.mjs\` に、どの advisory にも一致しない例外を渡すテストです。判定を変えず、excepted-out へ「例外未適用」の行を 1 行残すことを確認します。"
    given_step "どの advisory にも一致しない例外リストと、via の連鎖を持つ監査結果がある"
    write_audit_fixture "$T/unit-chain.json" chain
    write_exceptions "$T/exceptions-unused.json" "GHSA-zzzz-zzzz-zzzz,nothing"
    when_step "excepted-out を指定して要約を求める"
    # 一度も一致しなかった例外は、判定を変えずに excepted-out へ「例外未適用」として 1 行残す (#1071 F-11)。
    node "$SUMMARY_JS" --audit="$T/unit-chain.json" --exceptions="$T/exceptions-unused.json" \
        --label=テスト --fingerprint=ffff --out="$T/unit-summary-unused.json" \
        --excepted-out="$T/unused-excepted-out.txt" > /dev/null
    then_step "excepted-out に、例外未適用の行を残す"
    run read_output "$T/unused-excepted-out.txt"
    assert_success
    assert_output --partial "テストの例外未適用: GHSA-zzzz-zzzz-zzzz nothing"
}

@test "audit-summary.mjs は、via の伝播・循環・例外の適用を、キーの並びによらず数える（severity が戻った理由を、ブロックの行に残す）" {
    explains "\`audit-summary.mjs\` に、参照先が報告に載っていない advisory と、その package を免除する例外リストを渡すテストです。severity が戻る理由を、blocking-out の advisory の行に残すことを確認します。"
    given_step "参照先が報告に載っていない advisory を持つ監査結果と、その package を免除する例外リストがある"
    write_audit_fixture "$T/unit-orphanMix.json" orphanMix
    write_exceptions "$T/exceptions-pkg.json" "GHSA-aaaa-aaaa-aaaa,pkg"
    when_step "blocking-out を指定して要約を求める"
    local -a got=()
    summary_field "$T/unit-orphanMix.json" "$T/exceptions-pkg.json" 4; got+=("$summary_value")
    summary_field "$T/unit-orphanMix.json" "$T/exceptions-pkg.json" 8; got+=("$summary_value")
    node "$SUMMARY_JS" --audit="$T/unit-orphanMix.json" --exceptions="$T/exceptions-pkg.json" \
        --label=テスト --fingerprint=ffff --out="$T/unit-summary-orphanmix.json" \
        --blocking-out="$T/orphan-mix-blocking.txt" > /dev/null
    then_step "件数を数え、blocking-out の行に参照先が報告に載っていない旨を残す"
    # fallback で severity が戻る理由を blocking の advisory 行に残す (#1071 F-02 / F-12)。
    assert_equal "${got[0]}" "1"
    assert_equal "${got[1]}" "1"
    run read_output "$T/orphan-mix-blocking.txt"
    assert_success
    assert_output --partial "advisory の参照先 ghost が報告に載っていない"
}

@test "audit-summary.mjs は、via の伝播・循環・例外の適用を、キーの並びによらず数える（登録 package が違う例外を、陳腐化として UNAVAILABLE にする）" {
    explains "\`audit-summary.mjs\` に、advisory の id は一致するが登録した package が違う例外を渡すテストです。advisory と package の組をキーにしても、陳腐化として \`UNAVAILABLE\` になることを確認します。"
    given_step "advisory の id は一致するが、登録した package が違う例外リストと、監査結果がある"
    write_audit_fixture "$T/unit-chain.json" chain
    write_exceptions "$T/exceptions-stale-other.json" "GHSA-aaaa-aaaa-aaaa,other-pkg"
    when_step "例外リストを指定して要約を求める"
    run_attached --separate-stderr node "$SUMMARY_JS" --audit="$T/unit-chain.json" --exceptions="$T/exceptions-stale-other.json" \
        --label=テスト --fingerprint=ffff --out="$T/unit-summary-stale.json"
    then_step "先頭の行に UNAVAILABLE を出し、advisory の id を示す"
    assert_line --index 0 "UNAVAILABLE"
    assert_output --partial "GHSA-aaaa-aaaa-aaaa"
}

@test "audit-summary.mjs は、via の伝播・循環・例外の適用を、キーの並びによらず数える（引数が無いと、usage を出して中止する）" {
    explains "\`audit-summary.mjs\` を引数なしで起動するテストです。終了コード 1 で usage を出すことを確認します。"
    given_step "監査結果と例外リストのどちらも渡さない"
    when_step "audit-summary.mjs を引数なしで起動する"
    run_attached --separate-stderr node "$SUMMARY_JS"
    then_step "終了コード 1 で usage を出して中止する"
    assert_failure 1
    assert_stderr --partial "usage: audit-summary.mjs"
}

@test "配布ツリーと永続層の両方に high があると、両方のツリーのエラーを出して中止する" {
    explains "配布ツリーの lodash と永続層の image-size の両方に high の advisory を返す監査先で監査するテストです。終了コード 1 で、2 つのツリーのエラーのまとまりが両方出ることを確認します。"
    given_step "配布ツリーと永続層の両方に high の advisory を返す監査先がある"
    answer_audit "$RESPONSES/both-high.json"
    when_step "監査する"
    run_audit --dist="$(new_dist case26)" --runtime-dist="$(new_runtime_dist case26)" \
        --plans-dir="$PLANS_PECOTV" --registry="$REGISTRY_URL" --exceptions="$EXC_EMPTY"
    then_step "終了コード 1 で、配布ツリーと永続層の両方のエラーを出して中止する"
    assert_failure 1
    assert_stderr --partial "配布ツリー: high 以上の脆弱なパッケージ 1 件"
    assert_stderr --partial "lodash (high)"
    assert_stderr --partial "永続層: high 以上の脆弱なパッケージ 1 件"
    assert_stderr --partial "image-size (high)"
}

@test "永続層の依存解決に失敗すると、永続層で止まった旨を示して監査未実施として中止する" {
    explains "\`npm install\` だけを差し替え、配布ツリーでは成功させ、永続層では失敗させるテストです。\`install\` を 2 回呼んだ後に永続層で止まった旨を示して中止し、記録を残さないことを確認します。"
    given_step "配布ツリーでは依存解決に成功し、永続層では失敗する npm のテストダブルがある"
    local stub="$T/case27-npm" count npm_double install_count
    count="$stub/install-count"
    npm_double="$(command -v npm)"
    mkdir -p "$stub"
    echo 0 > "$count"
    cat > "$stub/npm" << STUB_EOF
#!/bin/bash
# resolve_tree() の npm install だけを差し替え、ほかは setup の npm のテストダブルに渡す。
if [ "\$1" != "install" ]; then
    exec "$npm_double" "\$@"
fi
N=\$(( \$(cat "$count") + 1 ))
echo "\$N" > "$count"
if [ "\$N" -eq 1 ]; then
    cp "$FIXTURE/package-lock.fixture.json" package-lock.json
    exit 0
fi
echo "stub npm install: 依存解決に失敗（テスト注入）" >&2
exit 1
STUB_EOF
    chmod +x "$stub/npm"

    answer_audit "$RESPONSES/canary-only.json"
    when_step "npm のテストダブルを先に見つかる状態で監査する"
    run_attached --separate-stderr env PATH="$stub:$PATH" bash "$AUDIT" --plugin=pecot-visual --plans-dir="$PLANS_PECOTV" \
        --registry="$REGISTRY_URL" --exceptions="$EXC_EMPTY"
    then_step "永続層で止まった旨を示して中止し、install を 2 回呼び、記録を残さない"
    assert_failure 1
    assert_stderr --partial "監査未実施のため中止: 永続層: 依存解決に失敗しました"
    assert_output --partial "配布ツリーの依存を監査"
    install_count="$(read_output "$count")"
    assert_equal "$install_count" "2"
    refute [ -f "$PECOT_AUDIT_RECORD" ]
}

@test "release group の解決結果が空か空要素を含むと、監査先へ問い合わせずに中止する" {
    explains "\`node\` のテストダブルで \`release-groups.mjs\` の出力を、空と、空行を含む形に差し替えるテストです。空の group 名を宣言ありと読まず、問い合わせずに監査未実施として中止し、記録を残さないことを確認します。"
    given_step "release group の解決結果が、空の場合と空行を含む場合の 2 つの node のテストダブルがある"
    make_fake_node "$T/case29a-node" ""
    make_fake_node "$T/case29b-node" "$(printf 'pecot-visual\n\ntext-rules')"
    local variant
    when_step "PATH の先頭に node のテストダブルを置き、それぞれ監査する"
    then_step "どちらも監査先へ問い合わせず、監査未実施として中止し、記録を残さない"
    for variant in a b; do
        rm -f "$PECOT_AUDIT_RECORD"
        answer_audit "$RESPONSES/canary-only.json"
        run_attached --separate-stderr env PATH="$T/case29$variant-node:$PATH" bash "$AUDIT" --plugin=pecot-visual \
            --dist="$(new_dist "case29$variant")" --runtime-dist="$(new_runtime_dist "case29$variant")" \
            --plans-dir="$PLANS_PECOTV" --registry="$REGISTRY_URL" --exceptions="$EXC_EMPTY"
        assert_failure
        assert_stderr --partial "監査未実施のため中止: release group"
        read_audit_calls
        assert_equal "$audit_count" "0"
        refute [ -f "$PECOT_AUDIT_RECORD" ]
    done
}

@test "同梱の audit-exceptions.json は、loadExceptions が読める例外リストの形を満たす" {
    explains "既定の \`audit-exceptions.json\` を \`audit-summary.mjs\` の \`loadExceptions\` で読むテストです。ほかのケースは一時ファイルを渡すので、実在のファイルの書き損じをここで検出できることを確認します。"
    given_step "同梱の audit-exceptions.json がある"
    when_step "loadExceptions で同梱の例外リストを読む"
    run_attached env SUMMARY_JS="$SUMMARY_JS" EXC="$RELEASE_DIR/../src/audit-exceptions.json" node --input-type=module -e '
import { pathToFileURL } from "node:url"
const { loadExceptions } = await import(pathToFileURL(process.env.SUMMARY_JS).href)
loadExceptions(process.env.EXC)
'
    then_step "例外リストの形の検査を通り、終了コード 0 で読み終える"
    assert_success
}
