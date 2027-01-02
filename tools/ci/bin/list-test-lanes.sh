#!/usr/bin/env bash
# CI の lanes job が、変更が届いたテストスイートの job の一覧を出す。
# 行は `lanes=<JSON>`・`count=<n>`・`skipped=<JSON>`・`lint=run|skip` の 4 行。
# --added-base を渡すと、`added=<JSON>` の行も出力する。
# lanes の要素は `{lane, slug, name, scenarios}`。name は job の名前に使用する値で、lane と同じにする。
# 使い方: list-test-lanes.sh [<オプション>...] <base> <head>
# オプションは、位置引数の前後のどちらでも指定できる。
# --pr-main=<sha> と --queue-base=<sha> は組で使う（積モード）。lanes は、PR の変更のテストスイート（queue-base..head）と main の変更のテストスイート（pr-main..queue-base）の積。
# skipped は積モードで省いたテストスイートの名前（PR の変更のテストスイート − 積）で、ほかのモードは []。
# lint=skip は積モードで pr-main と queue-base が同じ commit のときだけ。graph を取れないときは非 0 で止める。
# テスト環境につなぐ target は、.feature を nx の入力にしない。system-pickles.mjs が、変わった Scenario を求め、1 つでもあればテストスイートを足して、その Scenario だけを実行する。
# 積モードで、PR と main のどちらも .feature の変更だけで選ばれたテストスイートは、両方が変更した Scenario だけを実行する。
# PECOT_TEST_LEVELS を渡すと、その範囲のテストレベルのテストが無いテストスイートを、変更が届いていないときと同じく除く。
# --skip-target=<target>[,<target>...] は、その target のテストスイートを lanes から外し、外した名前を stderr に出す。
# --added-base=<sha> は、その commit と head の間で追加したシステム統合テストを、テストスイートごとの job にして出力する。
# 要素は `{lane, slug, name, scenarios, added, count}`。
# 判定は tools/scenario-runs/src/added-tests.mjs。ほかのオプションは added に影響しない。

# shellcheck disable=SC2154  # repo_root と nx_bin は require_repo_node_nx が設定する
set -euo pipefail

# shellcheck source=../../../.githooks/src/push-range.sh
source "$(dirname "${BASH_SOURCE[0]}")/../../../.githooks/src/push-range.sh"
# shellcheck source=../../../.githooks/src/nx-lanes.sh
source "$(dirname "${BASH_SOURCE[0]}")/../../../.githooks/src/nx-lanes.sh"

usage="使い方: list-test-lanes.sh [--pr-main=<sha> --queue-base=<sha>] [--skip-target=<target>,...] [--added-base=<sha>] <base> <head>"
pr_main=""
queue_base=""
skip_targets=""
added_base=""
positional=()
for arg in "$@"; do
    case "$arg" in
        --pr-main=*) pr_main="${arg#--pr-main=}" ;;
        --queue-base=*) queue_base="${arg#--queue-base=}" ;;
        --skip-target=*) skip_targets="${arg#--skip-target=}" ;;
        --added-base=*) added_base="${arg#--added-base=}" ;;
        *) positional+=("$arg") ;;
    esac
done
if { [ -n "$pr_main" ] && [ -z "$queue_base" ]; } || { [ -z "$pr_main" ] && [ -n "$queue_base" ]; }; then
    echo "ERROR: --pr-main と --queue-base は組で指定します。" >&2
    echo "$usage" >&2
    exit 2
fi
if [ "${#positional[@]}" -ne 2 ]; then
    echo "$usage" >&2
    exit 2
fi
base="${positional[0]}"
head="${positional[1]}"

require_repo_node_nx ci || exit 1

lane_names=$(nx_lane_targets "$nx_bin" "$repo_root" test) || exit 1

tmp_base="$repo_root/.pecot/tmp"
mkdir -p "$tmp_base"
work=$(mktemp -d "$tmp_base/list-test-lanes.XXXXXX") || {
    echo "ERROR: 一時ディレクトリを作れません（$tmp_base）。" >&2
    exit 1
}
trap 'rm -rf "$work"' EXIT
graph_pr="$work/tasks-graph-pr.json"
graph_main="$work/tasks-graph-main.json"
changed_pr="$work/changed-pr.json"
changed_main="$work/changed-main.json"
suites="$work/suites.json"
added="$work/added.json"
printf '{}\n' > "$changed_pr"
printf '{}\n' > "$changed_main"
printf '{}\n' > "$suites"
printf '{}\n' > "$added"

system_pickles="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../scenario-runs/bin" && pwd)/system-pickles.mjs"
# shellcheck disable=SC2086  # target の名前を空白で分けて渡す
changed_scenarios() {
    if ! (cd "$repo_root" && node "$system_pickles" changed "$1" "$2" $NX_LANE_OUTSIDE_TARGETS) > "$3" 2> "$work/changed.err"; then
        {
            echo "ERROR: 変わった Scenario を求められませんでした（$1..$2）。"
            sed 's/^/       /' "$work/changed.err"
        } >&2
        exit 1
    fi
}

