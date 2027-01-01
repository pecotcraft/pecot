# audit-mcp-dist.sh のテストの補助。audit-mcp-dist.bats と audit-mcp-dist-npm.bats が読み込む。
# shellcheck shell=bash disable=SC2034,SC2154

RELEASE_DIR="$(cd "$BATS_TEST_DIRNAME/../bin" && pwd)"
REPO_ROOT="$(cd "$RELEASE_DIR/../../../.." && pwd)"
PECOTV_PLUGIN_ROOT="$REPO_ROOT/plugins/pecot-visual"
AUDIT="$RELEASE_DIR/audit-mcp-dist.sh"
FINGERPRINT="$RELEASE_DIR/dist-fingerprint.mjs"
SUMMARY_JS="$RELEASE_DIR/audit-summary.mjs"
MANIFEST_JS="$PECOTV_PLUGIN_ROOT/cli/bin/dist-manifest.mjs"
RUNTIME_MANIFEST_JS="$PECOTV_PLUGIN_ROOT/cli/bin/runtime-manifest.mjs"
FIXTURE="$BATS_TEST_DIRNAME/fixtures/audit"
FIXTURE_RUNTIME="$BATS_TEST_DIRNAME/fixtures/audit-runtime"
REAL_RECORD_FILE="$REPO_ROOT/.nx/release-audit/pecot-visual-audit.json"

# 本監査の前にカナリア監査（minimist）を行うので、成立させる応答にはカナリアを含める。
# lodash の advisory id はケースごとに変える。同じ id では、先に評価した severity が cacache から返る。
CANARY_ADV='"minimist":[{"id":1097678,"url":"https://github.com/advisories/GHSA-xvch-5gv4-984h","title":"Prototype Pollution in minimist","severity":"critical","vulnerable_versions":">=1.0.0 <1.2.6","cwe":["CWE-1321"],"cvss":{"score":9.8,"vectorString":"CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"}}]'
LODASH_HIGH='"lodash":[{"id":1523,"url":"https://github.com/advisories/GHSA-p6mc-m468-83gw","title":"Prototype Pollution in lodash","severity":"high","vulnerable_versions":"<4.17.19","cwe":["CWE-770"],"cvss":{"score":7.4,"vectorString":"CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:H/A:N"}}]'
LODASH_MODERATE='"lodash":[{"id":1065,"url":"https://github.com/advisories/GHSA-29mw-wpgm-hmr9","title":"Regular Expression Denial of Service (ReDoS) in lodash","severity":"moderate","vulnerable_versions":"<4.17.21","cwe":["CWE-1333"],"cvss":{"score":5.3,"vectorString":"CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L"}}]'
# 永続層 fixture (image-size@1.2.1) 用。id・url・vulnerable_versions は実在の advisory の写し。
IMAGE_SIZE_HIGH='"image-size":[{"id":1138808,"url":"https://github.com/advisories/GHSA-w3rx-r6r6-pgpr","title":"image-size: ICNS parser allows denial of service through an infinite loop","severity":"high","vulnerable_versions":"<=2.0.2","cwe":["CWE-835"],"cvss":{"score":7.5,"vectorString":"CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H"}},{"id":1138809,"url":"https://github.com/advisories/GHSA-5p2g-fcmc-qvqq","title":"image-size: JXL and HEIF parsers allow denial of service through infinite loops","severity":"high","vulnerable_versions":"<=2.0.2","cwe":["CWE-835"],"cvss":{"score":7.5,"vectorString":"CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H"}}]'
# 実在の lodash の advisory に critical は無いので、severity だけ差し替えた合成応答。
LODASH_CRITICAL='"lodash":[{"id":1673,"url":"https://github.com/advisories/GHSA-35jh-r3h4-6jhm","title":"Command Injection in lodash","severity":"critical","vulnerable_versions":"<4.17.21","cwe":["CWE-77"],"cvss":{"score":9.8,"vectorString":"CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"}}]'

