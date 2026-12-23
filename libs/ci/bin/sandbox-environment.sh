#!/usr/bin/env bash
# CI のシステム統合テストの job が、libs/ci/src/sandbox-environments.json の一覧から、使用するテスト環境を 1 つ選ぶ。
# 使い方: names（リポの名前の一覧）| claim（選んだテスト環境を出力）| release <owner/repo>
# 使用中の記録は、テスト環境のブランチ ci-lock の先頭の commit の題。fast-forward だけで進め、後から進めた job を GitHub が断る。
# env: GH_TOKEN（テスト環境に書く）・PECOT_RUN_TOKEN（このリポの run を読む）。job の run は GITHUB_RUN_ID などから読む。
# PECOT_SANDBOX_CLAIM_KEEP_FREE=<n> を渡した claim は、空いているテスト環境が n 以下なら選ばずに終了コード 1 で終了する。
# 終了コード: 0 成功 / 1 上限まで待っても空かない・読み書きの失敗 / 2 引数・一覧・環境変数の誤り
set -euo pipefail

LOCK_BRANCH="ci-lock"
LIST="${PECOT_SANDBOX_ENVIRONMENTS:-$(dirname "${BASH_SOURCE[0]}")/../src/sandbox-environments.json}"
INTERVAL="${PECOT_SANDBOX_CLAIM_INTERVAL:-30}"
TIMEOUT="${PECOT_SANDBOX_CLAIM_TIMEOUT:-5400}"
STALE="${PECOT_SANDBOX_CLAIM_STALE:-10800}"
KEEP_FREE="${PECOT_SANDBOX_CLAIM_KEEP_FREE:-0}"
RUN_RECHECK=300
declare -A RUN_STATUS=() RUN_CHECKED=()

die() {
    echo "error: $*" >&2
    exit 2
}

log() {
    echo "$*" >&2
}

[ -f "$LIST" ] || die "テスト環境の一覧が無い: $LIST"
jq -e 'type == "array" and length > 0 and all(.[]; (.repository | type == "string" and test("^pecotcraft/[A-Za-z0-9._-]+$")) and (.project_number | type == "number" and . >= 1 and . == floor))' "$LIST" > /dev/null \
    || die "テスト環境の一覧の形が違う（repository: pecotcraft/<名前>、project_number: 1 以上の整数）: $LIST"
[ "$(jq '[.[].repository] | unique | length' "$LIST")" = "$(jq 'length' "$LIST")" ] || die "テスト環境の一覧に同じリポが 2 つある: $LIST"

require_run() {
    [ -n "${GITHUB_REPOSITORY:-}" ] && [ -n "${GITHUB_RUN_ID:-}" ] && [ -n "${GITHUB_RUN_ATTEMPT:-}" ] \
        || die "GITHUB_REPOSITORY・GITHUB_RUN_ID・GITHUB_RUN_ATTEMPT が要る"
    BUSY_TITLE="ci-lock: busy $GITHUB_REPOSITORY $GITHUB_RUN_ID $GITHUB_RUN_ATTEMPT"
}

# 先頭の commit を TIP_* に読む。ブランチが無ければ TIP_SHA を空にし、読めなければ 1 を返す。
read_tip() {
    local repo="$1" out commit
    TIP_SHA=""
    TIP_TITLE=""
    TIP_TREE=""
    TIP_DATE=""
    if ! out=$(gh api "repos/$repo/git/ref/heads/$LOCK_BRANCH" 2>&1); then
        grep -q "HTTP 404" <<< "$out" && return 0
        log "$repo: ブランチ $LOCK_BRANCH を読めない: ${out##*$'\n'}"
        return 1
    fi
    TIP_SHA=$(jq -r '.object.sha' <<< "$out")
    if ! commit=$(gh api "repos/$repo/git/commits/$TIP_SHA" 2>&1); then
        log "$repo: commit $TIP_SHA を読めない: ${commit##*$'\n'}"
        return 1
    fi
    TIP_TITLE=$(jq -r '.message | split("\n")[0]' <<< "$commit")
    TIP_TREE=$(jq -r '.tree.sha' <<< "$commit")
    TIP_DATE=$(jq -r '.committer.date' <<< "$commit")
}

# 先頭の commit を親にした commit を作成し、ブランチを fast-forward で進める。ほかの job が先に進めていれば 1 を返す。
advance() {
    local repo="$1" title="$2" sha
    sha=$(gh api -X POST "repos/$repo/git/commits" -f "message=$title [skip ci]" -f "tree=$TIP_TREE" -f "parents[]=$TIP_SHA" --jq '.sha' 2> /dev/null) || return 1
    gh api -X PATCH "repos/$repo/git/refs/heads/$LOCK_BRANCH" -f "sha=$sha" -F force=false > /dev/null 2>&1
}

# ブランチが無いテスト環境に、親の無い commit でブランチを作成する。ほかの job が先に作成していれば 1 を返す。
create_branch() {
    local repo="$1" title="$2" tree sha
    tree=$(gh api "repos/$repo/commits/main" --jq '.commit.tree.sha' 2> /dev/null) || return 1
    sha=$(gh api -X POST "repos/$repo/git/commits" -f "message=$title [skip ci]" -f "tree=$tree" --jq '.sha' 2> /dev/null) || return 1
    gh api -X POST "repos/$repo/git/refs" -f "ref=refs/heads/$LOCK_BRANCH" -f "sha=$sha" > /dev/null 2>&1
}

