#!/usr/bin/env bash
# CI のシステム統合テストの job が、テストを実行するリポを作成し、終了後に削除する。
# 使い方: create <連番>（作成したリポとボードを出力）| delete <owner/repo> | sweep（終了した run のリポを削除）
# リポの名前は pecot-ci-tmp-<run の id>-<attempt>-<連番>。main は、src/sandbox-repo と、pecotcraft/pecot のワークフローの写しから作成する。写す commit は、PR とマージキューでは GITHUB_SHA、ほかは main。
# env: GH_TOKEN（App pecot-ci-sandbox-writer のトークン）・PECOT_RUN_TOKEN（このリポの run を読む）。job の run は GITHUB_RUN_ID などから読む。
# 終了コード: 0 成功 / 1 読み書きの失敗 / 2 引数・環境変数の誤り
set -euo pipefail

ORG="pecotcraft"
PREFIX="pecot-ci-tmp-"
SOURCE_REPO="pecotcraft/pecot"
TEMPLATES="plugins/pecot-workflow/cli/workflows"
COPIED=(pecot-board-sync.yml pecot-github-ops.yml pecot-handoff.yml pecot-review.yml)
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC="$HERE/../src"
TEMPLATE="$SRC/sandbox-repo"
BOARD="$(jq -r '.project.number' "$SRC/sandbox-repo-config.json")"

die() {
    echo "error: $*" >&2
    exit 2
}

fail() {
    echo "error: $*" >&2
    exit 1
}

log() {
    echo "$*" >&2
}

# 再送は send が行う
export PECOT_GH_RETRY=false
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# gh api を 1 回実行し、応答を $WORK/<名前>.out・.err・.status に保存して、gh の終了コードを返す。
request() {
    local name="$1" code=0
    shift
    gh api -i "$@" > "$WORK/$name.out" 2> "$WORK/$name.err" < /dev/null || code=$?
    sed -nE '1s#^HTTP/[0-9.]+ ([0-9]{3}).*#\1#p' "$WORK/$name.out" > "$WORK/$name.status"
    return "$code"
}

body() {
    sed '1,/^\r*$/d' "$WORK/$1.out"
}

status_is() {
    [ "$(cat "$WORK/api.status")" = "$1" ]
}

# api の最後のエラーを 1 行で出力する。呼び出し元がサブシェルの外でも読めるよう、変数でなくファイルから読む。
reason() {
    local text status
    text="$(grep -v '^[[:space:]]*$' "$WORK/api.err" | paste -sd ' ' || true)"
    status="$(cat "$WORK/api.status")"
    [ -z "$status" ] || [[ "$text" == *"HTTP $status"* ]] || text="${text:+$text }(HTTP $status)"
    echo "$text"
}

# 失敗した要求を再送するかを返す。対象は libs/workflow-core/src/infra/github/client.ts と同じにする。
transient() {
    local code="$1" status
    status="$(cat "$WORK/api.status")"
    case "$status" in
        "") [ "$code" -eq 1 ] ;;
        # 2xx で gh: から始まるエラーは GraphQL のエラー、ほかは gh が本文を読めないエラー
        2??) ! grep -q '^gh: ' "$WORK/api.err" || grep -q 'Something went wrong while executing your query' "$WORK/api.err" ;;
        400 | 401 | 403 | 404 | 410 | 422 | 429 | 451) return 1 ;;
        *) return 0 ;;
    esac
}

