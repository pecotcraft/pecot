#!/usr/bin/env bash
# 引数の導入先に、Juman++・KNP・KNP の辞書を組み立てる。手順は ku-nlp/dockerfile-jumanpp-knp の jumanpp-knp.dockerfile と同じ。
# 辞書は、同じ手順で作られた Docker Hub の像の層から取る（配布元の zip は取得が遅い）。Juman++ と KNP は並行して組み立てる。
set -euo pipefail

dest="$1"

JUMANPP_URL=https://github.com/ku-nlp/jumanpp/releases/download/v2.0.0-rc4/jumanpp-2.0.0-rc4.tar.xz
JUMANPP_SHA256=ab2cb499306b1f7cbc3812155ee4c720357e01b408bc2200eebce16c8d9bf32f
KNP_REPOSITORY=https://github.com/ku-nlp/knp.git
KNP_COMMIT=bc4cef188669f88cdeb590fe7afb1021ce2ae481
# kunlp/jumanpp-knp:ubuntu24.04（linux/amd64）の最後の層。/usr/local の中身で、KNP_COMMIT と同じ版の辞書を含む
DICT_REPOSITORY=kunlp/jumanpp-knp
DICT_LAYER=sha256:1d9b56e8f5e147b6c53ba89c6c7c4bc2f95a29c7a650610dfba1a43396d72d59
DICT_SIZE=3153401863
DICT_PARTS=16
ISAL_VERSION=1.9.1
VERSION="jumanpp-2.0.0-rc4 knp-${KNP_COMMIT} dict-${DICT_LAYER}"
# KNP の configure が有無を確かめる辞書。KNP は辞書を除いて組み立て、本物の辞書は後に置く
DICT_CHECKED=(ebcf/cf.dat ebcf/cf.db ebcf/noun.dat ebcf/noun.db ebcf/case.db distsim/mi.db crf.model)

if [ -f "$dest/.version" ] && [ "$(cat "$dest/.version")" = "$VERSION" ]; then
    echo "unchanged: KNP in $dest" >&2
    # 読み込まない辞書は、KNP が解析のたびにディスクから少しずつ読み、最初の解析が約 2 分かかる
    started=$SECONDS
    find "$dest/share/knp/dict" -type f -print0 | xargs -0 -P 8 -n 4 cat > /dev/null
    echo "note: loaded the KNP dictionary into memory in $((SECONDS - started)) s" >&2
    exit 0
fi

missing=()
for tool in curl git cmake make c++ cc autoconf automake libtoolize uv sha256sum xz tar; do
    command -v "$tool" > /dev/null 2>&1 || missing+=("$tool")
done
if [ "${#missing[@]}" -gt 0 ]; then
    echo "error: missing commands to build KNP: ${missing[*]}" >&2
    exit 2
fi

work="$(mktemp -d "$(dirname "$dest")/.work-knp-XXXXXX")"
cleanup() {
    status=$?
    for job in $(jobs -p); do pkill -P "$job" 2> /dev/null; kill "$job" 2> /dev/null; done
    rm -rf "$work"
    if [ "$status" -ne 0 ]; then
        rm -rf "$dest"
        echo "error: failed to install KNP (exit code $status); removed $dest" >&2
    fi
    exit "$status"
}
trap cleanup EXIT
trap 'exit 2' INT TERM
started=$SECONDS
# 組み立ての出力はログに書き、失敗したときだけ末尾を示す
failed() {
    echo "error: failed to build $1; the end of the build log follows" >&2
    tail -n 20 "$work/$2.log" | sed 's/^/  /' >&2
    exit 2
}