# 使用中の記録の run が終了しているかを返す。run を読めないときは、記録が STALE 秒より古ければ終了として扱う。
# run の状態は RUN_RECHECK 秒ごとに読み直す。GITHUB_TOKEN の API の上限が、リポごとに 1 時間 1,000 回のため。
holder_finished() {
    local holder_repo="$1" run_id="$2" attempt="$3" key="$1 $2 $3" now age
    now=$(date -u +%s)
    if [ -z "${RUN_STATUS[$key]:-}" ] || [ $((now - RUN_CHECKED[$key])) -ge "$RUN_RECHECK" ]; then
        RUN_STATUS[$key]=$(GH_TOKEN="${PECOT_RUN_TOKEN:-}" gh api "repos/$holder_repo/actions/runs/$run_id/attempts/$attempt" --jq '.status' 2> /dev/null) \
            || RUN_STATUS[$key]="unreadable"
        RUN_CHECKED[$key]=$now
    fi
    if [ "${RUN_STATUS[$key]}" != "unreadable" ]; then
        [ "${RUN_STATUS[$key]}" = "completed" ]
        return
    fi
    age=$((now - $(date -u -d "$TIP_DATE" +%s 2> /dev/null || echo "$now")))
    [ "$age" -ge "$STALE" ]
}

try_claim() {
    local repo="$1" holder_repo run_id attempt
    read_tip "$repo" || return 1
    if [ -z "$TIP_SHA" ]; then
        create_branch "$repo" "$BUSY_TITLE"
        return
    fi
    if [[ "$TIP_TITLE" =~ ^ci-lock:\ busy\ ([^ ]+)\ ([0-9]+)\ ([0-9]+) ]]; then
        holder_repo="${BASH_REMATCH[1]}"
        run_id="${BASH_REMATCH[2]}"
        attempt="${BASH_REMATCH[3]}"
        holder_finished "$holder_repo" "$run_id" "$attempt" || return 1
        log "$repo: 使用中の記録の run $run_id（attempt $attempt）は終了しているので、このテスト環境を使用する"
    fi
    advance "$repo" "$BUSY_TITLE"
}

# 空いているテスト環境を数える。読めないテスト環境は、空きに数えない。
count_free() {
    local repo free=0
    while read -r repo; do
        read_tip "$repo" || continue
        if [[ "$TIP_TITLE" =~ ^ci-lock:\ busy\ ([^ ]+)\ ([0-9]+)\ ([0-9]+) ]]; then
            holder_finished "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}" "${BASH_REMATCH[3]}" || continue
        fi
        free=$((free + 1))
    done < <(jq -r '.[].repository' "$LIST")
    echo "$free"
}

claim() {
    require_run
    [[ "$INTERVAL" =~ ^[0-9]+$ ]] && [[ "$TIMEOUT" =~ ^[0-9]+$ ]] && [[ "$STALE" =~ ^[0-9]+$ ]] || die "秒数は 0 以上の整数で渡す"
    [[ "$KEEP_FREE" =~ ^[0-9]+$ ]] || die "PECOT_SANDBOX_CLAIM_KEEP_FREE は 0 以上の整数で渡す"
    local started repo project free
    if [ "$KEEP_FREE" -gt 0 ]; then
        free=$(count_free)
        if [ "$free" -le "$KEEP_FREE" ]; then
            echo "error: 空いているテスト環境が $free 個で、残す数の $KEEP_FREE 個以下なので選ばない" >&2
            return 1
        fi
    fi
    started=$(date -u +%s)
    while :; do
        while IFS=$'\t' read -r repo project; do
            if try_claim "$repo"; then
                log "テスト環境 $repo を使用する"
                printf 'repository=%s\nproject_number=%s\n' "$repo" "$project"
                return 0
            fi
        done < <(jq -r '.[] | [.repository, (.project_number | tostring)] | @tsv' "$LIST")
        if [ $(($(date -u +%s) - started)) -ge "$TIMEOUT" ]; then
            echo "error: $TIMEOUT 秒待っても、空いているテスト環境が無い" >&2
            return 1
        fi
        log "テスト環境が全部使用中なので、$INTERVAL 秒待つ"
        sleep "$INTERVAL"
    done
}

release() {
    require_run
    local repo="${1:-}"
    [[ "$repo" =~ ^pecotcraft/[A-Za-z0-9._-]+$ ]] || die "release には pecotcraft/<リポの名前> を渡す: $repo"
    read_tip "$repo" || return 1
    if [ "$TIP_TITLE" != "$BUSY_TITLE [skip ci]" ]; then
        log "$repo: 使用中の記録がこの job のものでないので、変更しない: $TIP_TITLE"
        return 0
    fi
    if ! advance "$repo" "ci-lock: free"; then
        echo "error: $repo を「空き」に戻せない" >&2
        return 1
    fi
    log "テスト環境 $repo を「空き」に戻した"
}

case "${1:-}" in
    names)
        [ "$#" -eq 1 ] || die "names に引数は無い"
        jq -r '.[].repository | split("/")[1]' "$LIST"
        ;;
    claim)
        [ "$#" -eq 1 ] || die "claim に引数は無い"
        claim
        ;;
    release)
        [ "$#" -eq 2 ] || die "release には pecotcraft/<リポの名前> を 1 つ渡す"
        release "$2"
        ;;
    *) die "未対応の引数: ${1:-}（使用可能: names | claim | release <owner/repo>）" ;;
esac
