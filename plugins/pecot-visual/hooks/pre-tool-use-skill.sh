#!/usr/bin/env bash
# PreToolUse(Skill) hook: `pecot-v:*` のスキルの起動を検知して pecotv-dir-init.sh を呼ぶ。
# Claude Code は名前が衝突しなければ名前空間の無い名前でもプラグインのスキルを起動するので、自プラグインに実在する名前も対象にする。
set -euo pipefail
INPUT=$(cat)
SKILL=$(echo "$INPUT" | jq -r '.tool_input.skill // ""' 2>/dev/null) || SKILL=""
if [[ "$SKILL" == pecot-v:* ]] \
    || { [[ "$SKILL" =~ ^[A-Za-z0-9._-]+$ ]] && [ -f "${CLAUDE_PLUGIN_ROOT}/skills/${SKILL}/SKILL.md" ]; }; then
    "${CLAUDE_PLUGIN_ROOT}/hooks/lib/core/pecotv-dir-init.sh" </dev/null >/dev/null 2>&1 || true
fi
