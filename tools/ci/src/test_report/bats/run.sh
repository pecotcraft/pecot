#!/usr/bin/env bash
# bats のテストのファイルを 1 本ずつ動かし、落ちたファイルがあれば一覧を出して 1 で終わる。
# PECOT_REPORT_RESULTS を渡すと、@test ごとの Allure の結果をそこに書き、説明の無い passed の @test でも落ちる。
# 使い方: [PECOT_REPORT_RESULTS=<dir>] bash tools/ci/src/test_report/bats/run.sh <ファイル>...
set -u

ROOT="$(cd -P "$(dirname "${BASH_SOURCE[0]}")/../../../../.." && pwd -P)"
# shellcheck source=../allure-result.sh
. "$ROOT/tools/ci/src/test_report/allure-result.sh"

BATS="$ROOT/node_modules/.bin/bats"
FORMATTER="$ROOT/tools/ci/src/test_report/bats/allure-formatter.sh"
RESULTS="${PECOT_REPORT_RESULTS:-}"
# テストと被テストのスクリプトには渡さない。外の run.sh が置いた値も、テストの中の run.sh には持ち込まない。
LEVELS="${PECOT_TEST_LEVELS:-}"
ADDED="${PECOT_ADDED_TESTS:-}"
unset PECOT_REPORT_RESULTS PECOT_BATS_REPORT PECOT_BATS_ATTACHMENTS PECOT_TEST_LEVELS PECOT_ADDED_TESTS
export BATS_LIB_PATH="$ROOT/tools/ci/src/test_report/bats:$ROOT/node_modules"

# bats の --jobs は GNU parallel で @test を並べる。GNU parallel は空いた枠を待つ間に眠るため、枠は CPU の数より多くする。
if ! command -v parallel > /dev/null 2>&1; then
    echo "ERROR: bats の --jobs に GNU parallel が要ります（.devcontainer/Dockerfile で入れています）" >&2
    exit 1
fi
JOBS=$(($(nproc) * 4))

# PECOT_TEST_LEVELS の範囲のテストレベルのテストだけを、タグで選択する。値の意味は tools/scenario-runs/src/cucumber/test-levels.mjs と同じ。
filter=()
case "$LEVELS" in
    "") ;;
    exclude-system-integration) filter=(--filter-tags '!system-integration') ;;
    only-system-integration) filter=(--filter-tags system-integration) ;;
    *)
        echo "ERROR: PECOT_TEST_LEVELS は exclude-system-integration か only-system-integration です: $LEVELS" >&2
        exit 2
        ;;
esac

if [ -n "$ADDED" ] && [ "$LEVELS" != only-system-integration ]; then
    echo "ERROR: PECOT_ADDED_TESTS は、PECOT_TEST_LEVELS=only-system-integration と一緒に指定します" >&2
    exit 2
fi

# PECOT_ADDED_TESTS（<リポのルートからのパス>#<@test の名前> の配列の JSON）のうち、ファイルの @test に一致する正規表現を出力する。無ければ何も出力しない。
added_filter() {
    # shellcheck disable=SC2016  # node へ渡す JS 本文
    ADDED="$ADDED" node -e '
const prefix = `${process.argv[1]}#`;
const names = JSON.parse(process.env.ADDED).filter((test) => test.startsWith(prefix)).map((test) => test.slice(prefix.length));
process.stdout.write(names.map((name) => `^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`).join("|"));
' "$(allure_result_relpath "$1" "$ROOT")"
}

work=""
trap 'rm -rf "$work"' EXIT

failed=()
missing=()
for file in "$@"; do
    selection=()
    if [ -n "$ADDED" ]; then
        pattern="$(added_filter "$file")" || exit 1
        [ -n "$pattern" ] || continue
        selection=(--filter "$pattern")
    fi
    echo "==> bats $file"
    rc=0
    if [ -z "$RESULTS" ]; then
        "$BATS" --jobs "$JOBS" "${filter[@]}" "${selection[@]}" "$file" || rc=$?
        [ "$rc" -eq 0 ] || failed+=("$file (exit $rc)")
        continue
    fi
    work="$(mktemp -d)"
    mkdir "$work/attachments"
    start="$(allure_result_now_ms)"
    # stderr はそのまま流し、読み込みで止まったときの理由に添える写しを取る。
    {
        PECOT_BATS_REPORT=1 PECOT_BATS_ATTACHMENTS="$work/attachments" "$BATS" --jobs "$JOBS" "${filter[@]}" "${selection[@]}" -T --formatter tap --report-formatter "$FORMATTER" --output "$work" "$file" \
            2>&1 1>&3 3>&- | tee "$work/stderr" >&2 3>&-
        rc="${PIPESTATUS[0]}"
    } 3>&1
    if grep -q '^{"uuid":' "$work/report.log" 2> /dev/null; then
        allure_result_split "$work/report.log" "$RESULTS"
        find "$work/attachments" -mindepth 1 -maxdepth 1 -type f -exec mv -t "$RESULTS" {} +
    elif [ "$rc" -ne 0 ]; then
        # 題の重なりやファイルの直下のコードの失敗では、bats は formatter に何も渡さずに終わる。
        rel="$(allure_result_relpath "$file" "$ROOT")"
        allure_result_write "$RESULTS" "$rel" bats broken "読み込む" \
            "bats がテストを読み込めず、終了コード $rc で終わった" "$start" "$(allure_result_now_ms)" "" \
            "$(tail -n 20 "$work/stderr" 2> /dev/null)" "$(allure_result_layer "$file")" \
            "$(allure_result_feature "$file")" "" "" ""
    fi
    while IFS= read -r line; do
        missing+=("${line#missing-description: }")
    done < <(grep '^missing-description: ' "$work/report.log" 2> /dev/null)
    rm -rf "$work"
    work=""
    [ "$rc" -eq 0 ] || failed+=("$file (exit $rc)")
done

status=0
if [ "${#missing[@]}" -gt 0 ]; then
    echo "MISSING: explains で説明を付けていない passed の @test が ${#missing[@]} 件あります:" >&2
    printf '  %s\n' "${missing[@]}" >&2
    status=1
fi
if [ "${#failed[@]}" -gt 0 ]; then
    echo "FAILED: ${#failed[@]} 本のテストが失敗しました:" >&2
    printf '  %s\n' "${failed[@]}" >&2
    status=1
fi
exit "$status"
