#!/usr/bin/env bash
# pecot-workflow MCP サーバの配布ツリーを作り、tgz にして GitHub Release に添える (#352)。
#
# nx release の publish phase から `pecot-workflow:nx-release-publish` target 経由で起動される。
# npm への publish は、添えた後に起動する publish-npm.yml が行う。
#
#   --version=<ver>  配布する版。既定は plugins/pecot-workflow/.claude-plugin/plugin.json の版。
#   --out-dir=<dir>  配布ツリーの構築先。既定は mktemp -d で、実行後に破棄する。
#   --dry-run        npm pack までを実施し、gh release view / upload / workflow run は表示だけにする。
#   --skip-build     lib と cli の build を省略する。既に build 済みの場合に使う。
#
# 環境変数 NX_DRY_RUN=true|1 でも dry-run になる。nx release --dry-run からの伝播を受ける。
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# --out-dir の前方一致のため、REPO_ROOT も物理パス (pwd -P) にそろえる。
REPO_ROOT="$(cd "$SCRIPT_DIR/../../../.." && pwd -P)"
WORKFLOW_ROOT="$REPO_ROOT/plugins/pecot-workflow"
# shellcheck source=../../../../libs/repo/ci/src/mcp-publish-common.sh
. "$REPO_ROOT/libs/repo/ci/src/mcp-publish-common.sh"
mcp_publish_sanitize_env

mcp_publish_defaults

for arg in "$@"; do
    mcp_publish_parse_arg "$arg" || mcp_publish_unknown_arg "$arg"
done

mcp_publish_check_npm_cache_opt_in
mcp_publish_validate_out_dir

if [ -z "$VERSION" ]; then
    VERSION="$(node -e "process.stdout.write(require('$WORKFLOW_ROOT/.claude-plugin/plugin.json').version)")"
fi
RELEASE_TAG="pecot-workflow-v$VERSION"

# --- 1. 冪等性の確認 ---
mcp_publish_require_release_head "$RELEASE_TAG" pecot-workflow plugins/pecot-workflow libs/workflow-core

mcp_publish_read_audit_record pecot-workflow

echo "==> @pecot/workflow-mcp 配布ツリーを構築 (version=$VERSION / dry-run=$DRY_RUN)"

# --- 2. build ---
# shellcheck source=../src/pnpm-lib.sh
. "$WORKFLOW_ROOT/cli/src/pnpm-lib.sh"

if [ "$SKIP_BUILD" = false ]; then
    PNPM="$(resolve_pnpm "$WORKFLOW_ROOT")"
    if [ -z "$PNPM" ]; then
        echo "ERROR: pnpm / corepack / npx not found. Install Node.js 24.24.0+ in the 24.x line or 26.15.1+ (npm and npx are bundled) and retry." >&2
        HINT="$(pnpm_resolution_hint "$WORKFLOW_ROOT")"
        [ -n "$HINT" ] && echo "  $HINT" >&2
        exit 1
    fi
    export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
    # publish は build を直接起動するので、build の直前に repo root で install を固定する。
    echo "==> $PNPM install --frozen-lockfile (cwd=$REPO_ROOT)"
    # shellcheck disable=SC2086
    (cd "$REPO_ROOT" && $PNPM install --frozen-lockfile)
    # cli の tsc は libs/workflow-core/dist の型を読むので、lib を cli より先に build する。
    echo "==> $PNPM --filter @pecot/workflow-core-src run build"
    # shellcheck disable=SC2086
    (cd "$REPO_ROOT" && $PNPM --filter @pecot/workflow-core-src run build)
    echo "==> $PNPM --filter @pecot/pecot-workflow-cli run build"
    # shellcheck disable=SC2086
    (cd "$WORKFLOW_ROOT" && $PNPM --filter @pecot/pecot-workflow-cli run build)
fi

if [ ! -d "$WORKFLOW_ROOT/cli/dist" ]; then
    echo "ERROR: $WORKFLOW_ROOT/cli/dist がありません（--skip-build の指定誤り、または build 失敗）。" >&2
    exit 1
fi

if [ ! -d "$REPO_ROOT/libs/workflow-core/dist" ]; then
    echo "ERROR: $REPO_ROOT/libs/workflow-core/dist がありません（--skip-build の指定誤り、または build 失敗）。" >&2
    exit 1
fi

# --- 3. 配布ツリーの構築 ---
mcp_publish_make_dist

# 階層はプラグインツリーと同じに保つ（cli/dist/version.js の ../.. が配布ルート）。ソースマップは配布しない。
mkdir -p "$DIST/cli"
cp -a "$WORKFLOW_ROOT/cli/dist" "$DIST/cli/dist"
cp -a "$WORKFLOW_ROOT/cli/templates" "$DIST/cli/templates"
cp -a "$WORKFLOW_ROOT/cli/workflows" "$DIST/cli/workflows"
cp -a "$WORKFLOW_ROOT/cli/assets" "$DIST/cli/assets"
# finalize-dist.mjs が cli/dist の @pecot/workflow-core/ の import を、この実体への相対パスへ書き換える。
mkdir -p "$DIST/vendor/workflow-core"
cp -a "$REPO_ROOT/libs/workflow-core/dist" "$DIST/vendor/workflow-core/dist"
find "$DIST" -name '*.map' -type f -delete

cp "$SCRIPT_DIR/../docs/mcp-dist-README.md" "$DIST/README.md"

# MIT は許諾表示の同梱を条件にする。ルートの LICENSE を HEAD から写す。
git -C "$REPO_ROOT" archive HEAD LICENSE | tar -x -C "$DIST"

node "$SCRIPT_DIR/finalize-dist.mjs" "$DIST" "$VERSION" "$WORKFLOW_ROOT"

mcp_publish_bundle_dependencies "$DIST"

DIST_SIZE="$(du -sh "$DIST" | cut -f1)" || DIST_SIZE=""
echo "==> 配布ツリー: $DIST ($DIST_SIZE)"

# --- 4. 固めて、届ける ---
mcp_publish_attach "@pecot/workflow-mcp"
