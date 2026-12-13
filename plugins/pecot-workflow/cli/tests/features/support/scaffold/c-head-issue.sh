# common.sh の後に source する。Issue の番号で終わらないブランチに commit を置き、作業の記録を置く
git switch -q -c docs/usage-note
cat >> README.md <<'MD'

## 使い方

`example-app greet <name>` で挨拶を表示します。
MD
git commit -q -am 'docs: README に使い方の節を足す'
git push -q -u origin docs/usage-note

mkdir -p .pecot/state
printf '%s %s' main "$(git rev-parse main)" > .pecot/state/.pecot-base
