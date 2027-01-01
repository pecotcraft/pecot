#!/usr/bin/env bash
# CI の lint の job が、nx affected の lint target を実行する root 共通のチェック。
#
# Hook stage: manual（run-pr-checks.sh の lint が hook の id を指定して実行する）
# commit では実行しない。commit の hook は、変更したファイルだけを確かめる。
#
# lint 範囲の決定を nx project graph に一本化する。
# 従来の path 正規表現ベースの `<plugin>-run-lint`（`files: ^plugins/<plugin>/`）は廃止した。
# 本フック 1 本で `nx affected -t <lint target 名の列挙>` を実行する。
# これにより project.json の lint / lint-* target 経由で dispatch する。
#
# 起点の `lint`（nx:noop）ではなく、target を名前で要求する。
# その理由とテストスイート名の集め方は .githooks/src/nx-lanes.sh を参照（#1232）。
# pecot-tools の `lint` は実体の target です。
# pecot-visual / pecot-workflow の `lint` は lint-* を束ねる起点。nx.json の nx:noop の inputs: [] により全 target を連れてこない。
#
# テストのチェック（run-affected-tests.sh）と違い、push range の解決は不要。
# pre-commit framework が pass_filenames で渡す変更ファイルの一覧を、`nx affected --files=<csv>` の入力にする。
# CI では、`--from-ref`・`--to-ref` の範囲のファイルが渡る。
#
# 制約: nx の --files はカンマ区切りのため、カンマを含むファイル名は扱えない。
# リポ管理ファイルの命名規約上、存在しない前提とする。
#
# 判定不能時の方針は、テストのチェックと同型の fail-closed とする。
#   - nx / node が解決不能 → 復旧手順入り ERROR + exit 1。
#   - 変更ファイルなし（引数 0 個）→ exit 0。lint 対象なしで、graph も計算しない。
#   - nx graph からテストスイート名を集められない → ERROR + exit 1。空の -t で nx を起動しない（.githooks/src/nx-lanes.sh）。
#   - affected に lint target が届かなければ nx が no-op exit 0。

set -euo pipefail

repo_root=$(git rev-parse --show-toplevel 2>/dev/null || echo "")
if [ -z "$repo_root" ]; then
    echo "ERROR: repo root を解決できません（git rev-parse --show-toplevel 失敗）。" >&2
    exit 1
fi

# shellcheck source=../../../../.githooks/src/push-range.sh
source "$(dirname "${BASH_SOURCE[0]}")/../../../../.githooks/src/push-range.sh"
# shellcheck source=../../../../.githooks/src/nx-lanes.sh
source "$(dirname "${BASH_SOURCE[0]}")/../../../../.githooks/src/nx-lanes.sh"

if ! command -v node > /dev/null 2>&1; then
    cat >&2 <<'EOF'
ERROR: node が見つからないため affected lint を実行できません。
       node をインストールしてから実行し直してください。
EOF
    exit 1
fi
if ! nx_bin=$(resolve_nx "$repo_root"); then
    cat >&2 <<'EOF'
ERROR: nx 実行ファイルが見つからないため affected lint を実行できません。
       リポジトリルートで依存を導入してください:
         pnpm install --frozen-lockfile
EOF
    exit 1
fi

# pass_filenames で渡された変更ファイルが無ければ lint 対象なし。
if [ "$#" -eq 0 ]; then
    exit 0
fi

# nx の --files はカンマ区切り 1 引数。
files_csv=$(IFS=','; printf '%s' "$*")

# CI の lint の job は、project の組ごとに分かれる。PECOT_NX_LINT_GROUP は組の名前で、project の名前か others。
# others は、名前で分けた project のほかのすべて。指定が無ければ、すべての project を対象にする。
LINT_GROUP_PROJECTS="pecot-workflow,pecot-visual"
exclude_args=()
case "${PECOT_NX_LINT_GROUP:-}" in
    "") ;;
    others) exclude_args=(--exclude="$LINT_GROUP_PROJECTS") ;;
    *)
        if [[ ",$LINT_GROUP_PROJECTS," != *",$PECOT_NX_LINT_GROUP,"* ]]; then
            echo "ERROR: PECOT_NX_LINT_GROUP は others か、${LINT_GROUP_PROJECTS//,/・} のどれかです: $PECOT_NX_LINT_GROUP" >&2
            exit 1
        fi
        exclude_args=(--exclude="*,!$PECOT_NX_LINT_GROUP")
        ;;
esac

# lint target 名が取れなければ fail-closed（nx_lane_targets が ERROR を stderr へ出す）。
lint_lanes=$(nx_lane_targets "$nx_bin" "$repo_root" lint) || exit 1

# affected に lint target が届かなければ nx は no-op exit 0。
# lint 失敗時の非 0 はサブシェルの exit code が set -e に捕捉され即終了する。
(cd "$repo_root" && "$nx_bin" affected -t "$lint_lanes" \
    --files="$files_csv" "${exclude_args[@]}" --parallel=4 --output-style=stream)