fetch_dict() {
    local token location chunk index first last sum pids=()
    token=$(curl -sSf "https://auth.docker.io/token?service=registry.docker.io&scope=repository:$DICT_REPOSITORY:pull" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
    location=$(curl -sSf -o /dev/null -w %{redirect_url} -H "Authorization: Bearer $token" "https://registry-1.docker.io/v2/$DICT_REPOSITORY/blobs/$DICT_LAYER")
    [ -n "$location" ] || { echo "error: could not get the download URL of the dictionary layer" >&2; return 2; }
    chunk=$(( (DICT_SIZE + DICT_PARTS - 1) / DICT_PARTS ))
    : > "$work/layer.tar.gz"
    for index in $(seq 0 $((DICT_PARTS - 1))); do
        first=$((index * chunk))
        last=$((first + chunk - 1))
        [ "$last" -ge "$DICT_SIZE" ] && last=$((DICT_SIZE - 1))
        curl -sSf --retry 3 -r "$first-$last" -o "$work/layer.part$(printf %02d "$index")" "$location" &
        pids+=($!)
    done
    for index in "${pids[@]}"; do wait "$index" || return 2; done
    cat "$work"/layer.part?? > "$work/layer.tar.gz"
    rm -f "$work"/layer.part??
    sha256sum "$work/layer.tar.gz" > "$work/layer.sha256" &
    mkdir "$work/layer"
    uv run --no-project --quiet --with "isal==$ISAL_VERSION" python -I -m isal.igzip -d -c "$work/layer.tar.gz" \
        | tar -x -C "$work/layer" --strip-components=5 usr/local/share/knp/dict
    wait $!
    read -r sum _ < "$work/layer.sha256"
    [ "$sum" = "${DICT_LAYER#sha256:}" ] || { echo "error: sha256 mismatch: dictionary layer" >&2; return 2; }
    rm -f "$work/layer.tar.gz"
}

build_jumanpp() {
    curl -sSfL --retry 3 -o "$work/jumanpp.tar.xz" "$JUMANPP_URL"
    echo "$JUMANPP_SHA256  $work/jumanpp.tar.xz" | sha256sum -c --quiet - || { echo "error: sha256 mismatch: Juman++ archive" >&2; return 2; }
    tar -C "$work" -xJf "$work/jumanpp.tar.xz"
    mkdir -p "$work/jumanpp-2.0.0-rc4/build"
    cd "$work/jumanpp-2.0.0-rc4/build"
    cmake .. -DCMAKE_BUILD_TYPE=Release -DJPP_ENABLE_TESTS=OFF -DCMAKE_INSTALL_PREFIX="$dest"
    make -j"$(nproc)" jumanpp_v2
    cmake --install .
}

build_knp() {
    git clone -q "$KNP_REPOSITORY" "$work/knp"
    git -C "$work/knp" checkout -q "$KNP_COMMIT"
    cd "$work/knp"
    sed -i '/^SUBDIRS += system rule dict doc chinese_rule/s/ dict doc chinese_rule//' Makefile.am
    grep -qx 'SUBDIRS += system rule' Makefile.am
    ./autogen.sh
    for file in "${DICT_CHECKED[@]}"; do touch "dict/$file"; done
    CFLAGS="-g -O2 -std=gnu89" ./configure --prefix="$dest"
    make -j"$(nproc)"
    make install
}

rm -rf "$dest"
mkdir -p "$dest"
fetch_dict &
fetch_pid=$!
build_jumanpp > "$work/jumanpp.log" 2>&1 &
jumanpp_pid=$!
build_knp > "$work/knp.log" 2>&1 &
knp_pid=$!

wait "$fetch_pid" || exit 2
dict_time=$((SECONDS - started))
wait "$jumanpp_pid" || failed Juman++ jumanpp
jumanpp_time=$((SECONDS - started))
wait "$knp_pid" || failed KNP knp
knp_time=$((SECONDS - started))

mv "$work/layer" "$dest/share/knp/dict"
printf '%s\n' "$VERSION" > "$dest/.version"
echo "created: KNP in $dest ($((SECONDS - started)) s; dictionary ${dict_time} s, Juman++ ${jumanpp_time} s, KNP ${knp_time} s)" >&2
