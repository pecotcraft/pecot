#!/usr/bin/env bash
# 確かめで作ったもの（data-model.md の「確かめで作ったもの」）を、テスト環境のリポとボードから片付ける。
#
#   --issue <番号>  その Issue の番号を持つものだけを片付ける。
#   --dry-run       片付けるものを出すだけで、書き換えない。
#   --restore-main  main の .github/workflows を、Scenario が作っていない最新の commit の中身に戻す。
#   --reset-main    main を、Scenario が作っていない最新の commit へ強制的に戻す。Scenario の commit は main に残らない。
#                   1 本ずつしか使わない CI 専用のリポだけで使う。
#
# 書き先は PECOT_SANDBOX_REPOSITORY と PECOT_SANDBOX_PROJECT_NUMBER で替えられる。既定は pecot-sandbox とボード 3。
#
# 終了コード: 0 片付けた・0 件 / 1 一部の片付けが失敗 / 2 引数の誤り・一覧を読めない
set -euo pipefail

REPO="${PECOT_SANDBOX_REPOSITORY:-pecotcraft/pecot-sandbox}"
OWNER="pecotcraft"
PROJECT="${PECOT_SANDBOX_PROJECT_NUMBER:-3}"

NUM='[0-9]+'
DRY_RUN=false
RESTORE_MAIN=false
RESET_MAIN=false

die() {
    echo "error: $*" >&2
    exit 2
}

while [ "$#" -gt 0 ]; do
    case "$1" in
        --issue)
            [ "$#" -ge 2 ] || die "--issue に番号がない"
            [[ "$2" =~ ^[0-9]+$ ]] || die "--issue は数字だけを受ける: $2"
            NUM="$2"
            shift 2
            ;;
        --dry-run)
            DRY_RUN=true
            shift
            ;;
        --restore-main)
            RESTORE_MAIN=true
            shift
            ;;
        --reset-main)
            RESET_MAIN=true
            shift
            ;;
        *) die "未対応の引数: $1 (使用可能: --issue <番号> | --dry-run | --restore-main | --reset-main)" ;;
    esac
done

if [ "$RESTORE_MAIN" = true ] && [ "$RESET_MAIN" = true ]; then
    die "--restore-main と --reset-main は同時に指定できない"
fi

# <乱数> は [0-9a-z]{4}。session start はブランチの後ろに /<Issue 番号> を付けるので、その形も拾う。
TITLE_RE="\\[cuj ${NUM}-[0-9a-z]{4}\\]"
BRANCH_RE="^refs/heads/cuj/${NUM}-[0-9a-z]{4}(/|$)"
TAG_RE="^cuj/${NUM}-[0-9a-z]{4}-tgz$"

[[ "$REPO" =~ ^pecotcraft/[A-Za-z0-9._-]+$ ]] || die "PECOT_SANDBOX_REPOSITORY は pecotcraft/<リポの名前> の形で渡す: $REPO"
[[ "$PROJECT" =~ ^[1-9][0-9]*$ ]] || die "PECOT_SANDBOX_PROJECT_NUMBER は数字で渡す: $PROJECT"

# 一覧を読む。失敗したら、何も書き換えずに 2 で止める。
read_list() {
    local label="$1" out
    shift
    if ! out=$(gh "$@" 2>&1); then
        die "${label}を読めない: ${out##*$'\n'}"
    fi
    printf '%s' "$out"
}

refs_json=$(read_list "ブランチの一覧" api "repos/$REPO/git/matching-refs/heads/" --paginate)
issues_json=$(read_list "Issue・PR の一覧" api "repos/$REPO/issues?state=open&per_page=100" --paginate)
# スキルが作るブランチ（feat/<説明>/<番号> など）は接頭辞を持たないので、題に接頭辞のある Issue の番号で拾う。閉じた Issue も含める
# 使い捨てのボードは、App の権限（organization-projects: write）で消せないので閉じる
all_issues_json=$(read_list "閉じたものを含む Issue の一覧" api "repos/$REPO/issues?state=all&per_page=100" --paginate)
projects_json=$(read_list "組織のボードの一覧" project list --owner "$OWNER" --format json --limit 1000)
# shellcheck disable=SC2016 # $owner などは GraphQL の変数
query='query($owner: String!, $number: Int!, $endCursor: String) { organization(login: $owner) { projectV2(number: $number) { items(first: 100, after: $endCursor) { pageInfo { hasNextPage endCursor } nodes { id isArchived content { __typename ... on Issue { number title repository { nameWithOwner } } ... on PullRequest { number title repository { nameWithOwner } } } } } } } }'
cards_json=$(read_list "ボードのカードの一覧" api graphql --paginate -f owner="$OWNER" -F number="$PROJECT" -f query="$query")
releases_json=$(read_list "リリースの一覧" api "repos/$REPO/releases?per_page=100" --paginate)

