# publish-mcp-dist.sh のテストが、脆弱性の確認の記録（監査記録）を用意する補助。3 つのプラグインの publish-mcp-dist.bats が読み込む。

AUDIT_RECORD_HELPER_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"

# 確認を省略した記録を書く。この記録では dry-run だけが続行する。
write_skipped_audit_record_to() { # <記録のパス> <HEAD>
    node "$AUDIT_RECORD_HELPER_DIR/../bin/audit-record.mjs" write "$1" skipped "$2"
}

# 確認が正常終了した記録を書く。
write_passed_audit_record_to() { # <記録のパス> <HEAD> <依存の指紋>
    node "$AUDIT_RECORD_HELPER_DIR/audit-record-pass.mjs" "$1" "$2" "$3"
}

# スクリプトがあるリポの HEAD。git のテストダブルが応答するよう、publish-mcp-dist.sh と同じ物理パスを渡す。
publish_script_head() { # <publish-mcp-dist.sh>
    git -C "$(cd "$(dirname "$1")/../../../../.." && pwd -P)" rev-parse HEAD
}

# publish-mcp-dist.sh を dry-run で実行し、npm パッケージの依存の指紋を出力する。
resolve_dist_fingerprint() { # <publish-mcp-dist.sh> <作業ディレクトリ>
    local script="$1" work="$2"
    mkdir -p "$work"
    write_skipped_audit_record_to "$work/skipped.json" "$(publish_script_head "$script")"
    if ! PECOT_AUDIT_RECORD="$work/skipped.json" bash "$script" --dry-run --skip-build --out-dir="$work/dist" > "$work/dry-run.txt" 2>&1; then
        cat "$work/dry-run.txt" >&2
        return 1
    fi
    sed -n 's/^==> 配布ツリーの指紋: \([0-9a-f]\{64\}\)$/\1/p' "$work/dry-run.txt" | tail -1
}

# 本実行の前に、起動するスクリプトのリポの HEAD と指紋で記録を書き、記録のパスを出力する。
passed_audit_record_for() { # <publish-mcp-dist.sh> <依存の指紋>
    local record
    record="$(mktemp)"
    write_passed_audit_record_to "$record" "$(publish_script_head "$1")" "$2"
    echo "$record"
}
