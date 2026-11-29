#!/bin/bash
# プロジェクトのクラウドの環境の setup script。中身を環境の Setup script に貼る（.claude/rules/cloud-environment.md）。
# PATH に入っている node22 の bin に node24 のコマンドをリンクで置き、既定の Node を 24 にする。
set -u

# 引数は /opt の代わりで、テストだけが渡す。0 以外で終わるとセッションが始まらないので、置けないときも 0 で終わる
root="${1:-/opt}"
node24_bin="$root/node24/bin"
node22_bin="$root/node22/bin"

if [ ! -x "$node24_bin/node" ]; then
    echo "cloud-setup: $node24_bin/node が無いので、Node を切り替えません" >&2
    exit 0
fi
if [ ! -d "$node22_bin" ]; then
    echo "cloud-setup: $node22_bin が無いので、Node を切り替えません" >&2
    exit 0
fi

# node24 の bin の npm などは ../lib への相対のリンクなので、絶対パスのリンクで置く
for entry in "$node24_bin"/*; do
    ln -sfn "$entry" "$node22_bin/${entry##*/}"
done

# npm は global の prefix を node の実体の位置から決める。PATH の上の node22 に戻す
mkdir -p "$root/node24/etc"
printf 'prefix=%s\n' "$root/node22" > "$root/node24/etc/npmrc"

echo "cloud-setup: node $("$node22_bin/node" --version)"
exit 0
