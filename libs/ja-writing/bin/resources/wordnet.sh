#!/usr/bin/env bash
# 引数の導入先に、日本語 WordNet（omw-ja）の動詞の索引 verbs.json と、omw-ja の LICENSE を置く。
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
dest="$1"

OMW_JA_URL=https://github.com/omwn/omw-data/releases/download/v1.4/omw-ja-1.4.tar.xz
OMW_JA_SHA256=d5ba581668b86f56cbca3c7d44ffb83d06533d1d024e2cc49444c1f4c0edb8db
# 索引の作り方（wordnet-index.py）を変えたら、版の末尾を上げて作り直させる
VERSION="omw-ja-1.4 index-1"

if [ -f "$dest/.version" ] && [ "$(cat "$dest/.version")" = "$VERSION" ]; then
    echo "unchanged: Japanese WordNet in $dest" >&2
    exit 0
fi

missing=()
for tool in curl sha256sum xz tar uv; do
    command -v "$tool" > /dev/null 2>&1 || missing+=("$tool")
done
if [ "${#missing[@]}" -gt 0 ]; then
    echo "error: missing commands to install Japanese WordNet: ${missing[*]}" >&2
    exit 2
fi

work="$(mktemp -d "$(dirname "$dest")/.work-wordnet-XXXXXX")"
cleanup() {
    status=$?
    rm -rf "$work"
    if [ "$status" -ne 0 ]; then
        rm -rf "$dest"
        echo "error: failed to install Japanese WordNet (exit code $status); removed $dest" >&2
    fi
    exit "$status"
}
trap cleanup EXIT
trap 'exit 2' INT TERM
started=$SECONDS

curl -sSfL --retry 3 -o "$work/omw-ja.tar.xz" "$OMW_JA_URL"
echo "$OMW_JA_SHA256  $work/omw-ja.tar.xz" | sha256sum -c --quiet - > /dev/null 2>&1 || { echo "error: sha256 mismatch: omw-ja archive" >&2; exit 2; }
tar -C "$work" -xJf "$work/omw-ja.tar.xz"

rm -rf "$dest"
mkdir -p "$dest"
uv run --no-project --quiet python -I "$here/../../src/resources/wordnet-index.py" "$work/omw-ja/omw-ja.xml" "$dest/verbs.json"
# omw-ja の LICENSE は、改変した写しにも著作権の表示を求める
cp "$work/omw-ja/LICENSE" "$dest/LICENSE"
printf '%s\n' "$VERSION" > "$dest/.version"
echo "created: Japanese WordNet in $dest ($((SECONDS - started)) s)" >&2
