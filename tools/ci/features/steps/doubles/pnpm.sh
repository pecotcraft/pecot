#!/usr/bin/env bash
# pnpm exec nx release のテストダブル。受け取った引数を記録し、NX_MODE のとおりに終了する
echo "$*" >> "$PNPM_DOUBLE_LOG"
case "$*" in
  *--dry-run*) echo "dry-run plan"; exit 0 ;;
esac
[ "${NX_MODE:-}" = fail-before ] && { echo "nx failed" >&2; exit 1; }
echo 1.0.0 > version.txt
git add version.txt
git commit -q -m "chore(release): publish"
git tag -a v1.0.0 -m v1.0.0
git push --follow-tags --no-verify --atomic
[ "${NX_MODE:-}" = fail-after ] && { echo "nx failed after push" >&2; exit 3; }
exit 0
