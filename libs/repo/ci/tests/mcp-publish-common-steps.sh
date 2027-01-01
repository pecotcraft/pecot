#!/usr/bin/env bash
# mcp-publish-common.bats の手順。call-bash-function.sh で読み、手順の関数を値の引数と一緒に呼ぶ。
set -euo pipefail
# shellcheck source=../src/mcp-publish-common.sh
. "${BASH_SOURCE[0]%/*}/../src/mcp-publish-common.sh"

step_sanitize_env() {
    mcp_publish_sanitize_env
    echo "[${GIT_DIR:-}][${FORCE_COLOR:-}]"
}

step_defaults() {
    mcp_publish_defaults
    echo "$DRY_RUN $SKIP_BUILD [$VERSION] [$OUT_DIR]"
}

step_defaults_dry_run() { # <NX_DRY_RUN の値>
    NX_DRY_RUN="$1"
    mcp_publish_defaults
    echo "$DRY_RUN"
}

step_parse_args() { # <引数…>
    mcp_publish_defaults
    local a
    for a in "$@"; do
        mcp_publish_parse_arg "$a"
    done
    echo "$VERSION $OUT_DIR $DRY_RUN $SKIP_BUILD $AUDIT_RECORD"
}

step_parse_arg_passthrough() { # <引数>
    mcp_publish_defaults
    if mcp_publish_parse_arg "$1"; then echo consumed; else echo passthrough; fi
}

step_npm_cache_opt_in() { # <DRY_RUN の値>
    DRY_RUN="$1"
    mcp_publish_check_npm_cache_opt_in
    echo "[$NPM_CACHE_OPT_IN]"
}

step_validate_out_dir() { # <REPO_ROOT> <OUT_DIR>
    REPO_ROOT="$1"
    OUT_DIR="$2"
    mcp_publish_validate_out_dir
    echo "$OUT_DIR"
}

step_require_release_head() { # <REPO_ROOT> <DRY_RUN の値>
    REPO_ROOT="$1"
    DRY_RUN="$2"
    mcp_publish_require_release_head p-v1 p plugins/p
    echo continued
}

step_make_dist_out_dir() { # <OUT_DIR>
    OUT_DIR="$1"
    mcp_publish_make_dist
    echo "$DIST $(ls -A "$DIST" | wc -l | tr -d ' ')"
}

step_make_dist_auto() { # <DIST のパスを書くファイル>
    OUT_DIR=''
    mcp_publish_make_dist
    echo "$DIST" > "$1"
}

step_make_dist_exit() { # <終了コード>
    OUT_DIR=''
    mcp_publish_make_dist
    exit "$1"
}

step_bundle_dependencies() { # <NPM_CACHE_OPT_IN の値> <出力先>
    NPM_CACHE_OPT_IN="$1"
    AUDIT_SKIPPED=true
    REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd -P)"
    mcp_publish_bundle_dependencies "$2"
}

step_read_audit_record() { # <REPO_ROOT> <DRY_RUN> <記録のパス>
    REPO_ROOT="$1"
    DRY_RUN="$2"
    AUDIT_RECORD="$3"
    mcp_publish_read_audit_record pecot-tools
    echo "$AUDIT_SKIPPED $RECORD_FP $RECORD_HEAD"
}
