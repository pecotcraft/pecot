#!/bin/bash
# プロジェクトのクラウドの環境の setup script。中身を環境の Setup script に貼る（.claude/rules/cloud-environment.md）。
# PATH に入っている node22 の bin に node24 のコマンドをリンクで置き、既定の Node を 24 にする。
# 続けて、japanese-writing スキルの textlint の規則が使う KNP を組み立てる。
set -u

# 引数は /opt の代わりで、テストだけが渡す。0 以外で終わるとセッションが始まらないので、置けないときも 0 で終わる
root="${1:-/opt}"
node24_bin="$root/node24/bin"
node22_bin="$root/node22/bin"

# snapshot は Setup script が約 5 分で終わったときだけ残るため、270 秒で打ち切る。テストの実行（引数あり）では組み立てない
setup_resources() {
    [ "$#" -eq 0 ] || return 0
    local ref="${PECOT_SETUP_RESOURCES_REF:-main}" checkout code=0
    checkout="$(mktemp -d)"
    if git clone -q --depth 1 --filter=blob:none --sparse --branch "$ref" https://github.com/pecotcraft/pecot.git "$checkout" \
        && git -C "$checkout" sparse-checkout set libs/ja-writing/scripts; then
        timeout --kill-after=10 270 bash "$checkout/libs/ja-writing/scripts/setup-resources.sh" || code=$?
        [ "$code" -eq 0 ] || echo "cloud-setup: KNP を組み立てられませんでした（終了コード $code）。japanese-writing スキルが組み立てます" >&2
    else
        echo "cloud-setup: $ref の libs/ja-writing/scripts を取得できないため、KNP を組み立てません" >&2
    fi
    rm -rf "$checkout"
}

if [ ! -x "$node24_bin/node" ]; then
    echo "cloud-setup: $node24_bin/node が無いので、Node を切り替えません" >&2
    setup_resources "$@"
    exit 0
fi
if [ ! -d "$node22_bin" ]; then
    echo "cloud-setup: $node22_bin が無いので、Node を切り替えません" >&2
    setup_resources "$@"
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
setup_resources "$@"
exit 0
