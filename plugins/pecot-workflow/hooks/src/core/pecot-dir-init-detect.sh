#!/bin/bash
# pecot-workflow のスキルの実行を検知し、対象のリポジトリごとに pecot-dir-init.sh を実行する。
# UserPromptSubmit は `/pecot-w:w-…` と短縮形の `/w-…`、PreToolUse(Skill) は正規化したスキル名で判定する。
# UserPromptSubmit の stdout は Claude に渡るので、stdout には何も出力しない

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/config-dispatcher.sh"
source "$SCRIPT_DIR/skill-name.sh"

# .prompt は長くなりうるので export せず、stdin から読む
INPUT=$(cat)

SKILL_NAME=$(pecot_normalize_skill_name "${PECOT_HOOK_SKILL_NAME:-}")

if [[ "$SKILL_NAME" == pecot-w:* ]] || echo "$INPUT" | jq -e \
    '(.prompt // "" | test("^/(pecot-w:)?w-"))' \
    >/dev/null 2>&1; then
    while IFS= read -r root; do
        CLAUDE_PROJECT_DIR="$root" "$SCRIPT_DIR/pecot-dir-init.sh" </dev/null >/dev/null 2>&1 || true
    done <<< "${PECOT_PROJECT_ROOTS-${CLAUDE_PROJECT_DIR:-}}"
fi
exit 0
