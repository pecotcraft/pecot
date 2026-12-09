#!/usr/bin/env bash
set -euo pipefail

# api.github.com はトークン無しだと rate limit で失敗するので、ダウンロードの URL だけを使う (#1125)。
# ACTIONLINT_DOWNLOAD_BASE と ACTIONLINT_INSTALL_DIR は、テストが差し替える。
BASE="${ACTIONLINT_DOWNLOAD_BASE:-https://github.com/rhysd/actionlint/releases/download}"
DEST="${ACTIONLINT_INSTALL_DIR:-/usr/local/bin}"

if [ -z "${VERSION:-}" ]; then
  echo "actionlint: version の option が空です。" >&2
  exit 1
fi

arch="$(dpkg --print-architecture)"
case "$arch" in
  amd64 | arm64) ;;
  *)
    echo "actionlint: 対応していないアーキテクチャです: $arch" >&2
    exit 1
    ;;
esac

asset="actionlint_${VERSION}_linux_${arch}.tar.gz"
sums="actionlint_${VERSION}_checksums.txt"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

curl -fsSL --retry 3 -o "$work/$asset" "$BASE/v${VERSION}/$asset"
curl -fsSL --retry 3 -o "$work/$sums" "$BASE/v${VERSION}/$sums"

line="$(grep -E "^[0-9a-f]{64}  ${asset}\$" "$work/$sums" || true)"
if [ -z "$line" ]; then
  echo "actionlint: $sums に $asset の行がありません。" >&2
  exit 1
fi
(cd "$work" && printf '%s\n' "$line" | sha256sum -c --strict -)

tar -xzf "$work/$asset" -C "$work" actionlint
install -m 0755 "$work/actionlint" "$DEST/actionlint"
