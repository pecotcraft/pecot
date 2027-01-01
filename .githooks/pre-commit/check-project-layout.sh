#!/usr/bin/env bash
# project.json の場所と、scripts・lib という名前のディレクトリと、プラグインの直下の bin/ を確かめる。
# 決まりは .claude/rules/repo-root-layout.md の「project の中のディレクトリ」。EXEMPT を増やすにはユーザーの明示の同意が要る。

set -euo pipefail

EXEMPT=(
    .specify/
    plugins/pecot-visual/assets/slidev/
)

cd "$(git rev-parse --show-toplevel)"

is_exempt() {
    local prefix
    for prefix in "${EXEMPT[@]}"; do
        case "$1" in "$prefix"*) return 0 ;; esac
    done
    return 1
}

directories=()
projects=()
plugin_bins=()
while IFS= read -r file; do
    [ -n "$file" ] || continue
    case "$file" in
        project.json | */project.json)
            [[ "$file" =~ ^((plugins|packages|libs|tools)/[^/]+|\.githooks|\.claude/skills)/project\.json$ ]] || projects+=("$file")
            ;;
    esac
    if [[ "$file" =~ ^(plugins/[^/]+/bin)/ ]]; then
        plugin_bins+=("${BASH_REMATCH[1]}/")
    fi
    if [[ "$file" =~ ^((.*/)?(scripts|lib))/ ]]; then
        directory="${BASH_REMATCH[1]}/"
        is_exempt "$directory" || directories+=("$directory")
    fi
done < <(git ls-files -z | tr '\0' '\n')

if [ ${#directories[@]} -eq 0 ] && [ ${#projects[@]} -eq 0 ] && [ ${#plugin_bins[@]} -eq 0 ]; then
    exit 0
fi

if [ ${#projects[@]} -gt 0 ]; then
    echo "ERROR: project.json を置ける場所は、次のディレクトリだけです" >&2
    echo "  plugins/<名前>/・packages/<名前>/・libs/<名前>/・tools/<名前>/・.githooks/・.claude/skills/" >&2
    printf '  - %s\n' "${projects[@]}" >&2
fi
if [ ${#directories[@]} -gt 0 ]; then
    echo "ERROR: scripts・lib という名前のディレクトリは作れません" >&2
    printf '%s\n' "${directories[@]}" | sort -u | sed 's/^/  - /' >&2
    echo "  処理を src/、テストを tests/、コマンドの入口を bin/ に置きます。" >&2
fi
if [ ${#plugin_bins[@]} -gt 0 ]; then
    echo "ERROR: プラグインの直下に bin/ は作れません" >&2
    printf '%s\n' "${plugin_bins[@]}" | sort -u | sed 's/^/  - /' >&2
    echo "  Claude Code が Bash ツールの PATH に追加するためです。コマンドの入口は cli/bin/ に置きます。" >&2
fi
echo "" >&2
echo "決まりは .claude/rules/repo-root-layout.md にあります。例外を増やすには、ユーザーの明示の同意が要ります。" >&2
exit 1
