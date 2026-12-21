#!/bin/bash
# プロジェクトのクラウドの環境の setup script。中身を環境の Setup script に貼る（.claude/rules/cloud-environment.md）。
# PATH に入っている node22 の bin に node24 のコマンドをリンクで置き、既定の Node を 24 にする。
# 続けて、claude plugin eval で Bash を許可するのに要る bubblewrap と socat を導入する。
# japanese-writing スキルの textlint の規則が使う KNP も組み立てる。
# スレッドの clone に、端末の dev container と同じ Git の hook も導入する。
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
        [ "$code" -eq 0 ] || echo "warning: could not build KNP (exit code $code); the japanese-writing skill builds it later" >&2
    else
        echo "warning: could not fetch libs/ja-writing/scripts at $ref; skipped building KNP" >&2
    fi
    rm -rf "$checkout"
}

# クラウドのスレッドはリポの .claude/settings.json の hook を実行しないので、ここで clone に導入する。
# clone は Setup script より先に作られ、snapshot に残る（#1420）。2 つ目の引数は clone の代わりで、テストだけが渡す
install_git_hooks() {
    [ "$#" -eq 0 ] || [ "$#" -ge 2 ] || return 0
    local clone="${2:-/home/user/pecot}" code=0
    if [ ! -f "$clone/.devcontainer/scripts/install-git-hooks.sh" ]; then
        echo "warning: $clone/.devcontainer/scripts/install-git-hooks.sh not found; skipped installing the git hooks" >&2
        return 0
    fi
    # uv の ~/.local/bin が Setup script の PATH にあるかは確かめていないので、前に足す。
    # PyPI からの取得が止まっても、snapshot の残る約 5 分を使い切らないよう 60 秒で打ち切る。
    PATH="${HOME:-/root}/.local/bin:$PATH" timeout --kill-after=10 60 bash "$clone/.devcontainer/scripts/install-git-hooks.sh" >&2 || code=$?
    [ "$code" -eq 0 ] || echo "warning: could not install the git hooks (exit code $code)" >&2
}

# テストの実行（引数あり）では導入しない
install_sandbox_tools() {
    [ "$#" -eq 0 ] || return 0
    command -v bwrap >/dev/null && command -v socat >/dev/null && return 0
    { timeout 120 apt-get update -qq && DEBIAN_FRONTEND=noninteractive timeout 120 apt-get install -y -qq bubblewrap socat; } >/dev/null 2>&1 \
        || echo "warning: could not install bubblewrap and socat; claude plugin eval cannot allow Bash" >&2
}

finish() {
    install_git_hooks "$@"
    install_sandbox_tools "$@"
    setup_resources "$@"
    exit 0
}

if [ ! -x "$node24_bin/node" ]; then
    echo "warning: $node24_bin/node not found; kept the default Node" >&2
    finish "$@"
fi
if [ ! -d "$node22_bin" ]; then
    echo "warning: $node22_bin not found; kept the default Node" >&2
    finish "$@"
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

echo "set: default Node $("$node22_bin/node" --version)" >&2
finish "$@"
