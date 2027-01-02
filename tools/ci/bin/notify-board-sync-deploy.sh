#!/usr/bin/env bash
# ボードを同期する Lambda の本番の更新の結果を、1 件の Issue で通知する。deploy-board-sync.yml が実行する。
# 失敗なら、Issue を作成するか、開いている Issue にコメントを追加する。成功なら、開いている Issue を閉じる。
# env: GH_TOKEN・GITHUB_REPOSITORY・DEPLOY_RESULT（job の結果）・RUN_URL（実行の URL）・ASSIGNEE（担当者にするユーザー）
set -euo pipefail

: "${GITHUB_REPOSITORY:?}" "${DEPLOY_RESULT:?}" "${RUN_URL:?}" "${ASSIGNEE:?}"
TITLE="ボードを同期する Lambda の本番の更新に失敗しました"
ISSUES="repos/$GITHUB_REPOSITORY/issues"

# 利用者が作成した同じ題の Issue は、対象にしない。
candidates="$(gh api "$ISSUES?state=open&per_page=100" --paginate \
    --jq ".[] | select(.title == \"$TITLE\" and .user.type == \"Bot\") | .number")"
# 閉じた Issue は、数秒の間、開いている Issue の一覧に残る。1 件ずつ読み直し、開いていることを確かめる。
number=""
for candidate in $candidates; do
    state="$(gh api "$ISSUES/$candidate" --jq .state)"
    if [ "$state" = open ]; then
        number="$candidate"
        break
    fi
done

comment() {
    jq -n --arg body "$1" '{body: $body}' | gh api "$ISSUES/$number/comments" -X POST --input - >/dev/null
}

if [ "$DEPLOY_RESULT" = success ]; then
    [ -n "$number" ] || exit 0
    comment "本番の更新に成功したので、この Issue を閉じます。

- 実行: $RUN_URL"
    jq -n '{state: "closed", state_reason: "completed"}' | gh api "$ISSUES/$number" -X PATCH --input - >/dev/null
    echo "Issue #$number を閉じました"
elif [ -n "$number" ]; then
    comment "次の更新も失敗しました。

- 実行: $RUN_URL"
    echo "Issue #$number にコメントを追加しました"
else
    body="main の変更を、本番の Lambda \`pecot-board-sync\` に反映できませんでした。

- 実行: $RUN_URL

## 対応

1. 実行のログで、job \`deploy\` の失敗の理由と、スタックの状態を確認する
2. 原因を解消し、\`deploy-board-sync.yml\` を main で起動する

本番の更新に成功すると、この Issue は自動で閉じます。"
    jq -n --arg title "$TITLE" --arg body "$body" --arg assignee "$ASSIGNEE" \
        '{title: $title, body: $body, assignees: [$assignee]}' | gh api "$ISSUES" -X POST --input - --jq .html_url
fi
