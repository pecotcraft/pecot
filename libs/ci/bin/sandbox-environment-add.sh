#!/usr/bin/env bash
# CI 専用のテスト環境を、一覧の先頭のテスト環境から写して追加する。作成済みなら、main と設定を写し直す。
# 使い方: sandbox-environment-add.sh <リポ名>...（例: pecot-ci-sandbox-2）。組織の admin で、scope に project のある gh で実行する。
set -euo pipefail

ORG=pecotcraft
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LIST="${PECOT_SANDBOX_ENVIRONMENTS:-$HERE/../src/sandbox-environments.json}"
SOURCE_REPO="$(jq -r '.[0].repository' "$LIST")"
SOURCE_NAME="${SOURCE_REPO#*/}"
SOURCE_BOARD="$(jq -r '.[0].project_number' "$LIST")"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

die() {
  echo "error: $*" >&2
  exit 1
}

[[ $# -gt 0 ]] || die "リポ名を 1 つ以上渡してください"
for name in "$@"; do
  [[ "$name" =~ ^pecot-ci-sandbox-[0-9]+$ ]] || die "リポ名は pecot-ci-sandbox-<番号> の形にしてください: $name"
done

graphql() {
  gh api graphql "$@"
}

board_json() {
  graphql -f query='
    query($org: String!, $number: Int!) {
      organization(login: $org) {
        id
        projectV2(number: $number) {
          id number title public url
          fields(first: 50) {
            nodes { ... on ProjectV2SingleSelectField { id name options { id name } } }
          }
        }
      }
    }' -f org="$ORG" -F number="$1"
}

find_board_number() {
  graphql --paginate -f query='
    query($org: String!, $endCursor: String) {
      organization(login: $org) {
        projectsV2(first: 100, after: $endCursor) {
          nodes { number title closed }
          pageInfo { hasNextPage endCursor }
        }
      }
    }' -f org="$ORG" |
    jq -rs --arg title "$1" '[.[].data.organization.projectsV2.nodes[] | select(.title == $title and (.closed | not)) | .number][0] // empty'
}

ensure_repo() {
  local name="$1"
  if gh api "repos/$ORG/$name" --silent 2>/dev/null; then
    return
  fi
  gh api "orgs/$ORG/repos" -f name="$name" -f visibility="$SOURCE_VISIBILITY" \
    -f description="pecotcraft/pecot の PR の CI が、システム統合テストで書き込むテスト環境" --silent
  echo "$name: リポを作成しました"
}

ensure_board() {
  local name="$1" title="$2" number
  number="$(find_board_number "$title")"
  if [[ -z "$number" ]]; then
    number="$(graphql -f query='
      mutation($project: ID!, $owner: ID!, $title: String!) {
        copyProjectV2(input: { projectId: $project, ownerId: $owner, title: $title, includeDraftIssues: false }) {
          projectV2 { number }
        }
      }' -f project="$SOURCE_BOARD_ID" -f owner="$ORG_ID" -f title="$title" \
      --jq '.data.copyProjectV2.projectV2.number')"
    echo "$name: ボード「$title」（$number 番）を作成しました" >&2
  fi
  local board repo_id
  board="$(board_json "$number")"
  repo_id="$(gh api "repos/$ORG/$name" --jq .node_id)"
  graphql -f query='
    mutation($project: ID!, $public: Boolean!) {
      updateProjectV2(input: { projectId: $project, public: $public }) { projectV2 { id } }
    }' -f project="$(jq -r '.data.organization.projectV2.id' <<<"$board")" -F public="$SOURCE_BOARD_PUBLIC" --silent
  graphql -f query='
    mutation($project: ID!, $repo: ID!) {
      linkProjectV2ToRepository(input: { projectId: $project, repositoryId: $repo }) { repository { id } }
    }' -f project="$(jq -r '.data.organization.projectV2.id' <<<"$board")" -f repo="$repo_id" --silent
  echo "$number"
}

write_config() {
  local dir="$1" name="$2" number="$3" source_config board
  source_config="$(find "$dir/.pecot/config/projects" -name '*.json' | head -n 1)"
  [[ -n "$source_config" ]] || die "$SOURCE_REPO に .pecot/config/projects の設定ファイルがありません"
  board="$(board_json "$number")"
  jq --argjson board "$board" --arg name "$name" --arg source "$SOURCE_REPO" --arg target "$ORG/$name" '
    def key: ascii_downcase | gsub("[ -]"; "_");
    def field($n): $board.data.organization.projectV2.fields.nodes[] | select(.name == $n);
    def options($n; $keys): [field($n).options[] | select((.name | key) as $k | $keys | index($k)) | { key: (.name | key), value: .id }] | from_entries;
    (.project.fields.workflow.options | keys) as $workflow_keys
    | (.project.fields.status.options | keys) as $status_keys
    | .project.number = $board.data.organization.projectV2.number
    | .project.id = $board.data.organization.projectV2.id
    | .project.board_url = $board.data.organization.projectV2.url
    | .project.fields.workflow.id = field("pecot-status").id
    | .project.fields.workflow.options = options("pecot-status"; $workflow_keys)
    | .project.fields.status.id = field("Status").id
    | .project.fields.status.options = options("Status"; $status_keys)
    | .repositories[0].name = $name
    | if .aggregation_repo == $source then .aggregation_repo = $target else . end
  ' "$source_config" >"$WORK/config.json"
  jq -e '(.project.fields.workflow.options | length) == 7 and (.project.fields.status.options | length) == 3' \
    "$WORK/config.json" >/dev/null || die "$name: ボード $number 番の欄の選択肢が、$SOURCE_REPO の設定ファイルと合いません"
  ! grep -qE "$SOURCE_NAME(\"|\$|/)" "$WORK/config.json" || die "$name: 設定ファイルに $SOURCE_REPO を指す値が残っています"
  rm -f "$dir"/.pecot/config/projects/*.json
  cp "$WORK/config.json" "$dir/.pecot/config/projects/github.com_${ORG}_${number}.json"
}

# ci-lock の先頭の commit の題が free でないリポは、CI の job が使用中（sandbox-environment.sh の記録）。
in_use() {
  local subject
  subject="$(gh api "repos/$ORG/$1/commits/ci-lock" --jq '.commit.message | split("\n")[0]' 2>/dev/null || true)"
  [[ -n "$subject" && "$subject" != "ci-lock: free"* ]]
}

delete_rulesets() {
  local name="$1" id
  for id in $(gh api "repos/$ORG/$name/rulesets?includes_parents=false" --jq '.[].id'); do
    gh api -X DELETE "repos/$ORG/$name/rulesets/$id" --silent
  done
}

copy_rulesets() {
  local name="$1" id
  for id in $(gh api "repos/$SOURCE_REPO/rulesets?includes_parents=false" --jq '.[].id'); do
    gh api "repos/$SOURCE_REPO/rulesets/$id" |
      jq '{ name, target, enforcement, bypass_actors, conditions, rules }' >"$WORK/ruleset.json"
    # bypass の App は、リポにインストールした後でないと ruleset に登録できない（422）。
    if ! gh api -X POST "repos/$ORG/$name/rulesets" --input "$WORK/ruleset.json" --silent 2>"$WORK/ruleset.err"; then
      echo "$name: ruleset $id を写せません。bypass の App をリポに入れてから、実行し直してください" >&2
      cat "$WORK/ruleset.err" >&2
      RULESET_PENDING+=("$name")
    fi
  done
}

push_main() {
  local name="$1" number="$2" title="$3" dir="$WORK/$name"
  rm -rf "$dir"
  cp -R "$WORK/source" "$dir"
  write_config "$dir" "$name" "$number"
  local old_board="$SOURCE_BOARD_TITLE（$ORG の $SOURCE_BOARD 番）" new_board="$title（$ORG の $number 番）"
  sed -i -e "s/^# $SOURCE_NAME\$/# $name/" -e "s/$old_board/$new_board/" "$dir/README.md"
  local ops="$dir/.github/workflows/sandbox-ops.yml"
  sed -i -e "s/（ボード $SOURCE_BOARD）/（ボード $number）/" \
    -e "s/PECOT_SANDBOX_PROJECT_NUMBER: '$SOURCE_BOARD'/PECOT_SANDBOX_PROJECT_NUMBER: '$number'/" "$ops"
  ! grep -q "PECOT_SANDBOX_PROJECT_NUMBER: '$SOURCE_BOARD'" "$ops" || die "$name: sandbox-ops.yml にボード $SOURCE_BOARD 番が残っています"
  grep -q "PECOT_SANDBOX_PROJECT_NUMBER: '$number'" "$ops" || die "$name: sandbox-ops.yml にボードの番号の行がありません"
  git -C "$dir" add -A
  if ! git -C "$dir" diff --cached --quiet; then
    git -C "$dir" commit --quiet -m "chore: $SOURCE_REPO の main から、$name の設定に置き換える"
  fi
  if [[ "$(git -C "$dir" rev-parse 'HEAD^{tree}')" == "$(gh api "repos/$ORG/$name/commits/main" --jq .commit.tree.sha 2>/dev/null || true)" ]]; then
    echo "$name: main は同じ中身です"
    return
  fi
  delete_rulesets "$name"
  git -C "$dir" push --quiet --force "https://github.com/$ORG/$name.git" HEAD:refs/heads/main
  echo "$name: main を写しました"
}

copy_settings() {
  local name="$1"
  gh api "repos/$SOURCE_REPO" |
    jq '{ has_issues, has_projects, has_wiki, allow_squash_merge, allow_merge_commit, allow_rebase_merge, allow_auto_merge,
          delete_branch_on_merge, allow_update_branch, squash_merge_commit_title, squash_merge_commit_message,
          merge_commit_title, merge_commit_message, default_branch: "main" }' |
    gh api -X PATCH "repos/$ORG/$name" --input - --silent
  gh api "repos/$SOURCE_REPO/actions/permissions/workflow" |
    gh api -X PUT "repos/$ORG/$name/actions/permissions/workflow" --input - --silent
  gh api "repos/$SOURCE_REPO/labels?per_page=100" --jq '.[] | [.name, .color, (.description // "")] | @tsv' |
    while IFS=$'\t' read -r label color description; do
      gh api "repos/$ORG/$name/labels" -f name="$label" -f color="$color" -f description="$description" --silent 2>/dev/null || true
    done
}

share_org_keys() {
  local name="$1" repo_id kind key
  repo_id="$(gh api "repos/$ORG/$name" --jq .id)"
  for kind in secrets variables; do
    for key in $(gh api "orgs/$ORG/actions/$kind?per_page=100" --jq ".$kind[] | select(.visibility == \"selected\") | .name"); do
      if gh api "orgs/$ORG/actions/$kind/$key/repositories?per_page=100" --jq '.repositories[].id' | grep -qx "$SOURCE_ID"; then
        gh api -X PUT "orgs/$ORG/actions/$kind/$key/repositories/$repo_id" --silent
      fi
    done
  done
}

source_board="$(board_json "$SOURCE_BOARD")"
ORG_ID="$(jq -r '.data.organization.id' <<<"$source_board")"
SOURCE_BOARD_ID="$(jq -r '.data.organization.projectV2.id' <<<"$source_board")"
SOURCE_BOARD_PUBLIC="$(jq -r '.data.organization.projectV2.public' <<<"$source_board")"
SOURCE_BOARD_TITLE="$(jq -r '.data.organization.projectV2.title' <<<"$source_board")"
SOURCE_ID="$(gh api "repos/$SOURCE_REPO" --jq .id)"
SOURCE_VISIBILITY="$(gh api "repos/$SOURCE_REPO" --jq .visibility)"
git clone --quiet --branch main "https://github.com/$SOURCE_REPO.git" "$WORK/source"
git -C "$WORK/source" remote remove origin
# CI のテスト中の main は Scenario の commit を持つので、sandbox-sweep.sh --reset-main が戻す先と同じ commit を写す。
git -C "$WORK/source" log --format='%H %s' >"$WORK/log.txt"
SOURCE_SHA="$(grep -m 1 -vE '^[0-9a-f]+ (cuj: |\[cuj )' "$WORK/log.txt" | cut -d' ' -f1 || true)"
[[ -n "$SOURCE_SHA" ]] || die "$SOURCE_REPO の main に、Scenario が作成していない commit がありません"
git -C "$WORK/source" checkout --quiet --detach "$SOURCE_SHA"

RULESET_PENDING=()
IN_USE=()
rows='[]'
for name in "$@"; do
  title="$SOURCE_BOARD_TITLE ${name##*-}"
  ensure_repo "$name"
  if in_use "$name"; then
    echo "$name: CI の job が使用中なので、写しません。job の終了の後に、実行し直してください" >&2
    IN_USE+=("$name")
    continue
  fi
  number="$(ensure_board "$name" "$title")"
  push_main "$name" "$number" "$title"
  delete_rulesets "$name"
  copy_rulesets "$name"
  copy_settings "$name"
  share_org_keys "$name"
  rows="$(jq --arg repository "$ORG/$name" --argjson number "$number" '. + [{ repository: $repository, project_number: $number }]' <<<"$rows")"
  echo "$name: 設定を写しました（ボード $number 番）"
done

echo "一覧に追加する行:"
jq . <<<"$rows"
if [[ ${#RULESET_PENDING[@]} -gt 0 ]]; then
  die "ruleset を写せていないリポ: ${RULESET_PENDING[*]}"
fi
if [[ ${#IN_USE[@]} -gt 0 ]]; then
  die "CI の job が使用中で、写していないリポ: ${IN_USE[*]}"
fi
