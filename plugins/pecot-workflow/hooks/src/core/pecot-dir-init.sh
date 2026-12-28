#!/usr/bin/env bash
# .pecot/ ディレクトリ構造をプロジェクト側に初期化する。
# 新規プロジェクトで初めてプラグインを使う場合に必要。
set -euo pipefail

[[ -z "${CLAUDE_PROJECT_DIR:-}" ]] && exit 0

PECOT_DIR="${CLAUDE_PROJECT_DIR}/.pecot"

mkdir -p "${PECOT_DIR}/state"
mkdir -p "${PECOT_DIR}/tmp"
mkdir -p "${PECOT_DIR}/work"
mkdir -p "${PECOT_DIR}/config"
mkdir -p "${PECOT_DIR}/config/projects"

# プラグインの hooks/ ルートを解決（PLUGIN_HOOKS > CLAUDE_PLUGIN_ROOT > SCRIPT_DIR逆算）
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ -n "${PLUGIN_HOOKS:-}" ]]; then
    _HOOKS_ROOT="$PLUGIN_HOOKS"
elif [[ -n "${CLAUDE_PLUGIN_ROOT:-}" ]]; then
    _HOOKS_ROOT="${CLAUDE_PLUGIN_ROOT}/hooks"
else
    _HOOKS_ROOT="${SCRIPT_DIR%/src/core}"
fi

# mtime ガード: plugin.json より新しい同期マーカーがあれば skip
_VFILE="${PECOT_DIR}/state/.plugin-sync-version"
_PJSON="${_HOOKS_ROOT}/../.claude-plugin/plugin.json"
if [[ -f "$_VFILE" && "$_VFILE" -nt "$_PJSON" ]]; then
    exit 0
fi

# コピーしたファイルを git に表示させないため、コピーより先に .gitignore を作成する
"${SCRIPT_DIR}/pecot-gitignore-ensure.sh"

SRC="${_HOOKS_ROOT}/hooks-config.json.sample"
if [[ -f "$SRC" ]]; then
    cp "$SRC" "${PECOT_DIR}/config/hooks-config.json.sample"
fi

# 同期マーカーを更新
touch "$_VFILE"