# 応答・例外リスト・version plan・fixture の指紋を用意する。setup_file が呼ぶ。
prepare_audit_file() {
    # git hook から起動されると export される GIT_* が、被テストスクリプトの unset を打ち消すので捨てる。
    unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY \
        GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_PREFIX GIT_COMMON_DIR GIT_NAMESPACE

    export RESPONSES="$BATS_FILE_TMPDIR/responses"
    mkdir -p "$RESPONSES"
    # advisory を 1 件も返さないレジストリ（bulk が 200 と `{}`）。カナリアも落ちる。
    echo '{}' > "$RESPONSES/no-advisory.json"
    echo "{$CANARY_ADV}" > "$RESPONSES/canary-only.json"
    echo "{$CANARY_ADV,$LODASH_HIGH}" > "$RESPONSES/high.json"
    echo "{$CANARY_ADV,$LODASH_MODERATE}" > "$RESPONSES/moderate.json"
    echo "{$CANARY_ADV,$LODASH_CRITICAL}" > "$RESPONSES/critical.json"
    # 永続層のみ high（配布ツリーの lodash には advisory を返さない）。
    echo "{$CANARY_ADV,$IMAGE_SIZE_HIGH}" > "$RESPONSES/image-size-high.json"
    echo "{$CANARY_ADV,$LODASH_HIGH,$IMAGE_SIZE_HIGH}" > "$RESPONSES/both-high.json"

    # 判定を既定の audit-exceptions.json に左右させないため、全ケースで --exceptions を渡す。
    export EXC_EMPTY="$BATS_FILE_TMPDIR/exceptions-empty.json"
    printf '{"exceptions":[]}\n' > "$EXC_EMPTY"

    # version plan の探索先。実リポの plan の有無に左右されないよう、常に --plans-dir で渡す。
    export PLANS_PECOTV="$BATS_FILE_TMPDIR/plans-pecotv"
    write_plan "$PLANS_PECOTV/1050-audit.md" 'pecot-visual: patch'
    export PLANS_PECOT_ONLY="$BATS_FILE_TMPDIR/plans-pecot-only"
    write_plan "$PLANS_PECOT_ONLY/999-pecot-only.md" 'pecot: patch'
    # text-rules の group は updateDependents: always なので、nx は依存元の pecot-visual も上げる。
    export PLANS_TEXT_RULES="$BATS_FILE_TMPDIR/plans-text-rules"
    write_plan "$PLANS_TEXT_RULES/997-text-rules.md" 'text-rules: patch'
    export PLANS_WORKFLOW_ONLY="$BATS_FILE_TMPDIR/plans-workflow-only"
    write_plan "$PLANS_WORKFLOW_ONLY/996-workflow.md" 'pecot-workflow: patch'
    # key の行はあるが、引用値のため bump 宣言として抽出できない形。
    export PLANS_PECOTV_QUOTED="$BATS_FILE_TMPDIR/plans-pecotv-quoted"
    write_plan "$PLANS_PECOTV_QUOTED/998-quoted.md" 'pecot-visual: "patch"'
    export PLANS_TEXT_RULES_QUOTED="$BATS_FILE_TMPDIR/plans-text-rules-quoted"
    write_plan "$PLANS_TEXT_RULES_QUOTED/996-quoted.md" 'text-rules: "patch"'
    # キーを引用符で囲んだ形。YAML では引用符なしのキーと同じ宣言になる。
    export PLANS_TEXT_RULES_QUOTED_KEY="$BATS_FILE_TMPDIR/plans-text-rules-quoted-key"
    write_plan "$PLANS_TEXT_RULES_QUOTED_KEY/995-quoted-key.md" '"text-rules": minor'
    export PLANS_PECOTV_QUOTED_KEY="$BATS_FILE_TMPDIR/plans-pecotv-quoted-key"
    write_plan "$PLANS_PECOTV_QUOTED_KEY/994-quoted-key.md" "'pecot-visual': patch"

    PLUGIN_VERSION="$(node -e "process.stdout.write(require('$PECOTV_PLUGIN_ROOT/.claude-plugin/plugin.json').version)")"
    # 判定に使う @test が read_fixture_fp で添付できるよう、指紋をファイルにも残す。
    node "$FINGERPRINT" "$FIXTURE/package-lock.fixture.json" > "$BATS_FILE_TMPDIR/fixture-fingerprint.txt"
    FIXTURE_FP="$(cat "$BATS_FILE_TMPDIR/fixture-fingerprint.txt")"
    export PLUGIN_VERSION FIXTURE_FP
}