case "${PECOT_TEST_LEVELS:-}" in
    "") ;;
    exclude-system-integration | only-system-integration)
        # shellcheck disable=SC2086  # target の名前を空白で分けて渡す
        if ! (cd "$repo_root" && node "$system_pickles" suites ${lane_names//,/ }) > "$suites" 2> "$work/suites.err"; then
            {
                echo "ERROR: テストスイートのテストレベルを求められませんでした。"
                sed 's/^/       /' "$work/suites.err"
            } >&2
            exit 1
        fi
        ;;
    *)
        echo "ERROR: PECOT_TEST_LEVELS の値が不正です: $PECOT_TEST_LEVELS" >&2
        exit 2
        ;;
esac

if [ -n "$added_base" ]; then
    # shellcheck disable=SC2086  # target の名前を空白で分けて渡す
    if ! (cd "$repo_root" && node "$system_pickles" added "$added_base" "$head" ${lane_names//,/ }) > "$added" 2> "$work/added.err"; then
        {
            echo "ERROR: 追加したシステム統合テストを求められませんでした（$added_base..$head）。"
            sed 's/^/       /' "$work/added.err"
        } >&2
        exit 1
    fi
fi

run_nx() {
    # nx の出力はログへ回し、stdout は一覧の行だけにする。
    if ! (cd "$repo_root" && env -u FORCE_COLOR -u NX_LEGACY_AFFECTED NO_COLOR=1 "$nx_bin" "$@") \
        > "$work/nx.log" 2>&1; then
        {
            echo "ERROR: nx の task graph を取れませんでした。"
            sed 's/^/       /' "$work/nx.log"
        } >&2
        exit 1
    fi
}

stack=false
if [ -n "$pr_main" ]; then
    if git cat-file -e "${pr_main}^{commit}" 2> /dev/null \
        && git cat-file -e "${queue_base}^{commit}" 2> /dev/null \
        && git cat-file -e "${head}^{commit}" 2> /dev/null; then
        stack=true
    else
        echo "WARN: --pr-main・--queue-base・head のどれかが commit として読めません。積を取らず通常のモードに戻します。" >&2
    fi
fi

lint=run
# 積は pr_main..queue_base と queue_base..head の 2 つの範囲だけで決まるので、needs_all_lanes（NO_PREV）を通らない。SHA が読めなければ通常のモードに戻る。
if [ "$stack" = true ]; then
    echo "モード: 積（PR: nx affected --base=$queue_base --head=$head / main: $pr_main..$queue_base）" >&2
    run_nx affected -t "$lane_names" --base="$queue_base" --head="$head" --graph="$graph_pr"
    changed_scenarios "$queue_base" "$head" "$changed_pr"
    if [ "$(git rev-parse "${pr_main}^{commit}")" = "$(git rev-parse "${queue_base}^{commit}")" ]; then
        lint=skip
        printf '%s\n' '{"tasks":{"tasks":{}}}' > "$graph_main"
    else
        run_nx affected -t "$lane_names" --base="$pr_main" --head="$queue_base" --graph="$graph_main"
        changed_scenarios "$pr_main" "$queue_base" "$changed_main"
    fi
elif needs_all_lanes "$base"; then
    echo "モード: 全テストスイート（nx run-many -t $lane_names）" >&2
    run_nx run-many -t "$lane_names" --graph="$graph_pr"
else
    echo "モード: 通常（nx affected -t $lane_names --base=$base --head=$head）" >&2
    run_nx affected -t "$lane_names" --base="$base" --head="$head" --graph="$graph_pr"
    changed_scenarios "$base" "$head" "$changed_pr"
fi

# slug の作り方は tools/ci/src/test_report/lanes.py の slug_of と同じにする。
# JS の scenarios が null のテストスイートは、全件を実行する。配列は、変わった Scenario だけを実行する。job の scenarios は、全件なら空文字、ほかは配列の JSON。
# shellcheck disable=SC2016  # node へ渡す JS 本文
js='
const fs = require("fs");
const lanes = new Set(process.argv[1].split(","));
const range = process.env.PECOT_TEST_LEVELS;
const suites = JSON.parse(fs.readFileSync(process.argv[8], "utf8"));
const isInRange = (lane) => !range || !suites[lane] || suites[lane].includes(range);
const readLanes = (file, changedFile) => {
    const found = new Map();
    const tasks = JSON.parse(fs.readFileSync(file, "utf8")).tasks.tasks;
    for (const task of Object.values(tasks)) {
        const { project, target } = task.target;
        if (!lanes.has(target)) continue;
        const lane = `${project}:${target}`;
        if (!isInRange(lane)) continue;
        found.set(lane, { lane, slug: lane.replace(/[^A-Za-z0-9._-]/g, "-"), scenarios: null });
    }
    for (const [lane, scenarios] of Object.entries(JSON.parse(fs.readFileSync(changedFile, "utf8")))) {
        if (found.has(lane) || !lanes.has(lane.split(":")[1]) || !isInRange(lane)) continue;
        if (scenarios !== null && scenarios.length === 0) continue;
        found.set(lane, { lane, slug: lane.replace(/[^A-Za-z0-9._-]/g, "-"), scenarios });
    }
    return found;
};
const prLanes = readLanes(process.argv[2], process.argv[6]);
const mainLanes = process.argv[3] ? readLanes(process.argv[3], process.argv[7]) : null;
const selected = (pr) => {
    if (!mainLanes) return pr.scenarios;
    const main = mainLanes.get(pr.lane);
    if (!main) return undefined;
    if (pr.scenarios === null) return main.scenarios;
    if (main.scenarios === null) return pr.scenarios;
    const both = pr.scenarios.filter((x) => main.scenarios.includes(x));
    return both.length > 0 ? both : undefined;
};
const skipTargets = new Set(process.argv[4] ? process.argv[4].split(",") : []);
const kept = [...prLanes.values()].map((pr) => ({ lane: pr.lane, slug: pr.slug, picked: selected(pr) })).filter((x) => x.picked !== undefined)
    .map(({ lane, slug, picked }) => ({ lane, slug, scenarios: picked === null ? "" : JSON.stringify(picked) }));
const out = kept.filter((x) => !skipTargets.has(x.lane.split(":")[1]));
const dropped = kept.filter((x) => !out.includes(x)).map((x) => x.lane);
if (dropped.length > 0) console.error(`${process.argv[5]}: ${dropped.join(", ")}`);
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
out.sort((a, b) => byName(a.lane, b.lane));
const jobs = out.map(({ lane, slug, scenarios }) => ({ lane, slug, name: lane, scenarios }));
const json = (values) => (values.length > 0 ? JSON.stringify(values) : "");
const added = Object.entries(JSON.parse(fs.readFileSync(process.argv[9], "utf8"))).map(([lane, x]) => ({
    lane, slug: `${lane.replace(/[^A-Za-z0-9._-]/g, "-")}-added`, name: `${lane} (${process.argv[10]})`, scenarios: json(x.scenarios), added: json(x.added), count: x.count,
})).sort((a, b) => byName(a.name, b.name));
const bySlug = new Map();
for (const { name, slug } of [...jobs, ...added]) bySlug.set(slug, [...(bySlug.get(slug) || []), name]);
for (const [slug, names] of bySlug) {
    if (names.length > 1) {
        console.error(`duplicate slug ${slug}: ${names.join(", ")}`);
        process.exit(3);
    }
}
jobs.sort((a, b) => byName(a.name, b.name));
const keptLanes = new Set(kept.map((x) => x.lane));
const skipped = mainLanes ? [...prLanes.keys()].filter((x) => !keptLanes.has(x)).sort(byName) : [];
process.stdout.write(`lanes=${JSON.stringify(jobs)}\ncount=${jobs.length}\nskipped=${JSON.stringify(skipped)}\n`);
process.stdout.write(`added=${JSON.stringify(added)}\n`);
if (mainLanes) {
    process.stdout.write(`pr=${[...prLanes.keys()].join(",")}\nmain=${[...mainLanes.keys()].join(",")}\nproduct=${out.map((x) => x.lane).join(",")}\n`);
}
'
# slug の重なりは JS 内で数えて止める。upload-artifact の名前が重なると後の job が 409 で落ちる。
main_file=""
[ "$stack" = true ] && main_file="$graph_main"
if ! result=$(node -e "$js" "$lane_names" "$graph_pr" "$main_file" "$skip_targets" "--skip-target で外したテストスイート" "$changed_pr" "$changed_main" "$suites" "$added" "追加したシステム統合テスト" 2> "$work/node.err"); then
    {
        echo "ERROR: nx の task graph からテストスイートを読めませんでした。"
        sed 's/^/       /' "$work/node.err"
    } >&2
    exit 1
fi
cat "$work/node.err" >&2
if [ "$stack" = true ]; then
    show() { v=$(printf '%s\n' "$result" | sed -n "s/^$1=//p"); echo "$2: ${v:-なし}" >&2; }
    show pr "PR の変更のテストスイート"
    show main "main の変更のテストスイート"
    show product 積
fi
printf '%s\n' "$result" | grep -E "^(lanes|count|skipped${added_base:+|added})="
printf 'lint=%s\n' "$lint"
