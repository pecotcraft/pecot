#!/usr/bin/env bash
# 引数の導入先に、Juman++・KNP・KNP の辞書を組み立てる。手順は ku-nlp/dockerfile-jumanpp-knp の jumanpp-knp.dockerfile と同じ。
# 異なるのは、辞書の並列の取得、Juman++ の本体だけの組み立て、取得と組み立ての並行、ISA-L での展開。
set -euo pipefail

dest="$1"
here="$(cd "$(dirname "$0")" && pwd)"

JUMANPP_URL=https://github.com/ku-nlp/jumanpp/releases/download/v2.0.0-rc4/jumanpp-2.0.0-rc4.tar.xz
JUMANPP_SHA256=ab2cb499306b1f7cbc3812155ee4c720357e01b408bc2200eebce16c8d9bf32f
KNP_REPOSITORY=https://github.com/ku-nlp/knp.git
KNP_COMMIT=bc4cef188669f88cdeb590fe7afb1021ce2ae481
DICT_URL=https://lotus.kuee.kyoto-u.ac.jp/nl-resource/knp/dict/latest/knp-dict-latest-bin.zip
DICT_SHA256=b45f6c2777812128b9dedd890d0d6138bdb2b89c480f2844041d06f802c94f69
DICT_PARTS=16
ISAL_VERSION=1.9.1
VERSION="jumanpp-2.0.0-rc4 knp-${KNP_COMMIT} dict-${DICT_SHA256}"

if [ -f "$dest/.version" ] && [ "$(cat "$dest/.version")" = "$VERSION" ]; then
    echo "knp: 導入済みです（$dest）"
    exit 0
fi

missing=()
for tool in curl git cmake make c++ cc autoconf automake libtoolize uv sha256sum xz; do
    command -v "$tool" > /dev/null 2>&1 || missing+=("$tool")
done
if [ "${#missing[@]}" -gt 0 ]; then
    echo "knp: 組み立てに要るコマンドがありません: ${missing[*]}" >&2
    exit 2
fi

work="$(mktemp -d "$(dirname "$dest")/.work-knp-XXXXXX")"
cleanup() {
    status=$?
    for job in $(jobs -p); do pkill -P "$job" 2> /dev/null; kill "$job" 2> /dev/null; done
    rm -rf "$work"
    if [ "$status" -ne 0 ]; then
        rm -rf "$dest"
        echo "knp: 導入に失敗しました（終了コード $status）。途中の導入先を削除しました" >&2
    fi
    exit "$status"
}
trap cleanup EXIT
trap 'exit 2' INT TERM
started=$SECONDS
stamp() { echo "knp: [$((SECONDS - started)) 秒] $*"; }

fetch_dict() {
    local size chunk index first last pids=()
    size="$(curl -sSfIL "$DICT_URL" | awk 'tolower($1) == "content-length:" { value = $2 } END { print value + 0 }')"
    [ "$size" -gt 0 ] || { echo "knp: 辞書の大きさを取得できません" >&2; return 2; }
    chunk=$(( (size + DICT_PARTS - 1) / DICT_PARTS ))
    for index in $(seq 0 $((DICT_PARTS - 1))); do
        first=$((index * chunk))
        last=$((first + chunk - 1))
        [ "$last" -ge "$size" ] && last=$((size - 1))
        curl -sSf --retry 3 -r "$first-$last" -o "$work/dict.part$(printf %02d "$index")" "$DICT_URL" &
        pids+=($!)
    done
    for index in "${pids[@]}"; do wait "$index" || return 2; done
    cat "$work"/dict.part?? > "$work/dict.zip"
    rm -f "$work"/dict.part??
    echo "$DICT_SHA256  $work/dict.zip" | sha256sum -c --quiet - || { echo "knp: 辞書の sha256 が一致しません" >&2; return 2; }
}

fetch_dict &
fetch_pid=$!

rm -rf "$dest"
mkdir -p "$dest"
curl -sSfL --retry 3 -o "$work/jumanpp.tar.xz" "$JUMANPP_URL"
echo "$JUMANPP_SHA256  $work/jumanpp.tar.xz" | sha256sum -c --quiet - || { echo "knp: Juman++ の sha256 が一致しません" >&2; exit 2; }
tar -C "$work" -xJf "$work/jumanpp.tar.xz"
mkdir -p "$work/jumanpp-2.0.0-rc4/build"
(
    cd "$work/jumanpp-2.0.0-rc4/build"
    cmake .. -DCMAKE_BUILD_TYPE=Release -DJPP_ENABLE_TESTS=OFF -DCMAKE_INSTALL_PREFIX="$dest" > /dev/null 2>&1
    make -j"$(nproc)" jumanpp_v2 > /dev/null 2>&1
    cmake --install . > /dev/null
)
stamp "Juman++ を組み立てました"

git clone -q "$KNP_REPOSITORY" "$work/knp"
git -C "$work/knp" checkout -q "$KNP_COMMIT"
(cd "$work/knp" && ./autogen.sh > /dev/null 2>&1)
stamp "KNP のソースを取得しました"

wait "$fetch_pid" || exit 2
stamp "辞書を取得しました"

uv run --no-project --quiet --with "isal==$ISAL_VERSION" python -I "$here/extract-zip.py" "$work/dict.zip" "$work/knp"
rm -f "$work/dict.zip"
cp -ars "$work/knp/dict-bin/." "$work/knp/dict/"
stamp "辞書を展開しました"

(
    cd "$work/knp"
    CFLAGS="-g -O2 -std=gnu89" ./configure --prefix="$dest" > /dev/null
    make -j"$(nproc)" > /dev/null 2>&1
    make install > /dev/null 2>&1
)
printf '%s\n' "$VERSION" > "$dest/.version"
stamp "KNP を組み立てました（$dest）"
