#!/usr/bin/env bash
# pnpm dlx skills add のテストダブル。受け取った引数と作業ディレクトリを記録し、PNPM_MODE のとおりに終了する
echo "$PWD $*" >> "$PNPM_DOUBLE_LOG"
mkdir -p .claude/skills/yomiyasu
if [ "${PNPM_MODE:-}" = fail ]; then
  echo partial > .claude/skills/yomiyasu/partial.txt
  echo "ERR_PNPM_META_FETCH_FAIL" >&2
  exit 1
fi
echo "# yomiyasu" > .claude/skills/yomiyasu/SKILL.md
