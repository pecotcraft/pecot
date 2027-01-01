#!/usr/bin/env bash
# テスト環境の main のワークフローの写しを、pecotcraft/pecot の main から作成した中身に更新する。
# 使い方: sandbox-workflows-sync.sh <owner/repo> <ボードの番号>
# 対象は、pecot-actions のワークフローの写し 4 つと sandbox-ops.yml。中身が異なるファイルだけを、1 つの commit で main に書き込む。
# env: GH_TOKEN（テスト環境の contents と workflows に書き込めるトークン）
# 終了コード: 0 更新した・差が無い / 1 読み書きの失敗 / 2 引数の誤り
set -euo pipefail

SOURCE_REPO="pecotcraft/pecot"
TEMPLATES="plugins/pecot-workflow/cli/workflows"
OPS_SOURCE="tools/ci/src/sandbox-ops.yml"
WORKFLOWS=".github/workflows"
COPIED=(pecot-board-sync.yml pecot-github-ops.yml pecot-handoff.yml pecot-review.yml)
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

die() {
    echo "error: $*" >&2
    exit 2
}

fail() {
    echo "error: $*" >&2
    exit 1
}

[ "$#" -eq 2 ] || die "使い方: sandbox-workflows-sync.sh <owner/repo> <ボードの番号>"
REPO="$1"
BOARD="$2"
[[ "$REPO" =~ ^pecotcraft/[A-Za-z0-9._-]+$ ]] || die "リポは pecotcraft/<リポの名前> で渡す: $REPO"
[[ "$BOARD" =~ ^[1-9][0-9]*$ ]] || die "ボードの番号は 1 以上の整数で渡す: $BOARD"
[ "$REPO" != "$SOURCE_REPO" ] || die "$SOURCE_REPO には書き込まない"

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

read_source() {
    api -H "Accept: application/vnd.github.raw" "repos/$SOURCE_REPO/contents/$1?ref=$SOURCE_SHA"
}

SOURCE_SHA="$(api "repos/$SOURCE_REPO/commits/main" --jq '.sha')" || fail "$SOURCE_REPO の main を読めない: $ERR"

mkdir "$WORK/files"
for name in "${COPIED[@]}"; do
    read_source "$TEMPLATES/$name" > "$WORK/template" || fail "$SOURCE_REPO の $TEMPLATES/$name を読めない: $ERR"
    sed -E 's#^([[:space:]]*(- )?uses: pecotcraft/pecot/)(packages/pecot-)?(actions/[a-z-]+)@pecot-actions/v[0-9.]+#\1packages/pecot-\4@main#' "$WORK/template" > "$WORK/files/$name"
    ! grep -q '@pecot-actions/' "$WORK/files/$name" || fail "$name に、@main に置き換えられない action の参照がある"
done

# main に元が無いのは、元を追加する PR の CI だけ。そのときは checkout のファイルを使用する。
if ! read_source "$OPS_SOURCE" > "$WORK/ops"; then
    grep -q "HTTP 404" <<< "$ERR" || fail "$SOURCE_REPO の $OPS_SOURCE を読めない: $ERR"
    cp "$HERE/../src/sandbox-ops.yml" "$WORK/ops"
fi
sed -e "s/（ボード 0）/（ボード $BOARD）/" -e "s/PECOT_SANDBOX_PROJECT_NUMBER: '0'/PECOT_SANDBOX_PROJECT_NUMBER: '$BOARD'/" "$WORK/ops" > "$WORK/files/sandbox-ops.yml"
[ "$(grep -c "PECOT_SANDBOX_PROJECT_NUMBER: '$BOARD'" "$WORK/files/sandbox-ops.yml")" -eq 2 ] \
    || fail "$OPS_SOURCE に、ボードの番号の行が 2 つ無い"

current="$(api "repos/$REPO/contents/$WORKFLOWS?ref=main")" || fail "$REPO の $WORKFLOWS を読めない: $ERR"

entries='[]'
changed=()
for name in "${COPIED[@]}" sandbox-ops.yml; do
    sha="$(git hash-object "$WORK/files/$name")"
    [ "$(jq -r --arg n "$name" '.[] | select(.name == $n) | .sha' <<< "$current")" != "$sha" ] || continue
    blob="$(jq -n --arg content "$(base64 -w 0 "$WORK/files/$name")" '{content: $content, encoding: "base64"}' |
        api -X POST "repos/$REPO/git/blobs" --input - --jq '.sha')" || fail "$REPO に $name の blob を作成できない: $ERR"
    entries="$(jq -c --arg path "$WORKFLOWS/$name" --arg sha "$blob" '. + [{path: $path, mode: "100644", type: "blob", sha: $sha}]' <<< "$entries")"
    changed+=("$name")
done

if [ "${#changed[@]}" -eq 0 ]; then
    echo "$REPO: ワークフローの写しは、$SOURCE_REPO の main（${SOURCE_SHA:0:7}）と差が無い"
    exit 0
fi

parent="$(api "repos/$REPO/git/ref/heads/main" --jq '.object.sha')" || fail "$REPO の main を読めない: $ERR"
base_tree="$(api "repos/$REPO/git/commits/$parent" --jq '.tree.sha')" || fail "$REPO の commit $parent を読めない: $ERR"
tree="$(jq -n --arg base "$base_tree" --argjson tree "$entries" '{base_tree: $base, tree: $tree}' |
    api -X POST "repos/$REPO/git/trees" --input - --jq '.sha')" || fail "$REPO に tree を作成できない: $ERR"
# 題の先頭を cuj にすると、sandbox-sweep.sh --reset-main がこの commit を main から外す。
message="chore: ワークフローの写しを $SOURCE_REPO の main（${SOURCE_SHA:0:7}）に合わせる"
commit="$(jq -n --arg message "$message" --arg tree "$tree" --arg parent "$parent" '{message: $message, tree: $tree, parents: [$parent]}' |
    api -X POST "repos/$REPO/git/commits" --input - --jq '.sha')" || fail "$REPO に commit を作成できない: $ERR"
jq -n --arg sha "$commit" '{sha: $sha, force: false}' |
    api -X PATCH "repos/$REPO/git/refs/heads/main" --input - > /dev/null || fail "$REPO の main を更新できない: $ERR"

echo "$REPO: ワークフローの写しを、$SOURCE_REPO の main（${SOURCE_SHA:0:7}）に合わせた: ${changed[*]}"