# 要求を送信し、応答の本文を標準出力に出力する。一時的なエラーは、1 秒後・4 秒後・9 秒後に再送する。
# 失敗のたびに <完了の判定> を実行し、0 なら成功として終了する。使い方: send <完了の判定> <gh api の引数>...
send() {
    local completed="$1" arg target="" code attempt=0 delays=(1 4 9) args=()
    shift
    for arg in "$@"; do
        case "$arg" in
            -)
                cat > "$WORK/input"
                arg="$WORK/input"
                ;;
            repos/* | orgs/* | graphql) target="$arg" ;;
        esac
        args+=("$arg")
    done
    while :; do
        code=0
        request api "${args[@]}" || code=$?
        if [ "$code" -eq 0 ]; then
            body api
            return
        fi
        ! "$completed" "$code" "$attempt" || return 0
        transient "$code" && [ "$attempt" -lt "${#delays[@]}" ] || return 1
        log "$target の要求が一時的なエラーになったので、${delays[$attempt]} 秒後に再送する: $(reason)"
        sleep "${delays[$attempt]}"
        attempt=$((attempt + 1))
    done
}

never() {
    return 1
}

api() {
    send never "$@"
}

# 作成の完了の後に、エラーが返った可能性の有無を返す。最初の要求の 422 は、作成の失敗として扱う。
maybe_created() {
    transient "$1" || { [ "$2" -gt 0 ] && status_is 422; }
}

repo_created() {
    maybe_created "$@" && request lookup "repos/$REPO"
}

ruleset_created() {
    maybe_created "$@" && request lookup "repos/$REPO/rulesets?includes_parents=false" --jq '.[].name' \
        && grep -Fxq "$(jq -r '.name' "$SRC/sandbox-repo-ruleset.json")" <<< "$(body lookup)"
}

variable_created() {
    maybe_created "$@" && request lookup "repos/$REPO/actions/variables/$VARIABLE"
}

already_linked() {
    grep -Eqi 'already (linked|exists)' "$WORK/api.err"
}

already_deleted() {
    status_is 404
}

require_run() {
    [[ "${GITHUB_RUN_ID:-}" =~ ^[0-9]+$ ]] && [[ "${GITHUB_RUN_ATTEMPT:-}" =~ ^[0-9]+$ ]] \
        || die "GITHUB_RUN_ID・GITHUB_RUN_ATTEMPT が要る"
}

blob() {
    jq -n --arg content "$(base64 -w 0 "$1")" '{content: $content, encoding: "base64"}' |
        api -X POST "repos/$REPO/git/blobs" --input - --jq '.sha'
}

write_main() {
    local name="$1" source_sha action_ref source_name file path sha entries='[]' parent tree commit
    mkdir "$WORK/tree"
    cp -R "$TEMPLATE/." "$WORK/tree/"
    mkdir -p "$WORK/tree/.pecot/config/projects"
    jq --arg name "$name" '.repositories[0].name = $name' "$SRC/sandbox-repo-config.json" \
        > "$WORK/tree/.pecot/config/projects/github.com_${ORG}_$BOARD.json"
    sed -i "s/^# pecot-ci-tmp\$/# $name/" "$WORK/tree/README.md"
    # PR とマージキューでは、変更したワークフローと action を実行する。
    case "${GITHUB_EVENT_NAME:-}" in
        pull_request|merge_group)
            [[ "${GITHUB_SHA:-}" =~ ^[0-9a-f]{40}$ ]] || die "GITHUB_SHA が要る"
            source_sha="$GITHUB_SHA" action_ref="$GITHUB_SHA" source_name="${GITHUB_REF_NAME:-$GITHUB_SHA}"
            ;;
        *)
            source_sha="$(api "repos/$SOURCE_REPO/commits/main" --jq '.sha')" || fail "$SOURCE_REPO の main を読めない: $(reason)"
            action_ref=main source_name=main
            ;;
    esac
    for file in "${COPIED[@]}"; do
        api -H "Accept: application/vnd.github.raw" "repos/$SOURCE_REPO/contents/$TEMPLATES/$file?ref=$source_sha" > "$WORK/template" \
            || fail "$SOURCE_REPO の $TEMPLATES/$file を読めない: $(reason)"
        sed -E 's#^([[:space:]]*(- )?uses: pecotcraft/pecot/)(packages/pecot-)?(actions/[a-z-]+)@pecot-actions/v[0-9.]+#\1packages/pecot-\4@'"$action_ref"'#' "$WORK/template" \
            > "$WORK/tree/.github/workflows/$file"
        ! grep -q '@pecot-actions/' "$WORK/tree/.github/workflows/$file" || fail "$file に、@$action_ref に置き換えられない action の参照がある"
    done
    while IFS= read -r path; do
        sha="$(blob "$WORK/tree/$path")" || fail "$REPO に $path の blob を作成できない: $(reason)"
        entries="$(jq -c --arg path "$path" --arg sha "$sha" '. + [{path: $path, mode: "100644", type: "blob", sha: $sha}]' <<< "$entries")"
    done < <(cd "$WORK/tree" && find . -type f | sed 's#^\./##' | sort)
    parent="$(api "repos/$REPO/git/ref/heads/main" --jq '.object.sha')" || fail "$REPO の main を読めない: $(reason)"
    tree="$(jq -n --argjson tree "$entries" '{tree: $tree}' | api -X POST "repos/$REPO/git/trees" --input - --jq '.sha')" \
        || fail "$REPO に tree を作成できない: $(reason)"
    commit="$(jq -n --arg message "chore: $SOURCE_REPO の $source_name（${source_sha:0:7}）から、テストを実行するリポを作成する" --arg tree "$tree" --arg parent "$parent" \
        '{message: $message, tree: $tree, parents: [$parent]}' | api -X POST "repos/$REPO/git/commits" --input - --jq '.sha')" \
        || fail "$REPO に commit を作成できない: $(reason)"
    jq -n --arg sha "$commit" '{sha: $sha, force: false}' | api -X PATCH "repos/$REPO/git/refs/heads/main" --input - > /dev/null \
        || fail "$REPO の main を更新できない: $(reason)"
}

# 配布物の写しのワークフローが読む変数を登録する。組織に登録すると、pecotcraft/pecot にも適用される。
write_variables() {
    local variables variable
    variables="$(jq -c '.[]' "$SRC/sandbox-repo-variables.json")"
    while IFS= read -r variable; do
        VARIABLE="$(jq -r '.name' <<< "$variable")"
        send variable_created -X POST "repos/$REPO/actions/variables" --input - <<< "$variable" > /dev/null \
            || fail "$REPO に変数 $VARIABLE を作成できない: $(reason)"
    done <<< "$variables"
}

link_board() {
    local board repo_id
    board="$(api graphql -f query='query($org: String!, $number: Int!) { organization(login: $org) { projectV2(number: $number) { id } } }' \
        -f org="$ORG" -F number="$BOARD" --jq '.data.organization.projectV2.id')" || fail "ボード $BOARD 番を読めない: $(reason)"
    repo_id="$(api "repos/$REPO" --jq '.node_id')" || fail "$REPO を読めない: $(reason)"
    send already_linked graphql -f query='mutation($project: ID!, $repo: ID!) { linkProjectV2ToRepository(input: { projectId: $project, repositoryId: $repo }) { repository { id } } }' \
        -f project="$board" -f repo="$repo_id" > /dev/null || fail "$REPO をボード $BOARD 番にリンクできない: $(reason)"
}

create() {
    require_run
    local index="$1" name
    [[ "$index" =~ ^[1-9][0-9]*$ ]] || die "連番は 1 以上の整数で渡す: $index"
    name="$PREFIX$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-$index"
    REPO="$ORG/$name"
    send repo_created -X POST "orgs/$ORG/repos" -f name="$name" -f visibility=public -F auto_init=true \
        -f description="pecotcraft/pecot の CI が作成し、終了後に削除するリポ" > /dev/null || fail "$REPO を作成できない: $(reason)"
    log "$REPO を作成した"
    write_main "$name"
    api -X PATCH "repos/$REPO" --input "$SRC/sandbox-repo-settings.json" > /dev/null || fail "$REPO の設定を変更できない: $(reason)"
    send ruleset_created -X POST "repos/$REPO/rulesets" --input "$SRC/sandbox-repo-ruleset.json" > /dev/null || fail "$REPO に ruleset を作成できない: $(reason)"
    write_variables
    link_board
    printf 'repository=%s\nproject_number=%s\n' "$REPO" "$BOARD"
}

delete() {
    local repo="$1"
    [[ "$repo" =~ ^$ORG/$PREFIX[A-Za-z0-9-]+$ ]] || die "delete には $ORG/$PREFIX<名前> を渡す: $repo"
    send already_deleted -X DELETE "repos/$repo" > /dev/null || fail "$repo を削除できない: $(reason)"
    log "$repo を削除した"
}

# 名前の run が終了しているかを返す。run が 404 のリポは、作成から 3 時間たっていれば終了、ほかのエラーは実行中として扱う。
# 名前に run の無いリポ（手で作成した試しのリポ）は、使用する run が無いので終了として扱う。
run_finished() {
    local name="$1" created="$2" status age
    [[ "$name" =~ ^$PREFIX([0-9]+)-([0-9]+)-[0-9]+$ ]] || return 0
    if status="$(GH_TOKEN="${PECOT_RUN_TOKEN:-}" api "repos/$SOURCE_REPO/actions/runs/${BASH_REMATCH[1]}/attempts/${BASH_REMATCH[2]}" --jq '.status')"; then
        [ "$status" = "completed" ]
        return
    fi
    if ! status_is 404; then
        log "$ORG/$name の run を読めないので、リポを残す: $(reason)"
        return 1
    fi
    age=$(($(date -u +%s) - $(date -u -d "$created" +%s)))
    [ "$age" -ge 10800 ]
}

sweep() {
    local name created failed=0 page=1
    : > "$WORK/repos"
    while :; do
        api "orgs/$ORG/repos?per_page=100&page=$page" --jq '.[] | [.name, .created_at] | @tsv' > "$WORK/page" \
            || fail "$ORG のリポの一覧を読めない: $(reason)"
        grep -q . "$WORK/page" || break
        grep "^$PREFIX" "$WORK/page" >> "$WORK/repos" || true
        page=$((page + 1))
    done
    while IFS=$'\t' read -r name created; do
        run_finished "$name" "$created" || continue
        if ! send already_deleted -X DELETE "repos/$ORG/$name" > /dev/null; then
            log "$ORG/$name を削除できない: $(reason)"
            failed=1
            continue
        fi
        log "$ORG/$name を削除した"
    done < "$WORK/repos"
    return "$failed"
}

case "${1:-}" in
    create)
        [ "$#" -eq 2 ] || die "create には連番を 1 つ渡す"
        create "$2"
        ;;
    delete)
        [ "$#" -eq 2 ] || die "delete には $ORG/$PREFIX<名前> を 1 つ渡す"
        delete "$2"
        ;;
    sweep)
        [ "$#" -eq 1 ] || die "sweep に引数は無い"
        sweep
        ;;
    *) die "未対応の引数: ${1:-}（使用可能: create <連番> | delete <owner/repo> | sweep）" ;;
esac
