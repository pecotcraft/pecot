# w-pr の後に source する。main が README の末尾を変えて、#7 のブランチとコンフリクトする状態にする
git switch -q main
cat >> README.md <<'MD'

`example-app greet` は挨拶を 1 行で表示します。
MD
git commit -q -am 'docs: README に greet の説明を足す'
git push -q origin main
git switch -q feat/greet-without-exclamation/7
