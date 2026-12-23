#!/usr/bin/env bash
# 引数の導入先に、規則 heading-terms が比べる先の一覧（項目名の一覧と本文の一覧）を作る。
# 比べる先の文書と版は heading-terms-sources.json にある。版は、その一覧と作る手順の hash にする。
set -euo pipefail

dest="$1"
here="$(cd "$(dirname "$0")" && pwd)"
sources="$here/../../src/resources"

missing=()
for tool in git node sha256sum curl pdftotext; do
    command -v "$tool" > /dev/null 2>&1 || missing+=("$tool")
done
if [ "${#missing[@]}" -gt 0 ]; then
    echo "error: missing commands to build the reference lists for item names: ${missing[*]}" >&2
    exit 2
fi

version="$(cat "$sources/heading-terms-sources.json" "$sources/heading-terms.mjs" | sha256sum | cut -d ' ' -f 1)"
if [ -f "$dest/.version" ] && [ "$(cat "$dest/.version")" = "$version" ]; then
    echo "unchanged: reference lists for item names in $dest" >&2
    exit 0
fi

work="$(mktemp -d "$(dirname "$dest")/.work-heading-terms-XXXXXX")"
trap 'rm -rf "$work"' EXIT
trap 'exit 2' INT TERM
started=$SECONDS

read -r labels lines < <(node "$sources/heading-terms.mjs" "$sources/heading-terms-sources.json" "$work/sources" "$work/out")
printf '%s\n' "$version" > "$work/out/.version"
rm -rf "$dest"
mv "$work/out" "$dest"
echo "created: reference lists for item names in $dest ($labels labels, $lines lines of text; $((SECONDS - started)) s)" >&2
