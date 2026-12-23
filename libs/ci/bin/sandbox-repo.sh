#!/usr/bin/env bash
# CI のシステム統合テストの job が、テストを実行するリポを作成し、終了後に削除する。
# 使い方: create <連番>（作成したリポとボードを出力）| delete <owner/repo> | sweep（終了した run のリポを削除）
# リポの名前は pecot-ci-tmp-<run の id>-<attempt>-<連番>。main は、src/sandbox-repo と pecotcraft/pecot の main のワークフローの写しから作成する。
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

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# gh api の出力を標準出力に出す。失敗したら、gh の最後の行を ERR に残して 1 を返す。
api() {
    ERR=""
    if ! gh api "$@" 2> "$WORK/err"; then
        ERR="$(grep -v '^[[:space:]]*$' "$WORK/err" | tail -n 1 || true)"
        return 1
    fi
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
    local name="$1" source_sha file path sha entries='[]' parent tree commit
    mkdir "$WORK/tree"
    cp -R "$TEMPLATE/." "$WORK/tree/"
    mkdir -p "$WORK/tree/.pecot/config/projects"
    jq --arg name "$name" '.repositories[0].name = $name' "$SRC/sandbox-repo-config.json" \
        > "$WORK/tree/.pecot/config/projects/github.com_${ORG}_$BOARD.json"
    sed -i "s/^# pecot-ci-tmp\$/# $name/" "$WORK/tree/README.md"
    source_sha="$(api "repos/$SOURCE_REPO/commits/main" --jq '.sha')" || fail "$SOURCE_REPO の main を読めない: $ERR"
    for file in "${COPIED[@]}"; do
        api -H "Accept: application/vnd.github.raw" "repos/$SOURCE_REPO/contents/$TEMPLATES/$file?ref=$source_sha" > "$WORK/template" \
            || fail "$SOURCE_REPO の $TEMPLATES/$file を読めない: $ERR"
        sed -E 's#^([[:space:]]*(- )?uses: pecotcraft/pecot/actions/[a-z-]+)@pecot-actions/v[0-9.]+#\1@main#' "$WORK/template" \
            > "$WORK/tree/.github/workflows/$file"
        ! grep -q '@pecot-actions/' "$WORK/tree/.github/workflows/$file" || fail "$file に、@main に置き換えられない action の参照がある"
    done
    while IFS= read -r path; do
        sha="$(blob "$WORK/tree/$path")" || fail "$REPO に $path の blob を作成できない: $ERR"
        entries="$(jq -c --arg path "$path" --arg sha "$sha" '. + [{path: $path, mode: "100644", type: "blob", sha: $sha}]' <<< "$entries")"
    done < <(cd "$WORK/tree" && find . -type f | sed 's#^\./##' | sort)
    parent="$(api "repos/$REPO/git/ref/heads/main" --jq '.object.sha')" || fail "$REPO の main を読めない: $ERR"
    tree="$(jq -n --argjson tree "$entries" '{tree: $tree}' | api -X POST "repos/$REPO/git/trees" --input - --jq '.sha')" \
        || fail "$REPO に tree を作成できない: $ERR"
    commit="$(jq -n --arg message "chore: $SOURCE_REPO の main（${source_sha:0:7}）から、テストを実行するリポを作成する" --arg tree "$tree" --arg parent "$parent" \
        '{message: $message, tree: $tree, parents: [$parent]}' | api -X POST "repos/$REPO/git/commits" --input - --jq '.sha')" \
        || fail "$REPO に commit を作成できない: $ERR"
    jq -n --arg sha "$commit" '{sha: $sha, force: false}' | api -X PATCH "repos/$REPO/git/refs/heads/main" --input - > /dev/null \
        || fail "$REPO の main を更新できない: $ERR"
}

link_board() {
    local board repo_id
    board="$(api graphql -f query='query($org: String!, $number: Int!) { organization(login: $org) { projectV2(number: $number) { id } } }' \
        -f org="$ORG" -F number="$BOARD" --jq '.data.organization.projectV2.id')" || fail "ボード $BOARD 番を読めない: $ERR"
    repo_id="$(api "repos/$REPO" --jq '.node_id')" || fail "$REPO を読めない: $ERR"
    api graphql -f query='mutation($project: ID!, $repo: ID!) { linkProjectV2ToRepository(input: { projectId: $project, repositoryId: $repo }) { repository { id } } }' \
        -f project="$board" -f repo="$repo_id" > /dev/null || fail "$REPO をボード $BOARD 番にリンクできない: $ERR"
}

create() {
    require_run
    local index="$1" name
    [[ "$index" =~ ^[1-9][0-9]*$ ]] || die "連番は 1 以上の整数で渡す: $index"
    name="$PREFIX$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-$index"
    REPO="$ORG/$name"
    api -X POST "orgs/$ORG/repos" -f name="$name" -f visibility=public -F auto_init=true \
        -f description="pecotcraft/pecot の PR の CI が作成し、終了後に削除するリポ" > /dev/null || fail "$REPO を作成できない: $ERR"
    log "$REPO を作成した"
    write_main "$name"
    api -X PATCH "repos/$REPO" --input "$SRC/sandbox-repo-settings.json" > /dev/null || fail "$REPO の設定を変更できない: $ERR"
    api -X POST "repos/$REPO/rulesets" --input "$SRC/sandbox-repo-ruleset.json" > /dev/null || fail "$REPO に ruleset を作成できない: $ERR"
    link_board
    printf 'repository=%s\nproject_number=%s\n' "$REPO" "$BOARD"
}

delete() {
    local repo="$1"
    [[ "$repo" =~ ^$ORG/$PREFIX[A-Za-z0-9-]+$ ]] || die "delete には $ORG/$PREFIX<名前> を渡す: $repo"
    if ! api -X DELETE "repos/$repo" > /dev/null; then
        grep -q "HTTP 404" <<< "$ERR" || fail "$repo を削除できない: $ERR"
    fi
    log "$repo を削除した"
}

# 名前の run が終了しているかを返す。run を読めないリポは、作成から 3 時間たっていれば終了として扱う。
# 名前に run の無いリポ（手で作成した試しのリポ）は、使用する run が無いので終了として扱う。
run_finished() {
    local name="$1" created="$2" status age
    [[ "$name" =~ ^$PREFIX([0-9]+)-([0-9]+)-[0-9]+$ ]] || return 0
    if status="$(GH_TOKEN="${PECOT_RUN_TOKEN:-}" gh api "repos/$SOURCE_REPO/actions/runs/${BASH_REMATCH[1]}/attempts/${BASH_REMATCH[2]}" --jq '.status' 2> /dev/null)"; then
        [ "$status" = "completed" ]
        return
    fi
    age=$(($(date -u +%s) - $(date -u -d "$created" +%s)))
    [ "$age" -ge 10800 ]
}

sweep() {
    local name created failed=0 page=1
    : > "$WORK/repos"
    while :; do
        api "orgs/$ORG/repos?per_page=100&page=$page" --jq '.[] | [.name, .created_at] | @tsv' > "$WORK/page" \
            || fail "$ORG のリポの一覧を読めない: $ERR"
        grep -q . "$WORK/page" || break
        grep "^$PREFIX" "$WORK/page" >> "$WORK/repos" || true
        page=$((page + 1))
    done
    while IFS=$'\t' read -r name created; do
        run_finished "$name" "$created" || continue
        if ! api -X DELETE "repos/$ORG/$name" > /dev/null; then
            log "$ORG/$name を削除できない: $ERR"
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
