#!/usr/bin/env bash
# PreToolUse(Skill) hook: Claude が pecot-visual のスキルを実行する前に、対象のリポジトリに .pecotv/.gitignore を作成する。
# Claude Code は名前が衝突しなければ名前空間の無い名前でもプラグインのスキルを起動するので、自プラグインに実在する名前も対象にする。
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INPUT=$(cat)
SKILL=$(jq -r '.tool_input.skill // ""' <<< "$INPUT" 2>/dev/null) || SKILL=""
if [[ "$SKILL" == pecot-v:* ]] \
    || { [[ "$SKILL" =~ ^[A-Za-z0-9._-]+$ ]] && [ -f "${CLAUDE_PLUGIN_ROOT}/skills/${SKILL}/SKILL.md" ]; }; then
    "${SCRIPT_DIR}/src/core/project-roots.sh" <<< "$INPUT" | while IFS= read -r root; do
        CLAUDE_PROJECT_DIR="$root" "${SCRIPT_DIR}/src/core/pecotv-gitignore-ensure.sh" </dev/null >/dev/null 2>&1 || true
    done
fi