# 1 行 1 件、「<番号や id>\t<名前>」の形にする。
mapfile -t prs < <(jq -r --arg re "$TITLE_RE" \
    '.[] | select(.pull_request and (.title | test($re))) | "\(.number)\t\(.title)"' <<<"$issues_json")
numbers_json=$(jq -s --arg re "$TITLE_RE" \
    '[.[][] | select((.pull_request | not) and (.title | test($re))) | .number]' <<<"$all_issues_json")
mapfile -t branches < <(jq -r --arg re "$BRANCH_RE" --argjson numbers "$numbers_json" \
    '.[] | .ref | select(test($re) or (test("/[0-9]+$") and ((capture("/(?<n>[0-9]+)$").n | tonumber) as $n | any($numbers[]; . == $n))))
     | sub("^refs/heads/"; "")' <<<"$refs_json")
mapfile -t issues < <(jq -r --arg re "$TITLE_RE" \
    '.[] | select((.pull_request | not) and (.title | test($re))) | "\(.number)\t\(.title)"' <<<"$issues_json")
mapfile -t cards < <(jq -r --arg re "$TITLE_RE" --arg repo "$REPO" \
    '.data.organization.projectV2.items.nodes[]
     | select((.isArchived | not) and .content.repository.nameWithOwner == $repo and (.content.title | test($re)))
     | "\(.id)\t#\(.content.number) \(.content.title)"' <<<"$cards_json")
mapfile -t boards < <(jq -r --arg re "$TITLE_RE" \
    '.projects[] | select(.title | test($re)) | "\(.number)\t\(.title)"' <<<"$projects_json")
mapfile -t releases < <(jq -r --arg re "$TAG_RE" \
    '.[] | select(.tag_name | test($re)) | .tag_name' <<<"$releases_json")

# 一覧の API は閉じた直後の Issue・PR を開いたまま返すことがあるので、1 件ずつ今の状態を見て、閉じたものを外す。
still_open() {
    local -n list="$1"
    local kept=() line out
    for line in "${list[@]}"; do
        if ! out=$(gh api "repos/$REPO/issues/${line%%$'\t'*}" 2>&1); then
            die "Issue・PR #${line%%$'\t'*} の状態を読めない: ${out##*$'\n'}"
        fi
        [ "$(jq -r '.state' <<<"$out")" = open ] && kept+=("$line")
    done
    list=("${kept[@]}")
}
still_open prs
still_open issues

# ワークフローのディレクトリの一覧を「<パス>\t<blob の sha>」で出す。ディレクトリが無ければ 0 件にする。
list_workflows() {
    local out
    if ! out=$(gh api "repos/$REPO/contents/.github/workflows?ref=$1" 2>&1); then
        [[ "$out" == *"HTTP 404"* ]] || die "$1 のワークフローの一覧を読めない: ${out##*$'\n'}"
        return 0
    fi
    jq -r '.[] | select(.type == "file") | "\(.path)\t\(.sha)"' <<<"$out"
}

# Scenario が main に作る commit は、「cuj: 」か、PR の題の印（[cuj <番号>-<乱数>]）で始まる。取り消された run が残したものを、その前の commit の中身に戻す。
# Scenario の commit は CI のたびに増えるので、Scenario が作っていない commit に届くまで、100 件ずつ古い方へ読む。
restores=()
resets=()
if [ "$RESTORE_MAIN" = true ] || [ "$RESET_MAIN" = true ]; then
    base=""
    head=""
    page=1
    while [ -z "$base" ]; do
        commits_json=$(read_list "main の commit の一覧" api "repos/$REPO/commits?sha=main&per_page=100&page=$page")
        [ "$(jq 'length' <<<"$commits_json")" -gt 0 ] || die "main に、Scenario が作っていない commit がない"
        [ -n "$head" ] || head=$(jq -r '.[0].sha' <<<"$commits_json")
        base=$(jq -r 'first(.[] | select(.commit.message | test("^(cuj: |\\[cuj )") | not) | .sha) // empty' <<<"$commits_json")
        page=$((page + 1))
    done
    if [ "$RESET_MAIN" = true ]; then
        [ "$head" = "$base" ] || resets=("$base")
    else
        # compare の files は 300 件で切れるので、2 つの commit のディレクトリの一覧を比べる。
        base_workflows=$(list_workflows "$base")
        main_workflows=$(list_workflows main)
        mapfile -t restores < <(comm -3 <(sort <<<"$base_workflows") <(sort <<<"$main_workflows") | sed -E 's/^\t//' | cut -f1 | sed '/^$/d' | sort -u)
    fi
fi

total=$((${#prs[@]} + ${#branches[@]} + ${#issues[@]} + ${#cards[@]} + ${#boards[@]} + ${#releases[@]} + ${#restores[@]} + ${#resets[@]}))
if [ "$total" -eq 0 ]; then
    echo "片付けるものは 0 件"
    exit 0
fi

failed=0

# 1 件を片付ける。失敗しても残りを続ける。
sweep() {
    local label="$1" verb="$2" out
    shift 2
    if [ "$DRY_RUN" = true ]; then
        echo "$label"
        return
    fi
    if out=$(gh "$@" 2>&1); then
        echo "$label"
    else
        echo "error: $label を${verb}: ${out##*$'\n'}" >&2
        failed=1
    fi
}

# ブランチを先に消すと GitHub が PR を閉じ、後の gh pr close が失敗するので、PR を先に閉じる。
# --delete-branch は手元のブランチまで消すので付けない。
for line in "${prs[@]}"; do
    sweep "PR #${line%%$'\t'*} ${line#*$'\t'}" "閉じられない" pr close "${line%%$'\t'*}" -R "$REPO"
done
for name in "${branches[@]}"; do
    sweep "ブランチ $name" "消せない" api -X DELETE "repos/$REPO/git/refs/heads/$name"
done
for line in "${issues[@]}"; do
    sweep "Issue #${line%%$'\t'*} ${line#*$'\t'}" "閉じられない" issue close "${line%%$'\t'*}" -R "$REPO"
done
for line in "${cards[@]}"; do
    sweep "カード ${line#*$'\t'}" "アーカイブできない" project item-archive "$PROJECT" --owner "$OWNER" --id "${line%%$'\t'*}"
done
for line in "${boards[@]}"; do
    sweep "ボード #${line%%$'\t'*} ${line#*$'\t'}" "閉じられない" project close "${line%%$'\t'*}" --owner "$OWNER"
done
for tag in "${releases[@]}"; do
    sweep "リリース $tag" "消せない" release delete "$tag" --cleanup-tag --yes -R "$REPO"
done
for file in "${restores[@]}"; do
    current=$(gh api "repos/$REPO/contents/$file?ref=main" --jq .sha 2>/dev/null || true)
    if original=$(gh api "repos/$REPO/contents/$file?ref=$base" --jq '.content | gsub("\\n"; "")' 2>/dev/null); then
        sweep "main の $file を戻す" "戻せない" api -X PUT "repos/$REPO/contents/$file" -f message="cuj: $file を元に戻す" -f content="$original" -f branch=main ${current:+-f sha="$current"}
    elif [ -n "$current" ]; then
        sweep "main の $file を消す" "消せない" api -X DELETE "repos/$REPO/contents/$file" -f message="cuj: $file を消す" -f branch=main -f sha="$current"
    fi
done
for sha in "${resets[@]}"; do
    sweep "main を $sha に戻す" "戻せない" api -X PATCH "repos/$REPO/git/refs/heads/main" -f sha="$sha" -F force=true
done

if [ "$DRY_RUN" = true ]; then
    echo "--dry-run のため、${total} 件を書き換えていない"
fi
exit "$failed"
