#!/usr/bin/env bash
# UserPromptExpansion hook: 利用者が `/` で pecot-visual のスキルを実行したとき、対象のリポジトリに .pecotv/.gitignore を作成する。
# スキルの名前は hooks.json の matcher が判定する。標準出力は Claude に渡るので、何も出力しない。
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
"${SCRIPT_DIR}/src/core/project-roots.sh" | while IFS= read -r root; do
    CLAUDE_PROJECT_DIR="$root" "${SCRIPT_DIR}/src/core/pecotv-gitignore-ensure.sh" </dev/null >/dev/null 2>&1 || true
done
