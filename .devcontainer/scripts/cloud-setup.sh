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

# Node の配布物の 4 つだけを置き、node22 の bin の claude・pnpm などは残す。npm などは ../lib への相対のリンクなので、絶対パスで置く
for name in node npm npx corepack; do
    [ -e "$node24_bin/$name" ] && ln -sfn "$node24_bin/$name" "$node22_bin/$name"
done

# npm は global の prefix と設定ファイルを node の実体の位置から決める。node22 の設定を引き継ぎ、prefix を node22 に戻す
mkdir -p "$root/node24/etc"
{
    [ -f "$root/node22/etc/npmrc" ] && grep -v '^prefix=' "$root/node22/etc/npmrc"
    printf 'prefix=%s\n' "$root/node22"
} > "$root/node24/etc/npmrc.tmp" && mv "$root/node24/etc/npmrc.tmp" "$root/node24/etc/npmrc"

echo "cloud-setup: node $("$node22_bin/node" --version)"
exit 0
