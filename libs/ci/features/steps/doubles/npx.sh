#!/usr/bin/env bash
# npx skills add のテストダブル。受け取った引数と作業ディレクトリを記録し、NPX_MODE のとおりに終了する
echo "$PWD $*" >> "$NPX_DOUBLE_LOG"
mkdir -p .claude/skills/yomiyasu
if [ "${NPX_MODE:-}" = fail ]; then
  echo partial > .claude/skills/yomiyasu/partial.txt
  echo "npm error network request failed" >&2
  exit 1
fi
echo "# yomiyasu" > .claude/skills/yomiyasu/SKILL.md
