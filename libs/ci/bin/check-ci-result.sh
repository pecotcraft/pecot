#!/usr/bin/env bash
# ci-result の判定。checks・lanes・tests・system-tests の結果を照らし、job ごとの結論を 1 行ずつ出す。
# env: CHECKS_RESULT・LANES_RESULT・TESTS_RESULT・SYSTEM_TESTS_RESULT・LANES_COUNT・LANES_JSON・GH_TOKEN。
# LANES_JSON は tests と system-tests に分ける前の job の一覧（list-test-lanes.sh の lanes）。どちらの job もチェックの名前は `tests (<name>)`。
# LINT_MODE=skip のとき checks の job は飛ばされている。空・run は checks の 4 つの job の success を求める。
# CI_RESULT_JOBS_FILE があれば、gh run view の代わりにそのファイル（--json jobs の出力）を読む。

set -euo pipefail

LINT_MODE="${LINT_MODE:-run}"
echo "checks: $CHECKS_RESULT"
echo "lanes: $LANES_RESULT"
echo "lint: $LINT_MODE"
case "$LINT_MODE" in
    run)
        if [ "$CHECKS_RESULT" != "success" ]; then
            echo "checks が success ではありません: $CHECKS_RESULT"
            exit 1
        fi
        ;;
    skip)
        if [ "$CHECKS_RESULT" != "skipped" ]; then
            echo "lint=skip のとき checks は skipped のはずです: $CHECKS_RESULT"
            exit 1
        fi
        ;;
    *)
        echo "LINT_MODE が不明な値です: $LINT_MODE"
        exit 1
        ;;
esac
if [ "$LANES_RESULT" != "success" ]; then
    echo "lanes が success ではありません: $LANES_RESULT"
    exit 1
fi

# lanes が success のときだけ出力が意味を持つ。数と配列の長さが合わなければ、理由を出して止める。
if ! [[ "${LANES_COUNT:-}" =~ ^[0-9]+$ ]]; then
    echo "LANES_COUNT が数ではありません: '${LANES_COUNT:-}'"
    exit 1
fi
lanes_len=$(jq -r 'if type == "array" then length else "not-array" end' <<< "${LANES_JSON:-}") || lanes_len="invalid"
if [ "$lanes_len" != "$LANES_COUNT" ]; then
    echo "LANES_JSON が配列でないか、長さ ($lanes_len) が LANES_COUNT ($LANES_COUNT) と一致しません。"
    exit 1
fi

if [ -n "${CI_RESULT_JOBS_FILE:-}" ]; then
    jobs=$(cat "$CI_RESULT_JOBS_FILE")
else
    jobs=$(gh run view "$GITHUB_RUN_ID" --repo "$GITHUB_REPOSITORY" --json jobs)
fi

# 名前に当たる job がちょうど 1 件なら conclusion、それ以外は missing を返す。
conclusion_of() {
    jq -r --arg name "$1" '[.jobs[] | select(.name == $name)] | if length == 1 then .[0].conclusion else "missing" end' <<< "$jobs"
}

failed=0
if [ "$LINT_MODE" = "skip" ]; then
    not_skipped=$(jq -r '.jobs[] | select((.name | startswith("checks")) and (.conclusion != "skipped")) | .name + ": " + (.conclusion // "none")' <<< "$jobs")
    if [ -n "$not_skipped" ]; then
        echo "lint=skip なのに checks の job が skipped ではありません。"
        echo "$not_skipped"
        failed=1
    fi
else
    # ci.yml の checks の matrix の part と同じ並び。
    for part in hooks lint-pecot-workflow lint-pecot-visual lint-others; do
        conclusion=$(conclusion_of "checks ($part)")
        echo "checks ($part): $conclusion"
        [ "$conclusion" = "success" ] || failed=1
    done
fi

if [ "$LANES_COUNT" = "0" ]; then
    # 飛ばした job のチェックは展開前の名前になるので、名前で数えず needs.<job>.result を確かめる。
    echo "tests: 0 job ($TESTS_RESULT)"
    echo "system-tests: 0 job (${SYSTEM_TESTS_RESULT:-})"
    [ "$TESTS_RESULT" = "skipped" ] || failed=1
    [ "${SYSTEM_TESTS_RESULT:-}" = "skipped" ] || failed=1
    exit "$failed"
fi

job_names=$(jq -r '.[].name' <<< "$LANES_JSON")
while IFS= read -r name; do
    conclusion=$(conclusion_of "tests ($name)")
    echo "tests ($name): $conclusion"
    [ "$conclusion" = "success" ] || failed=1
done <<< "$job_names"

# 一覧に無い tests の job が success 以外で残っていないかを確かめる。
# tests か system-tests の一方だけを飛ばした run では、飛ばした job が展開前の名前の skipped で残るので、数に入れない。
skipped_needs=0
[ "$TESTS_RESULT" = "skipped" ] && skipped_needs=1
[ "${SYSTEM_TESTS_RESULT:-}" = "skipped" ] && skipped_needs=1
extra=$(jq -r --argjson lanes "$LANES_JSON" --argjson allow_unexpanded "$skipped_needs" '
    ($lanes | map("tests (" + .name + ")")) as $known
    | .jobs[]
    | select((.name | startswith("tests (")) and (.conclusion != "success")
        and (.name as $n | $known | any(. == $n) | not)
        and (($allow_unexpanded == 1 and .name == "tests (${{ matrix.name }})" and .conclusion == "skipped") | not))
    | .name + ": " + (.conclusion // "none")' <<< "$jobs")
if [ -n "$extra" ]; then
    echo "一覧に無い tests の job が success ではありません。"
    echo "$extra"
    failed=1
fi
exit "$failed"