# 既定パスの記録が、本テストの fixture 由来の指紋を持たないことだけを見る（記録が無ければ通す）。teardown_file が呼ぶ。
assert_real_record_untouched() {
    local real_fp
    real_fp="$(real_record_fingerprint)"
    [ -z "$real_fp" ] || assert_not_equal "$real_fp" "$FIXTURE_FP"
}

# $1 にリリース対象の宣言 $2 を持つ version plan を書く。
write_plan() {
    mkdir -p "$(dirname "$1")"
    printf -- '---\n%s\n---\n\nテスト用の plan。\n' "$2" > "$1"
}

# 既定パスの記録の配布ツリー指紋。記録が無い・読めない・指紋を持たない場合は空を返す。
real_record_fingerprint() {
    [ -f "$REAL_RECORD_FILE" ] || return 0
    node -e '
const fs = require("node:fs")
let data = null
try { data = JSON.parse(fs.readFileSync(process.argv[1], "utf8")) } catch { data = null }
const dist = data !== null && typeof data === "object" ? data.dist : undefined
const fp = dist !== null && typeof dist === "object" ? dist.fingerprint : undefined
process.stdout.write(typeof fp === "string" ? fp : "")
' "$REAL_RECORD_FILE" 2> /dev/null
}

# setup_file が求めた fixture の指紋を読んで添付し、fixture_fp に置く。
read_fixture_fp() {
    fixture_fp="$(read_output "$BATS_FILE_TMPDIR/fixture-fingerprint.txt")"
}

# 記録の欠け・破損・フィールドの欠けを、__ABSENT__・__UNREADABLE__・__MISSING__ で分けて返す。記録は添付する。
record_field() {
    attach_file "$PECOT_AUDIT_RECORD"
    node -e '
const fs = require("node:fs")
const [file, query] = process.argv.slice(1)
if (!fs.existsSync(file)) {
  process.stdout.write("__ABSENT__")
  process.exit(0)
}
let data = null
try {
  data = JSON.parse(fs.readFileSync(file, "utf8"))
} catch {
  process.stdout.write("__UNREADABLE__")
  process.exit(0)
}
let cur = data
for (const key of query.split(".")) cur = cur !== null && typeof cur === "object" ? cur[key] : undefined
process.stdout.write(cur === undefined ? "__MISSING__" : String(cur))
' "$PECOT_AUDIT_RECORD" "$1"
}

# npm が対象ディレクトリへ書き込んでも fixture を汚さないよう、毎回コピーして使う。
# fixture は、Dependabot が依存の定義として読まない .fixture.json の名前で追跡し、コピーするときに npm が読む名前にする。
new_dist() {
    local dir="$T/dist-$1"
    mkdir -p "$dir"
    cp "$FIXTURE/package.fixture.json" "$dir/package.json"
    cp "$FIXTURE/package-lock.fixture.json" "$dir/package-lock.json"
    echo "$dir"
}

new_runtime_dist() {
    local dir="$T/runtime-$1"
    mkdir -p "$dir"
    cp "$FIXTURE_RUNTIME/package.fixture.json" "$dir/package.json"
    cp "$FIXTURE_RUNTIME/package-lock.fixture.json" "$dir/package-lock.json"
    echo "$dir"
}

# 監査を動かし、出力を添付する。結果は $status・$output（stdout）・$stderr に入る。
run_audit() {
    run_attached --separate-stderr bash "$AUDIT" --plugin=pecot-visual "$@"
}
