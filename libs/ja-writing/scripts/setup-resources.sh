#!/usr/bin/env bash
# プリセットの規則が使う資源を、導入先（${XDG_CACHE_HOME:-~/.cache}/pecot/ja-writing/<資源>）に組み立てる。
# 引数は資源の名前（scripts/resources/<資源>.sh）。無ければすべての資源を並列に組み立てる。終了コードは資源の中で最も大きいもの。
set -uo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
cache="${XDG_CACHE_HOME:-$HOME/.cache}"
case "$cache" in /*) ;; *) cache="$HOME/.cache" ;; esac
root="$cache/pecot/ja-writing"
mkdir -p "$root"

names=("$@")
if [ "${#names[@]}" -eq 0 ]; then
    for script in "$here"/resources/*.sh; do names+=("$(basename "$script" .sh)"); done
fi

pids=()
for name in "${names[@]}"; do
    script="$here/resources/$name.sh"
    if [ ! -f "$script" ]; then
        echo "setup-resources: 資源 $name はありません" >&2
        exit 2
    fi
    (
        exec 9> "$root/.lock-$name"
        flock 9
        bash "$script" "$root/$name"
    ) &
    pids+=($!)
done

status=0
for pid in "${pids[@]}"; do
    wait "$pid"
    code=$?
    [ "$code" -gt "$status" ] && status=$code
done
exit "$status"
