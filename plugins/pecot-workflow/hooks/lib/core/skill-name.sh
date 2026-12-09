#!/bin/bash
# Skill ツールのスキル名を、自プラグイン（pecot-w）の名前空間付きに正規化する。
#
# Claude Code は名前が衝突しなければ、名前空間の無い名前（`w-help`）でもプラグインのスキルを起動する。
# そのため、自プラグインの skills/<名前>/SKILL.md が実在する名前だけ、`pecot-w:` を付けて扱う。
#
# 提供関数は次のとおり。
# - pecot_normalize_skill_name <skill>
#     stdout に正規化した名前を出す。
#     `pecot-w:*` と、他の名前空間（`pecot-v:x`）は、そのまま出す。
#     名前空間なしで自プラグインに実在する名前は `pecot-w:<名前>` にし、それ以外は入力のまま出す。
#
# source されるため、自己ディレクトリは BASH_SOURCE[0] から導出する。
# PLUGIN_HOOKS は config-dispatcher.sh が解決する（呼び出し側が先に source する）。

PECOT_PLUGIN_SKILL_NAMESPACE="pecot-w"

pecot_normalize_skill_name() {
    local raw="${1:-}"
    case "$raw" in
        *:*) printf '%s\n' "$raw"; return 0 ;;
    esac
    local skills_dir="${PLUGIN_HOOKS%/hooks}/skills"
    if [[ "$raw" =~ ^[A-Za-z0-9._-]+$ ]] && [ -f "${skills_dir}/${raw}/SKILL.md" ]; then
        printf '%s:%s\n' "$PECOT_PLUGIN_SKILL_NAMESPACE" "$raw"
    else
        printf '%s\n' "$raw"
    fi
}
